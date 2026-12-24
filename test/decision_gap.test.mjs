// The gap log: what an MCP call leaves in D1 and the analytics with GRAPH_WALK on and off, and that a user sees and deletes only their own gaps.
import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { getValidTorahStore } from "../scripts/ontology/torah_graph.mjs";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";

const torahStore = await getValidTorahStore();
mock.module("../src/sparql/sparql_endpoint.js", { namedExports: { getTorahStore: async () => torahStore } });
mock.module("../src/agent/torah_source.js", { namedExports: { getPrincipleDictList: async () => [], getSparqlResultJsonString: async () => "{}", getTorahMarkdownString: async () => "# The Torah" } });
mock.module("../src/agent/torah_agent.js", { namedExports: { CONTEXT_WINDOW_TOKEN_INTEGER: 1000000, getAgentReplyDict: async () => ({ replyString: "Answered.", usage: {} }) } });
const { getMcpResponse } = await import("../src/agent/mcp_server.js");
const { getAccountApiResponse } = await import("../src/account/account_routes.js");
const { getSchemaReadyPromise } = await import("../src/session_log/session_log.js");
const { addDecisionGapRowList, unlinkExpiredDecisionGaps } = await import("../src/decisions/decision_gap.js");
const { addReceivedPromptRow } = await import("../src/session_log/received_prompt.js");

const SITE_ORIGIN_STRING = "https://theboringcode.dev";
const { testDatabase, DB } = getSqliteD1Dict();
const dataPointList = [];
const getEnv = (graphWalkString) => ({ DB, GRAPH_WALK: graphWalkString, OWNER_USER_ID: "1", ANTHROPIC_API_KEY: "sk-ant-test-key", KEY_ENCRYPTION_SECRET: "x".repeat(44), AGENT_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } });
const getApiResponse = (pathString, methodString, bodyDict, cookieString = "") => getAccountApiResponse(new Request(`${SITE_ORIGIN_STRING}${pathString}`, {
  method: methodString, headers: { "Content-Type": "application/json", Origin: SITE_ORIGIN_STRING, Cookie: cookieString }, body: bodyDict ? JSON.stringify(bodyDict) : undefined }), getEnv("on"), {});

afterEach(() => mock.restoreAll());

test("with the switch on, a question whose walk fails twice gets no answer and is logged as a gap, and a data tool needs no decision", async () => {
  const sessionDict = {};
  mock.method(globalThis, "fetch", async () => Response.json({ content: [{ type: "text", text: "not JSON" }], stop_reason: "end_turn", usage: {} }));
  const mcpClient = await getConnectedClient("on", sessionDict);
  const result = await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "my secret question" } });
  assert.match(result.content[0].text, /^theboringcode\.dev's agent can't talk right now/);
  assert.equal(dataPointList.at(-1).blobs[5], "gap");
  assert.equal(sessionDict.promptString, "my secret question");
  const { tool, decision, user_id: userIdInteger } = testDatabase.prepare("SELECT * FROM decision_gap").get();
  assert.deepEqual([tool, decision, userIdInteger], ["talk_to_theboringcode", "no valid walk: the answer is not JSON.", null]);
  await mcpClient.callTool({ name: "list_principles", arguments: {} });
  assert.equal(dataPointList.at(-1).blobs[5], "no_decision");
  await mcpClient.close();
});

