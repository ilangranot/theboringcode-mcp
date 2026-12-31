// models.json: which level a call starts on, the one its second try moves up to, and what each model costs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getCostMicrodollarInteger, getLevelDict, getTryLevelDictList } from "../src/agent/model_settings.js";
import { getOurModelDict } from "../src/agent/our_key.js";

const getDiffString = (lineCountInteger) => `--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n context\n${"+x = 1\n".repeat(lineCountInteger)}`;
const getLevelStringList = (toolString, diffString) => getTryLevelDictList(toolString, diffString).map(({ levelString }) => levelString);

test("a review's level follows its changed lines, a question has its own, and the second try is one level up", () => {
  assert.deepEqual(getLevelStringList("review_code_changes", getDiffString(50)), ["standard", "deep"]);
  assert.deepEqual(getLevelStringList("review_code_changes", getDiffString(51)), ["standard", "deep"]);
  assert.deepEqual(getLevelStringList("review_code_changes", getDiffString(499)), ["standard", "deep"]);
  assert.deepEqual(getLevelStringList("review_code_changes", getDiffString(500)), ["deep", "deep"]);
  assert.deepEqual(getLevelStringList("talk_to_theboringcode"), ["light", "standard"]);
});

test("removed lines count as changed, a removed SQL comment too", () => {
  assert.deepEqual(getLevelStringList("review_code_changes", `--- a/a.sql\n+++ b/a.sql\n${"---comment\n".repeat(500)}`), ["deep", "deep"]);
});

test("each model costs its own price, rounded up; an unknown one costs the dearest's", () => {
  const usageDict = { input_tokens: 1000, cache_read_input_tokens: 10000, output_tokens: 2000 };
  assert.equal(getCostMicrodollarInteger(usageDict, "claude-haiku-5-5"), 1200);
  assert.equal(getCostMicrodollarInteger(usageDict, "claude-sonnet-5-6"), 23000);
  assert.equal(getCostMicrodollarInteger(usageDict, "claude-opus-5-5"), 46000);
  assert.equal(getCostMicrodollarInteger(usageDict, "claude-opus-5-5-20261001"), 46000);
  assert.equal(getCostMicrodollarInteger(usageDict, "claude-new-model"), 60000);
  assert.equal(getCostMicrodollarInteger({ input_tokens: 1, cache_creation_input_tokens: 1 }), 12);
  assert.equal(getCostMicrodollarInteger(undefined), 0);
});

test("a Haiku prompt over 100,000 tokens costs five times as much", () => {
  assert.equal(getCostMicrodollarInteger({ input_tokens: 100000, output_tokens: 2000 }, "claude-haiku-5-5"), 11000);
  assert.equal(getCostMicrodollarInteger({ input_tokens: 200000, output_tokens: 2000 }, "claude-haiku-5-5"), 105000);
});

test("OUR_KEY_MODEL is the off switch: one model, and no Bedrock key is read; without it the levels run on Bedrock", async () => {
  const testAccountServiceDict = { getBedrockApiKeyString: async () => "bedrock-test-key" };
  assert.deepEqual(await getOurModelDict({ OUR_KEY_MODEL: "claude-haiku-5-5", ACCOUNT: testAccountServiceDict }, "review_code_changes", getDiffString(1)), { modelString: "claude-haiku-5-5" });
  assert.deepEqual(await getOurModelDict({ ACCOUNT: testAccountServiceDict }, "review_code_changes", getDiffString(1)),
    { modelString: "claude-sonnet-5-6", effortString: "low", retryLevelDict: getLevelDict("deep"), bedrockApiKeyString: "bedrock-test-key" });
  assert.equal((await getOurModelDict({ BEDROCK_API_KEY: "site-test-key" }, "talk_to_theboringcode")).bedrockApiKeyString, "site-test-key");
});
