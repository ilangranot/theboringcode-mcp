// TBC's memory per user and project, in a real SQLite: round trip, caps, isolation, projects, expiry and deletion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addMemoryRow, deleteExpiredMemory, deleteMemoryByUserId, getMemoryString, getProjectCountByUserId, getSignedInMemoryString } from "../src/agent/tbc_memory.js";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";

const { testDatabase, DB: testDatabaseBinding } = getSqliteD1Dict();
const testWorkerEnvironment = { DB: testDatabaseBinding };
const HOUR_MILLISECOND_INTEGER = 3600000;
let userNumberInteger = 0;

const getNewUserIdInteger = () => ++userNumberInteger;
const getRoundDict = (messageString, answerString = "answer") => ({ toolString: "review_code_changes", messageString, diffString: "diff body", answerString, pullRequestUrlString: "https://github.com/o/r/pull/1" });
const getRowCountInteger = (userIdInteger) => testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM tbc_memory WHERE user_id = ?").get(userIdInteger).rowCount;

test("a round comes back as a round block, newest first", async () => {
  const userIdInteger = getNewUserIdInteger();
  await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict("first message"));
  await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict("second message"));
  const memoryString = await getMemoryString(testWorkerEnvironment, userIdInteger);
  assert.match(memoryString, /^<round at="[^"]+" tool="review_code_changes">\n<message>\nsecond message\n<\/message>\n<diff>\ndiff body\n<\/diff>\n<pull_request>\nhttps:\/\/github.com\/o\/r\/pull\/1\n<\/pull_request>\n<answer>\nanswer\n<\/answer>\n<\/round>\n<round /);
  assert.ok(memoryString.indexOf("second message") < memoryString.indexOf("first message"));
});

test("message, diff and answer are cut to 4,000, 8,000 and 8,000 characters", async () => {
  const userIdInteger = getNewUserIdInteger();
  await addMemoryRow(testWorkerEnvironment, userIdInteger, { toolString: "talk_to_theboringcode", messageString: "m".repeat(5000), diffString: "d".repeat(9000), answerString: "a".repeat(9000) });
  const rowDict = testDatabase.prepare("SELECT * FROM tbc_memory WHERE user_id = ?").get(userIdInteger);
  assert.deepEqual([rowDict.message.length, rowDict.diff_excerpt.length, rowDict.answer.length, rowDict.pull_request_url], [4000, 8000, 8000, null]);
});

test("at most 8 rounds come back, the newest ones", async () => {
  const userIdInteger = getNewUserIdInteger();
  for (let roundInteger = 1; roundInteger <= 10; roundInteger++) await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict(`round ${roundInteger}x`));
  const memoryString = await getMemoryString(testWorkerEnvironment, userIdInteger);
  assert.equal(memoryString.match(/<round /g).length, 8);
  assert.ok(memoryString.includes("round 10x") && memoryString.includes("round 3x") && !memoryString.includes("round 2x"));
});

test("at most 40,000 characters come back, dropping the oldest", async () => {
  const userIdInteger = getNewUserIdInteger();
  for (let roundInteger = 1; roundInteger <= 6; roundInteger++) await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict(`round ${roundInteger}x`, "a".repeat(8000)));
  const memoryString = await getMemoryString(testWorkerEnvironment, userIdInteger);
  assert.ok(memoryString.length <= 40000);
  assert.equal(memoryString.match(/<round /g).length, 4);
  assert.ok(memoryString.includes("round 6x") && !memoryString.includes("round 1x"));
});

test("a user sees only their own rounds; no rows or no user id give an empty string", async () => {
  const firstIdInteger = getNewUserIdInteger();
  await addMemoryRow(testWorkerEnvironment, firstIdInteger, getRoundDict("mine"));
  assert.equal(await getMemoryString(testWorkerEnvironment, getNewUserIdInteger()), "");
  assert.equal(await getMemoryString(testWorkerEnvironment, null), "");
  assert.ok((await getMemoryString(testWorkerEnvironment, firstIdInteger)).includes("mine"));
});

test("rounds older than 24 hours are not remembered", async () => {
  const userIdInteger = getNewUserIdInteger();
  await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict("old"));
  testDatabase.prepare("UPDATE tbc_memory SET created_at = ? WHERE user_id = ?").run(new Date(Date.now() - 25 * HOUR_MILLISECOND_INTEGER).toISOString(), userIdInteger);
  assert.equal(await getMemoryString(testWorkerEnvironment, userIdInteger), "");
});

