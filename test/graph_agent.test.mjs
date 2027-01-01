// Reviews and questions on the decision graph: coverage first, each step checked, the review written from the leaves, and nothing answered from outside the graph (Claude stubbed).
import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { getValidTorahStore } from "../scripts/ontology/torah_graph.mjs";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";
import { getReviewOutcomeDict } from "../src/agent/review_outcome.js";

const torahStore = await getValidTorahStore();
mock.module("../src/sparql/sparql_endpoint.js", { namedExports: { getTorahStore: async () => torahStore } });
mock.module("../src/agent/torah_source.js", { namedExports: { getTorahMarkdownString: async () => "# The Torah" } });
const { getDecidedReplyDict, getGraphReplyDict } = await import("../src/decisions/graph_agent.js");

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const REQUEST_DICT = { messageString: "Review my changes.", diffString: "+x", apiKeyString: "sk-ant-test-key", effortString: "low" };
const getWalk = (treeString, stepString, locationString = "", noteString = "") => ({ treeString, locationString, noteString,
  stepList: stepString.split(" ").map((pairString) => ({ decisionString: pairString.split("=")[0], answerString: pairString.split("=")[1] })) });
const CLEAN_WALK_LIST = [getWalk("context_tree", "is_more_context_needed=no"), getWalk("naming_tree", "are_names_added=no"), getWalk("minimal_loc_tree", "is_code_needless=no is_change_unrelated=no"),
  getWalk("structure_tree", "which_structure_problem=none"), getWalk("docs_tree", "which_doc_problem=none"), getWalk("standards_tree", "is_pipeline_changed=no is_below_best_practice=no"),
  getWalk("self_explanatory_tree", "which_clarity_problem=none"), getWalk("story_tree", "is_story_given=no"), getWalk("decline_tree", "is_finding_declined=no"), getWalk("completion_tree", "is_step_left=no")];
const getWalkListWith = (treeWalkDict) => [...CLEAN_WALK_LIST.filter(({ treeString }) => treeString !== treeWalkDict.treeString), treeWalkDict];

test("a covered review is written from the leaves: file:line, the fix, the rule and the path; the request has the trees, not the Torah", async () => {
  const requestBodyDictList = setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: getWalkListWith(getWalk("naming_tree", "are_names_added=yes is_type_missing=yes which_name=list", "a.py:3", "Rename rows to row_list.")) }]);
  const replyDict = await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT);
  assert.match(replyDict.replyString, /^1\. a\.py:3 Rename rows to row_list\. \(List: someDataTypeList, https:\/\/theboringcode\.dev\/the_torah\/01_naming\.md\) \[naming_tree: are_names_added=yes > is_type_missing=yes > which_name=list > list_name\]\n/);
  assert.deepEqual(getReviewOutcomeDict(replyDict.replyString), { reviewFindingCountInteger: 1, isCleanReview: false });
  assert.equal(replyDict.coverageString, "covered");
  assert.equal(replyDict.decisionPathString.split("\n").length, 10);
  assert.ok(!replyDict.decisionPathString.includes("row_list"));
  assert.equal(requestBodyDictList.length, 1);
  assert.match(requestBodyDictList[0].system[0].text, /is_type_missing: /);
  assert.doesNotMatch(requestBodyDictList[0].system[0].text, /# The Torah/);
  assert.equal(requestBodyDictList[0].output_config.format.type, "json_schema");
});

test("no findings is a clean review that lists the steps left", async () => {
  setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: getWalkListWith(getWalk("completion_tree", "is_step_left=yes which_step=pull_request", "", "Open the pull request.")) }]);
  const { replyString } = await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT);
  assert.match(replyString, /^Clean: .* for your user to decide:\n1\. Open the pull request\. /);
  assert.deepEqual(getReviewOutcomeDict(replyString), { reviewFindingCountInteger: 0, isCleanReview: true });
});

test("a file it needs is asked for, and the review isn't clean", async () => {
  setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: getWalkListWith(getWalk("context_tree", "is_more_context_needed=yes", "", "Send src/invoice.py.")) }]);
  const { replyString } = await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT);
  assert.match(replyString, /^To be sure, call again with:\n- Send src\/invoice\.py\./);
  assert.equal(getReviewOutcomeDict(replyString).isCleanReview, false);
});

test("an uncovered decision is a gap: the review stays on the graph and says what it didn't judge", async () => {
  const requestBodyDictList = setClaudeAnswerList([{ uncoveredDecisionList: ["whether a licence header is needed"], walkList: CLEAN_WALK_LIST }]);
  const replyDict = await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT);
  assert.match(replyDict.replyString, /^Clean: [\s\S]*\n\(not judged, the decision graph has no decision for it yet: whether a licence header is needed\)\n/);
  assert.deepEqual([replyDict.coverageString, replyDict.gapStringList], ["gap", ["whether a licence header is needed"]]);
  assert.equal(replyDict.decisionPathString.split("\n").length, CLEAN_WALK_LIST.length);
  assert.equal(requestBodyDictList.length, 1);
});

