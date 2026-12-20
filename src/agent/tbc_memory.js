// TBC's memory per signed-in user (D1 table tbc_memory): the rounds of review_code_changes and talk_to_theboringcode, kept 30 days, so the next call remembers them.

const DAY_MILLISECOND_INTEGER = 24 * 3600000;
const MEMORY_WINDOW_MILLISECOND_INTEGER = DAY_MILLISECOND_INTEGER;
const EXPIRY_MILLISECOND_INTEGER = 30 * DAY_MILLISECOND_INTEGER;
const MAX_MESSAGE_CHARACTER_INTEGER = 4000;
const MAX_DIFF_CHARACTER_INTEGER = 8000;
const MAX_ANSWER_CHARACTER_INTEGER = 8000;
const MAX_ROUND_INTEGER = 8;
const MAX_MEMORY_CHARACTER_INTEGER = 40000;
// A signed-in caller always gets a <memory> block, even an empty one, so TBC knows it remembers this caller.
const NO_EARLIER_ROUND_MARKER_STRING = "(no earlier rounds in the last 24 hours)";
const MEMORY_UNREADABLE_MARKER_STRING = "(earlier rounds could not be read this time)";
const SCHEMA_STATEMENT_LIST = [
  "CREATE TABLE IF NOT EXISTS tbc_memory (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, tool TEXT NOT NULL, message TEXT, diff_excerpt TEXT, answer TEXT, pull_request_url TEXT)",
  "CREATE INDEX IF NOT EXISTS tbc_memory_user_created ON tbc_memory(user_id, created_at)",
];
let schemaPromise;

/**
 * Remembers one round for 30 days. Does nothing without a user id or a database.
 *
 * @param {object} env Worker env with DB
 * @param {number|null} userIdInteger the signed-in user's id
 * @param {{toolString: string, messageString: string, diffString: string, answerString: string, pullRequestUrlString: string|undefined}} roundDict the call and its answer
 * @returns {Promise<void>}
 */
export async function addMemoryRow(env, userIdInteger, { toolString, messageString, diffString, answerString, pullRequestUrlString }) {
  if (!userIdInteger || !env.DB) return;
  await getSchemaReadyPromise(env);
  await env.DB.prepare("INSERT INTO tbc_memory (user_id, created_at, tool, message, diff_excerpt, answer, pull_request_url) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(userIdInteger, new Date().toISOString(), toolString, (messageString || "").slice(0, MAX_MESSAGE_CHARACTER_INTEGER), (diffString || "").slice(0, MAX_DIFF_CHARACTER_INTEGER),
      (answerString || "").slice(0, MAX_ANSWER_CHARACTER_INTEGER), pullRequestUrlString || null).run();
}

/**
 * Gets what TBC remembers of a user's last 24 hours: at most 8 rounds and 40,000 characters, newest first.
 *
 * @param {object} env Worker env with DB
 * @param {number|null} userIdInteger the signed-in user's id
 * @returns {Promise<string>} one <round> block per remembered round, or "" when there are none
 */
export async function getMemoryString(env, userIdInteger) {
  if (!userIdInteger || !env.DB) return "";
  await getSchemaReadyPromise(env);
  const { results: memoryRowList } = await env.DB.prepare("SELECT * FROM tbc_memory WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC, id DESC LIMIT ?")
    .bind(userIdInteger, new Date(Date.now() - MEMORY_WINDOW_MILLISECOND_INTEGER).toISOString(), MAX_ROUND_INTEGER).all();
  const roundStringList = [];
  let memoryCharacterInteger = 0;
  for (const memoryRow of memoryRowList) {
    const roundString = getRoundString(memoryRow);
    memoryCharacterInteger += roundString.length;
    if (memoryCharacterInteger > MAX_MEMORY_CHARACTER_INTEGER) break;
    roundStringList.push(roundString);
  }
  return roundStringList.join("\n");
}

/**
 * Gets a signed-in user's memory for TBC's <memory> block: their rounds, or a marker when there are none or they could not be read.
 *
 * @param {object} env Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @returns {Promise<string>} never empty, so TBC always knows it remembers this caller
 */
export async function getSignedInMemoryString(env, userIdInteger) {
  return (await getMemoryString(env, userIdInteger).catch(() => MEMORY_UNREADABLE_MARKER_STRING)) || NO_EARLIER_ROUND_MARKER_STRING;
}

/**
 * Deletes everything TBC remembers of a user.
 *
 * @param {object} env Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @returns {Promise<void>}
 */
export async function deleteMemoryByUserId(env, userIdInteger) {
  await getSchemaReadyPromise(env);
  await env.DB.prepare("DELETE FROM tbc_memory WHERE user_id = ?").bind(userIdInteger).run();
}

/**
 * Deletes every round older than 30 days.
 *
 * @param {object} env Worker env with DB
 * @returns {Promise<void>}
 */
export async function deleteExpiredMemory(env) {
  await getSchemaReadyPromise(env);
  await env.DB.prepare("DELETE FROM tbc_memory WHERE created_at <= ?").bind(new Date(Date.now() - EXPIRY_MILLISECOND_INTEGER).toISOString()).run();
}

function getRoundString(memoryRow) {
  const partStringList = [["message", memoryRow.message], ["diff", memoryRow.diff_excerpt], ["pull_request", memoryRow.pull_request_url], ["answer", memoryRow.answer]]
    .filter(([, valueString]) => valueString).map(([tagString, valueString]) => `<${tagString}>\n${valueString}\n</${tagString}>`);
  return `<round at="${memoryRow.created_at}" tool="${memoryRow.tool}">\n${partStringList.join("\n")}\n</round>`;
}

function getSchemaReadyPromise(env) {
  schemaPromise ??= env.DB.batch(SCHEMA_STATEMENT_LIST.map((statementString) => env.DB.prepare(statementString))).catch((error) => { schemaPromise = null; throw error; });
  return schemaPromise;
}
