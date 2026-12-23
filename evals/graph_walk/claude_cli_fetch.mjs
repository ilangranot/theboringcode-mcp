// Lets the eval run without an API key: requests to the Messages API go through the signed-in Claude Code CLI instead, with the same model, system prompt, effort and schema.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

const TIMEOUT_MILLISECOND_INTEGER = 300000;
const MAX_CALL_COST_STRING = "1";

/**
 * Answers a Messages API request with the Claude Code CLI.
 *
 * @param {string|Request} input the request or its URL
 * @param {RequestInit} [init] the request's options
 * @returns {Promise<Response>} a Messages API response; usage.cost_usd is what the CLI reports
 * @throws {Error} if the CLI fails
 */
export async function getClaudeCliResponse(input, init) {
  const { model, system, messages, output_config: { effort, format } } = JSON.parse(init?.body ?? await input.text());
  const argumentList = ["-p", "--output-format", "json", "--model", model, "--effort", effort, "--system-prompt", system[0].text, "--tools", "", "--setting-sources", "",
    "--strict-mcp-config", "--no-session-persistence", "--max-budget-usd", MAX_CALL_COST_STRING, ...(format ? ["--json-schema", JSON.stringify(format.schema)] : [])];
  const resultDict = JSON.parse(await getCliOutputString(argumentList, messages.at(-1).content));
  if (resultDict.is_error) throw new Error(`claude -p: ${resultDict.result || resultDict.subtype}`);
  const textString = format ? JSON.stringify(resultDict.structured_output) : resultDict.result;
  return new Response(JSON.stringify({ id: "msg_cli", type: "message", role: "assistant", model, stop_reason: "end_turn", content: [{ type: "text", text: textString }],
    usage: { ...resultDict.usage, cost_usd: resultDict.total_cost_usd } }), { headers: { "Content-Type": "application/json" } });
}

function getCliOutputString(argumentList, inputString) {
  return new Promise((resolve, reject) => {
    const cliProcess = spawn("claude", argumentList, { cwd: tmpdir(), timeout: TIMEOUT_MILLISECOND_INTEGER, env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" } });
    let outputString = "";
    let errorString = "";
    cliProcess.stdout.on("data", (chunk) => { outputString += chunk; });
    cliProcess.stderr.on("data", (chunk) => { errorString += chunk; });
    cliProcess.on("error", reject);
    cliProcess.on("close", (codeInteger) => (outputString ? resolve(outputString) : reject(new Error(`claude -p exited ${codeInteger}: ${errorString.slice(0, 500)}`))));
    cliProcess.stdin.end(inputString);
  });
}
