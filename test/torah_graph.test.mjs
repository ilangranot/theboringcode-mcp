// Unit tests for the Torah graph: SHACL validation and Markdown rendering.
import { test } from "node:test";
import assert from "node:assert/strict";
import oxigraph from "oxigraph";
import { getValidTorahStore, getPrincipleMarkdownList, validateTorahStore } from "../scripts/ontology/torah_graph.mjs";

const PREFIX_STRING = "@prefix t: <https://theboringcode.dev/ontology#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n";
const TEST_PRINCIPLE_TURTLE_STRING = `${PREFIX_STRING}
t:test_principle a t:Principle ; t:order 0 ; t:fileName "00_test_principle.md" ; t:title "Test principle" .
t:test_statement a t:Statement ; rdfs:label "Statement" ; t:partOf t:test_principle ; t:order 1 ; t:text "Intro." .
t:test_rule_1 a t:Rule ; rdfs:label "Rule 1" ; t:partOf t:test_principle ; t:order 2 ; t:text "First." .
t:test_rule_2 a t:Rule ; rdfs:label "Rule 2" ; t:partOf t:test_principle ; t:order 3 ; t:text "Second." .
t:test_example a t:Example ; rdfs:label "Example" ; t:partOf t:test_principle ; t:order 4 ; t:language "java" ; t:code "int someInteger = 1;" .
`;

test("the real Torah conforms to shapes.ttl and renders 7 principles in order", async () => {
  const principleMarkdownList = getPrincipleMarkdownList(await getValidTorahStore());
  assert.deepEqual(principleMarkdownList.map(({ fileNameString }) => fileNameString),
    ["00_educate_yourself.md", "01_naming.md", "02_minimal_loc.md", "03_structure.md", "04_docs.md", "05_standards.md", "06_work_to_completion.md"]);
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

function getTestStoreFromTurtle(turtleString) {
  const testStore = new oxigraph.Store();
  testStore.load(turtleString, { format: "text/turtle" });
  return testStore;
}
