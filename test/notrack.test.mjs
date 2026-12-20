// Our own traffic: ?notrack or the tbc_notrack=1 cookie, unless ?track.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isNotrackRequest } from "../src/tracking/notrack.js";

test("?notrack and the cookie mark a request as ours; ?track and nothing don't", () => {
  assert.equal(isNotrackRequest(new Request("https://theboringcode.dev/mcp?notrack")), true);
  assert.equal(isNotrackRequest(new Request("https://theboringcode.dev/review", { headers: { Cookie: "a=1; tbc_notrack=1" } })), true);
  assert.equal(isNotrackRequest(new Request("https://theboringcode.dev/?track", { headers: { Cookie: "tbc_notrack=1" } })), false);
  assert.equal(isNotrackRequest(new Request("https://theboringcode.dev/mcp")), false);
});
