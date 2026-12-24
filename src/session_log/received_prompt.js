// The prompts TBC received (D1 table received_prompt), kept 30 days so /decisions can show what was asked next to the path it took: the message only,
// never the files or the answer. Of a diff, only its size. Each one belongs to a session_log row. What we promise about it: public/privacy.html.
const MAX_PROMPT_CHARACTER_INTEGER = 2000;
const EXPIRY_MILLISECOND_INTEGER = 30 * 24 * 60 * 60 * 1000;
const SCHEMA_STATEMENT_LIST = [
  "CREATE TABLE IF NOT EXISTS received_prompt (session_log_id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, user_id INTEGER, prompt TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS received_prompt_user ON received_prompt(user_id)",
  "CREATE INDEX IF NOT EXISTS received_prompt_created ON received_prompt(created_at)",
];
let schemaPromise;

/**
 * Gets the text to keep of what a caller sent: the message, and how big the diff was.
 *
 * @param {string} messageString the caller's message, "" when there is none
 * @param {string} [diffString] the diff that came with it
 * @returns {string} at most 2,000 characters of the message, then e.g. "[diff: 2 files, +10 −3]"
 */
export function getReceivedPromptString(messageString, diffString = "") {
  return [messageString.trim().slice(0, MAX_PROMPT_CHARACTER_INTEGER), diffString && getDiffSizeString(diffString)].filter(Boolean).join("\n");
}

/**
 * Keeps a prompt for 30 days.
 *
 * @param {object} env Worker env with DB
 * @param {{sessionLogIdInteger: number, createdAtString: string, userIdInteger: number|null, promptString: string}} promptDict the prompt, when it came, the signed-in user if any, and its session_log row
 * @returns {Promise<void>}
 */
export async function addReceivedPromptRow(env, { sessionLogIdInteger, createdAtString, userIdInteger, promptString }) {
  await getReceivedPromptSchemaReadyPromise(env);
  await env.DB.prepare("INSERT INTO received_prompt (session_log_id, created_at, user_id, prompt) VALUES (?, ?, ?, ?)").bind(sessionLogIdInteger, createdAtString, userIdInteger, promptString).run();
}

/**
 * Deletes a user's prompts.
 *
 * @param {object} env Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @returns {Promise<void>}
 */
export async function deleteReceivedPromptsByUserId(env, userIdInteger) {
  await getReceivedPromptSchemaReadyPromise(env);
  await env.DB.prepare("DELETE FROM received_prompt WHERE user_id = ?").bind(userIdInteger).run();
}

/**
 * Deletes every prompt older than 30 days.
 *
 * @param {object} env Worker env with DB
 * @returns {Promise<void>}
 */
export async function deleteExpiredReceivedPrompts(env) {
  await getReceivedPromptSchemaReadyPromise(env);
  await env.DB.prepare("DELETE FROM received_prompt WHERE created_at <= ?").bind(new Date(Date.now() - EXPIRY_MILLISECOND_INTEGER).toISOString()).run();
}

/**
 * Makes sure the received_prompt table exists, once per Worker instance.
 *
 * @param {object} env Worker env with DB
 * @returns {Promise<void>} resolves when the table is ready
 * @throws {Error} when D1 refuses a statement; the next call tries again
 */
export function getReceivedPromptSchemaReadyPromise(env) {
  schemaPromise ??= env.DB.batch(SCHEMA_STATEMENT_LIST.map((statementString) => env.DB.prepare(statementString))).catch((error) => { schemaPromise = null; throw error; });
  return schemaPromise;
}

function getDiffSizeString(diffString) {
  const getLineCountInteger = (lineRegex) => diffString.match(lineRegex)?.length ?? 0;
  const fileCountInteger = getLineCountInteger(/^\+\+\+ /gm);
  return `[diff: ${fileCountInteger} ${fileCountInteger === 1 ? "file" : "files"}, +${getLineCountInteger(/^\+(?!\+\+ )/gm)} −${getLineCountInteger(/^-(?!-- )/gm)}]`;
}
