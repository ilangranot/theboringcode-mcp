// The free trial: about $1.50 of our agent per account, metered from token usage, then free-fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getTrialApiKeyString, isTrialOverAfterUsage } from "../src/trial/free_trial.js";

const TEST_TRIAL_KEY_STRING = "sk-ant-test-trial-key-not-real-000000";

test("the trial key is given only while trial is left, and the reply that crosses $1.50 says the trial is over", async () => {
  const testWorkerEnvironment = { TRIAL_ANTHROPIC_API_KEY: TEST_TRIAL_KEY_STRING };
  assert.equal(getTrialApiKeyString(testWorkerEnvironment, { trial_spent_microdollar: 1499999 }), TEST_TRIAL_KEY_STRING);
  assert.equal(getTrialApiKeyString(testWorkerEnvironment, { trial_spent_microdollar: 1500000 }), null);
  assert.equal(getTrialApiKeyString({}, { trial_spent_microdollar: 0 }), null);
  let spentMicrodollarInteger = 1400000;
  const testDb = { prepare: () => ({ bind: (costInteger) => ({ first: async () => ({ trial_spent_microdollar: spentMicrodollarInteger += costInteger }) }) }) };
  assert.equal(await isTrialOverAfterUsage({ DB: testDb }, 1, { cost_microdollar: 25000 }), false);
  assert.equal(await isTrialOverAfterUsage({ DB: testDb }, 1, { cost_microdollar: 100000 }), true);
});
