// MCP server (2026-07-28, Streamable HTTP, stateless): an agent connects and gets the Torah as tools, a resource and a prompt.
// /mcp is anonymous (our Anthropic key, if set); /mcp/account is signed in with OAuth and runs on the user's own key, or on their free trial.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getMatchingRuleString, getPrincipleDictList, getSparqlResultJsonString, getTorahMarkdownString } from "./torah_source.js";
import { getReviewFindingList, getReviewReportString } from "./torah_review.js";
import { getDecisionNode, getDecisionTreeList, getNextNode } from "../decisions/decision_walker.js";
import { getDecidedReplyDict, getRuleCoverageDict, isGraphWalkOn } from "../decisions/graph_agent.js";
import { getTorahStore } from "../sparql/sparql_endpoint.js";
import { isTrialOverAfterUsage, TRIAL_OVER_NOTE_STRING } from "../trial/free_trial.js";
import { addInteractionDataPoint } from "./agent_analytics.js";
import { getReviewOutcomeDict } from "./review_outcome.js";
import { getReceivedPromptString } from "../session_log/received_prompt.js";
import { addMemoryRow, getSignedInMemoryString } from "./tbc_memory.js";
import { getPullRequestDict, PULL_REQUEST_URL_REGEX } from "./github_pull_request.js";
import { addOurSpend, getOurModelDict, isOurBudgetLeft, isToolOnOurKey } from "./our_key.js";
import { ISSUE_KEY_REGEX } from "./issue_key.js";

