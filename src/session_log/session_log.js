// Logs every session with theboringcode.dev in D1 (table session_log), one row per request: when, what kind, who, from where, with which client,
// what it called, tokens, time and outcome (IP, user agent and location included). Never the code or files sent, or answers: no request or response bodies,
// query strings or cookie values are stored. The message a review, a question or a chat came with is kept apart, for 30 days (src/session_log/received_prompt.js).
// From an MCP body, only the method, tool name, client info and protocol version are read. Web pages are page_view rows; static files (CSS, images, scripts) aren't logged.
// Each row has a visitor_key (src/session_log/visitor_key.js) and, for a review, only its outcome: finding count, clean or not, pull request or not, and the path walked on the decision graph (decision ids and answer keys only). The view visitor_session groups a visitor's rows into sessions.
// Each row also goes to Grafana as one STATS_ANALYTICS data point (src/stats/request_stats.js).
import { getTokenHashString } from "../account/account_crypto.js";
import { isNotrackRequest } from "../tracking/notrack.js";
import { addRequestDataPoint } from "../stats/request_stats.js";
import { addReceivedPromptRow } from "./received_prompt.js";
import { getVisitorKeyString } from "./visitor_key.js";

const SESSION_TYPE_BY_PATH_DICT = { "/mcp": "mcp", "/mcp/account": "mcp_account", "/review": "review", "/sparql": "sparql", "/authorize": "oauth_authorize", "/oauth/token": "oauth_token", "/oauth/register": "oauth_register" };
const AGENT_FETCH_CONTENT_TYPE_REGEX = /^text\/(markdown|plain|turtle)/;
const HTML_CONTENT_TYPE_REGEX = /^text\/html/;
const CLIENT_INFO_META_KEY_STRING = "io.modelcontextprotocol/clientInfo";
const PROTOCOL_VERSION_META_KEY_STRING = "io.modelcontextprotocol/protocolVersion";
const DAY_MILLISECOND_INTEGER = 86400000;
const SESSION_COOKIE_TOKEN_REGEX = /(?:^|[;,]\s*)tbc_session=([\w.%-]+)/;
const SCHEMA_STATEMENT_STRING = "CREATE TABLE IF NOT EXISTS session_log (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, session_type TEXT NOT NULL, http_method TEXT, path TEXT, "
  + "status INTEGER, duration_ms INTEGER, mcp_method TEXT, mcp_tool TEXT, mcp_client_name TEXT, mcp_client_version TEXT, mcp_protocol_version TEXT, mcp_session_id TEXT, "
  + "user_id INTEGER, oauth_client_id TEXT, caller TEXT, outcome TEXT, input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, "
  + "ip TEXT, user_agent TEXT, accept TEXT, accept_language TEXT, referer TEXT, origin TEXT, country TEXT, region TEXT, city TEXT, postal_code TEXT, latitude TEXT, longitude TEXT, "
  + "timezone TEXT, asn INTEGER, as_organization TEXT, colo TEXT, http_protocol TEXT, tls_version TEXT, is_notrack INTEGER, "
  + "visitor_key TEXT, review_finding_count INTEGER, is_clean_review INTEGER, is_pull_request_review INTEGER, graph_coverage TEXT, decision_path TEXT)";
