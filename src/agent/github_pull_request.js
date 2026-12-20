// Reads a public GitHub pull request without api.github.com (60 requests an hour per shared Workers IP): the diff comes from github.com/.../pull/N.diff, the changed paths are parsed from it, and each whole head file comes from raw.githubusercontent.com.
// With an installation token it reads a private one through the API instead: the diff, head.sha, the changed paths, and each whole file at that sha.
export const PULL_REQUEST_URL_REGEX = /^https:\/\/github\.com\/(?!\.+\/)([\w.-]+)\/(?!\.+\/)([\w.-]+)\/pull\/(\d+)\/?$/;
const MAX_CHARACTER_COUNT_INTEGER = 1000000;
const GITHUB_HEADER_DICT = { "User-Agent": "theboringcode.dev" };
const UNREADABLE_MESSAGE_STRING = "The pull request could not be read (private, missing, or rate-limited). Paste the `diff` and `files` instead.";
const MAX_FILE_COUNT_INTEGER = 100;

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
  const rawUrlPrefixString = `https://raw.githubusercontent.com/${ownerString}/${repoString}/refs/pull/${pullRequestNumberString}/head/`;
  return { diffString: diffString.slice(0, MAX_CHARACTER_COUNT_INTEGER), fileDictList: await getFileDictList(rawUrlPrefixString, "", GITHUB_HEADER_DICT, getPathStringListFrom(diffString)) };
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
    fileDictList: await getFileDictList(`${repoUrlString}/contents/`, `?ref=${headShaString}`, { ...headerDict, Accept: "application/vnd.github.raw" }, pathStringList) };
}

async function getFileDictList(urlPrefixString, urlSuffixString, headerDict, pathStringList) {
  return (await Promise.all(pathStringList.map((pathString) => getFileDictByPath(urlPrefixString, urlSuffixString, headerDict, pathString)))).filter(Boolean);
}

function getPathStringListFrom(diffString) {
  return [...diffString.matchAll(/^\+\+\+ (?:"b\/(.*)"|b\/(.*))$/gm)].map((match) => match[2] ?? getUnquotedPathStringFrom(match[1])).slice(0, MAX_FILE_COUNT_INTEGER);
}

function getUnquotedPathStringFrom(quotedPathString) {
  const byteString = quotedPathString.replace(/\\([0-7]{3})|\\(.)/g, (_, octalString, escapedString) => octalString ? String.fromCharCode(parseInt(octalString, 8)) : ({ a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" }[escapedString] ?? escapedString));
  return new TextDecoder().decode(Uint8Array.from(byteString, (characterString) => characterString.charCodeAt(0)));
}

async function getFileDictByPath(urlPrefixString, urlSuffixString, headerDict, pathString) {
  const fileResponse = await fetch(urlPrefixString + pathString.split("/").map(encodeURIComponent).join("/") + urlSuffixString, { headers: headerDict });
  const contentString = fileResponse.ok ? await fileResponse.text() : "";
  return contentString && contentString.length <= MAX_CHARACTER_COUNT_INTEGER && !contentString.includes("\0") ? { pathString, contentString } : null;
}
