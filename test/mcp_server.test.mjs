// MCP tools: pull request URLs merged with what the agent sent, `message` passed through, and TBC's memory per signed-in user (GitHub and the agent stubbed, D1 on SQLite).
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { getSqliteD1Dict } from "./sqlite_d1.mjs";

// The real regex, from a copy of the module the mock below does not replace.
const { PULL_REQUEST_URL_REGEX } = await import("../src/agent/github_pull_request.js?unmocked");
let agentCallDict;
let agentMessageString;
let agentModelString;
let agentMemoryString;
let agentJiraIssueString;
let jiraLookupList = [];
mock.module("../src/sparql/sparql_endpoint.js", { namedExports: { getTorahStore: async () => null } });
mock.module("../src/agent/torah_source.js", { namedExports: { getMatchingRuleString: async () => "The closest rules.", getPrincipleDictList: async () => [], getSparqlResultJsonString: async () => "{}", getTorahMarkdownString: async () => "# The Torah" } });
mock.module("../src/agent/torah_agent.js", { namedExports: { CONTEXT_WINDOW_TOKEN_INTEGER: 1000000, getAgentReplyDict: async (workerEnvironment, { messageString, modelString, diffString, fileDictList, memoryString, jiraIssueString }) => {
  agentModelString = modelString;
  agentCallDict = { diffString, fileDictList };
  agentMessageString = messageString;
  agentMemoryString = memoryString;
  agentJiraIssueString = jiraIssueString;
  return { replyString: "Reviewed.", usage: { output_tokens: 1000000, cost_microdollar: 500000 } };
} } });
// Only user 7 has connected Jira.
const getJiraIssueString = async (userIdInteger, issueKeyString) => {
  jiraLookupList.push([userIdInteger, issueKeyString]);
  return userIdInteger === 7 && issueKeyString !== "IC-404" ? `${issueKeyString}: the story` : "";
};
let tokenStringList = [];
// Only user 1 has a GitHub token (user 2 has none).
const getGithubAccessTokenString = async (userIdInteger) => { if (userIdInteger === 3) throw new Error("GitHub could not refresh your token right now; try again."); return userIdInteger === 1 ? "ghu_for_1" : null; };
mock.module("../src/agent/github_pull_request.js", { namedExports: { PULL_REQUEST_URL_REGEX, getPullRequestDict: async (pullRequestUrlString, tokenString) => {
  tokenStringList.push(tokenString);
  if (pullRequestUrlString.endsWith("/pull/404")) throw new Error("The pull request could not be read");
  if (pullRequestUrlString.endsWith("/pull/7") && tokenString !== "ghu_for_1") throw new Error("The pull request could not be read");
  return { diffString: "pr diff", fileDictList: [{ pathString: "a.js", contentString: "from pr" }, { pathString: "b.js", contentString: "from pr" }] };
} } });
const { getMcpResponse } = await import("../src/agent/mcp_server.js");

const { testDatabase, DB: testDatabaseBinding } = getSqliteD1Dict();
const getAccountDict = (userIdInteger) => ({ userIdInteger, usernameString: "u", apiKeyString: "sk-ant-x", trialApiKeyString: null });
const testWorkerEnvironment = { ANTHROPIC_API_KEY: "sk-ant-test-key", DB: testDatabaseBinding, ACCOUNT: { getBedrockApiKeyString: async () => null, getGithubAccessTokenString, getJiraIssueString } };

async function getConnectedClient(accountDict = null) {
  const mcpClient = new Client({ name: "test", version: "1.0.0" });
  await mcpClient.connect(new StreamableHTTPClientTransport(new URL("https://theboringcode.dev/mcp"), { fetch: (requestUrl, requestOptionsDict) => getMcpResponse(new Request(requestUrl, requestOptionsDict), testWorkerEnvironment, accountDict) }));
  return mcpClient;
}

test("review_code_changes with only a pullRequestUrl sends the pull request's diff and files to the agent", async () => {
  const mcpClient = await getConnectedClient();
  const toolResultDict = await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://github.com/octo/repo/pull/12" } });
  assert.equal(toolResultDict.content[0].text, "Reviewed.");
  assert.deepEqual(agentCallDict, { diffString: "pr diff", fileDictList: [{ pathString: "a.js", contentString: "from pr" }, { pathString: "b.js", contentString: "from pr" }] });
  await mcpClient.close();
});

