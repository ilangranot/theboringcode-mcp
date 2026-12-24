// The visitor_session view, run in a local SQLite: a gap of over 30 minutes starts a new session; review rounds and the last round's outcome.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { getLoggedResponse } from "../src/session_log/session_log.js";

test("a visitor with a 40-minute gap has two sessions; reviews count rounds and the last one is clean; notrack and keyless rows are left out", async () => {
  const testDatabase = new DatabaseSync(":memory:");
  const env = { DB: { prepare: (sqlString) => ({ run: async () => testDatabase.exec(sqlString) }) } };
  const waitPromiseList = [];
  await getLoggedResponse(new Request("https://theboringcode.dev/mcp", { method: "POST", body: "{}" }), env, { waitUntil: (promise) => waitPromiseList.push(promise) }, {
    getResponse: async () => new Response("", { headers: { "Content-Type": "text/html" } }), getVisitorDict: async () => ({ userIdInteger: null, visitorKeyString: null }) })
    .then((response) => response.text());
  await Promise.all(waitPromiseList);
  const insertStatement = testDatabase.prepare("INSERT INTO session_log (created_at, session_type, visitor_key, mcp_tool, review_finding_count, is_clean_review, is_notrack) VALUES (?, 'mcp', ?, ?, ?, ?, ?)");
  [["2026-01-01T10:00:00.000Z", "anon:a", "get_the_torah", null, null, 0], ["2026-01-01T10:10:00.000Z", "anon:a", "review_code_changes", 3, 0, 0],
    ["2026-01-01T10:25:00.000Z", "anon:a", "review_code_changes", 0, 1, 0], ["2026-01-01T11:05:00.000Z", "anon:a", "get_the_torah", null, null, 0],
    ["2026-01-01T10:00:00.000Z", "anon:b", "review_code_changes", 1, 0, 0], ["2026-01-01T10:01:00.000Z", "anon:b", null, null, null, 1],
    ["2026-01-01T10:02:00.000Z", null, "get_the_torah", null, null, 0]].forEach((valueList) => insertStatement.run(...valueList));
  const rowList = testDatabase.prepare("SELECT * FROM visitor_session ORDER BY visitor_key, session_number").all().map((row) => ({ ...row }));
  assert.deepEqual(rowList, [
    { visitor_key: "anon:a", session_number: 1, started_at: "2026-01-01T10:00:00.000Z", ended_at: "2026-01-01T10:25:00.000Z", request_count: 3, mcp_tool_list: "get_the_torah,review_code_changes", review_round_count: 2, is_last_review_clean: 1 },
    { visitor_key: "anon:a", session_number: 2, started_at: "2026-01-01T11:05:00.000Z", ended_at: "2026-01-01T11:05:00.000Z", request_count: 1, mcp_tool_list: "get_the_torah", review_round_count: 0, is_last_review_clean: null },
    { visitor_key: "anon:b", session_number: 1, started_at: "2026-01-01T10:00:00.000Z", ended_at: "2026-01-01T10:00:00.000Z", request_count: 1, mcp_tool_list: "review_code_changes", review_round_count: 1, is_last_review_clean: 0 },
  ]);
});
