// The data point layout the dashboard queries depend on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addInteractionDataPoint } from "../src/agent/agent_analytics.js";

test("one interaction is one data point: caller as index, then surface, tool, caller, outcome; tokens and time as numbers", () => {
  const dataPointList = [];
  const env = { AGENT_ANALYTICS: { writeDataPoint: (dataPoint) => dataPointList.push(dataPoint) } };
  addInteractionDataPoint(env, { surfaceString: "mcp", toolString: "review_code_changes", callerString: "trial", outcomeString: "agent",
    usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40 }, startMillisecondInteger: Date.now() });
  assert.deepEqual(dataPointList[0].indexes, ["trial"]);
  assert.deepEqual(dataPointList[0].blobs, ["mcp", "review_code_changes", "trial", "agent"]);
  assert.deepEqual(dataPointList[0].doubles.slice(0, 4), [10, 20, 30, 40]);
  assert.doesNotThrow(() => addInteractionDataPoint({}, { surfaceString: "review", toolString: "review", callerString: "anonymous", outcomeString: "tool", startMillisecondInteger: Date.now() }));
});
