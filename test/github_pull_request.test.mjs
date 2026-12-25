// Reading a GitHub pull request: public, from its .diff and raw.githubusercontent.com; private, through the API with a token. Fetch is stubbed.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { getPullRequestDict } from "../src/agent/github_pull_request.js";

const PULL_REQUEST_URL_STRING = "https://github.com/octo/repo/pull/12";
const HEAD_SHA_STRING = "fd3a050d09ca276b5bdefc59b52aab9ee18cb5c7";
const LS_REFS_URL_STRING = "https://github.com/octo/repo.git/git-upload-pack";
const LS_REFS_RESPONSE_STRING = `003f${HEAD_SHA_STRING} refs/pull/12/head\n0000`;
const OLD_SHA_STRING = "0".repeat(40);

test("the diff and the whole head files come back; deleted and oversize files are left out", async () => {
  const originalFetch = globalThis.fetch;
  const requestList = [];
  const diffString = [
    "diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-x\n+y",
    "diff --git a/dir/b.js b/dir/b.js\nnew file mode 100644\n--- /dev/null\n+++ b/dir/b.js\n@@ -0,0 +1 @@\n+z",
    "diff --git a/gone.js b/gone.js\ndeleted file mode 100644\n--- a/gone.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-q",
    "diff --git a/big.js b/big.js\nnew file mode 100644\n--- /dev/null\n+++ b/big.js\n@@ -0,0 +1 @@\n+w",
  ].join("\n") + "\n";
  globalThis.fetch = async (urlString, requestOptionsDict) => {
    requestList.push({ urlString, headerDict: requestOptionsDict.headers });
    if (urlString === LS_REFS_URL_STRING) return new Response(LS_REFS_RESPONSE_STRING);
    if (urlString.endsWith(".diff")) return new Response(diffString);
    return new Response(urlString.endsWith("big.js") ? "x".repeat(1000001) : `content of ${urlString.split("/").pop()}`);
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.equal(pullRequestDict.diffString, diffString);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "a.js", contentString: "content of a.js" }, { pathString: "dir/b.js", contentString: "content of b.js" }]);
    assert.deepEqual(requestList.map((request) => request.urlString), [
      "https://github.com/octo/repo/pull/12.diff",
      LS_REFS_URL_STRING,
      `https://raw.githubusercontent.com/octo/repo/${HEAD_SHA_STRING}/a.js`,
      `https://raw.githubusercontent.com/octo/repo/${HEAD_SHA_STRING}/dir/b.js`,
      `https://raw.githubusercontent.com/octo/repo/${HEAD_SHA_STRING}/big.js`,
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
    if (urlString === LS_REFS_URL_STRING) return new Response(LS_REFS_RESPONSE_STRING);
    return new Response(urlString.endsWith(".diff") ? 'diff --git "a/my file.js" "b/my file.js"\n--- "a/my file.js"\n+++ "b/my file.js"\n' : "content");
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "my file.js", contentString: "content" }]);
    assert.equal(urlStringList[2], `https://raw.githubusercontent.com/octo/repo/${HEAD_SHA_STRING}/my%20file.js`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a non-ASCII path in git's octal escapes is decoded as UTF-8", async () => {
  const originalFetch = globalThis.fetch;
  const urlStringList = [];
  globalThis.fetch = async (urlString) => {
    urlStringList.push(urlString);
    if (urlString === LS_REFS_URL_STRING) return new Response(LS_REFS_RESPONSE_STRING);
    return new Response(urlString.endsWith(".diff") ? '+++ "b/caf\\303\\251.js"\n' : "content");
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "café.js", contentString: "content" }]);
    assert.equal(urlStringList[2], `https://raw.githubusercontent.com/octo/repo/${HEAD_SHA_STRING}/caf%C3%A9.js`);
    urlStringList.length = 0;
    globalThis.fetch = async (urlString) => {
      urlStringList.push(urlString);
      if (urlString === LS_REFS_URL_STRING) return new Response(LS_REFS_RESPONSE_STRING);
      return new Response(urlString.endsWith(".diff") ? '+++ "b/a\\rb.js"\n' : "content");
    };
    assert.deepEqual((await getPullRequestDict(PULL_REQUEST_URL_STRING)).fileDictList, [{ pathString: "a\rb.js", contentString: "content" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the head SHA comes from git's ls-refs with the right request, and the files are read at that SHA, not at refs/pull", async () => {
  const originalFetch = globalThis.fetch;
  const requestList = [];
  globalThis.fetch = async (urlString, requestOptionsDict) => {
    requestList.push({ urlString, init: requestOptionsDict });
    if (urlString === LS_REFS_URL_STRING) return new Response(LS_REFS_RESPONSE_STRING);
    return new Response(urlString.endsWith(".diff") ? "+++ b/a.js\n" : "content");
  };
  try {
    await getPullRequestDict(PULL_REQUEST_URL_STRING);
    const { init: requestOptionsDict } = requestList.find((request) => request.urlString === LS_REFS_URL_STRING);
    assert.equal(requestOptionsDict.method, "POST");
    assert.deepEqual(requestOptionsDict.headers, { "User-Agent": "theboringcode.dev", "Content-Type": "application/x-git-upload-pack-request", Accept: "application/x-git-upload-pack-result", "Git-Protocol": "version=2" });
    assert.equal(requestOptionsDict.body, "0014command=ls-refs\n00010021ref-prefix refs/pull/12/head\n0000");
    assert.ok(requestList.some((request) => request.urlString === `https://raw.githubusercontent.com/octo/repo/${HEAD_SHA_STRING}/a.js`));
    assert.ok(requestList.every((request) => !request.urlString.includes("raw.githubusercontent.com") || !request.urlString.includes("refs/pull")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("when refs/pull lags a push, files that don't match the diff's blob SHA are read again at the new head", async () => {
  const { pullRequestDict, lsRefsCountInteger } = await getLaggingPullRequestDict([OLD_SHA_STRING, HEAD_SHA_STRING]);
  assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "a.js", contentString: "hello\n" }]);
  assert.equal(lsRefsCountInteger, 2);
});

test("when the head never matches the diff, the last read is returned after 3 ls-refs", async () => {
  const { pullRequestDict, lsRefsCountInteger } = await getLaggingPullRequestDict([OLD_SHA_STRING, OLD_SHA_STRING, OLD_SHA_STRING]);
  assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "a.js", contentString: "old\n" }]);
  assert.equal(lsRefsCountInteger, 3);
});

