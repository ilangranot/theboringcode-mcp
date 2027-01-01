// POST /review: a unified diff in, the Torah review out as plain text (empty when clean). For hooks and CI (who may call it: src/sign_in/review_sign_in.js); kept 30 days: the diff's size and the findings, which can name parts of the code; never the diff itself.
import { getReviewFindingList, getReviewReportString } from "./torah_review.js";
import { addInteractionDataPoint } from "./agent_analytics.js";
import { getRuleCoverageDict } from "../decisions/graph_agent.js";
import { getReceivedPromptString } from "../session_log/received_prompt.js";

const MAX_DIFF_BYTE_INTEGER = 1000000;
const HEADER_DICT = { "Access-Control-Allow-Origin": "*", "Content-Type": "text/plain; charset=utf-8" };

/**
 * Reviews the diff in the request body against the Torah.
 *
 * @param {Request} request a POST with the diff as its body
 * @param {object} workerEnvironment Worker env with the AGENT_ANALYTICS binding
 * @param {object} [sessionDict] the session's log entry: says whether the call is ours, and gets the caller, outcome, path and the diff's size
 * @param {string} [callerString] who sent it, for the log
 * @returns {Promise<Response>} 200 with the findings (empty body when clean), 405 for non-POST, 413 for a diff over 1 MB
 */
export async function getReviewResponse(request, workerEnvironment, sessionDict, callerString = "anonymous") {
  if (request.method !== "POST") return new Response("POST a unified diff (e.g. `git diff`) to review it against the Torah.\n", { status: 405, headers: { ...HEADER_DICT, Allow: "POST" } });
  const diffString = await request.text();
  if (diffString.length > MAX_DIFF_BYTE_INTEGER) return new Response("Diff too large: review at most 1 MB at a time.\n", { status: 413, headers: HEADER_DICT });
  const startMillisecondInteger = Date.now();
  const reviewFindingList = getReviewFindingList(diffString);
  const reportString = getReviewReportString(reviewFindingList);
  const { coverageString, decisionPathString } = getRuleCoverageDict(workerEnvironment, reviewFindingList);
  if (sessionDict) Object.assign(sessionDict, { decisionPathString, promptString: getReceivedPromptString("", diffString), answerString: reportString, reviewFindingCountInteger: reviewFindingList.length, isCleanReview: reviewFindingList.length === 0, isPullRequestReview: false });
  addInteractionDataPoint(workerEnvironment, { surfaceString: "review", toolString: "review", callerString, outcomeString: "tool", coverageString, startMillisecondInteger, sessionDict });
  return new Response(reportString, { headers: HEADER_DICT });
}
