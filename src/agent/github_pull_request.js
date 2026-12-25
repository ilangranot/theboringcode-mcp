// Reads a public GitHub pull request without api.github.com (60 requests an hour per shared Workers IP): the diff comes from github.com/.../pull/N.diff, the changed paths are parsed from it, and each whole head file comes from raw.githubusercontent.com at the head commit's SHA (read from git's ls-refs, not the API), so a cached copy is never stale.
// refs/pull/N/head can lag a push by seconds while the .diff is already new, so each file's git blob SHA is checked against the diff's `index old..new` line; on a mismatch the head is read again (3 tries, 2 s apart).
// With a user access token it reads a private one through the API instead: the diff, head.sha, the changed paths, and each whole file at that sha.
export const PULL_REQUEST_URL_REGEX = /^https:\/\/github\.com\/(?!\.+\/)([\w.-]+)\/(?!\.+\/)([\w.-]+)\/pull\/(\d+)\/?$/;
const MAX_CHARACTER_COUNT_INTEGER = 1000000;
const GITHUB_HEADER_DICT = { "User-Agent": "theboringcode.dev" };
const UNREADABLE_MESSAGE_STRING = "The pull request could not be read (private, missing, or rate-limited). Paste the `diff` and `files` instead.";
const MAX_FILE_COUNT_INTEGER = 100;
const HEAD_READ_ATTEMPT_COUNT_INTEGER = 3;
const HEAD_RETRY_WAIT_MILLISECOND_INTEGER = 2000;

/**
 * Fetches a pull request's diff and the whole head content of each changed file (public through github.com and raw.githubusercontent.com, private through the API with `tokenString`); deleted, binary and oversize files are left out.
 * On the public path the changed paths are read from the diff's `+++ b/<path>` lines; a quoted path (unusual characters) is unquoted and unescaped.
 *
 * @param {string} pullRequestUrlString e.g. https://github.com/owner/repo/pull/12
 * @param {string} [tokenString] a GitHub token that can read the repository; without it only public pull requests are read
 * @returns {Promise<{diffString: string, fileDictList: {pathString: string, contentString: string}[]}>} the diff (cut at 1,000,000 characters) and up to 100 files
 * @throws {Error} when the URL is not a GitHub pull request URL, or GitHub does not give the pull request (private, missing or rate-limited)
 */
export async function getPullRequestDict(pullRequestUrlString, tokenString) {
  const [, ownerString, repoString, pullRequestNumberString] = pullRequestUrlString.match(PULL_REQUEST_URL_REGEX) || [];
  if (!pullRequestNumberString) throw new Error("pullRequestUrl must look like https://github.com/owner/repo/pull/12");
  return tokenString ? getPrivatePullRequestDict(`https://api.github.com/repos/${ownerString}/${repoString}`, pullRequestNumberString, tokenString)
    : getPublicPullRequestDict(ownerString, repoString, pullRequestNumberString);
}

async function getPublicPullRequestDict(ownerString, repoString, pullRequestNumberString) {
  const diffResponse = await fetch(`https://github.com/${ownerString}/${repoString}/pull/${pullRequestNumberString}.diff`, { headers: GITHUB_HEADER_DICT });
  if (!diffResponse.ok) throw new Error(UNREADABLE_MESSAGE_STRING);
  const diffString = await diffResponse.text();
  const pathStringList = getPathStringListFrom(diffString);
  const blobShaPrefixByPathDict = getBlobShaPrefixByPathDictFrom(diffString);
  for (let attemptInteger = 1; ; attemptInteger++) {
    const rawUrlPrefixString = `https://raw.githubusercontent.com/${ownerString}/${repoString}/${await getHeadShaString(ownerString, repoString, pullRequestNumberString)}/`;
    const fileDictList = await getFileDictList(rawUrlPrefixString, "", GITHUB_HEADER_DICT, pathStringList);
    if (attemptInteger === HEAD_READ_ATTEMPT_COUNT_INTEGER || await isFileDictListMatchingDiff(fileDictList, blobShaPrefixByPathDict)) {
      return { diffString: diffString.slice(0, MAX_CHARACTER_COUNT_INTEGER), fileDictList: getFileDictListWithoutByteArray(fileDictList) };
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, HEAD_RETRY_WAIT_MILLISECOND_INTEGER));
  }
}

async function getHeadShaString(ownerString, repoString, pullRequestNumberString) {
  const getPacketLineString = (packetLineContentString) => (packetLineContentString.length + 4).toString(16).padStart(4, "0") + packetLineContentString;
  const refResponse = await fetch(`https://github.com/${ownerString}/${repoString}.git/git-upload-pack`, {
    method: "POST",
    headers: { ...GITHUB_HEADER_DICT, "Content-Type": "application/x-git-upload-pack-request", Accept: "application/x-git-upload-pack-result", "Git-Protocol": "version=2" },
    body: getPacketLineString("command=ls-refs\n") + "0001" + getPacketLineString(`ref-prefix refs/pull/${pullRequestNumberString}/head\n`) + "0000",
  });
  const headShaString = refResponse.ok && (await refResponse.text()).match(new RegExp(`([0-9a-f]{40}) refs/pull/${pullRequestNumberString}/head\\n`))?.[1];
  if (!headShaString) throw new Error(UNREADABLE_MESSAGE_STRING);
  return headShaString;
}

