// The gap log: what an MCP call leaves in D1 and the analytics with GRAPH_WALK on and off, and whose gaps are deleted.
import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { getValidTorahStore } from "../scripts/ontology/torah_graph.mjs";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";

const torahStore = await getValidTorahStore();
mock.module("../src/sparql/sparql_endpoint.js", { namedExports: { getTorahStore: async () => torahStore } });
mock.module("../src/agent/torah_source.js", { namedExports: { getMatchingRuleString: async () => "The closest rules.", getPrincipleDictList: async () => [], getSparqlResultJsonString: async () => "{}", getTorahMarkdownString: async () => "# The Torah" } });
mock.module("../src/agent/torah_agent.js", { namedExports: { CONTEXT_WINDOW_TOKEN_INTEGER: 1000000, getAgentReplyDict: async () => ({ replyString: "Answered.", usage: {} }) } });
const { getMcpResponse } = await import("../src/agent/mcp_server.js");
const { addDecisionGapRowList, deleteDecisionGapsByUserId, unlinkExpiredDecisionGaps } = await import("../src/decisions/decision_gap.js");

const SITE_ORIGIN_STRING = "https://theboringcode.dev";
const { testDatabase, DB: testDatabaseBinding } = getSqliteD1Dict();
const dataPointList = [];
const getEnv = (graphWalkString) => ({ DB: testDatabaseBinding, GRAPH_WALK: graphWalkString, ANTHROPIC_API_KEY: "sk-ant-test-key", AGENT_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } });

afterEach(() => mock.restoreAll());

test("with the switch on, a question whose walk fails twice gets no answer and is logged as a gap, and a data tool needs no decision", async () => {
  const sessionDict = {};
  mock.method(globalThis, "fetch", async () => Response.json({ content: [{ type: "text", text: "not JSON" }], stop_reason: "end_turn", usage: {} }));
  const mcpClient = await getConnectedClient("on", sessionDict);
  const toolResultDict = await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "my secret question" } });
  assert.match(toolResultDict.content[0].text, /^The closest rules\./);
  assert.equal(dataPointList.at(-1).blobs[5], "gap");
  assert.deepEqual([sessionDict.promptString, sessionDict.answerString], ["my secret question", toolResultDict.content[0].text]);
  const { tool: toolString, decision: decisionString, user_id: userIdInteger } = testDatabase.prepare("SELECT * FROM decision_gap").get();
  assert.deepEqual([toolString, decisionString, userIdInteger], ["talk_to_theboringcode", "no valid walk: the answer is not JSON.", null]);
  await mcpClient.callTool({ name: "list_principles", arguments: {} });
  assert.equal(dataPointList.at(-1).blobs[5], "no_decision");
  await mcpClient.close();
});

test("a review the rate limit stops is decided by the rules, with the findings' paths and the diff's size logged, never the code", async () => {
  const sessionDict = {};
  const mcpClient = await getConnectedClient("on", sessionDict, { AGENT_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  const toolResultDict = await mcpClient.callTool({ name: "review_code_changes", arguments: { diff: "--- /dev/null\n+++ b/a.py\n@@ -0,0 +1 @@\n+paid = False\n" } });
  assert.deepEqual([sessionDict.coverageString, sessionDict.decisionPathString, sessionDict.promptString],
    ["rules", "naming_tree: are_names_added=yes > is_type_missing=yes > which_name=boolean > boolean_name", "Review my changes.\n[diff: 1 file, +1 −0]"]);
  assert.equal(sessionDict.answerString, toolResultDict.content[0].text);
  await mcpClient.close();
});

test("with the switch off nothing is flagged or logged", async () => {
  const rowCountBeforeInteger = getGapCountInteger();
  const mcpClient = await getConnectedClient("off", {});
  assert.equal((await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "Hi" } })).content[0].text, "Answered.");
  assert.equal(dataPointList.at(-1).blobs[5], "");
  assert.equal(getGapCountInteger(), rowCountBeforeInteger);
  await mcpClient.close();
});

test("walk_the_graph walks the real graph a step at a time", async () => {
  const mcpClient = await getConnectedClient("off", {});
  const getWalkResult = async (argumentDict) => (await mcpClient.callTool({ name: "walk_the_graph", arguments: argumentDict }));
  const [firstTreeDict] = JSON.parse((await getWalkResult({})).content[0].text);
  assert.equal(firstTreeDict.idString, "context_tree");
  assert.match(JSON.parse((await getWalkResult({ decision: "which_name" })).content[0].text).questionString, /belong to\?$/);
  assert.match(JSON.parse((await getWalkResult({ decision: "which_name", answer: "list" })).content[0].text).textString, /someDataTypeList/);
  const errorResult = await getWalkResult({ decision: "which_name", answer: "nope" });
  assert.equal(errorResult.isError, true);
  assert.match(errorResult.content[0].text, /Answers: list, string/);
  await mcpClient.close();
});

test("deleting a user's gaps leaves everyone else's, and a gap older than 30 days loses its user but stays for planning", async () => {
  const getUserIdList = () => testDatabase.prepare("SELECT user_id FROM decision_gap WHERE decision IN ('old', 'mine', 'theirs') ORDER BY id").all().map(({ user_id: userIdInteger }) => userIdInteger);
  const addGap = (gapString, userIdInteger) => addDecisionGapRowList(getEnv("on"), { toolString: "review_code_changes", gapStringList: [gapString], userIdInteger });
  await addGap("old", 7);
  await addGap("mine", 7);
  await addGap("theirs", 8);
  testDatabase.prepare("UPDATE decision_gap SET created_at = '2020-01-01T00:00:00.000Z' WHERE decision = 'old'").run();
  await unlinkExpiredDecisionGaps(getEnv("on"));
  assert.deepEqual(getUserIdList(), [null, 7, 8]);
  await deleteDecisionGapsByUserId(getEnv("on"), 7);
  assert.deepEqual(getUserIdList(), [null, 8]);
});

async function getConnectedClient(graphWalkString, sessionDict, extraEnvDict = {}) {
  const mcpClient = new Client({ name: "test", version: "1.0.0" });
  await mcpClient.connect(new StreamableHTTPClientTransport(new URL(`${SITE_ORIGIN_STRING}/mcp`), { fetch: (requestUrl, requestOptionsDict) => getMcpResponse(new Request(requestUrl, requestOptionsDict), { ...getEnv(graphWalkString), ...extraEnvDict }, null, sessionDict) }));
  return mcpClient;
}

function getGapCountInteger() {
  return testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM decision_gap").get().rowCount;
}
