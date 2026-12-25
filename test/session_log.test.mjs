// Session log: one row per session with its metadata, never its contents, and the same request as one Grafana data point; static files are not logged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { getLoggedResponse, getUsageRowListByUserId } from "../src/session_log/session_log.js";

const SITE_URL_STRING = "https://theboringcode.dev";
const TEST_SECRET_DIFF_STRING = "+const testSecretContentString = 'never logged';";

test("an MCP tool call logs method, tool, client, caller, usage, IP and whether it is ours, but not the diff or the answer", async () => {
  const { env: testWorkerEnvironment, ctx: testExecutionContext, insertList, dataPointList, waitPromiseList } = getTestHarnessDict();
  const request = new Request(`${SITE_URL_STRING}/mcp?notrack`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7", "User-Agent": "claude-code/9.9" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "review_code_changes", arguments: { diff: TEST_SECRET_DIFF_STRING },
      _meta: { "io.modelcontextprotocol/clientInfo": { name: "claude-code", version: "9.9" }, "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }),
  });
  const loggedTestResponse = await getTestResponse(request, testWorkerEnvironment, testExecutionContext, async () => {
    Object.assign(testExecutionContext.sessionDict, { callerString: "anonymous", outcomeString: "agent", usage: { input_tokens: 10, output_tokens: 20 },
      reviewFindingCountInteger: 3, isCleanReview: false, isPullRequestReview: true });
    return new Response("the answer, never logged", { headers: { "Content-Type": "text/event-stream" } });
  });
  assert.equal(await loggedTestResponse.text(), "the answer, never logged");
  await Promise.all(waitPromiseList);
  const rowDict = insertList.at(-1);
  assert.equal(rowDict.session_type, "mcp");
  assert.deepEqual([rowDict.mcp_method, rowDict.mcp_tool, rowDict.mcp_client_name, rowDict.mcp_client_version, rowDict.mcp_protocol_version], ["tools/call", "review_code_changes", "claude-code", "9.9", "2026-07-28"]);
  assert.deepEqual([rowDict.caller, rowDict.outcome, rowDict.input_tokens, rowDict.output_tokens], ["anonymous", "agent", 10, 20]);
  assert.deepEqual([rowDict.ip, rowDict.user_agent, rowDict.status], ["203.0.113.7", "claude-code/9.9", 200]);
  assert.equal(rowDict.is_notrack, 1);
  assert.match(rowDict.visitor_key, /^anon:test$/);
  assert.deepEqual([rowDict.review_finding_count, rowDict.is_clean_review, rowDict.is_pull_request_review], [3, 0, 1]);
  assert.ok(!JSON.stringify(insertList).includes("never logged"));
  assert.deepEqual(dataPointList.at(-1).blobs, ["mcp", "/mcp", "", "", "notrack", "person", "tools/call", "review_code_changes", "claude-code", rowDict.visitor_key, "findings"]);
  assert.deepEqual(dataPointList.at(-1).doubles, [200, rowDict.review_finding_count]);
});

test("a signed-in account call logs the user; an HTML page is a page view; a Markdown fetch is an agent fetch; a stylesheet logs nothing", async () => {
  const { env: testWorkerEnvironment, ctx: testExecutionContext, insertList, dataPointList, waitPromiseList } = getTestHarnessDict();
  const responseList = [];
  responseList.push(await getTestResponse(new Request(`${SITE_URL_STRING}/api/me`, { headers: { Cookie: "tbc_session=abc" } }), testWorkerEnvironment, testExecutionContext, async () => new Response("{}")));
  responseList.push(await getTestResponse(new Request(`${SITE_URL_STRING}/`), testWorkerEnvironment, testExecutionContext, async () => new Response("<html>", { headers: { "Content-Type": "text/html" } })));
  responseList.push(await getTestResponse(new Request(`${SITE_URL_STRING}/the_torah.md`), testWorkerEnvironment, testExecutionContext, async () => new Response("# Torah", { headers: { "Content-Type": "text/markdown" } })));
  responseList.push(await getTestResponse(new Request(`${SITE_URL_STRING}/styles.css`), testWorkerEnvironment, testExecutionContext, async () => new Response("main {}", { headers: { "Content-Type": "text/css" } })));
  await Promise.all(responseList.map((receivedResponse) => receivedResponse.text()));
  await Promise.all(waitPromiseList);
  assert.deepEqual(insertList.map((rowDict) => [rowDict.session_type, rowDict.user_id]).sort(), [["account_api", 42], ["agent_fetch", null], ["page_view", null]]);
  assert.deepEqual(dataPointList.map((dataPoint) => dataPoint.blobs[0]).sort(), ["account_api", "agent_fetch", "page_view"]);
});

