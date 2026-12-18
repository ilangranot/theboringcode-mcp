// POST /review: a unified diff in, the Torah review out as plain text (empty when clean). For hooks and CI; nothing is stored.
import { getReviewFindingList, getReviewReportString } from "./torah_review.js";

const MAX_DIFF_BYTE_INTEGER = 1000000;
const HEADER_DICT = { "Access-Control-Allow-Origin": "*", "Content-Type": "text/plain; charset=utf-8" };

/**
 * Reviews the diff in the request body against the Torah.
 *
 * @param {Request} request a POST with the diff as its body
 * @returns {Promise<Response>} 200 with the findings (empty body when clean), 405 for non-POST, 413 for a diff over 1 MB
 */
export async function getReviewResponse(request) {
  if (request.method !== "POST") return new Response("POST a unified diff (e.g. `git diff`) to review it against the Torah.\n", { status: 405, headers: { ...HEADER_DICT, Allow: "POST" } });
  const diffString = await request.text();
  if (diffString.length > MAX_DIFF_BYTE_INTEGER) return new Response("Diff too large: review at most 1 MB at a time.\n", { status: 413, headers: HEADER_DICT });
  return new Response(getReviewReportString(getReviewFindingList(diffString)), { headers: HEADER_DICT });
}
