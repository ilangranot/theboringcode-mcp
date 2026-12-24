// The website's AccountService, with one account and one token that is only valid on mcp.theboringcode.dev.
import { WorkerEntrypoint } from "cloudflare:workers";

export default { fetch: () => new Response("stub") };

/** The stubbed account side. */
export class AccountService extends WorkerEntrypoint {
  validateToken(resourceString, tokenString) {
    if (tokenString !== "good-token" || resourceString !== "https://mcp.theboringcode.dev/mcp/account") return null;
    return { props: { userIdInteger: 7 }, audience: resourceString, expiresAt: Math.floor(Date.now() / 1000) + 60, scope: ["mcp"], userId: "7", clientId: "test-client" };
  }

  getAccountDict(userIdInteger) {
    return { userIdInteger, usernameString: "stub_user", apiKeyString: null, trialApiKeyString: null };
  }

  getAnonymousApiKeyString() {
    return null;
  }

  getVisitorKeyString(request, userIdInteger) {
    return userIdInteger ? `user:${userIdInteger}` : "anon:stub";
  }
}
