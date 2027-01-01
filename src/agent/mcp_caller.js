// Who is calling the MCP server, and whose key pays: an account's own key, its free trial, or our key within its daily limit.
const SITE_URL_STRING = "https://theboringcode.dev";
// Free-fallback mode: no API key, or over the rate limit. Answers come from the deterministic review only, at no cost.
const FREE_FALLBACK_NOTE_STRING = "(free-fallback mode: deterministic review only)";

/**
 * Describes the caller of an MCP request.
 *
 * @param {Request} request the HTTP request
 * @param {object} workerEnvironment Worker env with ANTHROPIC_API_KEY, our own key
 * @param {{userIdInteger: number, usernameString: string, apiKeyString: string|null, trialApiKeyString: string|null}|{machineIdString: string}|null} [accountDict] the signed-in account or machine; null or omit for anonymous
 * @returns {{rateKeyString: string, callerString: string, isOurKey: boolean, apiKeyString: string|null, userIdInteger?: number, trialUserIdInteger?: number|null, fallbackNoteString: string}} what the tools need to know about it
 */
export function getCallerDict(request, workerEnvironment, accountDict) {
  const ourKeyDict = { isOurKey: true, apiKeyString: workerEnvironment.ANTHROPIC_API_KEY, fallbackNoteString: FREE_FALLBACK_NOTE_STRING };
  if (!accountDict) return { ...ourKeyDict, rateKeyString: request.headers.get("cf-connecting-ip") || "unknown", callerString: "anonymous" };
  if (accountDict.machineIdString) return { ...ourKeyDict, rateKeyString: `machine:${accountDict.machineIdString}`, callerString: "machine" };
  return getAccountCallerDict(workerEnvironment, accountDict);
}

function getAccountCallerDict(workerEnvironment, { userIdInteger, usernameString, apiKeyString: ownApiKeyString, trialApiKeyString }) {
  const apiKeyString = ownApiKeyString || trialApiKeyString || workerEnvironment.ANTHROPIC_API_KEY;
  return {
    rateKeyString: `user:${userIdInteger}`,
    callerString: ownApiKeyString ? "own_key" : trialApiKeyString ? "trial" : "no_key",
    apiKeyString,
    isOurKey: !ownApiKeyString,
    userIdInteger,
    trialUserIdInteger: !ownApiKeyString && trialApiKeyString ? userIdInteger : null,
    fallbackNoteString: apiKeyString
      ? "(free-fallback mode: the Anthropic key didn't answer; deterministic review only)"
      : `(free-fallback mode: ${usernameString} has no Anthropic key saved and no free trial left; add a key at ${SITE_URL_STRING}/account)`,
  };
}