test("deleteExpiredMemory removes only rows older than 30 days; deleteMemoryByUserId removes one user's rows", async () => {
  const expiredIdInteger = getNewUserIdInteger();
  const keptIdInteger = getNewUserIdInteger();
  await addMemoryRow(testWorkerEnvironment, expiredIdInteger, getRoundDict("expired"));
  await addMemoryRow(testWorkerEnvironment, keptIdInteger, getRoundDict("kept"));
  testDatabase.prepare("UPDATE tbc_memory SET created_at = ? WHERE user_id = ?").run(new Date(Date.now() - 30 * 24 * HOUR_MILLISECOND_INTEGER - 1000).toISOString(), expiredIdInteger);
  await deleteExpiredMemory(testWorkerEnvironment);
  assert.equal(getRowCountInteger(expiredIdInteger), 0);
  assert.equal(getRowCountInteger(keptIdInteger), 1);
  await deleteMemoryByUserId(testWorkerEnvironment, keptIdInteger);
  assert.equal(getRowCountInteger(keptIdInteger), 0);
});

test("a null user id or a missing DB writes nothing", async () => {
  await addMemoryRow(testWorkerEnvironment, null, getRoundDict("nobody"));
  const userIdInteger = getNewUserIdInteger();
  await addMemoryRow({}, userIdInteger, getRoundDict("no db"));
  assert.equal(getRowCountInteger(userIdInteger), 0);
  assert.equal(await getMemoryString(testWorkerEnvironment, null), "");
});

test("getSignedInMemoryString gives the rounds, or a marker when there are none or the read fails; never empty", async () => {
  const userIdInteger = getNewUserIdInteger();
  assert.equal(await getSignedInMemoryString(testWorkerEnvironment, userIdInteger), "(no earlier rounds in the last 24 hours)");
  await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict("remembered message"));
  assert.match(await getSignedInMemoryString(testWorkerEnvironment, userIdInteger), /remembered message/);
  const brokenEnv = { DB: { batch: async () => [], prepare: () => ({ bind: () => ({ all: async () => { throw new Error("D1 down"); } }) }) } };
  assert.equal(await getSignedInMemoryString(brokenEnv, userIdInteger), "(earlier rounds could not be read this time)");
});

test("a project reads only its own rounds, rows from before projects are in the \"\" bucket, and the chat memory has every project, labelled", async () => {
  const userIdInteger = getNewUserIdInteger();
  await addMemoryRow(testWorkerEnvironment, userIdInteger, { ...getRoundDict("in alpha"), projectString: "acme/alpha" });
  await addMemoryRow(testWorkerEnvironment, userIdInteger, { ...getRoundDict("in beta"), projectString: "acme/beta" });
  await addMemoryRow(testWorkerEnvironment, userIdInteger, getRoundDict("in none"));
  testDatabase.prepare("INSERT INTO tbc_memory (user_id, created_at, tool, message) VALUES (?, ?, 'talk_to_theboringcode', 'an old row')").run(userIdInteger, new Date().toISOString());
  const alphaString = await getMemoryString(testWorkerEnvironment, userIdInteger, "acme/alpha");
  assert.ok(alphaString.includes("in alpha") && !alphaString.includes("in beta") && !alphaString.includes("in none"));
  assert.match(alphaString, /<round at="[^"]+" tool="review_code_changes" project="acme\/alpha">/);
  const noneString = await getMemoryString(testWorkerEnvironment, userIdInteger, "");
  assert.ok(noneString.includes("in none") && noneString.includes("an old row") && !noneString.includes("in alpha") && !noneString.includes("project="));
  const allString = await getSignedInMemoryString(testWorkerEnvironment, userIdInteger);
  assert.ok(allString.includes('project="acme/alpha"') && allString.includes('project="acme/beta"') && allString.includes("in none") && allString.includes("an old row"));
});

test("the project count is the user's distinct named projects in the last days", async () => {
  const userIdInteger = getNewUserIdInteger();
  for (const projectString of ["acme/alpha", "acme/alpha", "acme/beta", ""]) await addMemoryRow(testWorkerEnvironment, userIdInteger, { ...getRoundDict("a round"), projectString });
  assert.equal(await getProjectCountByUserId(testWorkerEnvironment, userIdInteger, 30), 2);
  assert.equal(await getProjectCountByUserId(testWorkerEnvironment, getNewUserIdInteger(), 30), 0);
  testDatabase.prepare("UPDATE tbc_memory SET created_at = '2020-01-01T00:00:00.000Z' WHERE user_id = ? AND project = 'acme/beta'").run(userIdInteger);
  assert.equal(await getProjectCountByUserId(testWorkerEnvironment, userIdInteger, 30), 1);
});