test("a file starting with a UTF-8 BOM matches its blob SHA on the first read (the bytes are hashed, not the decoded text)", async () => {
  const originalFetch = globalThis.fetch;
  let lsRefsCountInteger = 0;
  globalThis.fetch = async (urlString) => {
    if (urlString === LS_REFS_URL_STRING) {
      lsRefsCountInteger++;
      return new Response(LS_REFS_RESPONSE_STRING);
    }
    if (urlString.endsWith(".diff")) return new Response("diff --git a/bom.txt b/bom.txt\nindex 1111111..ed998ea 100644\n--- a/bom.txt\n+++ b/bom.txt\n@@ -1 +1 @@\n-x\n+hi\n");
    return new Response(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69, 0x0a]));
  };
  try {
    const pullRequestDict = await getPullRequestDict(PULL_REQUEST_URL_STRING);
    assert.deepEqual(pullRequestDict.fileDictList, [{ pathString: "bom.txt", contentString: "hi\n" }]);
    assert.equal(lsRefsCountInteger, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a failed or empty ls-refs gives the unreadable error", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const lsRefsResponse of [() => new Response("Not Found", { status: 404 }), () => new Response("0000")]) {
      globalThis.fetch = async (urlString) => urlString === LS_REFS_URL_STRING ? lsRefsResponse() : new Response("+++ b/a.js\n");
      await assert.rejects(getPullRequestDict(PULL_REQUEST_URL_STRING), /could not be read \(private, missing, or rate-limited\)/);
    }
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
  globalThis.fetch = async (urlString, requestOptionsDict) => {
    requestList.push({ urlString, headerDict: requestOptionsDict.headers });
    if (urlString.includes("/contents/")) return new Response(urlString.includes("big.js") ? "x".repeat(1000001) : `content of ${decodeURIComponent(urlString.split("/contents/")[1])}`);
    if (urlString.endsWith("/files?per_page=100")) return Response.json([{ filename: "a.js", status: "modified" }, { filename: "gone.js", status: "removed" }, { filename: "dir/my file.js", status: "added" }, { filename: "big.js", status: "added" }]);
    return requestOptionsDict.headers.Accept === "application/vnd.github.diff" ? new Response("the diff") : Response.json({ head: { sha: "abc123" } });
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

async function getLaggingPullRequestDict(lsRefsShaList) {
  const originalFetch = globalThis.fetch;
  let lsRefsCountInteger = 0;
  globalThis.fetch = async (urlString) => {
    if (urlString === LS_REFS_URL_STRING) return new Response(`003f${lsRefsShaList[lsRefsCountInteger++]} refs/pull/12/head\n0000`);
    if (urlString.endsWith(".diff")) return new Response("diff --git a/a.js b/a.js\nindex 1111111..ce01362 100644\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-old\n+hello\n");
    return new Response(urlString.includes(OLD_SHA_STRING) ? "old\n" : "hello\n");
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let isSettled = false;
    const pullRequestPromise = getPullRequestDict(PULL_REQUEST_URL_STRING).finally(() => { isSettled = true; });
    while (!isSettled) {
      await new Promise((resolvePromise) => setImmediate(resolvePromise));
      mock.timers.tick(2000);
    }
    return { pullRequestDict: await pullRequestPromise, lsRefsCountInteger };
  } finally {
    mock.timers.reset();
    globalThis.fetch = originalFetch;
  }
}
