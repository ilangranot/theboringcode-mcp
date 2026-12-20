// Grafana counter: one STATS_ANALYTICS data point per logged request, with its type, our own requests and bots marked, and the MCP call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addRequestDataPoint } from "../src/stats/request_stats.js";

test("a request records its type, path, referrer host, notrack, person or bot, MCP call and status", () => {
  const dataPointList = [];
  const env = { STATS_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } };
  const personRequest = new Request("https://theboringcode.dev/graph", { headers: { Referer: "https://news.ycombinator.com/item?id=1", "User-Agent": "Mozilla/5.0 (Macintosh)" } });
  addRequestDataPoint(env, personRequest, new Response("", { status: 200 }), { sessionTypeString: "page_view", isNotrack: false, mcpDict: {} });
  addRequestDataPoint(env, new Request("https://theboringcode.dev/mcp", { headers: { "User-Agent": "Googlebot/2.1" } }), new Response("", { status: 401 }),
    { sessionTypeString: "mcp", isNotrack: true, mcpDict: { mcp_method: "initialize", mcp_client_name: "cursor" }, visitorKeyString: "anon:0123456789abcdef" });
  assert.deepEqual(dataPointList[0], { indexes: ["/graph"], blobs: ["page_view", "/graph", "news.ycombinator.com", "", "tracked", "person", "", "", "", ""], doubles: [200] });
  assert.deepEqual(dataPointList[1].blobs.slice(4), ["notrack", "bot", "initialize", "", "cursor", "anon:0123456789abcdef"]);
  assert.deepEqual(dataPointList[1].doubles, [401]);
  addRequestDataPoint(env, new Request(`https://theboringcode.dev/${"a".repeat(200)}`), new Response("", { status: 404 }), { sessionTypeString: "page_view", isNotrack: false, mcpDict: {} });
  assert.equal(dataPointList[2].indexes[0].length, 96);
  assert.doesNotThrow(() => addRequestDataPoint({}, personRequest, new Response(""), { sessionTypeString: "page_view", isNotrack: false, mcpDict: {} }));
});
