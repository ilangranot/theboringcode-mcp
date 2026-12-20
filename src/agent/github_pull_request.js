// Reads a public GitHub pull request: its unified diff and the whole head version of every changed file, so an agent need not paste them.
export const PULL_REQUEST_URL_REGEX = /^https:\/\/github\.com\/(?!\.+\/)([\w.-]+)\/(?!\.+\/)([\w.-]+)\/pull\/(\d+)\/?$/;
const MAX_CHARACTER_COUNT_INTEGER = 1000000;
const GITHUB_HEADER_DICT = { "User-Agent": "theboringcode.dev", "X-GitHub-Api-Version": "2022-11-28" };
const UNREADABLE_MESSAGE_STRING = "The pull request could not be read (private, missing, or rate-limited). Paste the `diff` and `files` instead.";

/**
 * Fetches a public pull request's diff and the whole head content of each changed file; removed, binary and oversize files are left out.
 *
 * @param {string} pullRequestUrlString e.g. https://github.com/owner/repo/pull/12
 * @returns {Promise<{diffString: string, fileDictList: {pathString: string, contentString: string}[]}>} the diff (cut at 1,000,000 characters) and up to 100 files
 * @throws {Error} when the URL is not a GitHub pull request URL, or GitHub does not give the pull request (private, missing or rate-limited)
 */
export async function getPullRequestDict(pullRequestUrlString) {
  const [, ownerString, repoString, pullRequestNumberString] = pullRequestUrlString.match(PULL_REQUEST_URL_REGEX) || [];
  if (!pullRequestNumberString) throw new Error("pullRequestUrl must look like https://github.com/owner/repo/pull/12");
  const apiUrlString = `https://api.github.com/repos/${ownerString}/${repoString}/pulls/${pullRequestNumberString}`;
  const [diffString, changedFileList] = await Promise.all([
    getResponseByUrl(apiUrlString, { Accept: "application/vnd.github.diff" }).then((response) => response.text()),
    getResponseByUrl(`${apiUrlString}/files?per_page=100`, { Accept: "application/vnd.github+json" }).then((response) => response.json()),
  ]);
  const fileDictList = (await Promise.all(changedFileList.filter((changedFile) => changedFile.status !== "removed").map(getFileDictByChangedFile))).filter(Boolean);
  return { diffString: diffString.slice(0, MAX_CHARACTER_COUNT_INTEGER), fileDictList };
}

async function getResponseByUrl(urlString, headerDict) {
  const response = await fetch(urlString, { headers: { ...GITHUB_HEADER_DICT, ...headerDict } });
  if (!response.ok) throw new Error(UNREADABLE_MESSAGE_STRING);
  return response;
}

async function getFileDictByChangedFile({ filename, raw_url }) {
  const response = await fetch(raw_url, { headers: GITHUB_HEADER_DICT });
  const contentString = response.ok ? await response.text() : "";
  return contentString && contentString.length <= MAX_CHARACTER_COUNT_INTEGER && !contentString.includes("\0") ? { pathString: filename, contentString } : null;
}
