// theboringcode.dev's MCP server: /mcp and /mcp/account (always signed in) for agents, and /review (POST a diff) for hooks and CI. SIGN_IN_REQUIRED "on" makes /mcp and /review need an account too.
// The website (github.com/ilangranot/theboringcode-dev) keeps accounts, sign-in and every secret; this Worker asks its AccountService over a private Service Binding.
// The website also passes its old addresses, theboringcode.dev/mcp and /review, to this Worker, so a request's host can be either one.
import { getMcpResponse } from "./agent/mcp_server.js";
import { getReviewResponse } from "./agent/review_endpoint.js";
import { getLoggedResponse } from "./session_log/session_log.js";
import { getSignedInMcpResponse, isSignInRequired } from "./sign_in/mcp_sign_in.js";
import { getSignedInReviewResponse } from "./sign_in/review_sign_in.js";

const MCP_PATH_STRING = "/mcp";
const ACCOUNT_MCP_PATH_STRING = "/mcp/account";
const METADATA_PATH_PREFIX_STRING = "/.well-known/oauth-protected-resource";
const ACCOUNT_ROUTE_HANDLER_DICT = {
  [ACCOUNT_MCP_PATH_STRING]: getAccountPathResponse,
  [`${METADATA_PATH_PREFIX_STRING}${ACCOUNT_MCP_PATH_STRING}`]: getAccountPathResponse,
  "/": (request, workerEnvironment) => Response.redirect(workerEnvironment.SITE_ORIGIN, 302),
};
const OPEN_ROUTE_HANDLER_DICT = {
  ...ACCOUNT_ROUTE_HANDLER_DICT,
  [MCP_PATH_STRING]: async (request, workerEnvironment, executionContext) => getMcpResponse(request, await getEnvWithOurKey(workerEnvironment), null, executionContext.sessionDict),
  "/review": (request, workerEnvironment, executionContext) => getReviewResponse(request, workerEnvironment, executionContext.sessionDict),
};
const SIGN_IN_ROUTE_HANDLER_DICT = {
  ...ACCOUNT_ROUTE_HANDLER_DICT,
  [MCP_PATH_STRING]: getSignedInPathResponse,
  [`${METADATA_PATH_PREFIX_STRING}${MCP_PATH_STRING}`]: getSignedInPathResponse,
  "/review": getSignedInReviewResponse,
};

export default {
  async fetch(request, workerEnvironment, executionContext) {
    const resultResponse = await getLoggedResponse(request, workerEnvironment, executionContext, {
      getResponse: () => getRoutedResponse(request, workerEnvironment, executionContext),
      getVisitorDict: () => getVisitorDict(request, workerEnvironment, executionContext),
    });
    const unindexedResponse = new Response(resultResponse.body, resultResponse);
    unindexedResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    return unindexedResponse;
  },
};

function getRoutedResponse(request, workerEnvironment, executionContext) {
  const requestUrl = new URL(request.url);
  if (isUnencryptedRequest(requestUrl, workerEnvironment)) return getHttpsRedirectResponse(requestUrl);
  const routeHandler = (isSignInRequired(workerEnvironment) ? SIGN_IN_ROUTE_HANDLER_DICT : OPEN_ROUTE_HANDLER_DICT)[requestUrl.pathname];
  return routeHandler ? routeHandler(request, workerEnvironment, executionContext) : new Response("Not found. The MCP server is at /mcp.\n", { status: 404 });
}

function isUnencryptedRequest(requestUrl, workerEnvironment) {
  return requestUrl.protocol === "http:" && requestUrl.host === new URL(workerEnvironment.MCP_ORIGIN).host;
}

function getHttpsRedirectResponse(requestUrl) {
  const httpsUrl = new URL(requestUrl);
  httpsUrl.protocol = "https:";
  // 308, not 301: the client repeats its POST as a POST.
  return Response.redirect(httpsUrl.toString(), 308);
}

async function getAccountPathResponse(request, workerEnvironment, executionContext) {
  return getSignedInMcpResponse(request, await getEnvWithOurKey(workerEnvironment), executionContext, ACCOUNT_MCP_PATH_STRING);
}

async function getSignedInPathResponse(request, workerEnvironment, executionContext) {
  return getSignedInMcpResponse(request, await getEnvWithOurKey(workerEnvironment), executionContext, MCP_PATH_STRING);
}

async function getEnvWithOurKey(workerEnvironment) {
  return { ...workerEnvironment, ANTHROPIC_API_KEY: await workerEnvironment.ACCOUNT.getAnonymousApiKeyString() };
}

async function getVisitorDict(request, workerEnvironment, executionContext) {
  const userIdInteger = executionContext.props?.userIdInteger ?? null;
  // The body was already read, so a bodiless copy carries the headers over.
  const headerOnlyRequest = new Request(request.url, { headers: request.headers });
  return { userIdInteger, visitorKeyString: await workerEnvironment.ACCOUNT.getVisitorKeyString(headerOnlyRequest, userIdInteger) };
}