test("a refused walk is tried once more, with the reason, and both calls' tokens count", async () => {
  const requestBodyDictList = setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: CLEAN_WALK_LIST.slice(1) }, { uncoveredDecisionList: [], walkList: CLEAN_WALK_LIST }]);
  const replyDict = await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT);
  assert.equal(replyDict.coverageString, "covered");
  assert.equal(replyDict.usage.input_tokens, 20);
  assert.match(requestBodyDictList[1].messages[0].content, /Your last answer to this was refused: context_tree was not walked\./);
});

test("on Bedrock the second try goes to the stronger model, and the cost is both models' together", async () => {
  const requestList = [];
  const answerDictList = [{ modelString: "claude-haiku-5-5", walkList: CLEAN_WALK_LIST.slice(1) }, { modelString: "claude-sonnet-5-6", walkList: CLEAN_WALK_LIST }];
  globalThis.fetch = async (urlString, { headers: headerDict, body: bodyString }) => {
    const { modelString, walkList } = answerDictList[requestList.length];
    requestList.push({ urlString, headerDict, bodyDict: JSON.parse(bodyString) });
    return Response.json({ model: modelString, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ uncoveredDecisionList: [], walkList }) }], usage: { input_tokens: 1000, output_tokens: 100 } });
  };
  const replyDict = await getGraphReplyDict({}, "review_code_changes", { ...REQUEST_DICT, bedrockApiKeyString: "bedrock-test-key", modelString: "claude-haiku-5-5", retryLevelDict: { modelString: "claude-sonnet-5-6", effortString: "medium" } });
  assert.match(replyDict.replyString, /^Clean: /);
  assert.deepEqual(requestList.map(({ urlString }) => urlString), ["haiku-5-5", "sonnet-5-6"].map((nameString) => `https://bedrock-runtime.us-east-1.amazonaws.com/model/global.anthropic.claude-${nameString}/invoke`));
  assert.deepEqual(requestList.map(({ bodyDict }) => bodyDict.output_config.effort), ["low", "medium"]);
  assert.equal(requestList[0].headerDict.Authorization, "Bearer bedrock-test-key");
  assert.deepEqual([replyDict.usage.model, replyDict.usage.input_tokens, replyDict.usage.cost_microdollar], ["claude-sonnet-5-6", 2000, 150 + 3000]);
});

test("when Bedrock fails, Anthropic answers the same call", async () => {
  const requestBodyDictList = setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: CLEAN_WALK_LIST }]);
  const anthropicFetch = globalThis.fetch;
  globalThis.fetch = (requestInput, requestOptionsDict) => (String(requestInput.url ?? requestInput).includes("bedrock") ? new Response("busy", { status: 503 }) : anthropicFetch(requestInput, requestOptionsDict));
  const replyDict = await getGraphReplyDict({}, "review_code_changes", { ...REQUEST_DICT, bedrockApiKeyString: "bedrock-test-key", modelString: "claude-haiku-5-5" });
  assert.match(replyDict.replyString, /^Clean: /);
  assert.deepEqual([requestBodyDictList.length, requestBodyDictList[0].model, requestBodyDictList[0].fallbacks], [1, "claude-haiku-5-5", undefined]);
});

test("a walk that leaves the graph twice gives no answer, never one from outside the graph", async () => {
  for (const [modelAnswer, gapRegex, stopReasonString] of [
    [{ uncoveredDecisionList: [], walkList: getWalkListWith(getWalk("naming_tree", "are_names_added=no is_type_missing=yes")) }, /^no valid walk: naming_tree/],
    [{ uncoveredDecisionList: [], walkList: CLEAN_WALK_LIST.slice(1) }, /^no valid walk: context_tree was not walked/],
    ["{", /^no valid walk: the answer stopped early \(max_tokens\)/, "max_tokens"],
    ["my secret code", /^no valid walk: the answer is not JSON\.$/],
  ]) {
    const requestBodyDictList = setClaudeAnswerList([modelAnswer, modelAnswer], stopReasonString);
    const replyDict = await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT);
    assert.equal(replyDict.coverageString, "gap");
    assert.match(replyDict.gapStringList[0], gapRegex);
    assert.deepEqual([replyDict.replyString, replyDict.decisionPathString, requestBodyDictList.length], ["", "", 2]);
  }
});

test("an accepted decline is a note on a clean review; one that doesn't hold is a finding again", async () => {
  setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: getWalkListWith(getWalk("decline_tree", "is_finding_declined=yes is_decline_reason_sound=yes", "", "The framework fixes `event`.")) }]);
  assert.match((await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT)).replyString, /^Clean: .*\nThe framework fixes `event`\. \(Decline accepted\)/);
  setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: getWalkListWith(getWalk("decline_tree", "is_finding_declined=yes is_decline_reason_sound=no", "a.py:3", "Rename it: length is no reason.")) }]);
  assert.match((await getGraphReplyDict({}, "review_code_changes", REQUEST_DICT)).replyString, /^1\. a\.py:3 Rename it/);
});

