// The prompts kept for /decisions: the message without its code, deleted with the memory or after 30 days.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";
import { addReceivedPromptRow, deleteExpiredReceivedPrompts, deleteReceivedPromptsByUserId, getReceivedPromptString } from "../src/session_log/received_prompt.js";

const { testDatabase, DB: testDatabaseBinding } = getSqliteD1Dict();
const testWorkerEnvironment = { DB: testDatabaseBinding };
const getPromptList = () => testDatabase.prepare("SELECT prompt FROM received_prompt ORDER BY session_log_id").all().map(({ prompt: promptString }) => promptString);
const addPrompt = (sessionLogIdInteger, promptString, userIdInteger, createdAtString = new Date().toISOString()) => addReceivedPromptRow(testWorkerEnvironment, { sessionLogIdInteger, createdAtString, userIdInteger, promptString });

test("of a diff only its size is kept, and a long message is cut", () => {
  const diffString = "--- a/a.py\n+++ b/a.py\n@@ -1 +1,2 @@\n-old_secret = 1\n+new_secret = 1\n+other = 2\n";
  assert.equal(getReceivedPromptString(" Round 2. ", diffString), "Round 2.\n[diff: 1 file, +2 −1]");
  assert.equal(getReceivedPromptString("", diffString), "[diff: 1 file, +2 −1]");
  assert.equal(getReceivedPromptString("x".repeat(3000)).length, 2000);
});

test("a user's prompts can be deleted, and every prompt goes after 30 days", async () => {
  await addPrompt(1, "mine", 7);
  await addPrompt(2, "someone else's", null);
  await addPrompt(3, "old", null, "2020-01-01T00:00:00.000Z");
  await deleteReceivedPromptsByUserId(testWorkerEnvironment, 7);
  assert.deepEqual(getPromptList(), ["someone else's", "old"]);
  await deleteExpiredReceivedPrompts(testWorkerEnvironment);
  assert.deepEqual(getPromptList(), ["someone else's"]);
});

test("an answer is kept with its prompt, cut at 8,000 characters; a call without one has none", async () => {
  await addReceivedPromptRow(testWorkerEnvironment, { sessionLogIdInteger: 10, createdAtString: new Date().toISOString(), userIdInteger: null, promptString: "long", answerString: "a".repeat(9000) });
  await addReceivedPromptRow(testWorkerEnvironment, { sessionLogIdInteger: 11, createdAtString: new Date().toISOString(), userIdInteger: null, promptString: "clean", answerString: "" });
  await addPrompt(12, "unanswered", null);
  assert.deepEqual(testDatabase.prepare("SELECT length(answer) AS lengthInteger FROM received_prompt WHERE session_log_id >= 10 ORDER BY session_log_id").all().map(({ lengthInteger }) => lengthInteger), [8000, 0, null]);
});

test("a table from before answers were kept gets the column", async () => {
  const oldDict = getSqliteD1Dict();
  oldDict.testDatabase.exec("CREATE TABLE received_prompt (session_log_id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, user_id INTEGER, prompt TEXT NOT NULL); INSERT INTO received_prompt VALUES (1, 'then', NULL, 'old prompt')");
  const { getReceivedPromptSchemaReadyPromise } = await import("../src/session_log/received_prompt.js?old_table");
  await getReceivedPromptSchemaReadyPromise({ DB: oldDict.DB });
  assert.deepEqual({ ...oldDict.testDatabase.prepare("SELECT prompt, answer FROM received_prompt").get() }, { prompt: "old prompt", answer: null });
});
