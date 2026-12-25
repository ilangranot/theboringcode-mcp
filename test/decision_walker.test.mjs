// The decision walker over the real graph: trees, steps, whole walks, and the errors that keep a walk on the graph.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getValidTorahStore } from "../scripts/ontology/torah_graph.mjs";
import { getDecisionNode, getDecisionTreeList, getNextNode, getWalkDict } from "../src/decisions/decision_walker.js";

const torahStore = await getValidTorahStore();
const [namingTreeDict] = getDecisionTreeList(torahStore, "review_code_changes").filter(({ idString }) => idString === "naming_tree");
const LIST_NAME_STEP_LIST = [["are_names_added", "yes"], ["is_type_missing", "yes"], ["which_name", "list"]].map(([decisionString, answerString]) => ({ decisionString, answerString }));

test("a tool's trees come in walking order; a tool without trees has none", () => {
  assert.deepEqual(getDecisionTreeList(torahStore, "review_code_changes").map(({ idString }) => idString),
    ["context_tree", "naming_tree", "minimal_loc_tree", "structure_tree", "docs_tree", "standards_tree", "self_explanatory_tree", "story_tree", "decline_tree", "completion_tree"]);
  assert.deepEqual(getDecisionTreeList(torahStore, "no_such_tool"), []);
});

test("every branch of every tree ends at a leaf with an outcome", () => {
  const walkToLeaves = (treeDict, nodeDict, stepList) => {
    if (!nodeDict.questionString) return assert.match(getWalkDict(torahStore, treeDict, stepList).outcomeString, /^(finding|step|guidance|ask|note|pass)$/);
    nodeDict.answerDictList.forEach(({ keyString }) => walkToLeaves(treeDict, getNextNode(torahStore, nodeDict.idString, keyString), [...stepList, { decisionString: nodeDict.idString, answerString: keyString }]));
  };
  getDecisionTreeList(torahStore).forEach((treeDict) => walkToLeaves(treeDict, getDecisionNode(torahStore, treeDict.startIdString), []));
});

test("every rule and statement of the Torah answers some question", () => {
  const reachableIdList = [];
  const addReachableIds = (nodeDict) => {
    reachableIdList.push(nodeDict.idString);
    nodeDict.answerDictList?.forEach(({ keyString }) => addReachableIds(getNextNode(torahStore, nodeDict.idString, keyString)));
  };
  addReachableIds(getDecisionNode(torahStore, "what_is_asked"));
  const ruleIdList = torahStore.query("PREFIX t: <https://theboringcode.dev/ontology#> SELECT ?rule WHERE { VALUES ?type { t:Rule t:Statement } ?rule a ?type }").map((queryResultBinding) => queryResultBinding.get("rule").value.split("#")[1]);
  assert.ok(ruleIdList.length > 30);
  assert.deepEqual(ruleIdList.filter((ruleIdString) => !reachableIdList.includes(ruleIdString)), []);
});

test("a walk to a Torah rule gives the rule, the tree's outcome and the path", () => {
  const { leafDict, outcomeString, pathString } = getWalkDict(torahStore, namingTreeDict, LIST_NAME_STEP_LIST);
  assert.equal(leafDict.fileNameString, "01_naming.md");
  assert.match(leafDict.textString, /someDataTypeList/);
  assert.equal(outcomeString, "finding");
  assert.equal(pathString, "naming_tree: are_names_added=yes > is_type_missing=yes > which_name=list > list_name");
});

test("a step off the graph, an unknown answer, an unfinished walk and an unknown or unsafe node are errors", () => {
  assert.throws(() => getWalkDict(torahStore, namingTreeDict, LIST_NAME_STEP_LIST.slice(1)), /the graph is at "are_names_added", the walk at "is_type_missing"/);
  assert.throws(() => getWalkDict(torahStore, namingTreeDict, LIST_NAME_STEP_LIST.slice(0, 2)), /stops at the decision "which_name"/);
  assert.throws(() => getNextNode(torahStore, "are_names_added", "maybe"), /Answers: yes, no\./);
  assert.throws(() => getNextNode(torahStore, "list_name", "yes"), /is a leaf/);
  assert.throws(() => getDecisionNode(torahStore, "nope"), /No decision or leaf named "nope"/);
  assert.throws(() => getDecisionNode(torahStore, "x } ; DROP"), /No decision or leaf named/);
});
