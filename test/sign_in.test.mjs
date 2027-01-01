// SIGN_IN_REQUIRED "on": an agent signs in when it connects to /mcp, the hook and CI send a review token, and our machines send Auth0's token. A stand-in signs the machine tokens as Auth0 does.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { getConnectedClient, getStartedAccountWorker, getStartedWorkerByHost, getToolTextString } from "./started_worker.mjs";

const MCP_ORIGIN_STRING = "https://mcp.theboringcode.dev";
const MCP_URL_STRING = `${MCP_ORIGIN_STRING}/mcp`;
const METADATA_URL_STRING = `${MCP_ORIGIN_STRING}/.well-known/oauth-protected-resource/mcp`;
const DIFF_STRING = "--- /dev/null\n+++ b/a.py\n@@ -0,0 +1 @@\n+paid = False\n";
const MACHINE_CLAIM_DICT = { gty: "client-credentials", azp: "test-machine" };
let accountWorker;
let mcpWorker;
let issuerServer;
let issuerString;
let machineKeyPair;

before(async () => {
  machineKeyPair = await generateKeyPair("RS256");
  const publicKeyDict = { ...await exportJWK(machineKeyPair.publicKey), kid: "test-key", alg: "RS256", use: "sig" };
  issuerServer = createServer((request, response) => response.setHeader("Content-Type", "application/json").end(JSON.stringify(request.url === "/.well-known/jwks.json" ? { keys: [publicKeyDict] } : {}))).listen(0, "127.0.0.1");
  await once(issuerServer, "listening");
  issuerString = `http://127.0.0.1:${issuerServer.address().port}/`;
  accountWorker = await getStartedAccountWorker();
  mcpWorker = await getStartedWorkerByHost("mcp.theboringcode.dev", { settingDict: { SIGN_IN_REQUIRED: "on", MACHINE_TOKEN_ISSUER: issuerString } });
});
after(() => Promise.all([accountWorker?.dispose(), mcpWorker?.dispose(), issuerServer?.close()]));

test("without a token /mcp answers 401 and points at its own metadata, whose resource is the address itself", async () => {
  const mcpResponse = await getMcpResponseForToken();
  assert.equal(mcpResponse.status, 401);
  assert.ok(mcpResponse.headers.get("www-authenticate").includes(`resource_metadata="${METADATA_URL_STRING}"`));
  const resourceDict = await (await mcpWorker.fetch(METADATA_URL_STRING)).json();
  assert.deepEqual([resourceDict.resource, resourceDict.authorization_servers], [MCP_URL_STRING, ["https://theboringcode.dev"]]);
});

test("an account's token works on the address it was issued for, and only there", async () => {
  for (const [pathString, tokenString, otherTokenString] of [["/mcp", "connect-token", "good-token"], ["/mcp/account", "good-token", "connect-token"]]) {
    const mcpClient = await getConnectedClient(mcpWorker, `${MCP_ORIGIN_STRING}${pathString}`, tokenString);
    assert.match(await getToolTextString(mcpClient, "review_code_changes", { diff: "" }), /stub_user has no Anthropic key saved/);
    await mcpClient.close();
    assert.equal((await getMcpResponseForToken(otherTokenString, pathString)).status, 401);
  }
});

test("a machine's token opens /mcp and /review, but no account", async () => {
  const tokenString = await getMachineTokenString();
  const mcpClient = await getConnectedClient(mcpWorker, MCP_URL_STRING, tokenString);
  assert.match(await getToolTextString(mcpClient, "review_code_changes", { diff: DIFF_STRING }), /a\.py:1 /);
  await mcpClient.close();
  assert.match(await (await getReviewResponse(tokenString)).text(), /^- a\.py:1 /m);
  assert.equal((await getMcpResponseForToken(tokenString, "/mcp/account")).status, 401);
});

test("a token for another server, an expired one, a person's, one from another issuer and one with another key are refused", async () => {
  const otherKeyPair = await generateKeyPair("RS256");
  const refusedTokenStringList = await Promise.all([
    getMachineTokenString({ audienceString: "https://other.example/mcp" }),
    getMachineTokenString({ expiresSecondInteger: Math.floor(Date.now() / 1000) - 60 }),
    getMachineTokenString({ claimDict: { azp: "test-machine" } }),
    getMachineTokenString({ tokenIssuerString: "https://other.example/" }),
    getMachineTokenString({ signingKey: otherKeyPair.privateKey }),
  ]);
  for (const tokenString of refusedTokenStringList) {
    assert.equal((await getMcpResponseForToken(tokenString)).status, 401);
    assert.equal((await getReviewResponse(tokenString)).status, 401);
  }
});

test("/review works with a review token; without one it says where to get it", async () => {
  assert.match(await (await getReviewResponse("tbc_good")).text(), /^- a\.py:1 /m);
  for (const tokenString of [undefined, "tbc_made_up"]) {
    const refusedResponse = await getReviewResponse(tokenString);
    assert.equal(refusedResponse.status, 401);
    assert.match(await refusedResponse.text(), /did not review this change[\s\S]*https:\/\/theboringcode\.dev\/account#review-token[\s\S]*TBC_TOKEN/);
  }
});

function getMcpResponseForToken(tokenString, pathString = "/mcp") {
  return mcpWorker.fetch(`${MCP_ORIGIN_STRING}${pathString}`, { method: "POST", headers: getAuthorizationDict(tokenString), body: "{}" });
}

function getReviewResponse(tokenString) {
  return mcpWorker.fetch(`${MCP_ORIGIN_STRING}/review`, { method: "POST", headers: getAuthorizationDict(tokenString), body: DIFF_STRING });
}

function getAuthorizationDict(tokenString) {
  return tokenString ? { Authorization: `Bearer ${tokenString}` } : {};
}

function getMachineTokenString({ audienceString = MCP_URL_STRING, expiresSecondInteger = Math.floor(Date.now() / 1000) + 60, claimDict = MACHINE_CLAIM_DICT, tokenIssuerString = issuerString, signingKey = machineKeyPair.privateKey } = {}) {
  return new SignJWT(claimDict).setProtectedHeader({ alg: "RS256", kid: "test-key" }).setIssuer(tokenIssuerString).setAudience(audienceString).setExpirationTime(expiresSecondInteger).sign(signingKey);
}