// Added later; each may already exist.
const SCHEMA_CHANGE_STATEMENT_LIST = [
  "ALTER TABLE session_log ADD COLUMN visitor_key TEXT",
  "ALTER TABLE session_log ADD COLUMN review_finding_count INTEGER",
  "ALTER TABLE session_log ADD COLUMN is_clean_review INTEGER",
  "ALTER TABLE session_log ADD COLUMN is_pull_request_review INTEGER",
  "ALTER TABLE session_log ADD COLUMN graph_coverage TEXT",
  "ALTER TABLE session_log ADD COLUMN decision_path TEXT",
];
// A visitor's tracked rows in sessions: a gap of over 30 minutes since their previous row starts the next session.
const VISITOR_SESSION_VIEW_STATEMENT_STRING = "CREATE VIEW IF NOT EXISTS visitor_session AS "
  + "WITH gap AS (SELECT id, visitor_key, created_at, mcp_tool, review_finding_count, is_clean_review, "
  + "CASE WHEN LAG(created_at) OVER visitor_window IS NULL OR (julianday(created_at) - julianday(LAG(created_at) OVER visitor_window)) * 1440 > 30 THEN 1 ELSE 0 END AS is_new_session "
  + "FROM session_log WHERE is_notrack IS NOT 1 AND visitor_key IS NOT NULL WINDOW visitor_window AS (PARTITION BY visitor_key ORDER BY created_at, id)), "
  + "numbered AS (SELECT *, SUM(is_new_session) OVER (PARTITION BY visitor_key ORDER BY created_at, id) AS session_number FROM gap) "
  + "SELECT visitor_key, session_number, MIN(created_at) AS started_at, MAX(created_at) AS ended_at, COUNT(*) AS request_count, group_concat(DISTINCT mcp_tool) AS mcp_tool_list, "
  + "COUNT(review_finding_count) AS review_round_count, (SELECT last_review.is_clean_review FROM numbered AS last_review WHERE last_review.visitor_key = numbered.visitor_key "
  + "AND last_review.session_number = numbered.session_number AND last_review.review_finding_count IS NOT NULL ORDER BY last_review.created_at DESC, last_review.id DESC LIMIT 1) AS is_last_review_clean "
  + "FROM numbered GROUP BY visitor_key, session_number";
let schemaPromise;

/**
 * Gets the response and, for a session, adds its row to session_log and its Grafana data point once the response body has been sent, so streamed MCP answers count in full.
 *
 * @param {Request} request the HTTP request
 * @param {object} env Worker env with DB and STATS_ANALYTICS
 * @param {ExecutionContext} ctx the request's context: waitUntil for the write; props (signed-in MCP user) and auth (OAuth client) as the OAuth provider sets them;
 *   gets sessionDict, which says whether the request is ours (isNotrack) and where handlers put the caller, outcome, Anthropic usage and the prompt to keep;
 *   a handler whose response is fully built sets sessionDict.isLoggedBeforeResponse to have the row written before the response is returned
 * @param {() => Promise<Response>} getResponse answers the request
 * @returns {Promise<Response>} the same response, its body passed through
 */
export async function getLoggedResponse(request, env, ctx, getResponse) {
  const startMillisecondInteger = Date.now();
  const sessionDict = { isNotrack: isNotrackRequest(request) };
  ctx.sessionDict = sessionDict;
  const mcpDictPromise = getMcpDict(request);
  const response = await getResponse();
  const sessionTypeString = getSessionTypeString(new URL(request.url), response);
  if (!sessionTypeString) return response;
  const addSessionRowForResponse = async () => {
    try {
      const mcpDict = await mcpDictPromise;
      const userIdInteger = await getUserIdIntegerFrom(env, request, response, ctx);
      const visitorKeyString = await getVisitorKeyString(env, request, userIdInteger);
      addRequestDataPoint(env, request, response, { sessionTypeString, isNotrack: sessionDict.isNotrack, mcpDict, visitorKeyString,
        reviewFindingCountInteger: sessionDict.reviewFindingCountInteger, isCleanReview: sessionDict.isCleanReview });
      if (!env.DB) return;
      await addSessionRow(env, request, response, {
        sessionTypeString, startMillisecondInteger, sessionDict, mcpDict, userIdInteger, visitorKeyString,
        oauthClientIdString: ctx.auth?.clientId,
      });
    } catch (error) {
      console.error("session_log:", error.message);
    }
  };
  if (sessionDict.isLoggedBeforeResponse) {
    await addSessionRowForResponse();
    return response;
  }
  if (!response.body) {
    ctx.waitUntil(addSessionRowForResponse());
    return response;
  }
  const { readable: readableStream, writable: writableStream } = new TransformStream();
  ctx.waitUntil(response.body.pipeTo(writableStream).catch(() => {
    sessionDict.outcomeString ??= "stream_error";
  }).then(addSessionRowForResponse));
  return new Response(readableStream, response);
}

