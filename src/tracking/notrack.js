// Our own traffic: a request is ours when its URL ends in ?notrack or it carries the tbc_notrack=1 cookie (?track overrides the cookie).
// Browsers get the cookie from /?notrack; agents and scripts send the cookie header or use a ?notrack URL. Ours stays out of the website analytics and is marked in our stats.

/**
 * Tells whether a request is our own traffic.
 *
 * @param {Request} request the HTTP request
 * @returns {boolean} true for ?notrack, or for the tbc_notrack=1 cookie unless the URL ends in ?track
 */
export function isNotrackRequest(request) {
  const searchString = new URL(request.url).search;
  return searchString === "?notrack" || (searchString !== "?track" && (request.headers.get("cookie") || "").includes("tbc_notrack=1"));
}
