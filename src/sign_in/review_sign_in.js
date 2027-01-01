// Signing in to /review: the hook and the GitHub Action have no browser, so they send the review token their user made on /account; our own machines send Auth0's.
import { getReviewResponse } from "../agent/review_endpoint.js";
import { getMachineDict } from "./machine_token.js";

/**
 * Reviews a diff for an account or for one of our machines.
 *
 * @param {Request} request a POST with the diff as its body and the token as its bearer token
 * @param {object} workerEnvironment Worker env with the ACCOUNT binding, MCP_ORIGIN and SITE_ORIGIN
 * @param {ExecutionContext} executionContext the request's context, which gets the account's id for the log
 * @returns {Promise<Response>} the review; 401 without a valid token, saying where to get one
 */
export async function getSignedInReviewResponse(request, workerEnvironment, executionContext) {
  const tokenString = request.headers.get("authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
  const userIdInteger = tokenString ? await workerEnvironment.ACCOUNT.getUserIdIntegerByReviewToken(tokenString) : null;
  if (userIdInteger) {
    executionContext.props = { userIdInteger };
    return getReviewResponse(request, workerEnvironment, executionContext.sessionDict, "review_token");
  }
  if (tokenString && await getMachineDict(workerEnvironment, tokenString)) return getReviewResponse(request, workerEnvironment, executionContext.sessionDict, "machine");
  return new Response(`theboringcode.dev did not review this change: reviews need a free account now. Tell your user: make a review token at ${workerEnvironment.SITE_ORIGIN}/account#review-token and save it as the environment variable TBC_TOKEN.\n`,
    { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*", "WWW-Authenticate": "Bearer" } });
}