/**
 * Returns an account's use of our agent and its tools over the last days: chat messages and MCP tool calls that went through, with their tokens.
 *
 * @param {object} env Worker env with DB
 * @param {number} userIdInteger the user's id
 * @param {number} dayInteger how many days back
 * @returns {Promise<Array<{surfaceString: string, callInteger: number, inputTokenInteger: number, outputTokenInteger: number, cacheReadTokenInteger: number, cacheWriteTokenInteger: number, largestCallPromptTokenInteger: number}>>} one row per chat or tool, most used first; largestCallPromptTokenInteger is the whole prompt (input + cache read + cache write) of its biggest call
 */
export async function getUsageRowListByUserId(env, userIdInteger, dayInteger) {
  await getSchemaReadyPromise(env);
  const { results: usageRowList } = await env.DB.prepare("SELECT CASE WHEN path = '/api/chat' THEN 'chat' ELSE mcp_tool END AS surfaceString, COUNT(*) AS callInteger, "
    + "COALESCE(SUM(input_tokens), 0) AS inputTokenInteger, COALESCE(SUM(output_tokens), 0) AS outputTokenInteger, "
    + "COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokenInteger, COALESCE(SUM(cache_write_tokens), 0) AS cacheWriteTokenInteger, "
    + "COALESCE(MAX(COALESCE(input_tokens, 0) + COALESCE(cache_read_tokens, 0) + COALESCE(cache_write_tokens, 0)), 0) AS largestCallPromptTokenInteger FROM session_log "
    + "WHERE user_id = ? AND created_at > ? AND status < 400 AND (path = '/api/chat' OR (session_type = 'mcp_account' AND mcp_tool IS NOT NULL)) GROUP BY surfaceString ORDER BY callInteger DESC")
    .bind(userIdInteger, new Date(Date.now() - dayInteger * DAY_MILLISECOND_INTEGER).toISOString()).all();
  return usageRowList;
}

/**
 * Makes sure the session_log table and the visitor_session view exist, once per Worker instance.
 *
 * @param {object} env Worker env with DB
 * @returns {Promise<void>} resolves when the schema is ready
 * @throws {Error} when D1 refuses a schema statement; the next call tries again
 */
export function getSchemaReadyPromise(env) {
  schemaPromise ??= addSchema(env).catch((error) => {
    schemaPromise = null;
    throw error;
  });
  return schemaPromise;
}

async function getMcpDict(request) {
  if (request.method !== "POST" || !new URL(request.url).pathname.startsWith("/mcp")) return {};
  const bodyDict = await request.clone().json().catch(() => null);
  const messageDict = (Array.isArray(bodyDict) ? bodyDict[0] : bodyDict) || {};
  const paramDict = messageDict.params || {};
  const clientInfoDict = paramDict.clientInfo || paramDict._meta?.[CLIENT_INFO_META_KEY_STRING] || {};
  return {
    mcp_method: messageDict.method,
    mcp_tool: messageDict.method === "tools/call" ? paramDict.name : null,
    mcp_client_name: clientInfoDict.name,
    mcp_client_version: clientInfoDict.version,
    mcp_protocol_version: paramDict.protocolVersion || paramDict._meta?.[PROTOCOL_VERSION_META_KEY_STRING] || request.headers.get("mcp-protocol-version"),
  };
}

function getSessionTypeString(url, response) {
  if (SESSION_TYPE_BY_PATH_DICT[url.pathname]) return SESSION_TYPE_BY_PATH_DICT[url.pathname];
  if (url.pathname.startsWith("/api/")) return "account_api";
  if (url.pathname.startsWith("/.well-known/oauth")) return "oauth_discovery";
  const contentTypeString = response.headers.get("content-type") || "";
  if (HTML_CONTENT_TYPE_REGEX.test(contentTypeString)) return "page_view";
  return AGENT_FETCH_CONTENT_TYPE_REGEX.test(contentTypeString) ? "agent_fetch" : null;
}

