// Signing in to the MCP server with OAuth: a call without a token gets 401 and the address of the website's sign-in server, so the agent opens it when it connects.
// A person's token is the website's to check; a machine's token is checked here (machine_token.js).
import { OAuthResourceServer } from "@cloudflare/workers-oauth-provider";
import { getMcpResponse } from "../agent/mcp_server.js";
import { getMachineDict } from "./machine_token.js";

const signInServerByResourceDict = {};

/**
 * Tells whether /mcp and /review need an account. /mcp/account always does.
 *
 * @param {object} workerEnvironment Worker env with SIGN_IN_REQUIRED
 * @returns {boolean} true when the setting is "on"
 */
export function isSignInRequired(workerEnvironment) {
  return workerEnvironment.SIGN_IN_REQUIRED === "on";
}

/**
 * Answers a signed-in MCP request, or tells the agent where to sign in; also serves the address's sign-in metadata.
 *
 * @param {Request} request the HTTP request
 * @param {object} workerEnvironment Worker env with the ACCOUNT binding, ANTHROPIC_API_KEY, MCP_ORIGIN and SITE_ORIGIN
 * @param {ExecutionContext} executionContext the request's context, which gets the token's props
 * @param {string} mcpPathString "/mcp" or "/mcp/account"
 * @returns {Promise<Response>} the MCP response or the metadata; 401 without a valid token, 404 on another host
 */
export async function getSignedInMcpResponse(request, workerEnvironment, executionContext, mcpPathString) {
  const originString = new URL(request.url).origin;
  if (![workerEnvironment.MCP_ORIGIN, workerEnvironment.SITE_ORIGIN].includes(originString)) return new Response("Not found.\n", { status: 404 });
  return getSignInServer(`${originString}${mcpPathString}`, workerEnvironment.SITE_ORIGIN).fetch(request, workerEnvironment, executionContext);
}

function getSignInServer(resourceString, siteOriginString) {
  return signInServerByResourceDict[resourceString] ??= new OAuthResourceServer({
    resourceMetadata: { resource: resourceString, authorization_servers: [siteOriginString] },
    requiredScopes: ["mcp"],
    validateToken: getTokenValidator,
    handler: { fetch: getCallerMcpResponse },
  });
}

function getTokenValidator(workerEnvironment) {
  return async (resourceString, tokenString) => await getMachineValidationDict(workerEnvironment, tokenString) ?? workerEnvironment.ACCOUNT.validateToken(resourceString, tokenString);
}

async function getMachineValidationDict(workerEnvironment, tokenString) {
  const machineDict = await getMachineDict(workerEnvironment, tokenString);
  return machineDict && { props: { machineIdString: machineDict.machineIdString }, audience: machineDict.audienceString, expiresAt: machineDict.expiresSecondInteger, scope: ["mcp"], clientId: machineDict.machineIdString };
}

async function getCallerMcpResponse(request, workerEnvironment, executionContext) {
  const { machineIdString, userIdInteger } = executionContext.props;
  const accountDict = machineIdString ? { machineIdString } : await workerEnvironment.ACCOUNT.getAccountDict(userIdInteger);
  if (!accountDict) return new Response("This account was deleted. Connect again.", { status: 401 });
  return getMcpResponse(request, workerEnvironment, accountDict, executionContext.sessionDict);
}