async function getPrivatePullRequestDict(repoUrlString, pullRequestNumberString, tokenString) {
  const headerDict = { ...GITHUB_HEADER_DICT, Authorization: `Bearer ${tokenString}`, "X-GitHub-Api-Version": "2022-11-28" };
  const pullUrlString = `${repoUrlString}/pulls/${pullRequestNumberString}`;
  const [diffResponse, pullResponse, changeResponse] = await Promise.all([
    fetch(pullUrlString, { headers: { ...headerDict, Accept: "application/vnd.github.diff" } }),
    fetch(pullUrlString, { headers: { ...headerDict, Accept: "application/vnd.github+json" } }),
    fetch(`${pullUrlString}/files?per_page=${MAX_FILE_COUNT_INTEGER}`, { headers: { ...headerDict, Accept: "application/vnd.github+json" } }),
  ]);
  if (!diffResponse.ok || !pullResponse.ok || !changeResponse.ok) throw new Error(UNREADABLE_MESSAGE_STRING);
  const pathStringList = (await changeResponse.json()).filter((changeDict) => changeDict.status !== "removed").map((changeDict) => changeDict.filename);
  const headShaString = (await pullResponse.json()).head.sha;
  return { diffString: (await diffResponse.text()).slice(0, MAX_CHARACTER_COUNT_INTEGER),
    fileDictList: getFileDictListWithoutByteArray(await getFileDictList(`${repoUrlString}/contents/`, `?ref=${headShaString}`, { ...headerDict, Accept: "application/vnd.github.raw" }, pathStringList)) };
}

async function getFileDictList(urlPrefixString, urlSuffixString, headerDict, pathStringList) {
  return (await Promise.all(pathStringList.map((pathString) => getFileDictByPath(urlPrefixString, urlSuffixString, headerDict, pathString)))).filter(Boolean);
}

function getPathStringListFrom(diffString) {
  return [...diffString.matchAll(/^\+\+\+ (?:"b\/(.*)"|b\/(.*))$/gm)].map((headPathMatch) => headPathMatch[2] ?? getUnquotedPathStringFrom(headPathMatch[1])).slice(0, MAX_FILE_COUNT_INTEGER);
}

function getBlobShaPrefixByPathDictFrom(diffString) {
  const blobShaPrefixByPathDict = {};
  for (const fileDiffString of diffString.split(/^diff --git /m)) {
    const blobShaPrefixString = fileDiffString.match(/^index [0-9a-f]+\.\.([0-9a-f]+)/m)?.[1];
    const pathMatchArray = fileDiffString.match(/^\+\+\+ (?:"b\/(.*)"|b\/(.*))$/m);
    if (blobShaPrefixString && pathMatchArray) blobShaPrefixByPathDict[pathMatchArray[2] ?? getUnquotedPathStringFrom(pathMatchArray[1])] = blobShaPrefixString;
  }
  return blobShaPrefixByPathDict;
}

function getUnquotedPathStringFrom(quotedPathString) {
  const byteString = quotedPathString.replace(/\\([0-7]{3})|\\(.)/g, (_, octalString, escapedString) => octalString ? String.fromCharCode(parseInt(octalString, 8)) : ({ a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" }[escapedString] ?? escapedString));
  return new TextDecoder().decode(Uint8Array.from(byteString, (characterString) => characterString.charCodeAt(0)));
}

async function getFileDictByPath(urlPrefixString, urlSuffixString, headerDict, pathString) {
  const fileResponse = await fetch(urlPrefixString + pathString.split("/").map(encodeURIComponent).join("/") + urlSuffixString, { headers: headerDict });
  const contentByteArray = fileResponse.ok ? new Uint8Array(await fileResponse.arrayBuffer()) : new Uint8Array();
  const contentString = new TextDecoder().decode(contentByteArray);
  return contentString && contentString.length <= MAX_CHARACTER_COUNT_INTEGER && !contentString.includes("\0") ? { pathString, contentString, contentByteArray } : null;
}

async function isFileDictListMatchingDiff(fileDictList, blobShaPrefixByPathDict) {
  const isMatchingBooleanList = await Promise.all(fileDictList.filter((fileDict) => blobShaPrefixByPathDict[fileDict.pathString])
    .map(async (fileDict) => (await getBlobShaString(fileDict.contentByteArray)).startsWith(blobShaPrefixByPathDict[fileDict.pathString])));
  return isMatchingBooleanList.every(Boolean);
}

async function getBlobShaString(contentByteArray) {
  const blobByteArray = new Uint8Array([...new TextEncoder().encode(`blob ${contentByteArray.length}\0`), ...contentByteArray]);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", blobByteArray))].map((byteInteger) => byteInteger.toString(16).padStart(2, "0")).join("");
}

function getFileDictListWithoutByteArray(fileDictList) {
  return fileDictList.map(({ pathString, contentString }) => ({ pathString, contentString }));
}
