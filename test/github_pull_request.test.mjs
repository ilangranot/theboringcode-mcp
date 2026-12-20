// Reading a GitHub pull request: public, from its .diff and raw.githubusercontent.com; private, through the API with a token. Fetch is stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPullRequestDict } from "../src/agent/github_pull_request.js";

const PULL_REQUEST_URL_STRING = "https://github.com/octo/repo/pull/12";

test("the diff and the whole head files come back; deleted and oversize files are left out", async () => {
  const originalFetch = globalThis.fetch;
  const requestList = [];
  const diffString = [
    "diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-x\n+y",
    "diff --git a/dir/b.js b/dir/b.js\nnew file mode 100644\n--- /dev/null\n+++ b/dir/b.js\n@@ -0,0 +1 @@\n+z",
    "diff --git a/gone.js b/gone.js\ndeleted file mode 100644\n--- a/gone.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-q",
    "diff --git a/big.js b/big.js\nnew file mode 100644\n--- /dev/null\n+++ b/big.js\n@@ -0,0 +1 @@\n+w",
  ].join("\n") + "\n";
  globalThis.fetch = async (urlString, init) => {
    requestList.push({ urlString, headerDict: init.headers });
    if (urlString.endsWith(".diff")) return new Response(diffString);
    return new Response(urlString.endsWith("big.js") ? "x".repeat(1000001) : `content of ${urlString.split("/").pop()}`);
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.equal(pullRequestDict.diffString, diffString);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "a.js", contentString: "content of a.js" }, { pathString: "dir/b.js", contentString: "content of b.js" }]);
    assert.deepEqual(requestList.map((request) => request.urlString), [
      "https://github.com/octo/repo/pull/12.diff",
      "https://raw.githubusercontent.com/octo/repo/refs/pull/12/head/a.js",
      "https://raw.githubusercontent.com/octo/repo/refs/pull/12/head/dir/b.js",
      "https://raw.githubusercontent.com/octo/repo/refs/pull/12/head/big.js",
    ]);
    assert.ok(requestList.every((request) => request.headerDict["User-Agent"] === "theboringcode.dev"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a quoted path loses its quotes and is URL-encoded per segment", async () => {
  const originalFetch = globalThis.fetch;
  const urlStringList = [];
  globalThis.fetch = async (urlString) => {
    urlStringList.push(urlString);
    return new Response(urlString.endsWith(".diff") ? 'diff --git "a/my file.js" "b/my file.js"\n--- "a/my file.js"\n+++ "b/my file.js"\n' : "content");
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "my file.js", contentString: "content" }]);
    assert.equal(urlStringList[1], "https://raw.githubusercontent.com/octo/repo/refs/pull/12/head/my%20file.js");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a non-ASCII path in git's octal escapes is decoded as UTF-8", async () => {
  const originalFetch = globalThis.fetch;
  const urlStringList = [];
  globalThis.fetch = async (urlString) => {
    urlStringList.push(urlString);
    return new Response(urlString.endsWith(".diff") ? '+++ "b/caf\\303\\251.js"\n' : "content");
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "café.js", contentString: "content" }]);
    assert.equal(urlStringList[1], "https://raw.githubusercontent.com/octo/repo/refs/pull/12/head/caf%C3%A9.js");
    urlStringList.length = 0;
    globalThis.fetch = async (urlString) => {
      urlStringList.push(urlString);
      return new Response(urlString.endsWith(".diff") ? '+++ "b/a\\rb.js"\n' : "content");
    };
    assert.deepEqual((await getPullRequestDict(PULL_REQUEST_URL_STRING)).fileDictList, [{ pathString: "a\rb.js", contentString: "content" }]);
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

test("with a token the API gives the diff, head.sha, the changed paths (removed files skipped) and the whole files at that sha", async () => {
  const originalFetch = globalThis.fetch;
  const requestList = [];
  globalThis.fetch = async (urlString, init) => {
    requestList.push({ urlString, headerDict: init.headers });
    if (urlString.includes("/contents/")) return new Response(urlString.includes("big.js") ? "x".repeat(1000001) : `content of ${decodeURIComponent(urlString.split("/contents/")[1])}`);
    if (urlString.endsWith("/files?per_page=100")) return Response.json([{ filename: "a.js", status: "modified" }, { filename: "gone.js", status: "removed" }, { filename: "dir/my file.js", status: "added" }, { filename: "big.js", status: "added" }]);
    return init.headers.Accept === "application/vnd.github.diff" ? new Response("the diff") : Response.json({ head: { sha: "abc123" } });
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING, "ghs_token");
    assert.deepEqual(pullRequestDict, { diffString: "the diff", fileDictList: [{ pathString: "a.js", contentString: "content of a.js?ref=abc123" }, { pathString: "dir/my file.js", contentString: "content of dir/my file.js?ref=abc123" }] });
    assert.deepEqual(requestList.map((request) => request.urlString).sort(), [
      "https://api.github.com/repos/octo/repo/contents/a.js?ref=abc123",
      "https://api.github.com/repos/octo/repo/contents/big.js?ref=abc123",
      "https://api.github.com/repos/octo/repo/contents/dir/my%20file.js?ref=abc123",
      "https://api.github.com/repos/octo/repo/pulls/12",
      "https://api.github.com/repos/octo/repo/pulls/12",
      "https://api.github.com/repos/octo/repo/pulls/12/files?per_page=100",
    ]);
    assert.deepEqual(requestList.filter((request) => request.urlString.endsWith("/pulls/12")).map((request) => request.headerDict.Accept).sort(), ["application/vnd.github+json", "application/vnd.github.diff"]);
    assert.ok(requestList.filter((request) => request.urlString.includes("/contents/")).every((request) => request.headerDict.Accept === "application/vnd.github.raw"));
    assert.ok(requestList.every((request) => request.headerDict.Authorization === "Bearer ghs_token" && request.headerDict["X-GitHub-Api-Version"] === "2022-11-28" && request.headerDict["User-Agent"] === "theboringcode.dev"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("with a token, a pull request the token cannot see throws the same error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("Not Found", { status: 404 });
  try {
    await assert.rejects(getPullRequestDict(PULL_REQUEST_URL_STRING, "ghs_token"), /could not be read/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
