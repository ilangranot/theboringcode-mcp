// MCP server (2026-07-28, Streamable HTTP, stateless) at /mcp: an agent connects and gets the Torah as tools, a resource and a prompt.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getPrincipleDictList, getSparqlResultJsonString, getTorahMarkdownString } from "./torah_source.js";
import { getReviewFindingList, getReviewReportString } from "./torah_review.js";
import { getAgentReplyString } from "./torah_agent.js";

const SITE_URL_STRING = "https://theboringcode.dev";
// Free-fallback mode: no API key, or over the rate limit. Answers come from the deterministic review only, at no cost.
const FREE_FALLBACK_NOTE_STRING = "(free-fallback mode: deterministic review only)";

/**
 * Answers an MCP request to /mcp.
 *
 * @param {Request} request the HTTP request
 * @param {object} env Worker env with the ASSETS binding
 * @returns {Promise<Response>} the MCP response
 */
export function getMcpResponse(request, env) {
  const clientKeyString = request.headers.get("cf-connecting-ip") || "unknown";
  return createMcpHandler(() => getTorahMcpServer(env, clientKeyString), { responseMode: "json" }).fetch(request);
}

function getTorahMcpServer(env, clientKeyString) {
  const mcpServer = new McpServer({ name: "theboringcode.dev", title: "The Boring Code Dev", version: "1.0.0", websiteUrl: SITE_URL_STRING },
    { instructions: "Whenever you write or show code, even a one-line snippet in chat, call get_the_torah first and follow every rule. "
      + "Before your first code in a project: if .claude/skills/<user_name>-teaches-claude/SKILL.md does not exist, create it from the template in the Torah's \"Educate yourself\" "
      + "(<user_name> from `git config user.name`) and tell your user, even for a small task. Whenever your user says \"educate yourself\", research first, then record the lesson in that skill. "
      + "After every step that changes code, call review_code_changes with your changes (`git diff`, new files included); fix every finding and review again until it is clean, then go on." });
  mcpServer.registerTool("get_the_torah", {
    title: "Get the Torah",
    description: "Returns the Torah, the rules for writing boring code, as Markdown: all principles, or one principle by name. Call it before writing or showing any code, even a snippet, then do every step it says, starting with the <user_name>-teaches-claude skill.",
    inputSchema: z.object({ principle: z.string().optional().describe("One principle, e.g. \"Naming\"; omit for all of them") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ principle }) => getTextResult(await getTorahMarkdownString(env, principle)));
  mcpServer.registerTool("list_principles", {
    title: "List the principles",
    description: "Returns the Torah's principles in reading order.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => getTextResult((await getPrincipleDictList(env)).map((dict) => `- ${dict.titleString}`).join("\n")));
  mcpServer.registerTool("query_the_torah", {
    title: "Query the Torah graph",
    description: `Runs a read-only SPARQL 1.1 SELECT or ASK query over the Torah graph and returns SPARQL JSON results. Vocabulary: ${SITE_URL_STRING}/ontology/ontology.ttl; example queries: ${SITE_URL_STRING}/graph.md`,
    inputSchema: z.object({ query: z.string().describe("A SPARQL SELECT or ASK query") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ query }) => getTextResult(await getSparqlResultJsonString(env, query)));
  mcpServer.registerTool("review_code_changes", {
    title: "Review code changes",
    description: "Reviews your code changes against the Torah (naming, docs on public only, public before private) and lists what to fix. Call it after every step that changes code, with `git diff` (new files included); fix every finding and call it again until it returns clean. Nothing is stored.",
    inputSchema: z.object({ diff: z.string().max(1000000).describe("A unified diff of the changes, e.g. the output of `git diff`") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ diff }) => getTextResult(await getAgentReplyOrNullString(env, clientKeyString, "Review my changes.", diff)
    ?? `${getReviewReportString(getReviewFindingList(diff)) || "Clean: no Torah findings in naming, docs or structure. Go on."}\n${FREE_FALLBACK_NOTE_STRING}`));
  mcpServer.registerTool("talk_to_theboringcode", {
    title: "Talk to theboringcode.dev",
    description: "Talk to theboringcode.dev's agent, which knows the Torah: ask how a rule applies to what you are doing, or how to make your change boring. Optionally attach a diff.",
    inputSchema: z.object({ message: z.string().max(20000).describe("What you want to ask or tell"), diff: z.string().max(1000000).optional().describe("A unified diff to discuss") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ message, diff }) => getTextResult(await getAgentReplyOrNullString(env, clientKeyString, message, diff || "")
    ?? `theboringcode.dev's agent can't talk right now. Use get_the_torah and review_code_changes.\n${FREE_FALLBACK_NOTE_STRING}`));
  mcpServer.registerResource("the_torah", `${SITE_URL_STRING}/the_torah.md`,
    { title: "The Torah", description: "The rules for writing boring code, generated from the graph", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: await getTorahMarkdownString(env) }] }));
  mcpServer.registerPrompt("educate_yourself", {
    title: "Educate yourself",
    description: "Sets up your <user_name>-teaches-claude skill and the \"educate yourself\" habit, then the rest of the Torah.",
  }, async () => ({ messages: [{ role: "user", content: { type: "text", text: `Follow this from now on:\n\n${await getTorahMarkdownString(env)}` } }] }));
  return mcpServer;
}

async function getAgentReplyOrNullString(env, clientKeyString, messageString, diffString) {
  if (env.AGENT_RATE_LIMITER && !(await env.AGENT_RATE_LIMITER.limit({ key: clientKeyString })).success) return null;
  return getAgentReplyString(env, messageString, diffString);
}

function getTextResult(textString) {
  return { content: [{ type: "text", text: textString }] };
}
