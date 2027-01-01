// What our own keys pay for: free trials, accounts whose trial is over, our machines and, where /mcp needs no sign-in, anonymous calls. Three settings in wrangler.jsonc: OUR_KEY_TOOLS (the tools that may use Claude, comma-separated),
// OUR_KEY_DAILY_DOLLARS, and OUR_KEY_MODEL. While OUR_KEY_MODEL is set, that one model does all the work, on Anthropic; without it, models.json gives each task its model, on Amazon Bedrock.
// An unset tools or dollars setting restricts nothing.
import { getTryLevelDictList } from "./model_settings.js";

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
 * Gets the models our keys use for a call.
 *
 * @param {object} workerEnvironment Worker env with OUR_KEY_MODEL, or with BEDROCK_API_KEY or the ACCOUNT binding that has it
 * @param {string} toolString "review_code_changes", or "talk_to_theboringcode" for any question
 * @param {string} [diffString] the unified diff of a review
 * @returns {Promise<{modelString: string, effortString?: string, retryLevelDict?: object, bedrockApiKeyString?: string|null}>} the part of getAgentReplyDict's request that names the model,
 *   and the level for the second try; only modelString while OUR_KEY_MODEL is set
 */
export async function getOurModelDict(workerEnvironment, toolString, diffString) {
  if (workerEnvironment.OUR_KEY_MODEL) return { modelString: workerEnvironment.OUR_KEY_MODEL };
  const [{ modelString, effortString }, retryLevelDict] = getTryLevelDictList(toolString, diffString);
  return { modelString, effortString, retryLevelDict, bedrockApiKeyString: workerEnvironment.BEDROCK_API_KEY ?? await workerEnvironment.ACCOUNT?.getBedrockApiKeyString() };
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
 * @param {object} workerEnvironment Worker env with DB and OUR_KEY_DAILY_DOLLARS
 * @param {object|undefined} claudeUsageDict the reply's usage, with its cost_microdollar
 * @returns {Promise<void>}
 */
export async function addOurSpend(workerEnvironment, claudeUsageDict) {
  if (!workerEnvironment.OUR_KEY_DAILY_DOLLARS || !claudeUsageDict) return;
  await workerEnvironment.DB.prepare("INSERT INTO our_key_spend (day, microdollar) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET microdollar = microdollar + excluded.microdollar")
    .bind(getTodayString(), claudeUsageDict.cost_microdollar).run();
}

function getTodayString() {
  return new Date().toISOString().slice(0, 10);
}
