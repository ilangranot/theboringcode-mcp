// Grades one review against a case's expected problems, and how much the runs of a case agree. Text matching only, no LLM.
import { getReviewOutcomeDict } from "../../src/agent/review_outcome.js";

const PATH_REGEX = / \[\w+_tree: [^\]]*\]/g;
const LOCATION_REGEX = /[\w./-]+\.\w+:\d+/;

/**
 * Grades one review.
 *
 * @param {string} replyString the review
 * @param {Array<{idString: string, patternString: string}>} expectedProblemList the problems planted in the case; empty for a clean one
 * @returns {{foundIdList: string[], extraFindingList: string[], locationList: string[], isClean: boolean}} the planted problems it reported, its findings that match none of them,
 *   the file:line of each finding, and whether it said the change is clean
 */
export function getGradeDict(replyString, expectedProblemList) {
  const { isCleanReview } = getReviewOutcomeDict(replyString);
  // The path on the graph is left out, so only the prose is graded in both ways; numbering that starts again at 1 lists the next steps, not findings.
  const numberedPartList = replyString.replace(PATH_REGEX, "").split(/^(?=\d+\.\s)/m).filter((partString) => /^\d+\.\s/.test(partString));
  const stepIndexInteger = numberedPartList.findIndex((partString, indexInteger) => indexInteger > 0 && partString.startsWith("1. "));
  const findingList = isCleanReview ? [] : numberedPartList.slice(0, stepIndexInteger === -1 ? undefined : stepIndexInteger);
  const isMatch = (findingString, { patternString }) => new RegExp(patternString, "i").test(findingString);
  return {
    foundIdList: expectedProblemList.filter((problemDict) => findingList.some((findingString) => isMatch(findingString, problemDict))).map(({ idString }) => idString),
    extraFindingList: findingList.filter((findingString) => !expectedProblemList.some((problemDict) => isMatch(findingString, problemDict))),
    locationList: [...new Set(findingList.map((findingString) => findingString.match(LOCATION_REGEX)?.[0]).filter(Boolean))].sort(),
    isClean: isCleanReview,
  };
}

/**
 * Gets how much the runs of one case agree: the average overlap (Jaccard) of the lines every two runs report.
 *
 * @param {string[][]} locationListByRunList each run's file:line list
 * @returns {number} 1 when every run reports the same lines, 0 when no two share one
 */
export function getConsistencyNumber(locationListByRunList) {
  const overlapNumberList = locationListByRunList.flatMap((firstList, indexInteger) => locationListByRunList.slice(indexInteger + 1).map((secondList) => {
    const unionLocationSet = new Set([...firstList, ...secondList]);
    return unionLocationSet.size ? firstList.filter((locationString) => secondList.includes(locationString)).length / unionLocationSet.size : 1;
  }));
  return overlapNumberList.reduce((sumNumber, overlapNumber) => sumNumber + overlapNumber, 0) / overlapNumberList.length;
}
