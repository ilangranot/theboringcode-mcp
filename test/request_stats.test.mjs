// Grafana counter: one STATS_ANALYTICS data point per logged request, with its type, our own requests and bots marked, and the MCP call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addRequestDataPoint } from "../src/stats/request_stats.js";

test("a request records its type, path, referrer host, notrack, person or bot, MCP call and status", () => {
  const dataPointList = [];
  const testWorkerEnvironment = { STATS_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } };
  const personRequest = new Request("https://theboringcode.dev/graph", { headers: { Referer: "https://news.ycombinator.com/item?id=1", "User-Agent": "Mozilla/5.0 (Macintosh)" } });
  addRequestDataPoint(testWorkerEnvironment, personRequest, new Response("", { status: 200 }), { sessionTypeString: "page_view", isNotrack: false, mcpDict: {} });
  addRequestDataPoint(testWorkerEnvironment, new Request("https://theboringcode.dev/mcp", { headers: { "User-Agent": "Googlebot/2.1" } }), new Response("", { status: 401 }),
    { sessionTypeString: "mcp", isNotrack: true, mcpDict: { mcp_method: "initialize", mcp_client_name: "cursor" }, visitorKeyString: "anon:0123456789abcdef" });
  assert.deepEqual(dataPointList[0], { indexes: ["/graph"], blobs: ["page_view", "/graph", "news.ycombinator.com", "", "tracked", "person", "", "", "", "", ""], doubles: [200, 0] });
  assert.deepEqual(dataPointList[1].blobs.slice(4), ["notrack", "bot", "initialize", "", "cursor", "anon:0123456789abcdef", ""]);
  assert.deepEqual(dataPointList[1].doubles, [401, 0]);
  addRequestDataPoint(testWorkerEnvironment, new Request(`https://theboringcode.dev/${"a".repeat(200)}`), new Response("", { status: 404 }), { sessionTypeString: "page_view", isNotrack: false, mcpDict: {} });
  assert.equal(dataPointList[2].indexes[0].length, 96);
  assert.doesNotThrow(() => addRequestDataPoint({}, personRequest, new Response(""), { sessionTypeString: "page_view", isNotrack: false, mcpDict: {} }));
});

test("a review records its outcome in blob11 and its finding count in double2, so Grafana can chart how often TBC finds the code clean", () => {
  const dataPointList = [];
  const testWorkerEnvironment = { STATS_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } };
  const reviewRequest = new Request("https://theboringcode.dev/mcp", { method: "POST" });
  addRequestDataPoint(testWorkerEnvironment, reviewRequest, new Response(""), { sessionTypeString: "mcp", isNotrack: false, mcpDict: { mcp_tool: "review_code_changes" }, reviewFindingCountInteger: 3, isCleanReview: false });
  addRequestDataPoint(testWorkerEnvironment, reviewRequest, new Response(""), { sessionTypeString: "mcp", isNotrack: false, mcpDict: { mcp_tool: "review_code_changes" }, reviewFindingCountInteger: 0, isCleanReview: true });
  assert.deepEqual(dataPointList.map((dataPoint) => [dataPoint.blobs[10], dataPoint.doubles[1]]), [["findings", 3], ["clean", 0]]);
});