test("a review the rate limit stops is decided by the rules, with the findings' paths and the diff's size logged, never the code", async () => {
  const sessionDict = {};
  const mcpClient = await getConnectedClient("on", sessionDict, { AGENT_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  await mcpClient.callTool({ name: "review_code_changes", arguments: { diff: "--- /dev/null\n+++ b/a.py\n@@ -0,0 +1 @@\n+paid = False\n" } });
  assert.deepEqual([sessionDict.coverageString, sessionDict.decisionPathString, sessionDict.promptString],
    ["rules", "naming_tree: are_names_added=yes > is_type_missing=yes > which_name=boolean > boolean_name", "Review my changes.\n[diff: 1 file, +1 −0]"]);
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

test("a user sees only their own calls and gaps, even with a reused id; only the owner sees everyone's; deleting the account deletes the gaps", async () => {
  const getDecisionsResponse = (queryString, cookieString) => getApiResponse(`/api/decisions${queryString}`, "GET", null, cookieString);
  assert.equal((await getDecisionsResponse("")).status, 401);
  const getSignedUpCookieString = async (usernameString) => (await getApiResponse("/api/signup", "POST", { username: usernameString, password: "correct horse battery staple" })).headers.get("set-cookie").split(";")[0];
  const ownerCookieString = await getSignedUpCookieString("gap_owner");
  const cookieString = await getSignedUpCookieString("gap_user");
  const getUserIdInteger = (usernameString) => testDatabase.prepare("SELECT id FROM users WHERE username = ?").get(usernameString).id;
  const userIdInteger = getUserIdInteger("gap_user");
  assert.equal(String(getUserIdInteger("gap_owner")), getEnv("on").OWNER_USER_ID);
  await addDecisionGapRowList(getEnv("on"), { toolString: "review_code_changes", gapStringList: ["rare", "often", "often"], userIdInteger });
  await addDecisionGapRowList(getEnv("on"), { toolString: "review_code_changes", gapStringList: ["someone else's"], userIdInteger: 999 });
  await getSchemaReadyPromise(getEnv("on"));
  const insertCall = (createdAtString, callUserIdInteger, isNotrackInteger, decisionPathString) => testDatabase.prepare("INSERT INTO session_log (created_at, session_type, mcp_tool, user_id, is_notrack, graph_coverage, decision_path) VALUES (?, 'mcp', 'review_code_changes', ?, ?, 'covered', ?)")
    .run(createdAtString, callUserIdInteger, isNotrackInteger, decisionPathString);
  insertCall(new Date(Date.now() - 86400000).toISOString(), userIdInteger, 0, "before the sign-up");
  insertCall(new Date().toISOString(), userIdInteger, 1, "mine");
  insertCall(new Date().toISOString(), 999, 0, "someone else's");
  await addReceivedPromptRow(getEnv("on"), { sessionLogIdInteger: testDatabase.prepare("SELECT id FROM session_log WHERE decision_path = 'mine'").get().id, createdAtString: new Date().toISOString(), userIdInteger, promptString: "my prompt" });
  const getPathList = ({ callRowList }) => callRowList.map(({ decisionPathString }) => decisionPathString);
  const mineDict = await (await getDecisionsResponse("", cookieString)).json();
  assert.deepEqual(mineDict.gapRowList.map(({ decisionString, callInteger }) => [decisionString, callInteger]), [["often", 2], ["rare", 1]]);
  assert.deepEqual([getPathList(mineDict), mineDict.isOwner], [["mine"], false]);
  assert.equal(mineDict.callRowList[0].promptString, "my prompt");
  assert.ok(mineDict.treeDictList.length && mineDict.nodeDictList.some(({ idString }) => idString === "list_name"));
  assert.equal((await getDecisionsResponse("?scope=everyone", cookieString)).status, 403);
  assert.equal((await getDecisionsResponse("?days=9999", cookieString)).status, 400);
  assert.deepEqual(getPathList(await (await getDecisionsResponse("?scope=everyone", ownerCookieString)).json()), ["someone else's", "before the sign-up"]);
  assert.deepEqual(getPathList(await (await getDecisionsResponse("?scope=everyone&tests=1", ownerCookieString)).json()), ["someone else's", "mine", "before the sign-up"]);
  assert.equal((await getApiResponse("/api/account", "DELETE", null, cookieString)).status, 200);
  assert.equal(testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM decision_gap WHERE user_id = ?").get(userIdInteger).rowCount, 0);
  assert.equal(testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM decision_gap WHERE user_id = 999").get().rowCount, 1);
  assert.equal(testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM received_prompt").get().rowCount, 0);
});

test("deleting the memory deletes the gaps, and a gap older than 30 days loses its user but stays for planning", async () => {
  const signupResponse = await getApiResponse("/api/signup", "POST", { username: "gap_user_2", password: "correct horse battery staple" });
  const cookieString = signupResponse.headers.get("set-cookie").split(";")[0];
  const userIdInteger = testDatabase.prepare("SELECT id FROM users WHERE username = 'gap_user_2'").get().id;
  const getUserGapList = () => testDatabase.prepare("SELECT decision FROM decision_gap WHERE user_id = ? ORDER BY id").all(userIdInteger).map(({ decision }) => decision);
  await addDecisionGapRowList(getEnv("on"), { toolString: "review_code_changes", gapStringList: ["old", "new"], userIdInteger });
  testDatabase.prepare("UPDATE decision_gap SET created_at = '2020-01-01T00:00:00.000Z' WHERE decision = 'old'").run();
  await unlinkExpiredDecisionGaps(getEnv("on"));
  assert.deepEqual(getUserGapList(), ["new"]);
  assert.equal(testDatabase.prepare("SELECT user_id FROM decision_gap WHERE decision = 'old'").get().user_id, null);
  assert.equal((await getApiResponse("/api/memory", "DELETE", null, cookieString)).status, 204);
  assert.deepEqual(getUserGapList(), []);
});

async function getConnectedClient(graphWalkString, sessionDict, extraEnvDict = {}) {
  const mcpClient = new Client({ name: "test", version: "1.0.0" });
  await mcpClient.connect(new StreamableHTTPClientTransport(new URL(`${SITE_ORIGIN_STRING}/mcp`), { fetch: (url, init) => getMcpResponse(new Request(url, init), { ...getEnv(graphWalkString), ...extraEnvDict }, null, sessionDict) }));
  return mcpClient;
}

function getGapCountInteger() {
  return testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM decision_gap").get().rowCount;
}
