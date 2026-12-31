// Which Claude model does which work on our key, and what each model costs: the reader of models.json.
// models.json: levelList goes from the cheapest level to the strongest, and an answer the server refuses is tried again one level up; levelByTaskDict gives each task its level;
// a review of at most smallReviewMaxLineInteger changed lines is small, one of at least largeReviewMinLineInteger is large. Dollars per million tokens = microdollars per token.
// The levels come from evals/graph_walk (2026-12-31): of 50 planted problems Haiku found 36, Sonnet 49 and Opus 50; of 38 questions Haiku answered 37 as expected.
import modelSettingDict from "../../models.json" with { type: "json" };

const { levelList, levelByTaskDict, smallReviewMaxLineInteger, largeReviewMinLineInteger, dollarPerMillionTokenByModelDict } = modelSettingDict;
// An unknown model is priced as the dearest one that may answer (what `fallbacks: "default"` can switch Opus 5.5 to), so a budget never runs over.
const DEAREST_MODEL_STRING = "claude-opus-4-8";
const PROMPT_FIELD_LIST = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"];
const CHANGED_LINE_REGEX = /^(?:\+(?!\+\+ )|-(?!-- ))/gm;

/**
 * Gets the levels a call is tried on: its task's own, then the next one up for the second try.
 *
 * @param {string} toolString "review_code_changes", or "talk_to_theboringcode" for any question
 * @param {string} [diffString] the unified diff of a review
 * @returns {Array<{levelString: string, modelString: string, effortString: string}>} the first and the second try's level; the strongest level is tried again itself
 */
export function getTryLevelDictList(toolString, diffString = "") {
  const levelIndexInteger = levelList.findIndex(({ levelString }) => levelString === levelByTaskDict[getTaskString(toolString, diffString)]);
  return [levelList[levelIndexInteger], levelList[levelIndexInteger + 1] ?? levelList[levelIndexInteger]];
}

/**
 * Gets one level's model and effort.
 *
 * @param {string} levelString the level, e.g. "light"
 * @returns {{levelString: string, modelString: string, effortString: string}|undefined} the level, or undefined when models.json has none of that name
 */
export function getLevelDict(levelString) {
  return levelList.find((levelDict) => levelDict.levelString === levelString);
}

/**
 * Returns what a reply cost, from its token usage.
 *
 * @param {object|undefined} claudeUsageDict the Anthropic response's usage
 * @param {string} [modelString] the model that answered; an unknown or omitted one is priced as the dearest
 * @returns {number} microdollars, rounded up
 */
export function getCostMicrodollarInteger(claudeUsageDict, modelString = DEAREST_MODEL_STRING) {
  const pricedModelString = Object.keys(dollarPerMillionTokenByModelDict).find((knownModelString) => modelString.startsWith(knownModelString)) ?? DEAREST_MODEL_STRING;
  const { longPromptMinTokenInteger = Infinity, longPromptFactorInteger, ...priceByFieldDict } = dollarPerMillionTokenByModelDict[pricedModelString];
  const promptTokenInteger = PROMPT_FIELD_LIST.reduce((sumInteger, fieldString) => sumInteger + (claudeUsageDict?.[fieldString] || 0), 0);
  const costNumber = Object.entries(priceByFieldDict).reduce((sumNumber, [fieldString, priceNumber]) => sumNumber + (claudeUsageDict?.[fieldString] || 0) * priceNumber, 0);
  return Math.ceil(promptTokenInteger >= longPromptMinTokenInteger ? costNumber * longPromptFactorInteger : costNumber);
}

function getTaskString(toolString, diffString) {
  if (toolString !== "review_code_changes") return "question";
  const changedLineInteger = diffString.match(CHANGED_LINE_REGEX)?.length ?? 0;
  if (changedLineInteger <= smallReviewMaxLineInteger) return "small_review";
  return changedLineInteger >= largeReviewMinLineInteger ? "large_review" : "normal_review";
}
