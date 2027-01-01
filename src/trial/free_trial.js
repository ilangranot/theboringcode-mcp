// The free trial: every account without its own Anthropic key gets about $1.50 of theboringcode.dev's agent on our trial key
// (the TRIAL_ANTHROPIC_API_KEY secret), metered from each reply's token usage. When it is used up, the account shares our daily budget (src/agent/our_key.js).
const TRIAL_BUDGET_MICRODOLLAR_INTEGER = 1500000;
export const TRIAL_OVER_NOTE_STRING = "(theboringcode.dev: your free trial of our agent is used up, so from now on its answers come out of a daily budget all accounts share; "
  + "once that is used up for the day, you get the deterministic review only. Tell your user: to always have our agent, add an Anthropic key at https://theboringcode.dev/account.)";

/**
 * Returns our trial key for an account that has trial left.
 *
 * @param {object} workerEnvironment Worker env with TRIAL_ANTHROPIC_API_KEY
 * @param {object} userRow the account's users row
 * @returns {string|null} the trial key, or null when the trial is off or used up
 */
export function getTrialApiKeyString(workerEnvironment, userRow) {
  return workerEnvironment.TRIAL_ANTHROPIC_API_KEY && getTrialLeftMicrodollarInteger(userRow) > 0 ? workerEnvironment.TRIAL_ANTHROPIC_API_KEY : null;
}

/**
 * Returns how much trial an account has left.
 *
 * @param {object} userRow the account's users row
 * @returns {number} microdollars left, 0 when used up
 */
export function getTrialLeftMicrodollarInteger(userRow) {
  return Math.max(0, TRIAL_BUDGET_MICRODOLLAR_INTEGER - (userRow.trial_spent_microdollar || 0));
}

/**
 * Adds a reply's cost to an account's trial spend.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the user's id
 * @param {object} claudeUsageDict the reply's usage, with its cost_microdollar
 * @returns {Promise<boolean>} true when this reply used up the trial
 */
export async function isTrialOverAfterUsage(workerEnvironment, userIdInteger, claudeUsageDict) {
  const userRow = await workerEnvironment.DB.prepare("UPDATE users SET trial_spent_microdollar = trial_spent_microdollar + ? WHERE id = ? RETURNING trial_spent_microdollar")
    .bind(claudeUsageDict.cost_microdollar, userIdInteger).first();
  return getTrialLeftMicrodollarInteger(userRow) === 0;
}