test("a pull request merges after the diff and files the agent sent; the agent's file wins", async () => {
  const mcpClient = await getConnectedClient();
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "Hi", diff: "own diff", files: [{ pathString: "a.js", contentString: "own" }], pullRequestUrl: "https://github.com/octo/repo/pull/12" } });
  assert.deepEqual(agentCallDict, { diffString: "own diff\npr diff", fileDictList: [{ pathString: "a.js", contentString: "own" }, { pathString: "b.js", contentString: "from pr" }] });
  await mcpClient.close();
});

test("an unreadable pull request, a bad URL, or neither diff nor pullRequestUrl is an error result", async () => {
  const mcpClient = await getConnectedClient();
  const unreadableResult = await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://github.com/octo/repo/pull/404" } });
  assert.equal(unreadableResult.isError, true);
  assert.match(unreadableResult.content[0].text, /could not be read/);
  assert.equal((await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://example.com/x" } })).isError, true);
  const neitherResult = await mcpClient.callTool({ name: "review_code_changes", arguments: {} });
  assert.equal(neitherResult.isError, true);
  assert.match(neitherResult.content[0].text, /Send `diff` or `pullRequestUrl`/);
  await mcpClient.close();
});

test("an anonymous or unconnected caller is told to connect GitHub when the public read fails", async () => {
  for (const accountDict of [undefined, { userIdInteger: 2, usernameString: "u", apiKeyString: "sk-ant-x", trialApiKeyString: null }]) {
    tokenStringList = [];
    const mcpClient = await getConnectedClient(accountDict);
    const toolResultDict = await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://github.com/octo/repo/pull/7" } });
    assert.equal(toolResultDict.isError, true);
    assert.match(toolResultDict.content[0].text, /connect GitHub on https:\/\/theboringcode\.dev\/account/);
    assert.deepEqual(tokenStringList, [undefined]);
    await mcpClient.close();
  }
});

test("a connected caller reads the public way first and falls back to their own user token, so an organization repo they can read works", async () => {
  const connectedDict = { userIdInteger: 1, usernameString: "u", apiKeyString: "sk-ant-x", trialApiKeyString: null };
  tokenStringList = [];
  let mcpClient = await getConnectedClient(connectedDict);
  assert.equal((await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://github.com/octo/repo/pull/12" } })).content[0].text, "Reviewed.");
  assert.deepEqual(tokenStringList, [undefined]);
  tokenStringList = [];
  const privateResult = await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "Hi", pullRequestUrl: "https://github.com/octo/repo/pull/7" } });
  assert.equal(privateResult.content[0].text, "Reviewed.");
  assert.deepEqual(tokenStringList, [undefined, "ghu_for_1"]);
  assert.deepEqual(agentCallDict, { diffString: "pr diff", fileDictList: [{ pathString: "a.js", contentString: "from pr" }, { pathString: "b.js", contentString: "from pr" }] });
  await mcpClient.close();
  tokenStringList = [];
  mcpClient = await getConnectedClient(connectedDict);
  const missingResult = await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://github.com/octo/repo/pull/404" } });
  assert.equal(missingResult.isError, true);
  assert.match(missingResult.content[0].text, /connected account/);
  assert.match(missingResult.content[0].text, /github\.com\/settings\/installations/);
  await mcpClient.close();
});

test("a token endpoint failure while the user token is refreshed is the tool error", async () => {
  tokenStringList = [];
  const mcpClient = await getConnectedClient({ userIdInteger: 3, usernameString: "u", apiKeyString: "sk-ant-x", trialApiKeyString: null });
  const toolResultDict = await mcpClient.callTool({ name: "review_code_changes", arguments: { pullRequestUrl: "https://github.com/octo/repo/pull/7" } });
  assert.equal(toolResultDict.isError, true);
  assert.equal(toolResultDict.content[0].text, "GitHub could not refresh your token right now; try again.");
  await mcpClient.close();
});

const NO_EARLIER_ROUND_MARKER_STRING = "(no earlier rounds in the last 24 hours)";

test("a signed-in user's second call gets the first round as <memory>; a first call or another user gets the empty marker; an anonymous caller gets none", async () => {
  const mcpClient = await getConnectedClient(getAccountDict(7));
  await mcpClient.callTool({ name: "review_code_changes", arguments: { diff: "first diff" } });
  assert.equal(agentMemoryString, NO_EARLIER_ROUND_MARKER_STRING);
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "Second question" } });
  assert.match(agentMemoryString, /<round at="[^"]+" tool="review_code_changes">\n<message>\nReview my changes\.\n<\/message>\n<diff>\nfirst diff\n<\/diff>\n<answer>\nReviewed\.\n<\/answer>\n<\/round>/);
  await mcpClient.close();
  const otherClient = await getConnectedClient(getAccountDict(8));
  await otherClient.callTool({ name: "review_code_changes", arguments: { diff: "other diff" } });
  assert.equal(agentMemoryString, NO_EARLIER_ROUND_MARKER_STRING);
  await otherClient.close();
  const getRowCountInteger = () => testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM tbc_memory").get().rowCount;
  const rowCountBeforeInteger = getRowCountInteger();
  const anonymousClient = await getConnectedClient();
  await anonymousClient.callTool({ name: "review_code_changes", arguments: { diff: "anon diff" } });
  await anonymousClient.callTool({ name: "review_code_changes", arguments: { diff: "anon diff 2" } });
  assert.equal(agentMemoryString, "");
  assert.equal(getRowCountInteger(), rowCountBeforeInteger);
  await anonymousClient.close();
});

