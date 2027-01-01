// Starts the real Worker next to a stub of the website's AccountService, and connects MCP clients to it.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unstable_startWorker } from "wrangler";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

// Where the local Workers find each other, for the Service Binding between them.
const REGISTRY_DIR_STRING = mkdtempSync(join(tmpdir(), "worker-registry-"));

/**
 * Starts the stub of the website's Worker.
 *
 * @returns {Promise<object>} the started Worker
 */
export async function getStartedAccountWorker() {
  const accountWorker = await unstable_startWorker({ config: "test/account_service_stub/wrangler.jsonc", dev: { server: { port: 0 }, inspector: false, registry: REGISTRY_DIR_STRING } });
  await accountWorker.ready;
  return accountWorker;
}

/**
 * Starts the MCP Worker as one host sees it.
 *
 * @param {string} hostString the host, e.g. "mcp.theboringcode.dev"
 * @param {{isSecure?: boolean, settingDict?: Object<string, string>}} [optionDict] false for http, and settings that differ from wrangler.jsonc's
 * @returns {Promise<object>} the started Worker
 */
export async function getStartedWorkerByHost(hostString, { isSecure = true, settingDict = {} } = {}) {
  const bindingDict = Object.fromEntries(Object.entries(settingDict).map(([settingNameString, settingValueString]) => [settingNameString, { type: "plain_text", value: settingValueString }]));
  // persist false: each copy has its own database; copies that share one lock each other out.
  const startedWorker = await unstable_startWorker({ config: "wrangler.jsonc", bindings: bindingDict, dev: { server: { port: 0 }, inspector: false, registry: REGISTRY_DIR_STRING, persist: false, origin: { hostname: hostString, secure: isSecure } } });
  await startedWorker.ready;
  return startedWorker;
}

/**
 * Connects an MCP client to a started Worker.
 *
 * @param {object} startedWorker the Worker
 * @param {string} mcpUrlString the address, e.g. "https://mcp.theboringcode.dev/mcp"
 * @param {string} [tokenString] the bearer token; none for an anonymous client
 * @returns {Promise<Client>} the connected client
 */
export async function getConnectedClient(startedWorker, mcpUrlString, tokenString) {
  const mcpClient = new Client({ name: "test", version: "1.0.0" });
  await mcpClient.connect(new StreamableHTTPClientTransport(new URL(mcpUrlString), {
    fetch: (requestUrl, requestOptionsDict) => startedWorker.fetch(requestUrl, { ...requestOptionsDict, headers: { ...Object.fromEntries(new Headers(requestOptionsDict?.headers)), ...(tokenString && { Authorization: `Bearer ${tokenString}` }) } }),
  }));
  return mcpClient;
}

/**
 * Calls a tool.
 *
 * @param {Client} mcpClient the connected client
 * @param {string} toolString the tool
 * @param {object} argumentDict its arguments
 * @returns {Promise<string>} the text it answers
 */
export async function getToolTextString(mcpClient, toolString, argumentDict) {
  return (await mcpClient.callTool({ name: toolString, arguments: argumentDict })).content[0].text;
}
