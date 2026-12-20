// Reading a public GitHub pull request: its diff and the whole head version of each changed file, with GitHub stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPullRequestDict } from "../src/agent/github_pull_request.js";

const PULL_REQUEST_URL_STRING = "https://github.com/octo/repo/pull/12";

test("the diff and the whole head files come back; removed and oversize files are left out", async () => {
  const originalFetch = globalThis.fetch;
  const requestList = [];
  globalThis.fetch = async (urlString, init) => {
    requestList.push({ urlString, headerDict: init.headers });
    if (urlString.endsWith("/pulls/12")) return new Response("diff --git a/a.js b/a.js\n");
    if (urlString.endsWith("/pulls/12/files?per_page=100")) {
      return Response.json([{ filename: "a.js", status: "modified", raw_url: "https://raw/a.js" }, { filename: "b.js", status: "added", raw_url: "https://raw/b.js" },
        { filename: "gone.js", status: "removed", raw_url: "https://raw/gone.js" }, { filename: "big.js", status: "added", raw_url: "https://raw/big.js" }]);
    }
    return new Response(urlString.endsWith("big.js") ? "x".repeat(1000001) : `content of ${urlString.split("/").pop()}`);
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.equal(pullRequestDict.diffString, "diff --git a/a.js b/a.js\n");
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "a.js", contentString: "content of a.js" }, { pathString: "b.js", contentString: "content of b.js" }]);
    assert.equal(requestList.some((request) => request.urlString.includes("gone.js")), false);
    assert.equal(requestList[0].urlString, "https://api.github.com/repos/octo/repo/pulls/12");
    assert.deepEqual(requestList[0].headerDict, { "User-Agent": "theboringcode.dev", "X-GitHub-Api-Version": "2022-11-28", Accept: "application/vnd.github.diff" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a private, missing or rate-limited pull request throws an error that says what to do", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("Not Found", { status: 404 });
  try {
    await assert.rejects(getPullRequestDict(PULL_REQUEST_URL_STRING), /could not be read \(private, missing, or rate-limited\). Paste the `diff` and `files` instead\./);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a URL that is not a GitHub pull request is rejected before any request", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => assert.fail("no request expected");
  try {
    await assert.rejects(getPullRequestDict("https://example.com/octo/repo/pull/12"), /pullRequestUrl must look like/);
    await assert.rejects(getPullRequestDict("https://github.com/../x/pull/1"), /pullRequestUrl must look like/);
    await assert.rejects(getPullRequestDict("https://github.com/x/../pull/1"), /pullRequestUrl must look like/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
