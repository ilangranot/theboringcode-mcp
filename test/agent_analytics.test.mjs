// The data point layout the dashboard queries depend on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addInteractionDataPoint } from "../src/agent/agent_analytics.js";

test("one interaction is one data point: caller as index, then surface, tool, caller, outcome, tracked, model; tokens, time and cost as numbers", () => {
  const dataPointList = [];
  const testWorkerEnvironment = { AGENT_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } };
  addInteractionDataPoint(testWorkerEnvironment, { surfaceString: "mcp", toolString: "review_code_changes", callerString: "trial", outcomeString: "agent",
    usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40, model: "claude-haiku-5-5", cost_microdollar: 50 }, startMillisecondInteger: Date.now() });
  assert.deepEqual(dataPointList[0].indexes, ["trial"]);
  assert.deepEqual(dataPointList[0].blobs, ["mcp", "review_code_changes", "trial", "agent", "tracked", "", "claude-haiku-5-5"]);
  assert.deepEqual(dataPointList[0].doubles.slice(0, 4), [10, 20, 30, 40]);
  assert.equal(dataPointList[0].doubles[5], 50);
  assert.doesNotThrow(() => addInteractionDataPoint({}, { surfaceString: "review", toolString: "review", callerString: "anonymous", outcomeString: "tool", startMillisecondInteger: Date.now() }));
});

test("our own calls are marked notrack in blob5", () => {
  const dataPointList = [];
  const testWorkerEnvironment = { AGENT_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } };
  addInteractionDataPoint(testWorkerEnvironment, { surfaceString: "review", toolString: "review", callerString: "anonymous", outcomeString: "tool", startMillisecondInteger: Date.now(), sessionDict: { isNotrack: true } });
  assert.equal(dataPointList[0].blobs[4], "notrack");
});
