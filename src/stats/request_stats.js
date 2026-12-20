// Every request that session_log records (page views, agent fetches of Markdown and text, MCP, review, SPARQL, OAuth, account API) is also one data point
// in STATS_ANALYTICS (<agent dataset>_stats), for Grafana. index1 = path, cut to Analytics Engine's 96 bytes (a pathname is ASCII); blob1 = session type,
// blob2 = path, blob3 = referrer host (empty when direct), blob4 = country, blob5 = notrack for our own requests (else tracked), blob6 = bot or person
// (from the user agent), blob7 = MCP method, blob8 = MCP tool, blob9 = MCP client name, blob10 = visitor key (empty without one); double1 = status. Count with SUM(_sample_interval).
const INDEX_MAX_BYTE_INTEGER = 96;
const BOT_USER_AGENT_REGEX = /bot|crawl|spider|slurp|preview|fetch|curl|wget|python|headless|scrapy|httpclient|^$/i;

/**
 * Adds one request to the STATS_ANALYTICS dataset; does nothing where the binding is absent (local tests).
 *
 * @param {object} env Worker env with the STATS_ANALYTICS binding
 * @param {Request} request the request
 * @param {Response} response its response
 * @param {{sessionTypeString: string, isNotrack: boolean, mcpDict: object, visitorKeyString: string|null}} requestDict the session type, whether the request is ours,
 *   the MCP method, tool and client name as session_log read them from the body, and the visitor key
 */
export function addRequestDataPoint(env, request, response, { sessionTypeString, isNotrack, mcpDict, visitorKeyString }) {
  const pathString = new URL(request.url).pathname;
  env.STATS_ANALYTICS?.writeDataPoint({
    indexes: [pathString.slice(0, INDEX_MAX_BYTE_INTEGER)],
    blobs: [sessionTypeString, pathString, getReferrerHostString(request), request.cf?.country || "", isNotrack ? "notrack" : "tracked", getVisitorTypeString(request),
      mcpDict.mcp_method || "", mcpDict.mcp_tool || "", mcpDict.mcp_client_name || "", visitorKeyString || ""],
    doubles: [response.status],
  });
}

function getReferrerHostString(request) {
  try {
    return new URL(request.headers.get("referer")).hostname;
  } catch {
    return "";
  }
}

function getVisitorTypeString(request) {
  return BOT_USER_AGENT_REGEX.test(request.headers.get("user-agent") || "") ? "bot" : "person";
}
