// Our own machines (the contributions' runner, the live checks, our pull request reviews) have no account: Auth0 gives them a short-lived token for this server (OAuth client credentials).
// Auth0 signs each token, so this Worker checks it with Auth0's public keys and holds no secret.
import { createRemoteJWKSet, jwtVerify } from "jose";

const keySetByIssuerDict = {};

/**
 * Checks a machine's token.
 *
 * @param {object} workerEnvironment Worker env with MCP_ORIGIN and MACHINE_TOKEN_ISSUER, e.g. "https://our-tenant.us.auth0.com/"; without an issuer no machine gets in
 * @param {string} tokenString the bearer token
 * @returns {Promise<{machineIdString: string, audienceString: string, expiresSecondInteger: number}|null>} the machine, or null when Auth0 didn't sign the token for a machine and this server, or it expired
 */
export async function getMachineDict(workerEnvironment, tokenString) {
  const { MACHINE_TOKEN_ISSUER: issuerString, MCP_ORIGIN: mcpOriginString } = workerEnvironment;
  if (!issuerString) return null;
  const audienceString = `${mcpOriginString}/mcp`;
  const verifiedDict = await jwtVerify(tokenString, getKeySet(issuerString), { issuer: issuerString, audience: audienceString, algorithms: ["RS256"], requiredClaims: ["exp"] }).catch(() => null);
  if (verifiedDict?.payload.gty !== "client-credentials") return null;
  return { machineIdString: verifiedDict.payload.azp, audienceString, expiresSecondInteger: verifiedDict.payload.exp };
}

function getKeySet(issuerString) {
  return keySetByIssuerDict[issuerString] ??= createRemoteJWKSet(new URL(".well-known/jwks.json", issuerString));
}
