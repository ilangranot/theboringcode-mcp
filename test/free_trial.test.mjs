// The free trial: about $1.50 of our agent per account, metered from token usage, then free-fallback.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { unstable_startWorker } from "wrangler";
import { getCostMicrodollarInteger, getTrialApiKeyString, isTrialOverAfterUsage } from "../src/account/free_trial.js";

const SITE_URL_STRING = "https://theboringcode.dev";
const TEST_TRIAL_KEY_STRING = "sk-ant-test-trial-key-not-real-000000";
let worker;

before(async () => {
  worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    bindings: { KEY_ENCRYPTION_SECRET: { type: "plain_text", value: randomBytes(32).toString("base64") }, TRIAL_ANTHROPIC_API_KEY: { type: "plain_text", value: TEST_TRIAL_KEY_STRING } },
    dev: { server: { port: 0 }, inspector: false, origin: { hostname: "theboringcode.dev", secure: true } },
  });
  await worker.ready;
});
after(() => worker?.dispose());

test("a reply costs its tokens at Opus 4.8 prices, rounded up, so the trial never runs over", () => {
  assert.equal(getCostMicrodollarInteger({ input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 10000, output_tokens: 2000 }), 60000);
  assert.equal(getCostMicrodollarInteger({ input_tokens: 1, cache_creation_input_tokens: 1 }), 12);
  assert.equal(getCostMicrodollarInteger(undefined), 0);
});

test("the trial key is given only while trial is left, and the reply that crosses $1.50 says the trial is over", async () => {
  const env = { TRIAL_ANTHROPIC_API_KEY: TEST_TRIAL_KEY_STRING };
  assert.equal(getTrialApiKeyString(env, { trial_spent_microdollar: 1499999 }), TEST_TRIAL_KEY_STRING);
  assert.equal(getTrialApiKeyString(env, { trial_spent_microdollar: 1500000 }), null);
  assert.equal(getTrialApiKeyString({}, { trial_spent_microdollar: 0 }), null);
  let spentMicrodollarInteger = 1400000;
  const testDb = { prepare: () => ({ bind: (costInteger) => ({ first: async () => ({ trial_spent_microdollar: spentMicrodollarInteger += costInteger }) }) }) };
  assert.equal(await isTrialOverAfterUsage({ DB: testDb }, 1, { output_tokens: 1000 }), false);
  assert.equal(await isTrialOverAfterUsage({ DB: testDb }, 1, { output_tokens: 4000 }), true);
});

test("a new account starts with $1.50 of trial when the trial key is set", async () => {
  const signupResponse = await worker.fetch(`${SITE_URL_STRING}/api/signup`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: SITE_URL_STRING, "CF-Connecting-IP": `10.7.${randomBytes(2).join(".")}` },
    body: JSON.stringify({ username: `trial_${randomBytes(5).toString("hex")}`, password: "correct horse battery staple" }),
  });
  assert.equal((await signupResponse.json()).trialLeftCentInteger, 150);
  const meDict = await (await worker.fetch(`${SITE_URL_STRING}/api/me`, { headers: { Cookie: signupResponse.headers.get("set-cookie").split(";")[0] } })).json();
  assert.equal(meDict.trialLeftCentInteger, 150);
});
