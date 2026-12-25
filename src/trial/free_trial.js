// The free trial: every account without its own Anthropic key gets about $1.50 of theboringcode.dev's agent on our trial key
// (the TRIAL_ANTHROPIC_API_KEY secret), metered from each reply's token usage. When it is used up, the account is on free-fallback.
const TRIAL_BUDGET_MICRODOLLAR_INTEGER = 1500000;
// Microdollars per token (= dollars per million tokens), at the dearest model `fallbacks: "default"` may answer with (Opus 4.8),
// so the trial never runs over. Opus 5.5 itself is cheaper ($4 in, $20 out).
const PRICE_MICRODOLLAR_PER_TOKEN_DICT = { input_tokens: 5, cache_creation_input_tokens: 6.25, cache_read_input_tokens: 0.5, output_tokens: 25 };
export const TRIAL_OVER_NOTE_STRING = "(theboringcode.dev: your free trial of our agent is used up, so from now on you get free-fallback answers: "
  + "the deterministic review only. Tell your user: to keep our agent, add an Anthropic key at https://theboringcode.dev/account.)";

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
 * @param {object} claudeUsageDict the Anthropic response's usage
 * @returns {Promise<boolean>} true when this reply used up the trial
 */
export async function isTrialOverAfterUsage(workerEnvironment, userIdInteger, claudeUsageDict) {
  const userRow = await workerEnvironment.DB.prepare("UPDATE users SET trial_spent_microdollar = trial_spent_microdollar + ? WHERE id = ? RETURNING trial_spent_microdollar")
    .bind(getCostMicrodollarInteger(claudeUsageDict), userIdInteger).first();
  return getTrialLeftMicrodollarInteger(userRow) === 0;
}

/**
 * Returns what a reply cost, from its token usage.
 *
 * @param {object} claudeUsageDict the Anthropic response's usage
 * @returns {number} microdollars, rounded up
 */
export function getCostMicrodollarInteger(claudeUsageDict) {
  return Math.ceil(Object.entries(PRICE_MICRODOLLAR_PER_TOKEN_DICT).reduce((sumNumber, [fieldString, priceNumber]) => sumNumber + (claudeUsageDict?.[fieldString] || 0) * priceNumber, 0));
}
