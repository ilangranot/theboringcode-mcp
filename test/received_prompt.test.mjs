// The prompts kept for /decisions: the message without its code, deleted with the memory or after 30 days.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";
import { addReceivedPromptRow, deleteExpiredReceivedPrompts, deleteReceivedPromptsByUserId, getReceivedPromptString } from "../src/session_log/received_prompt.js";

const { testDatabase, DB } = getSqliteD1Dict();
const env = { DB };
const getPromptList = () => testDatabase.prepare("SELECT prompt FROM received_prompt ORDER BY session_log_id").all().map(({ prompt }) => prompt);
const addPrompt = (sessionLogIdInteger, promptString, userIdInteger, createdAtString = new Date().toISOString()) => addReceivedPromptRow(env, { sessionLogIdInteger, createdAtString, userIdInteger, promptString });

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
  await deleteReceivedPromptsByUserId(env, 7);
  assert.deepEqual(getPromptList(), ["someone else's", "old"]);
  await deleteExpiredReceivedPrompts(env);
  assert.deepEqual(getPromptList(), ["someone else's"]);
});
