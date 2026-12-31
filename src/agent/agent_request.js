// The one request to Claude that every way of answering shares: the model, its settings, and what the caller sent as tagged data.
import Anthropic from "@anthropic-ai/sdk";
import { getReviewFindingList, getReviewReportString } from "./torah_review.js";
import { getCostMicrodollarInteger } from "./model_settings.js";

const DEFAULT_MODEL_STRING = "claude-opus-5-5";
const MAX_OUTPUT_TOKEN_INTEGER = 16000;
const BEDROCK_URL_STRING = "https://bedrock-runtime.us-east-1.amazonaws.com";
const BEDROCK_VERSION_STRING = "bedrock-2023-05-31";
const MAX_INPUT_CHARACTER_INTEGER = 600000;

/**
 * Sends one request to Claude: on Amazon Bedrock when there is a key for it, and on Anthropic without one or when Bedrock fails.
 *
 * @param {object} requestDict the request, by name:
 * @param {string} requestDict.apiKeyString the Anthropic key to use
 * @param {string|null} [requestDict.bedrockApiKeyString] our Amazon Bedrock key; omit to use Anthropic only
 * @param {string} requestDict.systemString the system prompt, cached
 * @param {Array<{role: string, content: string}>} requestDict.messageList the conversation, oldest first
 * @param {string} requestDict.effortString how hard Claude thinks, e.g. "low"
 * @param {string} [requestDict.modelString] the Claude model; omit for the default
 * @param {object} [requestDict.schemaDict] a JSON schema the answer must follow; omit for free text
 * @returns {Promise<{textString: string, stopReasonString: string, usage: object}>} the answer's text, why it stopped, and its token usage with the `model` that answered and its `cost_microdollar`
 */
export async function getClaudeAnswerDict({ apiKeyString, bedrockApiKeyString, systemString, messageList, effortString, modelString = DEFAULT_MODEL_STRING, schemaDict }) {
  const requestBodyDict = {
    max_tokens: MAX_OUTPUT_TOKEN_INTEGER,
    output_config: { effort: effortString, ...(schemaDict && { format: { type: "json_schema", schema: schemaDict } }) },
    system: [{ type: "text", text: systemString, cache_control: { type: "ephemeral" } }],
    messages: messageList,
  };
  const claudeResponse = (bedrockApiKeyString && await getBedrockMessage(bedrockApiKeyString, modelString, requestBodyDict).catch((bedrockError) => console.error("bedrock:", bedrockError.message)))
    || await getAnthropicMessage(apiKeyString, modelString, requestBodyDict);
  return { textString: claudeResponse.content.filter((contentBlockDict) => contentBlockDict.type === "text").map((contentBlockDict) => contentBlockDict.text).join("\n").trim(), stopReasonString: claudeResponse.stop_reason,
    usage: { ...claudeResponse.usage, model: claudeResponse.model, cost_microdollar: getCostMicrodollarInteger(claudeResponse.usage, claudeResponse.model) } };
}

/**
 * Gets what the caller sent as one user message: each part in its own tag, then the deterministic findings.
 *
 * @param {{messageString: string, diffString?: string, fileDictList?: Array<{pathString: string, contentString: string}>, memoryString?: string, jiraIssueString?: string}} requestDict the parts, as getAgentReplyDict takes them
 * @returns {{contentString: string, findingString: string}} the message, and the deterministic findings alone ("" without a diff)
 * @throws {Error} if the message, diff and files together exceed 600,000 characters
 */
export function getRequestContentDict({ messageString, diffString = "", fileDictList = [], memoryString = "", jiraIssueString = "" }) {
  const fileString = fileDictList.map((fileDict) => `<file path="${fileDict.pathString}">\n${fileDict.contentString}\n</file>`).join("\n");
  if (messageString.length + diffString.length + fileString.length > MAX_INPUT_CHARACTER_INTEGER) throw new Error("Too long: send at most 600,000 characters at a time.");
  const findingString = diffString ? getReviewReportString(getReviewFindingList(diffString)) || "Deterministic review: no findings." : "";
  const contentString = [memoryString && `<memory>\n${memoryString}\n</memory>`, jiraIssueString && `<jira_issue>\n${jiraIssueString}\n</jira_issue>`,
    messageString && `<message>\n${messageString}\n</message>`, diffString && `<diff>\n${diffString}\n</diff>`, fileString, findingString].filter(Boolean).join("\n\n");
  return { contentString, findingString };
}

function getAnthropicMessage(apiKeyString, modelString, requestBodyDict) {
  return new Anthropic({ apiKey: apiKeyString }).beta.messages.create({ model: modelString, ...requestBodyDict,
    // Only the default model has a server-side fallback for a refusal; with another one the callers try again or answer without AI.
    ...(modelString === DEFAULT_MODEL_STRING && { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }) });
}

async function getBedrockMessage(bedrockApiKeyString, modelString, requestBodyDict) {
  const bedrockResponse = await fetch(`${BEDROCK_URL_STRING}/model/global.anthropic.${modelString}/invoke`, {
    method: "POST",
    headers: { Authorization: `Bearer ${bedrockApiKeyString}`, "Content-Type": "application/json" },
    body: JSON.stringify({ anthropic_version: BEDROCK_VERSION_STRING, ...requestBodyDict }),
  });
  if (!bedrockResponse.ok) throw new Error(`${bedrockResponse.status} ${await bedrockResponse.text()}`);
  return bedrockResponse.json();
}
