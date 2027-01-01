// The website's AccountService, with one account: a token for each address of mcp.theboringcode.dev, valid only there, and a review token.
import { WorkerEntrypoint } from "cloudflare:workers";

const TOKEN_BY_RESOURCE_DICT = { "https://mcp.theboringcode.dev/mcp/account": "good-token", "https://mcp.theboringcode.dev/mcp": "connect-token" };

export default { fetch: () => new Response("stub") };

/** The stubbed account side. */
export class AccountService extends WorkerEntrypoint {
  validateToken(resourceString, tokenString) {
    if (tokenString !== TOKEN_BY_RESOURCE_DICT[resourceString]) return null;
    return { props: { userIdInteger: 7 }, audience: resourceString, expiresAt: Math.floor(Date.now() / 1000) + 60, scope: ["mcp"], userId: "7", clientId: "test-client" };
  }

  getAccountDict(userIdInteger) {
    return { userIdInteger, usernameString: "stub_user", apiKeyString: null, trialApiKeyString: null };
  }

  getUserIdIntegerByReviewToken(tokenString) {
    return tokenString === "tbc_good" ? 7 : null;
  }

  getAnonymousApiKeyString() {
    return null;
  }

  getVisitorKeyString(request, userIdInteger) {
    return userIdInteger ? `user:${userIdInteger}` : "anon:stub";
  }
}