const QUESTION_DICT = { messageString: "How do I name a list?", apiKeyString: "sk-ant-test-key", effortString: "medium", historyMessageList: [{ role: "user", content: "hi" }, { role: "assistant", content: "Hello." }] };
const LIST_WALK = getWalk("question_tree", "what_is_asked=naming which_naming_topic=type_or_form which_name=list");
const BEST_PRACTICE_WALK = getWalk("question_tree", "what_is_asked=other_engineering");

test("a question is answered in one call, with the rule and path below the answer; earlier turns are sent, review trees aren't", async () => {
  const requestBodyDictList = setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: [LIST_WALK], answerString: "End it with `List`." }]);
  const replyDict = await getGraphReplyDict({}, "talk_to_theboringcode", QUESTION_DICT);
  assert.equal(replyDict.replyString, "End it with `List`.\n\nDecided on the graph:\n- List: someDataTypeList, https://theboringcode.dev/the_torah/01_naming.md [question_tree: what_is_asked=naming > which_naming_topic=type_or_form > which_name=list > list_name]");
  assert.equal(replyDict.coverageString, "covered");
  assert.equal(requestBodyDictList.length, 1);
  assert.equal(requestBodyDictList[0].messages.length, 3);
  assert.doesNotMatch(requestBodyDictList[0].system[0].text, /naming_tree/);
});

test("a topic without a rule is answered from best practice, flagged, and logged by its topic", async () => {
  const requestBodyDictList = setClaudeAnswerList([{ uncoveredDecisionList: ["choosing a database index type"], walkList: [BEST_PRACTICE_WALK], answerString: "Use GiST." }]);
  const testWorkerEnvironment = { GRAPH_WALK: "on", DB: getSqliteD1Dict().DB };
  const sessionDict = {};
  const replyDict = await getDecidedReplyDict(testWorkerEnvironment, "talk_to_theboringcode", QUESTION_DICT, { userIdInteger: 7, sessionDict });
  assert.match(replyDict.replyString, /^Use GiST\.\n\n\(the Torah has no rule for this yet: answered from best practice\)/);
  assert.equal(replyDict.coverageString, "gap");
  assert.equal(requestBodyDictList.length, 1);
  assert.equal(sessionDict.decisionPathString, "question_tree: what_is_asked=other_engineering > best_practice");
  const { results: gapRowList } = await testWorkerEnvironment.DB.prepare("SELECT tool, decision, user_id FROM decision_gap").all();
  assert.deepEqual(gapRowList.map((gapRow) => ({ ...gapRow })), [{ tool: "talk_to_theboringcode", decision: "choosing a database index type", user_id: 7 }]);
});

test("a question with a diff gets the diff reviewed on the graph too", async () => {
  setClaudeAnswerList([{ uncoveredDecisionList: [], walkList: [LIST_WALK, ...getWalkListWith(getWalk("naming_tree", "are_names_added=yes is_type_missing=yes which_name=list", "a.py:3", "Rename rows to row_list."))], answerString: "End it with `List`." }]);
  const { replyString } = await getGraphReplyDict({}, "talk_to_theboringcode", { ...QUESTION_DICT, diffString: "+x" });
  assert.match(replyString, /^End it with `List`\.\n\nThe diff:\n1\. a\.py:3 Rename rows to row_list\./);
});

test("with GRAPH_WALK off the whole Torah answers and nothing is logged on the session", async () => {
  const requestBodyDictList = setClaudeAnswerList(["Like this."]);
  const sessionDict = {};
  assert.equal((await getDecidedReplyDict({}, "talk_to_theboringcode", QUESTION_DICT, { userIdInteger: null, sessionDict })).replyString, "Like this.");
  assert.match(requestBodyDictList[0].system[0].text, /# The Torah/);
  assert.deepEqual(sessionDict, {});
});

function setClaudeAnswerList(answerList, stopReasonString = "end_turn") {
  const requestBodyDictList = [];
  globalThis.fetch = async (requestInput, requestOptionsDict) => {
    const modelAnswer = answerList[requestBodyDictList.length];
    requestBodyDictList.push(JSON.parse(requestOptionsDict?.body ?? await requestInput.text()));
    return new Response(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: stopReasonString,
      content: [{ type: "text", text: typeof modelAnswer === "string" ? modelAnswer : JSON.stringify(modelAnswer) }], usage: { input_tokens: 10, output_tokens: 1 } }), { headers: { "Content-Type": "application/json" } });
  };
  return requestBodyDictList;
}
