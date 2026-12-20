// What a review answer found, as numbers only: whether it is clean and how many numbered findings it lists; never its text.
const CODE_BLOCK_REGEX = /```[\s\S]*?```/g;
const NUMBERED_ITEM_REGEX = /^\d+\.\s/gm;

/**
 * Reads a review answer's outcome. Numbered lists inside fenced code blocks are not findings.
 *
 * @param {string} answerString the agent's review answer
 * @returns {{reviewFindingCountInteger: number, isCleanReview: boolean}} clean when the answer starts with "Clean" (then 0 findings); else the number of top-level numbered items
 */
export function getReviewOutcomeDict(answerString) {
  const isCleanReview = answerString.trim().startsWith("Clean");
  return { reviewFindingCountInteger: isCleanReview ? 0 : (answerString.replace(CODE_BLOCK_REGEX, "").match(NUMBERED_ITEM_REGEX) || []).length, isCleanReview };
}