test("a user's two projects keep separate memory; a pullRequestUrl's owner/repo wins over `project`; no project is its own bucket", async () => {
  const mcpClient = await getConnectedClient(getAccountDict(9));
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "about alpha", project: " Acme/Alpha " } });
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "about beta", project: "acme/beta" } });
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "about none" } });
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "about the pull request", project: "acme/beta", pullRequestUrl: "https://github.com/Octo/Repo/pull/12" } });
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "ask alpha", project: "acme/alpha" } });
  assert.ok(agentMemoryString.includes("about alpha") && !agentMemoryString.includes("about beta") && !agentMemoryString.includes("about none") && !agentMemoryString.includes("about the pull request"));
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "ask beta", project: "acme/beta" } });
  assert.ok(agentMemoryString.includes("about beta") && !agentMemoryString.includes("about alpha"));
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "ask the pull request", pullRequestUrl: "https://github.com/octo/repo/pull/13" } });
  assert.ok(agentMemoryString.includes("about the pull request") && !agentMemoryString.includes("about beta"));
  await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "ask none" } });
  assert.ok(agentMemoryString.includes("about none") && !agentMemoryString.includes("about alpha"));
  await mcpClient.close();
});

test("a `project` with markup is an error result and writes no memory row", async () => {
  const mcpClient = await getConnectedClient(getAccountDict(10));
  const toolResultDict = await mcpClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "Hi", project: 'a"><x' } });
  assert.equal(toolResultDict.isError, true);
  assert.equal(testDatabase.prepare("SELECT COUNT(*) AS rowCount FROM tbc_memory WHERE user_id = 10").get().rowCount, 0);
  await mcpClient.close();
});

test("review_code_changes passes `message` to the agent in place of the fixed sentence", async () => {
  const mcpClient = await getConnectedClient();
  await mcpClient.callTool({ name: "review_code_changes", arguments: { diff: "d", message: "I fixed 1 and 2; declined 3 because X" } });
  assert.equal(agentMessageString, "I fixed 1 and 2; declined 3 because X");
  await mcpClient.callTool({ name: "review_code_changes", arguments: { diff: "d" } });
  assert.equal(agentMessageString, "Review my changes.");
  await mcpClient.close();
});

