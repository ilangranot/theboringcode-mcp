// Review outcome: clean or not, and how many numbered findings, read from the answer without keeping its text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getReviewOutcomeDict } from "../src/agent/review_outcome.js";

test("an answer starting with Clean is clean with no findings", () => {
  assert.deepEqual(getReviewOutcomeDict("  Clean: no Torah findings. Go on."), { reviewFindingCountInteger: 0, isCleanReview: true });
  assert.deepEqual(getReviewOutcomeDict("Clean: no Torah findings.\n1. Open the pull request.\n2. Move the story to In Review."), { reviewFindingCountInteger: 0, isCleanReview: true });
});

test("three numbered findings count three, and indented sub-items don't count", () => {
  assert.deepEqual(getReviewOutcomeDict("1. Name `x`.\n   1. detail\n2. Add docs.\n3. Reorder."), { reviewFindingCountInteger: 3, isCleanReview: false });
});

test("a numbered list inside a code block is not a finding", () => {
  assert.deepEqual(getReviewOutcomeDict("1. Fix this:\n```\n1. step\n2. step\n```\n2. And this."), { reviewFindingCountInteger: 2, isCleanReview: false });
});
