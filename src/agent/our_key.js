// What our own Anthropic keys pay for: anonymous calls and free trials. Three settings in wrangler.jsonc, so stronger models come back without code:
// OUR_KEY_TOOLS (the tools that may use Claude, comma-separated), OUR_KEY_MODEL and OUR_KEY_DAILY_DOLLARS. An unset one restricts nothing.
import { getCostMicrodollarInteger } from "../trial/free_trial.js";

const MICRODOLLAR_PER_DOLLAR_INTEGER = 1000000;
const SCHEMA_STRING = "CREATE TABLE IF NOT EXISTS our_key_spend (day TEXT PRIMARY KEY, microdollar INTEGER NOT NULL)";

/**
 * Tells whether our keys pay for a tool's AI answer.
 *
 * @param {object} workerEnvironment Worker env with OUR_KEY_TOOLS
 * @param {string} toolString the tool, e.g. "review_code_changes"
 * @returns {boolean} true when the setting names the tool, or is unset
 */
export function isToolOnOurKey(workerEnvironment, toolString) {
  return !workerEnvironment.OUR_KEY_TOOLS || workerEnvironment.OUR_KEY_TOOLS.split(",").includes(toolString);
}

/**
 * Tells whether our keys may still spend today (UTC). A call already running can take the day a little over.
 *
 * @param {object} workerEnvironment Worker env with DB and OUR_KEY_DAILY_DOLLARS
 * @returns {Promise<boolean>} true while the day's spend is under the limit, or without a limit; false when the spend can't be read
 */
export async function isOurBudgetLeft(workerEnvironment) {
  if (!workerEnvironment.OUR_KEY_DAILY_DOLLARS) return true;
  const resultList = await workerEnvironment.DB.batch([workerEnvironment.DB.prepare(SCHEMA_STRING),
    workerEnvironment.DB.prepare("SELECT microdollar FROM our_key_spend WHERE day = ?").bind(getTodayString())]).catch(() => null);
  return Boolean(resultList) && (resultList[1].results[0]?.microdollar ?? 0) < Number(workerEnvironment.OUR_KEY_DAILY_DOLLARS) * MICRODOLLAR_PER_DOLLAR_INTEGER;
}

/**
 * Adds what a reply on our key cost to today's spend. Does nothing without a daily limit.
 *
 * @param {object} workerEnvironment Worker env with DB, OUR_KEY_DAILY_DOLLARS and OUR_KEY_MODEL
 * @param {object|undefined} claudeUsageDict the Anthropic response's usage
 * @returns {Promise<void>}
 */
export async function addOurSpend(workerEnvironment, claudeUsageDict) {
  if (!workerEnvironment.OUR_KEY_DAILY_DOLLARS || !claudeUsageDict) return;
  await workerEnvironment.DB.prepare("INSERT INTO our_key_spend (day, microdollar) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET microdollar = microdollar + excluded.microdollar")
    .bind(getTodayString(), getCostMicrodollarInteger(claudeUsageDict, workerEnvironment.OUR_KEY_MODEL)).run();
}

function getTodayString() {
  return new Date().toISOString().slice(0, 10);
}
