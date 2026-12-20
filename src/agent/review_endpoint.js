// POST /review: a unified diff in, the Torah review out as plain text (empty when clean). For hooks and CI; nothing is stored.
import { getReviewFindingList, getReviewReportString } from "./torah_review.js";
import { addInteractionDataPoint } from "./agent_analytics.js";

const MAX_DIFF_BYTE_INTEGER = 1000000;
const HEADER_DICT = { "Access-Control-Allow-Origin": "*", "Content-Type": "text/plain; charset=utf-8" };

/**
 * Reviews the diff in the request body against the Torah.
 *
 * @param {Request} request a POST with the diff as its body
 * @param {object} env Worker env with the AGENT_ANALYTICS binding
 * @param {object} [sessionDict] the session's log entry: says whether the call is ours, and gets the caller and outcome
 * @returns {Promise<Response>} 200 with the findings (empty body when clean), 405 for non-POST, 413 for a diff over 1 MB
 */
export async function getReviewResponse(request, env, sessionDict) {
  if (request.method !== "POST") return new Response("POST a unified diff (e.g. `git diff`) to review it against the Torah.\n", { status: 405, headers: { ...HEADER_DICT, Allow: "POST" } });
  const diffString = await request.text();
  if (diffString.length > MAX_DIFF_BYTE_INTEGER) return new Response("Diff too large: review at most 1 MB at a time.\n", { status: 413, headers: HEADER_DICT });
  const startMillisecondInteger = Date.now();
  const reviewFindingList = getReviewFindingList(diffString);
  const reportString = getReviewReportString(reviewFindingList);
  if (sessionDict) Object.assign(sessionDict, { reviewFindingCountInteger: reviewFindingList.length, isCleanReview: reviewFindingList.length === 0, isPullRequestReview: false });
  addInteractionDataPoint(env, { surfaceString: "review", toolString: "review", callerString: "anonymous", outcomeString: "tool", startMillisecondInteger, sessionDict });
  return new Response(reportString, { headers: HEADER_DICT });
}
