// The visitor_session view, run in a local SQLite: a gap of over 30 minutes starts a new session; review rounds and the last round's outcome. And no search reads the whole log.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";

test("a visitor with a 40-minute gap has two sessions; reviews count rounds and the last one is clean; notrack and keyless rows are left out", async () => {
  const testDatabase = await getSchemaDatabase("sessions");
  const insertStatement = testDatabase.prepare("INSERT INTO session_log (created_at, session_type, visitor_key, mcp_tool, review_finding_count, is_clean_review, is_notrack) VALUES (?, 'mcp', ?, ?, ?, ?, ?)");
  [["2026-01-01T10:00:00.000Z", "anon:a", "get_the_torah", null, null, 0], ["2026-01-01T10:10:00.000Z", "anon:a", "review_code_changes", 3, 0, 0],
    ["2026-01-01T10:25:00.000Z", "anon:a", "review_code_changes", 0, 1, 0], ["2026-01-01T11:05:00.000Z", "anon:a", "get_the_torah", null, null, 0],
    ["2026-01-01T10:00:00.000Z", "anon:b", "review_code_changes", 1, 0, 0], ["2026-01-01T10:01:00.000Z", "anon:b", null, null, null, 1],
    ["2026-01-01T10:02:00.000Z", null, "get_the_torah", null, null, 0]].forEach((valueList) => insertStatement.run(...valueList));
  const rowList = testDatabase.prepare("SELECT * FROM visitor_session ORDER BY visitor_key, session_number").all().map((databaseRow) => ({ ...databaseRow }));
  assert.deepEqual(rowList, [
    { visitor_key: "anon:a", session_number: 1, started_at: "2026-01-01T10:00:00.000Z", ended_at: "2026-01-01T10:25:00.000Z", request_count: 3, mcp_tool_list: "get_the_torah,review_code_changes", review_round_count: 2, is_last_review_clean: 1 },
    { visitor_key: "anon:a", session_number: 2, started_at: "2026-01-01T11:05:00.000Z", ended_at: "2026-01-01T11:05:00.000Z", request_count: 1, mcp_tool_list: "get_the_torah", review_round_count: 0, is_last_review_clean: null },
    { visitor_key: "anon:b", session_number: 1, started_at: "2026-01-01T10:00:00.000Z", ended_at: "2026-01-01T10:00:00.000Z", request_count: 1, mcp_tool_list: "review_code_changes", review_round_count: 1, is_last_review_clean: 0 },
  ]);
});

test("a database with the older view gets the new one, and starting again leaves it alone", async () => {
  const { testDatabase, DB: testDatabaseBinding } = getSqliteD1Dict();
  testDatabase.exec("CREATE VIEW visitor_session AS SELECT 1 AS old_column");
  await (await getSessionLogModule("older_view")).getSchemaReadyPromise({ DB: testDatabaseBinding });
  assert.deepEqual(testDatabase.prepare("SELECT * FROM visitor_session").all(), []);
  let isBatchWithDrop = false;
  await (await getSessionLogModule("second_start")).getSchemaReadyPromise({ DB: { ...testDatabaseBinding, prepare: (sqlString) => { isBatchWithDrop ||= sqlString.startsWith("DROP"); return testDatabaseBinding.prepare(sqlString); } } });
  assert.equal(isBatchWithDrop, false);
});

test("searching by visitor, tool, path or the graph's start uses an index, because D1 counts every row read", async () => {
  const testDatabase = await getSchemaDatabase("indexes");
  ["visitor_key = 'user:1' AND created_at >= '2026'", "(mcp_tool IN ('review_code_changes', 'talk_to_theboringcode') OR (path IN ('/review', '/api/chat') AND http_method = 'POST')) AND created_at >= '2026'", "graph_coverage IS NOT NULL"].forEach((conditionString) => {
    const planString = testDatabase.prepare(`EXPLAIN QUERY PLAN SELECT MIN(created_at) FROM session_log WHERE ${conditionString}`).all().map(({ detail: planDetailString }) => planDetailString).join("; ");
    assert.match(planString, /USING (COVERING )?INDEX session_log_/, conditionString);
  });
});

async function getSchemaDatabase(nameString) {
  const { testDatabase, DB: testDatabaseBinding } = getSqliteD1Dict();
  await (await getSessionLogModule(nameString)).getSchemaReadyPromise({ DB: testDatabaseBinding });
  return testDatabase;
}

// A fresh copy of the module, which sets the schema up once per copy.
function getSessionLogModule(nameString) {
  return import(`../src/session_log/session_log.js?${nameString}`);
}
