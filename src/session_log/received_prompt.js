// The prompts TBC received (D1 table received_prompt), kept 30 days so /decisions can show what was asked and answered next to the path it took: the message and TBC's answer,
// never the files. Of a diff, only its size; an answer can quote code. Each one belongs to a session_log row. What we promise about it: public/privacy.html.
const MAX_PROMPT_CHARACTER_INTEGER = 2000;
const MAX_ANSWER_CHARACTER_INTEGER = 8000;
const EXPIRY_MILLISECOND_INTEGER = 30 * 24 * 60 * 60 * 1000;
const SCHEMA_STATEMENT_LIST = [
  "CREATE TABLE IF NOT EXISTS received_prompt (session_log_id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, user_id INTEGER, prompt TEXT NOT NULL, answer TEXT)",
  "CREATE INDEX IF NOT EXISTS received_prompt_user ON received_prompt(user_id)",
  "CREATE INDEX IF NOT EXISTS received_prompt_created ON received_prompt(created_at)",
];
// Added later; it may already exist.
const ANSWER_COLUMN_STATEMENT_STRING = "ALTER TABLE received_prompt ADD COLUMN answer TEXT";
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
 * Keeps a prompt and its answer for 30 days.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {{sessionLogIdInteger: number, createdAtString: string, userIdInteger: number|null, promptString: string, answerString?: string}} promptDict the prompt, when it came, the signed-in user if any, its session_log row, and TBC's answer if it gave one, of which 8,000 characters are kept
 * @returns {Promise<void>}
 */
export async function addReceivedPromptRow(workerEnvironment, { sessionLogIdInteger, createdAtString, userIdInteger, promptString, answerString }) {
  await getReceivedPromptSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("INSERT INTO received_prompt (session_log_id, created_at, user_id, prompt, answer) VALUES (?, ?, ?, ?, ?)")
    .bind(sessionLogIdInteger, createdAtString, userIdInteger, promptString, answerString?.slice(0, MAX_ANSWER_CHARACTER_INTEGER) ?? null).run();
}

/**
 * Deletes a user's prompts and their answers.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @returns {Promise<void>}
 */
export async function deleteReceivedPromptsByUserId(workerEnvironment, userIdInteger) {
  await getReceivedPromptSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("DELETE FROM received_prompt WHERE user_id = ?").bind(userIdInteger).run();
}

/**
 * Deletes every prompt older than 30 days, with its answer.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @returns {Promise<void>}
 */
export async function deleteExpiredReceivedPrompts(workerEnvironment) {
  await getReceivedPromptSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("DELETE FROM received_prompt WHERE created_at <= ?").bind(new Date(Date.now() - EXPIRY_MILLISECOND_INTEGER).toISOString()).run();
}

/**
 * Makes sure the received_prompt table exists, with its answer column, once per Worker instance.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @returns {Promise<void>} resolves when the table is ready
 * @throws {Error} when D1 refuses a statement; the next call tries again
 */
export function getReceivedPromptSchemaReadyPromise(workerEnvironment) {
  schemaPromise ??= addSchema(workerEnvironment).catch((schemaError) => { schemaPromise = null; throw schemaError; });
  return schemaPromise;
}

async function addSchema(workerEnvironment) {
  await workerEnvironment.DB.batch(SCHEMA_STATEMENT_LIST.map((statementString) => workerEnvironment.DB.prepare(statementString)));
  try {
    await workerEnvironment.DB.prepare(ANSWER_COLUMN_STATEMENT_STRING).run();
  } catch (schemaError) {
    if (!/duplicate column/i.test(schemaError.message)) throw schemaError;
  }
}

function getDiffSizeString(diffString) {
  const getLineCountInteger = (lineRegex) => diffString.match(lineRegex)?.length ?? 0;
  const fileCountInteger = getLineCountInteger(/^\+\+\+ /gm);
  return `[diff: ${fileCountInteger} ${fileCountInteger === 1 ? "file" : "files"}, +${getLineCountInteger(/^\+(?!\+\+ )/gm)} −${getLineCountInteger(/^-(?!-- )/gm)}]`;
}
