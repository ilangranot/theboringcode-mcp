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
  "/mcp": async (request, env, ctx) => getMcpResponse(request, await getAnonymousEnv(env), null, ctx.sessionDict),
  "/review": (request, env, ctx) => getReviewResponse(request, env, ctx.sessionDict),
  [ACCOUNT_MCP_PATH_STRING]: getAccountMcpServerResponse,
  [`/.well-known/oauth-protected-resource${ACCOUNT_MCP_PATH_STRING}`]: getAccountMcpServerResponse,
  "/": (request, env) => Response.redirect(env.SITE_ORIGIN, 302),
};

export default {
  async fetch(request, env, ctx) {
    const response = await getLoggedResponse(request, env, ctx, {
      getResponse: () => getRoutedResponse(request, env, ctx),
      getVisitorDict: () => getVisitorDict(request, env, ctx),
    });
    const unindexedResponse = new Response(response.body, response);
    unindexedResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    return unindexedResponse;
  },
};

function getRoutedResponse(request, env, ctx) {
  const url = new URL(request.url);
  if (isUnencryptedRequest(url, env)) return getHttpsRedirectResponse(url);
  const routeHandler = ROUTE_HANDLER_DICT[url.pathname];
  return routeHandler ? routeHandler(request, env, ctx) : new Response("Not found. The MCP server is at /mcp.\n", { status: 404 });
}

function isUnencryptedRequest(url, env) {
  return url.protocol === "http:" && url.host === new URL(env.MCP_ORIGIN).host;
}

function getHttpsRedirectResponse(url) {
  const httpsUrl = new URL(url);
  httpsUrl.protocol = "https:";
  // 308, not 301: the client repeats its POST as a POST.
  return Response.redirect(httpsUrl.toString(), 308);
}

async function getAnonymousEnv(env) {
  return { ...env, ANTHROPIC_API_KEY: await env.ACCOUNT.getAnonymousApiKeyString() };
}

function getAccountMcpServerResponse(request, env, ctx) {
  const originString = new URL(request.url).origin;
  if (![env.MCP_ORIGIN, env.SITE_ORIGIN].includes(originString)) return new Response("Not found.\n", { status: 404 });
  return getAccountMcpServer(originString, env.SITE_ORIGIN).fetch(request, env, ctx);
}

function getAccountMcpServer(originString, siteOriginString) {
  return accountMcpServerDict[originString] ??= new OAuthResourceServer({
    resourceMetadata: { resource: `${originString}${ACCOUNT_MCP_PATH_STRING}`, authorization_servers: [siteOriginString] },
    requiredScopes: ["mcp"],
    validateToken: getTokenValidator,
    handler: { fetch: getAccountMcpResponse },
  });
}

function getTokenValidator(env) {
  return (resourceString, tokenString) => env.ACCOUNT.validateToken(resourceString, tokenString);
}

async function getAccountMcpResponse(request, env, ctx) {
  const accountDict = await env.ACCOUNT.getAccountDict(ctx.props.userIdInteger);
  if (!accountDict) return new Response("This account was deleted. Connect again.", { status: 401 });
  return getMcpResponse(request, env, accountDict, ctx.sessionDict);
}

async function getVisitorDict(request, env, ctx) {
  const userIdInteger = ctx.props?.userIdInteger ?? null;
  // The body was already read, so a bodiless copy carries the headers over.
  const headerOnlyRequest = new Request(request.url, { headers: request.headers });
  return { userIdInteger, visitorKeyString: await env.ACCOUNT.getVisitorKeyString(headerOnlyRequest, userIdInteger) };
}
