// The decisions the graph is missing (D1 table decision_gap): what kind of decision a call needed, for which tool, in general words.
// Claude writes them and is told never to quote the caller; nothing but the length cap enforces that.
// Each one is a candidate for a new branch: docs/decision_graph.md, "From a gap to a new branch".
const MAX_DECISION_CHARACTER_INTEGER = 200;
const USER_LINK_MILLISECOND_INTEGER = 30 * 24 * 60 * 60 * 1000;
const SCHEMA_STATEMENT_LIST = [
  "CREATE TABLE IF NOT EXISTS decision_gap (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, tool TEXT NOT NULL, decision TEXT NOT NULL, user_id INTEGER, is_notrack INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS decision_gap_user ON decision_gap(user_id)",
];
let schemaPromise;

/**
 * Logs the decisions one call needed and the graph doesn't have. Does nothing without a gap or a database.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {{toolString: string, gapStringList: string[], userIdInteger: number|null, isNotrack: boolean|undefined}} gapDict the tool, the missing decisions, the signed-in user if any, and whether the call is ours
 * @returns {Promise<void>}
 */
export async function addDecisionGapRowList(workerEnvironment, { toolString, gapStringList, userIdInteger, isNotrack }) {
  if (!gapStringList.length || !workerEnvironment.DB) return;
  await getSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.batch(gapStringList.map((gapString) => workerEnvironment.DB.prepare("INSERT INTO decision_gap (created_at, tool, decision, user_id, is_notrack) VALUES (?, ?, ?, ?, ?)")
    .bind(new Date().toISOString(), toolString, gapString.slice(0, MAX_DECISION_CHARACTER_INTEGER), userIdInteger, isNotrack ? 1 : 0)));
}

/**
 * Gets the decisions the graph was missing, most frequent first.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {{userIdInteger: number|null, startString: string, isNotrackIncluded: boolean}} filterDict whose calls (null for everyone's), since when (ISO time), and whether our own test calls count
 * @returns {Promise<Array<{toolString: string, decisionString: string, callInteger: number, lastAtString: string}>>} at most 50
 */
export async function getDecisionGapRowList(workerEnvironment, { userIdInteger, startString, isNotrackIncluded }) {
  await getSchemaReadyPromise(workerEnvironment);
  const { results: gapRowList } = await workerEnvironment.DB.prepare("SELECT tool AS toolString, decision AS decisionString, COUNT(*) AS callInteger, MAX(created_at) AS lastAtString FROM decision_gap "
    + "WHERE created_at >= ? AND (? IS NULL OR user_id = ?) AND (? = 1 OR is_notrack = 0) GROUP BY tool, decision ORDER BY callInteger DESC, lastAtString DESC LIMIT 50")
    .bind(startString, userIdInteger, userIdInteger, isNotrackIncluded ? 1 : 0).all();
  return gapRowList;
}

/**
 * Deletes a user's logged gaps.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the signed-in user's id
 * @returns {Promise<void>}
 */
export async function deleteDecisionGapsByUserId(workerEnvironment, userIdInteger) {
  await getSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("DELETE FROM decision_gap WHERE user_id = ?").bind(userIdInteger).run();
}

/**
 * Unlinks gaps older than 30 days from the user whose call had them; what was missing stays, for planning.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @returns {Promise<void>}
 */
export async function unlinkExpiredDecisionGaps(workerEnvironment) {
  await getSchemaReadyPromise(workerEnvironment);
  await workerEnvironment.DB.prepare("UPDATE decision_gap SET user_id = NULL WHERE user_id IS NOT NULL AND created_at < ?").bind(new Date(Date.now() - USER_LINK_MILLISECOND_INTEGER).toISOString()).run();
}

function getSchemaReadyPromise(workerEnvironment) {
  schemaPromise ??= workerEnvironment.DB.batch(SCHEMA_STATEMENT_LIST.map((statementString) => workerEnvironment.DB.prepare(statementString))).catch((schemaError) => { schemaPromise = null; throw schemaError; });
  return schemaPromise;
}
