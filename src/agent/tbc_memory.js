// TBC's memory per signed-in user and project (the PR's owner/repo, else the agent's `project`, else "") (D1 table tbc_memory): the rounds of review_code_changes and talk_to_theboringcode, kept 30 days, so the next call remembers them.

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
  "CREATE TABLE IF NOT EXISTS tbc_memory (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, tool TEXT NOT NULL, message TEXT, diff_excerpt TEXT, answer TEXT, pull_request_url TEXT, project TEXT NOT NULL DEFAULT '')",
  "DROP INDEX IF EXISTS tbc_memory_user_created",
];
// Added later; the column may already exist, and the index needs it.
const SCHEMA_CHANGE_STATEMENT_LIST = [
  "ALTER TABLE tbc_memory ADD COLUMN project TEXT NOT NULL DEFAULT ''",
  "CREATE INDEX IF NOT EXISTS tbc_memory_user_project_created ON tbc_memory(user_id, project, created_at)",
];
let schemaPromise;

/**
 * Remembers one round for 30 days. Does nothing without a user id or a database.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number|null} userIdInteger the signed-in user's id
 * @param {{toolString: string, messageString: string, diffString: string, answerString: string, pullRequestUrlString: string|undefined, projectString: string|undefined}} roundDict the call and its answer, with the project it belongs to ("" when unknown)
 * @returns {Promise<void>}
 */
export async function addMemoryRow(workerEnvironment, userIdInteger, { toolString, messageString, diffString, answerString, pullRequestUrlString, projectString }) {
  if (!userIdInteger || !workerEnvironment.DB) return;
  await getSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("INSERT INTO tbc_memory (user_id, created_at, tool, message, diff_excerpt, answer, pull_request_url, project) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(userIdInteger, new Date().toISOString(), toolString, (messageString || "").slice(0, MAX_MESSAGE_CHARACTER_INTEGER), (diffString || "").slice(0, MAX_DIFF_CHARACTER_INTEGER),
      (answerString || "").slice(0, MAX_ANSWER_CHARACTER_INTEGER), pullRequestUrlString || null, projectString || "").run();
}

/**
 * Gets what TBC remembers of a user's last 24 hours: at most 8 rounds and 40,000 characters, newest first.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number|null} userIdInteger the signed-in user's id
 * @param {string|undefined} projectString only this project's rounds ("" for the rounds without a project); undefined reads every project, each round labelled with its project
 * @returns {Promise<string>} one <round> block per remembered round, or "" when there are none
 */
export async function getMemoryString(workerEnvironment, userIdInteger, projectString) {
  if (!userIdInteger || !workerEnvironment.DB) return "";
  await getSchemaReadyPromise(workerEnvironment);
  const isProjectFiltered = typeof projectString === "string";
  const { results: memoryRowList } = await workerEnvironment.DB.prepare(`SELECT * FROM tbc_memory WHERE user_id = ? AND created_at > ?${isProjectFiltered ? " AND project = ?" : ""} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .bind(userIdInteger, new Date(Date.now() - MEMORY_WINDOW_MILLISECOND_INTEGER).toISOString(), ...(isProjectFiltered ? [projectString] : []), MAX_ROUND_INTEGER).all();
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
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @param {string|undefined} projectString the project to read, or undefined for every project
 * @returns {Promise<string>} never empty, so TBC always knows it remembers this caller
 */
export async function getSignedInMemoryString(workerEnvironment, userIdInteger, projectString) {
  return (await getMemoryString(workerEnvironment, userIdInteger, projectString).catch(() => MEMORY_UNREADABLE_MARKER_STRING)) || NO_EARLIER_ROUND_MARKER_STRING;
}

/**
 * Deletes everything TBC remembers of a user.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @returns {Promise<void>}
 */
export async function deleteMemoryByUserId(workerEnvironment, userIdInteger) {
  await getSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("DELETE FROM tbc_memory WHERE user_id = ?").bind(userIdInteger).run();
}

/**
 * Counts the named projects a user's remembered rounds belong to.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @param {number} dayInteger how many days back
 * @returns {Promise<number>} the distinct projects, not counting rounds without one
 */
export async function getProjectCountByUserId(workerEnvironment, userIdInteger, dayInteger) {
  await getSchemaReadyPromise(workerEnvironment);
  const { projectCountInteger } = await workerEnvironment.DB.prepare("SELECT COUNT(DISTINCT project) AS projectCountInteger FROM tbc_memory WHERE user_id = ? AND created_at > ? AND project != ''")
    .bind(userIdInteger, new Date(Date.now() - dayInteger * DAY_MILLISECOND_INTEGER).toISOString()).first();
  return projectCountInteger;
}

/**
 * Deletes every round older than 30 days.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @returns {Promise<void>}
 */
export async function deleteExpiredMemory(workerEnvironment) {
  await getSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("DELETE FROM tbc_memory WHERE created_at <= ?").bind(new Date(Date.now() - EXPIRY_MILLISECOND_INTEGER).toISOString()).run();
}

function getRoundString(memoryRow) {
  const partStringList = [["message", memoryRow.message], ["diff", memoryRow.diff_excerpt], ["pull_request", memoryRow.pull_request_url], ["answer", memoryRow.answer]]
    .filter(([, valueString]) => valueString).map(([tagString, valueString]) => `<${tagString}>\n${valueString}\n</${tagString}>`);
  const projectAttributeString = memoryRow.project ? ` project="${memoryRow.project}"` : "";
  return `<round at="${memoryRow.created_at}" tool="${memoryRow.tool}"${projectAttributeString}>\n${partStringList.join("\n")}\n</round>`;
}

function getSchemaReadyPromise(workerEnvironment) {
  schemaPromise ??= setSchema(workerEnvironment).catch((schemaError) => { schemaPromise = null; throw schemaError; });
  return schemaPromise;
}

async function setSchema(workerEnvironment) {
  await workerEnvironment.DB.batch(SCHEMA_STATEMENT_LIST.map((statementString) => workerEnvironment.DB.prepare(statementString)));
  for (const statementString of SCHEMA_CHANGE_STATEMENT_LIST) {
    try {
      await workerEnvironment.DB.prepare(statementString).run();
    } catch (schemaError) {
      if (!/duplicate column/i.test(schemaError.message)) throw schemaError;
    }
  }
}
