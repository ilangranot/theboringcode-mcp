// The free trial: about $1.50 of our agent per account, metered from token usage, then free-fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getCostMicrodollarInteger, getTrialApiKeyString, isTrialOverAfterUsage } from "../src/trial/free_trial.js";

const TEST_TRIAL_KEY_STRING = "sk-ant-test-trial-key-not-real-000000";

test("a reply costs its tokens at Opus 4.8 prices, rounded up, so the trial never runs over", () => {
  assert.equal(getCostMicrodollarInteger({ input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 10000, output_tokens: 2000 }), 60000);
  assert.equal(getCostMicrodollarInteger({ input_tokens: 1, cache_creation_input_tokens: 1 }), 12);
  assert.equal(getCostMicrodollarInteger(undefined), 0);
});

test("a Haiku reply costs Haiku's prices, five times as much once the prompt is over 100,000 tokens", () => {
  assert.equal(getCostMicrodollarInteger({ input_tokens: 50000, output_tokens: 2000 }, "claude-haiku-5-5"), 6000);
  assert.equal(getCostMicrodollarInteger({ input_tokens: 200000, output_tokens: 2000 }, "claude-haiku-5-5"), 105000);
});

test("the trial key is given only while trial is left, and the reply that crosses $1.50 says the trial is over", async () => {
  const testWorkerEnvironment = { TRIAL_ANTHROPIC_API_KEY: TEST_TRIAL_KEY_STRING };
  assert.equal(getTrialApiKeyString(testWorkerEnvironment, { trial_spent_microdollar: 1499999 }), TEST_TRIAL_KEY_STRING);
  assert.equal(getTrialApiKeyString(testWorkerEnvironment, { trial_spent_microdollar: 1500000 }), null);
  assert.equal(getTrialApiKeyString({}, { trial_spent_microdollar: 0 }), null);
  let spentMicrodollarInteger = 1400000;
  const testDb = { prepare: () => ({ bind: (costInteger) => ({ first: async () => ({ trial_spent_microdollar: spentMicrodollarInteger += costInteger }) }) }) };
  assert.equal(await isTrialOverAfterUsage({ DB: testDb }, 1, { output_tokens: 1000 }), false);
  assert.equal(await isTrialOverAfterUsage({ DB: testDb }, 1, { output_tokens: 4000 }), true);
});
