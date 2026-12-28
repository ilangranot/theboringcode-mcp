// Unit tests for the Torah graph: SHACL validation and Markdown rendering.
import { test } from "node:test";
import assert from "node:assert/strict";
import oxigraph from "oxigraph";
import { getValidTorahStore, validateTorahStore } from "../scripts/ontology/torah_graph.mjs";
import { getPrincipleMarkdownList } from "../src/agent/torah_markdown.js";

const PREFIX_STRING = "@prefix t: <https://theboringcode.dev/ontology#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n";
const TEST_PRINCIPLE_TURTLE_STRING = `${PREFIX_STRING}
t:test_principle a t:Principle ; t:order 0 ; t:fileName "00_test_principle.md" ; t:title "Test principle" .
t:test_statement a t:Statement ; rdfs:label "Statement" ; t:partOf t:test_principle ; t:order 1 ; t:text "Intro." .
t:test_rule_1 a t:Rule ; rdfs:label "Rule 1" ; t:partOf t:test_principle ; t:order 2 ; t:text "First." .
t:test_rule_2 a t:Rule ; rdfs:label "Rule 2" ; t:partOf t:test_principle ; t:order 3 ; t:text "Second." .
t:test_example a t:Example ; rdfs:label "Example" ; t:partOf t:test_principle ; t:order 4 ; t:language "java" ; t:code "int someInteger = 1;" .
`;

test("the real Torah conforms to shapes.ttl and renders 8 principles in order", async () => {
  const principleMarkdownList = getPrincipleMarkdownList(await getValidTorahStore());
  assert.deepEqual(principleMarkdownList.map(({ fileNameString }) => fileNameString),
    ["00_educate_yourself.md", "01_naming.md", "02_minimal_loc.md", "03_structure.md", "04_docs.md", "05_standards.md", "06_work_to_completion.md", "07_self_explanatory.md"]);
  principleMarkdownList.forEach(({ markdownString }) => assert.match(markdownString, /^## .+\n\n[\s\S]+\n$/));
});

test("renders a principle: title, paragraph, one list for consecutive rules, fenced example", async () => {
  const testStore = getTestStoreFromTurtle(TEST_PRINCIPLE_TURTLE_STRING);
  await validateTorahStore(testStore);
  assert.deepEqual(getPrincipleMarkdownList(testStore), [{
    fileNameString: "00_test_principle.md",
    markdownString: "## Test principle\n\nIntro.\n\n- First.\n- Second.\n\n```java\nint someInteger = 1;\n```\n",
  }]);
});

test("SHACL rejects a rule without text", async () => {
  const testStore = getTestStoreFromTurtle(TEST_PRINCIPLE_TURTLE_STRING.replace(' t:text "First." ', " "));
  await assert.rejects(validateTorahStore(testStore), /test_rule_1 .*#text: Less than 1 values/);
});

test("SHACL rejects a block without a label", async () => {
  const testStore = getTestStoreFromTurtle(TEST_PRINCIPLE_TURTLE_STRING.replace('rdfs:label "Rule 2" ; ', ""));
  await assert.rejects(validateTorahStore(testStore), /test_rule_2 .*#label: Less than 1 values/);
});

test("SHACL rejects a badly named principle file", async () => {
  const testStore = getTestStoreFromTurtle(TEST_PRINCIPLE_TURTLE_STRING.replace('"00_test_principle.md"', '"TestPrinciple.md"'));
  await assert.rejects(validateTorahStore(testStore), /test_principle .*#fileName/);
});

const TEST_TREE_TURTLE_STRING = `${TEST_PRINCIPLE_TURTLE_STRING}
t:test_tree a t:DecisionTree ; rdfs:label "Tree" ; t:order 0 ; t:tool "test_tool" ; t:outcome "finding" ; t:startsAt t:is_first .
t:is_first a t:Decision ; t:question "First?" .
t:is_first__yes a t:Answer ; t:fromDecision t:is_first ; t:order 1 ; t:key "yes" ; rdfs:label "Yes" ; t:next t:is_second .
t:is_first__no a t:Answer ; t:fromDecision t:is_first ; t:order 2 ; t:key "no" ; rdfs:label "No" ; t:next t:test_pass .
t:is_second a t:Decision ; t:question "Second?" .
t:is_second__yes a t:Answer ; t:fromDecision t:is_second ; t:order 1 ; t:key "yes" ; rdfs:label "Yes" ; t:next t:test_rule_1 .
t:is_second__no a t:Answer ; t:fromDecision t:is_second ; t:order 2 ; t:key "no" ; rdfs:label "No" ; t:next t:test_pass .
t:test_pass a t:Action ; rdfs:label "Pass" ; t:outcome "pass" ; t:text "Nothing." .
`;

test("a well-formed decision tree conforms", async () => {
  await validateTorahStore(getTestStoreFromTurtle(TEST_TREE_TURTLE_STRING));
});

test("a broken decision tree is rejected: a cycle, an unreachable decision, a dead end, a single answer, a doubled key", async () => {
  const brokenTreeDictList = [
    { fromString: 't:is_second ; t:order 2 ; t:key "no" ; rdfs:label "No" ; t:next t:test_pass', toString: 't:is_second ; t:order 2 ; t:key "no" ; rdfs:label "No" ; t:next t:is_first', errorRegex: /is_first is on a cycle/ },
    { fromString: "t:next t:is_second", toString: "t:next t:test_pass", errorRegex: /is_second is not reachable from any tree/ },
    { fromString: "t:next t:is_second", toString: "t:next t:nowhere", errorRegex: /is_first__yes .*exactly one Decision, Rule, Statement or Action/ },
    { fromString: "t:is_second__no a t:Answer ; t:fromDecision t:is_second", toString: "t:is_second__no a t:Answer ; t:fromDecision t:is_first", errorRegex: /is_second .*at least 2 answers/ },
    { fromString: 't:is_first ; t:order 2 ; t:key "no"', toString: 't:is_first ; t:order 2 ; t:key "yes"', errorRegex: /is_first has two answers with the same key/ },
  ];
  for (const { fromString, toString, errorRegex } of brokenTreeDictList) {
    assert.ok(TEST_TREE_TURTLE_STRING.includes(fromString), fromString);
    await assert.rejects(validateTorahStore(getTestStoreFromTurtle(TEST_TREE_TURTLE_STRING.replace(fromString, toString))), errorRegex);
  }
});

function getTestStoreFromTurtle(turtleString) {
  const testStore = new oxigraph.Store();
  testStore.load(turtleString, { format: "text/turtle" });
  return testStore;
}