async function getUserIdIntegerFrom(env, request, response, ctx) {
  return ctx.props?.userIdInteger
    ?? await getUserIdIntegerByCookieString(env, request.headers.get("cookie"))
    ?? await getUserIdIntegerByCookieString(env, response.headers.get("set-cookie"));
}

async function getUserIdIntegerByCookieString(env, cookieString) {
  const tokenString = (cookieString || "").match(SESSION_COOKIE_TOKEN_REGEX)?.[1];
  if (!tokenString || !env.DB) return null;
  const sessionRow = await env.DB.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").bind(await getTokenHashString(tokenString)).first().catch(() => null);
  return sessionRow?.user_id ?? null;
}

async function addSessionRow(env, request, response, { sessionTypeString, startMillisecondInteger, sessionDict, mcpDict, userIdInteger, visitorKeyString, oauthClientIdString }) {
  const cfDict = request.cf || {};
  const usageDict = sessionDict.usage || {};
  const rowDict = {
    created_at: new Date(startMillisecondInteger).toISOString(), session_type: sessionTypeString, http_method: request.method, path: new URL(request.url).pathname,
    status: response.status, duration_ms: Date.now() - startMillisecondInteger, ...mcpDict, mcp_session_id: request.headers.get("mcp-session-id"),
    user_id: userIdInteger, oauth_client_id: oauthClientIdString, caller: sessionDict.callerString, outcome: sessionDict.outcomeString,
    input_tokens: usageDict.input_tokens, output_tokens: usageDict.output_tokens, cache_read_tokens: usageDict.cache_read_input_tokens, cache_write_tokens: usageDict.cache_creation_input_tokens,
    ip: request.headers.get("cf-connecting-ip"), user_agent: request.headers.get("user-agent"), accept: request.headers.get("accept"),
    accept_language: request.headers.get("accept-language"), referer: request.headers.get("referer"), origin: request.headers.get("origin"),
    country: cfDict.country, region: cfDict.region, city: cfDict.city, postal_code: cfDict.postalCode, latitude: cfDict.latitude, longitude: cfDict.longitude, timezone: cfDict.timezone,
    asn: cfDict.asn, as_organization: cfDict.asOrganization, colo: cfDict.colo, http_protocol: cfDict.httpProtocol, tls_version: cfDict.tlsVersion,
    is_notrack: sessionDict.isNotrack ? 1 : 0, visitor_key: visitorKeyString, review_finding_count: sessionDict.reviewFindingCountInteger,
    is_clean_review: getIntegerFromBoolean(sessionDict.isCleanReview), is_pull_request_review: getIntegerFromBoolean(sessionDict.isPullRequestReview),
    graph_coverage: sessionDict.coverageString || null, decision_path: sessionDict.decisionPathString || null,
  };
  await getSchemaReadyPromise(env);
  const columnStringList = Object.keys(rowDict);
  const insertResult = await env.DB.prepare(`INSERT INTO session_log (${columnStringList.join(", ")}) VALUES (${columnStringList.map(() => "?").join(", ")})`)
    .bind(...Object.values(rowDict).map((value) => value ?? null)).run();
  if (sessionDict.promptString) await addReceivedPromptRow(env, { sessionLogIdInteger: insertResult.meta.last_row_id, createdAtString: rowDict.created_at, userIdInteger, promptString: sessionDict.promptString });
}

function getIntegerFromBoolean(booleanOrUndefined) {
  return booleanOrUndefined === undefined ? null : Number(booleanOrUndefined);
}

async function addSchema(env) {
  await env.DB.prepare(SCHEMA_STATEMENT_STRING).run();
  for (const statementString of SCHEMA_CHANGE_STATEMENT_LIST) {
    try {
      await env.DB.prepare(statementString).run();
    } catch (error) {
      if (!/duplicate column/i.test(error.message)) throw error;
    }
  }
  await env.DB.prepare(VISITOR_SESSION_VIEW_STATEMENT_STRING).run();
}