test("an account's usage counts its chats and MCP tool calls that went through, with tokens, and nobody else's", async () => {
  const testDatabase = new DatabaseSync(":memory:");
  const testWorkerEnvironment = { DB: { prepare: (sqlString) => {
    const sqlStatement = testDatabase.prepare(sqlString);
    const boundDict = { valueList: [], bind: (...valueList) => Object.assign(boundDict, { valueList }) };
    return Object.assign(boundDict, { run: async () => sqlStatement.run(...boundDict.valueList), all: async () => ({ results: sqlStatement.all(...boundDict.valueList).map((databaseRow) => ({ ...databaseRow })) }) });
  } } };
  testDatabase.exec("CREATE TABLE session_log (created_at TEXT, session_type TEXT, path TEXT, status INTEGER, mcp_tool TEXT, user_id INTEGER, input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER)");
  const nowString = new Date().toISOString();
  const insertStatement = testDatabase.prepare("INSERT INTO session_log (created_at, session_type, path, status, mcp_tool, user_id, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  [[nowString, "account_api", "/api/chat", 200, null, 7, 100, 50, 1000, 200], [nowString, "account_api", "/api/chat", 200, null, 7, 10, 5, 0, 0], [nowString, "mcp_account", "/mcp/account", 200, "review_code_changes", 7, 1, 2, 300, 0],
    [nowString, "account_api", "/api/chat", 400, null, 7, null, null, null, null], [nowString, "account_api", "/api/me", 200, null, 7, null, null, null, null], [nowString, "account_api", "/api/chat", 200, null, 8, 9, 9, 9, 9],
    ["2020-01-01T00:00:00.000Z", "account_api", "/api/chat", 200, null, 7, 9, 9, 9, 9]].forEach((valueList) => insertStatement.run(...valueList));
  assert.deepEqual(await getUsageRowListByUserId(testWorkerEnvironment, 7, 30), [
    { surfaceString: "chat", callInteger: 2, inputTokenInteger: 110, outputTokenInteger: 55, cacheReadTokenInteger: 1000, cacheWriteTokenInteger: 200, largestCallPromptTokenInteger: 1300 },
    { surfaceString: "review_code_changes", callInteger: 1, inputTokenInteger: 1, outputTokenInteger: 2, cacheReadTokenInteger: 300, cacheWriteTokenInteger: 0, largestCallPromptTokenInteger: 301 },
  ]);
});

function getTestResponse(request, testWorkerEnvironment, testExecutionContext, getResponse) {
  const isSignedIn = request.headers.has("cookie");
  return getLoggedResponse(request, testWorkerEnvironment, testExecutionContext, { getResponse, getVisitorDict: async () => ({ userIdInteger: isSignedIn ? 42 : null, visitorKeyString: isSignedIn ? "user:42" : "anon:test" }) });
}

function getTestHarnessDict() {
  const insertList = [];
  const dataPointList = [];
  const waitPromiseList = [];
  const testWorkerEnvironment = { STATS_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) }, DB: { prepare: (sqlString) => ({
    bind: (...valueList) => ({
      run: async () => {
        const columnStringList = sqlString.match(/session_log \(([^)]+)\) VALUES/)?.[1].split(", ") || [];
        insertList.push(Object.fromEntries(columnStringList.map((columnString, indexInteger) => [columnString, valueList[indexInteger]])));
      },
    }),
    run: async () => {},
    first: async () => null,
  }), batch: async () => [] } };
  const testExecutionContext = { waitUntil: (pendingPromise) => waitPromiseList.push(pendingPromise) };
  return { env: testWorkerEnvironment, ctx: testExecutionContext, insertList, dataPointList, waitPromiseList };
}
