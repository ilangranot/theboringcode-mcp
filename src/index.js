// theboringcode.dev's MCP server: /mcp (anonymous) and /mcp/account (signed in) for agents, and /review (POST a diff) for hooks and CI.
// The website (github.com/ilangranot/theboringcode-dev) keeps accounts, sign-in and every secret; this Worker asks its AccountService over a private Service Binding.
// The website also passes its old addresses, theboringcode.dev/mcp and /review, to this Worker, so a request's host can be either one.
import { OAuthResourceServer } from "@cloudflare/workers-oauth-provider";
import { getMcpResponse } from "./agent/mcp_server.js";
import { getReviewResponse } from "./agent/review_endpoint.js";
import { getLoggedResponse } from "./session_log/session_log.js";

const ACCOUNT_MCP_PATH_STRING = "/mcp/account";
const accountMcpServerDict = {};
const ROUTE_HANDLER_DICT = {
  "/mcp": async (request, workerEnvironment, executionContext) => getMcpResponse(request, await getAnonymousEnv(workerEnvironment), null, executionContext.sessionDict),
  "/review": (request, workerEnvironment, executionContext) => getReviewResponse(request, workerEnvironment, executionContext.sessionDict),
  [ACCOUNT_MCP_PATH_STRING]: getAccountMcpServerResponse,
  [`/.well-known/oauth-protected-resource${ACCOUNT_MCP_PATH_STRING}`]: getAccountMcpServerResponse,
  "/": (request, workerEnvironment) => Response.redirect(workerEnvironment.SITE_ORIGIN, 302),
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
  const routeHandler = ROUTE_HANDLER_DICT[requestUrl.pathname];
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

async function getAnonymousEnv(workerEnvironment) {
  return { ...workerEnvironment, ANTHROPIC_API_KEY: await workerEnvironment.ACCOUNT.getAnonymousApiKeyString() };
}

function getAccountMcpServerResponse(request, workerEnvironment, executionContext) {
  const originString = new URL(request.url).origin;
  if (![workerEnvironment.MCP_ORIGIN, workerEnvironment.SITE_ORIGIN].includes(originString)) return new Response("Not found.\n", { status: 404 });
  return getAccountMcpServer(originString, workerEnvironment.SITE_ORIGIN).fetch(request, workerEnvironment, executionContext);
}

function getAccountMcpServer(originString, siteOriginString) {
  return accountMcpServerDict[originString] ??= new OAuthResourceServer({
    resourceMetadata: { resource: `${originString}${ACCOUNT_MCP_PATH_STRING}`, authorization_servers: [siteOriginString] },
    requiredScopes: ["mcp"],
    validateToken: getTokenValidator,
    handler: { fetch: getAccountMcpResponse },
  });
}

function getTokenValidator(workerEnvironment) {
  return (resourceString, tokenString) => workerEnvironment.ACCOUNT.validateToken(resourceString, tokenString);
}

async function getAccountMcpResponse(request, workerEnvironment, executionContext) {
  const accountDict = await workerEnvironment.ACCOUNT.getAccountDict(executionContext.props.userIdInteger);
  if (!accountDict) return new Response("This account was deleted. Connect again.", { status: 401 });
  return getMcpResponse(request, workerEnvironment, accountDict, executionContext.sessionDict);
}

async function getVisitorDict(request, workerEnvironment, executionContext) {
  const userIdInteger = executionContext.props?.userIdInteger ?? null;
  // The body was already read, so a bodiless copy carries the headers over.
  const headerOnlyRequest = new Request(request.url, { headers: request.headers });
  return { userIdInteger, visitorKeyString: await workerEnvironment.ACCOUNT.getVisitorKeyString(headerOnlyRequest, userIdInteger) };
}