test("the story reaches the agent only for a signed-in caller who connected Jira and named a valid issueKey", async () => {
  const connectedClient = await getConnectedClient(getAccountDict(7));
  jiraLookupList = [];
  await connectedClient.callTool({ name: "review_code_changes", arguments: { diff: "d", issueKey: "IC-26" } });
  assert.equal(agentJiraIssueString, "IC-26: the story");
  await connectedClient.callTool({ name: "talk_to_theboringcode", arguments: { message: "Hi", issueKey: "IC-27" } });
  assert.equal(agentJiraIssueString, "IC-27: the story");
  await connectedClient.callTool({ name: "review_code_changes", arguments: { diff: "d" } });
  assert.equal(agentJiraIssueString, "");
  assert.deepEqual(jiraLookupList, [[7, "IC-26"], [7, "IC-27"]]);
  await connectedClient.callTool({ name: "review_code_changes", arguments: { diff: "d", issueKey: "IC-404" } });
  assert.equal(agentJiraIssueString, "(IC-404 could not be read: connect Jira on https://theboringcode.dev/account, or the story is not on a connected site)");
  jiraLookupList.pop();
  const invalidResult = await connectedClient.callTool({ name: "review_code_changes", arguments: { diff: "d", issueKey: "ic-26" } }).catch((toolCallError) => ({ isError: true, content: [{ text: toolCallError.message }] }));
  assert.equal(invalidResult.isError, true);
  assert.equal(jiraLookupList.length, 2);
  await connectedClient.close();
  for (const accountDict of [getAccountDict(8), undefined]) {
    const otherClient = await getConnectedClient(accountDict);
    await otherClient.callTool({ name: "review_code_changes", arguments: { diff: "d", issueKey: "IC-26" } });
    assert.equal(agentJiraIssueString, accountDict ? "(IC-26 could not be read: connect Jira on https://theboringcode.dev/account, or the story is not on a connected site)" : "");
    await otherClient.close();
  }
  assert.deepEqual(jiraLookupList, [[7, "IC-26"], [7, "IC-27"], [8, "IC-26"]]);
});

test("on our key only the tools of OUR_KEY_TOOLS use Claude, on the model the settings name, until the day's dollars are spent; an own key has none of these limits", async () => {
  const settingDict = { OUR_KEY_TOOLS: "review_code_changes", OUR_KEY_MODEL: "claude-haiku-5-5", OUR_KEY_DAILY_DOLLARS: "0.50" };
  Object.assign(testWorkerEnvironment, settingDict);
  const getToolText = async (mcpClient, toolString, argumentDict) => (await mcpClient.callTool({ name: toolString, arguments: argumentDict })).content[0].text;
  const anonymousClient = await getConnectedClient();
  agentMessageString = undefined;
  assert.match(await getToolText(anonymousClient, "talk_to_theboringcode", { message: "Hi" }), /^The closest rules\.\n\(answered from the Torah's rules, without AI/);
  assert.equal(agentMessageString, undefined);
  assert.equal(await getToolText(anonymousClient, "review_code_changes", { diff: "a diff" }), "Reviewed.");
  assert.equal(agentModelString, "claude-haiku-5-5");
  assert.match(await getToolText(anonymousClient, "review_code_changes", { diff: "a diff" }), /^Clean: .*\n\(today's free AI answers are used up/);
  await anonymousClient.close();
  const ownKeyClient = await getConnectedClient(getAccountDict(9));
  assert.equal(await getToolText(ownKeyClient, "talk_to_theboringcode", { message: "Hi" }), "Reviewed.");
  assert.equal(agentModelString, undefined);
  await ownKeyClient.close();
  Object.keys(settingDict).forEach((settingNameString) => delete testWorkerEnvironment[settingNameString]);
});

test("an account without a key or trial, and our machines, get our agent on our key within the same daily dollars", async () => {
  Object.assign(testWorkerEnvironment, { OUR_KEY_MODEL: "claude-haiku-5-5", OUR_KEY_DAILY_DOLLARS: "1000" });
  for (const callerDict of [{ userIdInteger: 11, usernameString: "u", apiKeyString: null, trialApiKeyString: null }, { machineIdString: "test-machine" }]) {
    const mcpClient = await getConnectedClient(callerDict);
    const getSpentMicrodollarInteger = () => testDatabase.prepare("SELECT COALESCE(SUM(microdollar), 0) AS spentInteger FROM our_key_spend").get().spentInteger;
    const spentBeforeInteger = getSpentMicrodollarInteger();
    agentModelString = undefined;
    assert.equal((await mcpClient.callTool({ name: "review_code_changes", arguments: { diff: "a diff" } })).content[0].text, "Reviewed.");
    assert.equal(agentModelString, "claude-haiku-5-5");
    assert.equal(getSpentMicrodollarInteger() - spentBeforeInteger, 500000);
    await mcpClient.close();
  }
  delete testWorkerEnvironment.OUR_KEY_MODEL;
  delete testWorkerEnvironment.OUR_KEY_DAILY_DOLLARS;
});