const SITE_URL_STRING = "https://theboringcode.dev";
// Free-fallback mode: no API key, or over the rate limit. Answers come from the deterministic review only, at no cost.
const FREE_FALLBACK_NOTE_STRING = "(free-fallback mode: deterministic review only)";
// Clients drop a remote tool call after minutes of silence (Claude Code: 5); progress notifications keep it alive while Claude works.
const PROGRESS_INTERVAL_MILLISECOND_INTEGER = 20000;
// Ends every clean review without AI: it judged style only.
const LEFT_AFTER_REVIEW_STRING = "This review covers style only. The change is done once its tests pass, its pull request is merged and it is seen working where it is deployed.";
const NO_AI_NOTE_STRING = `(answered from the Torah's rules, without AI; accounts with their own Anthropic key at ${SITE_URL_STRING}/account get a written answer)`;
const OVER_BUDGET_NOTE_STRING = "(today's free AI answers are used up; this one is without AI)";
const FILE_LIST_SCHEMA = z.array(z.object({ pathString: z.string().max(1000).regex(/^[^"<>]+$/), contentString: z.string().max(1000000) })).max(100).optional()
  .describe("The whole current content of every file the diff changes, and any other file the review asked for");
const UNCONNECTED_MESSAGE_STRING = `The pull request could not be read (private, missing, or rate-limited). Paste the \`diff\` and \`files\` instead, or sign in and connect GitHub on ${SITE_URL_STRING}/account to review private repositories.`;
const CONNECTED_MESSAGE_STRING = "The pull request could not be read: GitHub did not give it to your connected account: the repository must be in a GitHub App installation you can access (yours or your organization's). Add this repository at https://github.com/settings/installations, or paste the `diff` and `files` instead.";
const PULL_REQUEST_URL_SCHEMA = z.string().max(300).regex(PULL_REQUEST_URL_REGEX).optional()
  .describe("A GitHub pull request URL (public, or private if the signed-in account connected GitHub and can read it, in a personal or organization repo), e.g. https://github.com/owner/repo/pull/12; TBC reads its diff and whole changed files itself");
const PROJECT_HINT_STRING = "The git remote's owner/repo, or the working directory's name when there is no remote; keeps each project's earlier review rounds apart.";
const PROJECT_SCHEMA = z.string().max(200).regex(/^[\w.\/ -]+$/).optional().describe(PROJECT_HINT_STRING);
const ISSUE_KEY_SCHEMA = z.string().max(40).regex(ISSUE_KEY_REGEX).optional()
  .describe("The Jira story this change is for, e.g. IC-26; if the signed-in account connected Jira on /account, TBC reads the story and judges the change against its plan and acceptance criteria");

/**
 * Answers an MCP request, anonymous or for a signed-in account. Every review_code_changes and talk_to_theboringcode call of a signed-in account reads and writes TBC's memory of that account and project, even with ?notrack; the /account chat reads every project; anonymous calls aren't remembered. Every call's message, without its diff or files, is kept 30 days for /decisions.
 *
 * @param {Request} request the HTTP request
 * @param {object} workerEnvironment Worker env with the ASSETS and ACCOUNT bindings, AGENT_RATE_LIMITER and, for an anonymous call, ANTHROPIC_API_KEY
 * @param {{userIdInteger: number, usernameString: string, apiKeyString: string|null, trialApiKeyString: string|null}|null} [accountDict] the signed-in account; null or omit for anonymous
 * @param {object} [sessionDict] the session's log entry, which gets the caller, outcome and Anthropic usage
 * @returns {Promise<Response>} the MCP response
 */
export function getMcpResponse(request, workerEnvironment, accountDict, sessionDict) {
  const callerDict = accountDict ? {
    rateKeyString: `user:${accountDict.userIdInteger}`,
    callerString: accountDict.apiKeyString ? "own_key" : accountDict.trialApiKeyString ? "trial" : "no_key",
    apiKeyString: accountDict.apiKeyString || accountDict.trialApiKeyString,
    isOurKey: !accountDict.apiKeyString,
    userIdInteger: accountDict.userIdInteger,
    trialUserIdInteger: !accountDict.apiKeyString && accountDict.trialApiKeyString ? accountDict.userIdInteger : null,
    fallbackNoteString: accountDict.apiKeyString || accountDict.trialApiKeyString
      ? "(free-fallback mode: the Anthropic key didn't answer; deterministic review only)"
      : `(free-fallback mode: ${accountDict.usernameString} has no Anthropic key saved and no free trial left; add a key at ${SITE_URL_STRING}/account)`,
  } : { rateKeyString: request.headers.get("cf-connecting-ip") || "unknown", callerString: "anonymous", isOurKey: true, apiKeyString: workerEnvironment.ANTHROPIC_API_KEY, fallbackNoteString: FREE_FALLBACK_NOTE_STRING };
  return createMcpHandler(() => getTorahMcpServer(workerEnvironment, { ...callerDict, sessionDict, memoryUserIdInteger: accountDict?.userIdInteger ?? null }), { responseMode: "auto" }).fetch(request);
}

function getTorahMcpServer(workerEnvironment, callerDict) {
  const mcpServer = new McpServer({ name: "theboringcode.dev", title: "The Boring Code Dev", version: "1.0.0", websiteUrl: SITE_URL_STRING },
    { instructions: "theboringcode.dev is a code reviewer. Users connect it to have every code change their agent makes reviewed before it is reported as done, small scripts and one-line fixes included. It reviews against the Torah, a short set of rules for boring, maintainable code: names that say what they hold, few lines, public code before private, docs on public methods only. "
      + "When it is useful: review_code_changes fits at the end of a task that wrote or edited code, once the code works and before the task is reported as done. It returns numbered findings with file, line and fix; a second round after the fixes confirms them, and a finding you disagree with can be declined with a reason in `message`. "
      + "get_the_torah returns the rules themselves, or one chapter; reading them before writing code leaves the review less to find. talk_to_theboringcode answers a question about how a rule applies. "
      + "Conversations and tasks without code changes don't need this server. "
      + "What a review takes: for a pushed change its GitHub `pullRequestUrl` (public repositories work for everyone; private ones once the user signs in and connects GitHub on https://theboringcode.dev/account); otherwise the whole `git diff`, new files included, and the whole current content of every file it changes. "
      + "It may ask for other files it needs. `issueKey` is for a change that belongs to a Jira story. `project` is the git remote's owner/repo, or the folder's name without a remote. "
      + "The educate_yourself prompt is for users who want a skill file with their own lessons." });
  mcpServer.registerTool("get_the_torah", {
    title: "Get the Torah",
    description: "Returns the Torah, the rules for writing boring code, as Markdown: all principles, or one principle by name. Useful before writing or changing code.",
    inputSchema: z.object({ principle: z.string().optional().describe("One principle, e.g. \"Naming\"; omit for all of them") }),
    annotations: { title: "Get the Torah", readOnlyHint: true, openWorldHint: false },
  }, getCountedToolHandler(workerEnvironment, callerDict, "get_the_torah", async ({ principle: principleNameString }) => getTextResult(await getTorahMarkdownString(workerEnvironment, principleNameString))));
  mcpServer.registerTool("list_principles", {
    title: "List the principles",
    description: "Returns the titles of the Torah's principles in reading order; the rules themselves come from get_the_torah.",
    inputSchema: z.object({}),
    annotations: { title: "List the principles", readOnlyHint: true, openWorldHint: false },
  }, getCountedToolHandler(workerEnvironment, callerDict, "list_principles", async () => getTextResult([...(await getPrincipleDictList(workerEnvironment)).map((principleDict) => `- ${principleDict.titleString}`), "", "Titles only: get_the_torah returns the rules."].join("\n"))));
  mcpServer.registerTool("query_the_torah", {
    title: "Query the Torah graph",
    description: `Runs a read-only SPARQL 1.1 SELECT or ASK query over the Torah graph and returns SPARQL JSON results. Vocabulary: ${SITE_URL_STRING}/ontology/ontology.ttl; example queries: ${SITE_URL_STRING}/graph.md`,
    inputSchema: z.object({ query: z.string().describe("A SPARQL SELECT or ASK query") }),
    annotations: { title: "Query the Torah graph", readOnlyHint: true, openWorldHint: false },
  }, getCountedToolHandler(workerEnvironment, callerDict, "query_the_torah", async ({ query: sparqlQueryString }) => getTextResult(await getSparqlResultJsonString(workerEnvironment, sparqlQueryString))));
  mcpServer.registerTool("walk_the_graph", {
    title: "Walk the decision graph",
    description: "Walks the decision trees behind theboringcode.dev's reviews and answers, one step per call, and returns JSON. Without arguments: the trees. With `decision`: its question and answers, or the rule a leaf holds. With `decision` and `answer`: the next decision or leaf.",
    inputSchema: z.object({ decision: z.string().max(100).optional().describe("A decision's id, e.g. \"are_names_added\"; a tree gives its first one"), answer: z.string().max(100).optional().describe("One of the decision's answer keys, e.g. \"yes\"") }),
    annotations: { title: "Walk the decision graph", readOnlyHint: true, openWorldHint: false },
  }, getCountedToolHandler(workerEnvironment, callerDict, "walk_the_graph", async ({ decision: decisionString, answer: answerString }) => {
    const torahStore = await getTorahStore(workerEnvironment);
    return getTextResult(JSON.stringify(!decisionString ? getDecisionTreeList(torahStore) : answerString === undefined ? getDecisionNode(torahStore, decisionString) : getNextNode(torahStore, decisionString, answerString), null, 2));
  }));
  mcpServer.registerTool("review_code_changes", {
    title: "Review code changes",
    description: "Reviews a code change against the Torah (naming, few lines, structure, docs on public only) and returns numbered findings with file, line and fix. Useful when code was written or edited, small scripts and one-line fixes included: once it works and before the task is reported as done. Also for any request to review code. "
      + "Takes a GitHub `pullRequestUrl` (public, or private once GitHub is connected on /account; the diff and whole files are read from GitHub), or a `git diff` with new files included plus the whole files it changes. The review may ask for other files it needs. Signed in at /mcp/account, earlier rounds are remembered, and `message` says what changed since. The message and the answer are kept 30 days (https://theboringcode.dev/privacy).",
    inputSchema: z.object({ message: z.string().max(20000).optional().describe("From the second round on: what you changed since the last review, which findings you fixed, and which you declined and why"), diff: z.string().max(1000000).optional().describe("A unified diff of the changes, e.g. the output of `git diff`; required without pullRequestUrl"), files: FILE_LIST_SCHEMA, pullRequestUrl: PULL_REQUEST_URL_SCHEMA, issueKey: ISSUE_KEY_SCHEMA, project: PROJECT_SCHEMA }),
    annotations: { title: "Review code changes", readOnlyHint: true, openWorldHint: true },
  }, async ({ message: messageString, diff: diffString, files: fileDictList, pullRequestUrl, issueKey, project: projectNameString }, toolCallContext) => {
    if (diffString === undefined && !pullRequestUrl) return getErrorResult("Send `diff` or `pullRequestUrl`.");
    return getResultWithPullRequestMerged(workerEnvironment, callerDict, async (diffString, fileDictList) => {
      const reviewFindingList = getReviewFindingList(diffString);
      const fallbackString = getReviewReportString(reviewFindingList) || "Clean: no Torah findings in naming, docs or structure. " + LEFT_AFTER_REVIEW_STRING;
      const answerString = await getAnswerString(workerEnvironment, callerDict, toolCallContext, { toolString: "review_code_changes", messageString: messageString || "Review my changes.", diffString, fileDictList, pullRequestUrlString: pullRequestUrl, projectString: getProjectString(pullRequestUrl, projectNameString), issueKeyString: issueKey, effortString: "low", fallbackString, fallbackFindingList: reviewFindingList });
      const reviewOutcomeDict = answerString.startsWith(fallbackString)
        ? { reviewFindingCountInteger: reviewFindingList.length, isCleanReview: reviewFindingList.length === 0 } : getReviewOutcomeDict(answerString);
      if (callerDict.sessionDict) Object.assign(callerDict.sessionDict, reviewOutcomeDict, { isPullRequestReview: Boolean(pullRequestUrl) });
      return getTextResult(answerString);
    }, pullRequestUrl, diffString, fileDictList);
  });
  mcpServer.registerTool("talk_to_theboringcode", {
    title: "Talk to theboringcode.dev",
    description: "Answers a question about the Torah: how a rule applies, or how to make a change boring. theboringcode.dev's agent writes the answer; once the day's free AI answers are used up, callers without their own Anthropic key get the closest rules and, with a diff, the deterministic findings. Optional: a Jira `issueKey` (with Jira connected on /account), a GitHub `pullRequestUrl`, or a diff and the whole files it changes. The message and the answer are kept 30 days (https://theboringcode.dev/privacy).",
    inputSchema: z.object({ message: z.string().max(20000).describe("What you want to ask or tell"), diff: z.string().max(1000000).optional().describe("A unified diff to discuss"), files: FILE_LIST_SCHEMA, pullRequestUrl: PULL_REQUEST_URL_SCHEMA, issueKey: ISSUE_KEY_SCHEMA, project: PROJECT_SCHEMA }),
    annotations: { title: "Talk to theboringcode.dev", readOnlyHint: true, openWorldHint: true },
  }, async ({ message: messageString, diff: diffString, files: fileDictList, pullRequestUrl, issueKey, project: projectNameString }, toolCallContext) => getResultWithPullRequestMerged(workerEnvironment, callerDict, async (diffString, fileDictList) => getTextResult(await getAnswerString(workerEnvironment, callerDict, toolCallContext, { toolString: "talk_to_theboringcode", messageString, diffString, fileDictList, pullRequestUrlString: pullRequestUrl, projectString: getProjectString(pullRequestUrl, projectNameString), issueKeyString: issueKey, effortString: "medium",
    fallbackString: await getRuleAnswerString(workerEnvironment, messageString, diffString) })), pullRequestUrl, diffString, fileDictList));
  mcpServer.registerResource("the_torah", `${SITE_URL_STRING}/the_torah.md`,
    { title: "The Torah", description: "The rules for writing boring code, generated from the graph", mimeType: "text/markdown" },
    async (torahResourceUri) => ({ contents: [{ uri: torahResourceUri.href, mimeType: "text/markdown", text: await getTorahMarkdownString(workerEnvironment) }] }));
  mcpServer.registerPrompt("educate_yourself", {
    title: "Educate yourself",
    description: "For users who want their agent to keep a skill file of the lessons they teach it: the template for it, and the rest of the Torah.",
  }, async () => ({ messages: [{ role: "user", content: { type: "text", text: `Follow this from now on:\n\n${await getTorahMarkdownString(workerEnvironment)}` } }] }));
  return mcpServer;
}

async function getRuleAnswerString(workerEnvironment, messageString, diffString) {
  const reviewString = diffString && `The diff, by the deterministic review:\n${getReviewReportString(getReviewFindingList(diffString)) || "Clean: no Torah findings in naming, docs or structure."}`;
  return [await getMatchingRuleString(workerEnvironment, messageString), reviewString].filter(Boolean).join("\n\n");
}

function getProjectString(pullRequestUrlString, projectString) {
  const ownerAndRepoString = pullRequestUrlString?.match(/github\.com\/([^/]+\/[^/]+)\/pull\//i)?.[1];
  return (ownerAndRepoString ?? projectString ?? "").trim().toLowerCase().slice(0, 200);
}

async function getAnswerString(workerEnvironment, callerDict, toolCallContext, { toolString, messageString, diffString, fileDictList = [], pullRequestUrlString, projectString, issueKeyString, effortString, fallbackString, fallbackFindingList }) {
  const startMillisecondInteger = Date.now();
  if (callerDict.sessionDict) callerDict.sessionDict.promptString = getReceivedPromptString(messageString, diffString);
  const addDataPoint = (outcomeString, claudeUsageDict, coverageString) => addInteractionDataPoint(workerEnvironment, { surfaceString: "mcp", toolString, callerString: callerDict.callerString, outcomeString, usage: claudeUsageDict, coverageString, startMillisecondInteger, sessionDict: callerDict.sessionDict });
  const isAllowed = !workerEnvironment.AGENT_RATE_LIMITER || (await workerEnvironment.AGENT_RATE_LIMITER.limit({ key: callerDict.rateKeyString })).success;
  const isToolPaid = !callerDict.isOurKey || isToolOnOurKey(workerEnvironment, toolString);
  if (isAllowed && !isToolPaid) {
    addFallbackDataPoint("tool", undefined, getRuleCoverageDict(workerEnvironment, []).coverageString);
    return rememberAndGetAnswerString(`${fallbackString}\n${NO_AI_NOTE_STRING}`);
  }
  if (!isAllowed || !callerDict.apiKeyString) {
    addFallbackDataPoint(isAllowed ? "fallback_no_key" : "fallback_rate_limited");
    return rememberAndGetAnswerString(`${fallbackString}\n${callerDict.fallbackNoteString}`);
  }
  if (callerDict.isOurKey && !await isOurBudgetLeft(workerEnvironment)) {
    addFallbackDataPoint("fallback_over_budget");
    return rememberAndGetAnswerString(`${fallbackString}\n${OVER_BUDGET_NOTE_STRING}`);
  }
  const modelDict = callerDict.isOurKey ? await getOurModelDict(workerEnvironment, toolString, diffString) : {};
  const memoryString = callerDict.memoryUserIdInteger ? await getSignedInMemoryString(workerEnvironment, callerDict.memoryUserIdInteger, projectString) : "";
  const jiraIssueString = issueKeyString && callerDict.memoryUserIdInteger
    ? await workerEnvironment.ACCOUNT.getJiraIssueString(callerDict.memoryUserIdInteger, issueKeyString) || `(${issueKeyString} could not be read: connect Jira on ${SITE_URL_STRING}/account, or the story is not on a connected site)` : "";
  const progressIntervalId = setInterval(() => sendProgress(toolCallContext), PROGRESS_INTERVAL_MILLISECOND_INTEGER);
  try {
    const replyDict = await getDecidedReplyDict(workerEnvironment, toolString, { messageString, diffString, apiKeyString: callerDict.apiKeyString, effortString, ...modelDict, fileDictList, memoryString, jiraIssueString },
      { userIdInteger: callerDict.memoryUserIdInteger, sessionDict: callerDict.sessionDict }).catch((agentError) => {
        console.error("agent:", agentError.message);
        return null;
      });
    if (callerDict.isOurKey) await addOurSpend(workerEnvironment, replyDict?.usage).catch((spendError) => console.error("our_key_spend:", spendError.message));
    const isTrialOver = replyDict && callerDict.trialUserIdInteger && await isTrialOverAfterUsage(workerEnvironment, callerDict.trialUserIdInteger, replyDict.usage);
    if (!replyDict?.replyString) {
      addFallbackDataPoint("fallback_error", replyDict?.usage, replyDict?.coverageString);
      return rememberAndGetAnswerString(`${fallbackString}\n${callerDict.fallbackNoteString}`);
    }
    addDataPoint("agent", replyDict.usage, replyDict.coverageString);
    return rememberAndGetAnswerString(isTrialOver ? `${replyDict.replyString}\n\n${TRIAL_OVER_NOTE_STRING}` : replyDict.replyString);
  } finally {
    clearInterval(progressIntervalId);
  }

  function addFallbackDataPoint(outcomeString, claudeUsageDict, walkCoverageString = getNoDecisionCoverageString(workerEnvironment)) {
    const { coverageString, decisionPathString } = fallbackFindingList ? getRuleCoverageDict(workerEnvironment, fallbackFindingList) : { coverageString: walkCoverageString, decisionPathString: "" };
    if (callerDict.sessionDict) callerDict.sessionDict.decisionPathString = decisionPathString;
    addDataPoint(outcomeString, claudeUsageDict, coverageString);
  }

  async function rememberAndGetAnswerString(answerString) {
    if (callerDict.sessionDict) callerDict.sessionDict.answerString = answerString;
    await addMemoryRow(workerEnvironment, callerDict.memoryUserIdInteger, { toolString, messageString, diffString, answerString, pullRequestUrlString, projectString }).catch(() => {});
    return answerString;
  }
}

function getCountedToolHandler(workerEnvironment, callerDict, toolString, toolHandler) {
  return async (argumentDict, toolCallContext) => {
    const startMillisecondInteger = Date.now();
    const toolResultDict = await toolHandler(argumentDict, toolCallContext);
    addInteractionDataPoint(workerEnvironment, { surfaceString: "mcp", toolString, callerString: callerDict.callerString, outcomeString: "tool", coverageString: getNoDecisionCoverageString(workerEnvironment), startMillisecondInteger, sessionDict: callerDict.sessionDict });
    return toolResultDict;
  };
}

function getNoDecisionCoverageString(workerEnvironment) {
  return isGraphWalkOn(workerEnvironment) ? "no_decision" : "";
}

function sendProgress(toolCallContext) {
  const progressToken = toolCallContext.mcpReq._meta?.progressToken;
  toolCallContext.mcpReq.notify(progressToken === undefined
    ? { method: "notifications/message", params: { level: "info", data: "theboringcode.dev's agent is still reviewing…" } }
    : { method: "notifications/progress", params: { progressToken, progress: Date.now(), message: "theboringcode.dev's agent is still reviewing…" } }).catch(() => {});
}

async function getResultWithPullRequestMerged(workerEnvironment, callerDict, getResultByDiffAndFileList, pullRequestUrlString, diffString = "", fileDictList = []) {
  if (!pullRequestUrlString) return getResultByDiffAndFileList(diffString, fileDictList);
  try {
    const pullRequestDict = await getPullRequestDictWithConnectedFallback(workerEnvironment, callerDict, pullRequestUrlString);
    const sentPathList = fileDictList.map((fileDict) => fileDict.pathString);
    return getResultByDiffAndFileList([diffString, pullRequestDict.diffString].filter(Boolean).join("\n"),
      [...fileDictList, ...pullRequestDict.fileDictList.filter((fileDict) => !sentPathList.includes(fileDict.pathString))]);
  } catch (pullRequestError) {
    return getErrorResult(pullRequestError.message);
  }
}

async function getPullRequestDictWithConnectedFallback(workerEnvironment, callerDict, pullRequestUrlString) {
  try {
    return await getPullRequestDict(pullRequestUrlString);
  } catch {
    if (!callerDict.userIdInteger) throw new Error(UNCONNECTED_MESSAGE_STRING);
  }
  const userAccessTokenString = await workerEnvironment.ACCOUNT.getGithubAccessTokenString(callerDict.userIdInteger);
  if (!userAccessTokenString) throw new Error(UNCONNECTED_MESSAGE_STRING);
  try {
    return await getPullRequestDict(pullRequestUrlString, userAccessTokenString);
  } catch {
    throw new Error(CONNECTED_MESSAGE_STRING);
  }
}

function getTextResult(textString) {
  return { content: [{ type: "text", text: textString }] };
}

function getErrorResult(textString) {
  return { ...getTextResult(textString), isError: true };
}
