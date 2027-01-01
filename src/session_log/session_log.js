// Logs every session with theboringcode.dev in D1 (table session_log), one row per request: when, what kind, who, from where, with which client,
// what it called, tokens, time and outcome (IP, user agent and location included). Never the code or files sent: no request or response bodies,
// query strings or cookie values are stored. The message a review, a question or a chat came with, and TBC's answer, are kept apart, for 30 days (src/session_log/received_prompt.js).
// From an MCP body, only the method, tool name, client info and protocol version are read. Web pages are page_view rows; static files (CSS, images, scripts) aren't logged.
// Each row has a visitor_key, which the caller gives, and, for a review, only its outcome: finding count, clean or not, pull request or not, and the path walked on the decision graph (decision ids and answer keys only). The view visitor_session groups a visitor's rows into sessions.
// Each row also goes to Grafana as one STATS_ANALYTICS data point (src/stats/request_stats.js).
import { isNotrackRequest } from "../tracking/notrack.js";
import { addRequestDataPoint } from "../stats/request_stats.js";
import { addReceivedPromptRow } from "./received_prompt.js";

const SESSION_TYPE_BY_PATH_DICT = { "/mcp": "mcp", "/mcp/account": "mcp_account", "/review": "review", "/sparql": "sparql", "/authorize": "oauth_authorize", "/oauth/token": "oauth_token", "/oauth/register": "oauth_register" };
const AGENT_FETCH_CONTENT_TYPE_REGEX = /^text\/(markdown|plain|turtle)/;
const HTML_CONTENT_TYPE_REGEX = /^text\/html/;
const CLIENT_INFO_META_KEY_STRING = "io.modelcontextprotocol/clientInfo";
const PROTOCOL_VERSION_META_KEY_STRING = "io.modelcontextprotocol/protocolVersion";
const DAY_MILLISECOND_INTEGER = 86400000;
const SCHEMA_STATEMENT_STRING = "CREATE TABLE IF NOT EXISTS session_log (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, session_type TEXT NOT NULL, http_method TEXT, path TEXT, "
  + "status INTEGER, duration_ms INTEGER, mcp_method TEXT, mcp_tool TEXT, mcp_client_name TEXT, mcp_client_version TEXT, mcp_protocol_version TEXT, mcp_session_id TEXT, "
  + "user_id INTEGER, oauth_client_id TEXT, caller TEXT, outcome TEXT, input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, "
  + "ip TEXT, user_agent TEXT, accept TEXT, accept_language TEXT, referer TEXT, origin TEXT, country TEXT, region TEXT, city TEXT, postal_code TEXT, latitude TEXT, longitude TEXT, "
  + "timezone TEXT, asn INTEGER, as_organization TEXT, colo TEXT, http_protocol TEXT, tls_version TEXT, is_notrack INTEGER, "
  + "visitor_key TEXT, review_finding_count INTEGER, is_clean_review INTEGER, is_pull_request_review INTEGER, graph_coverage TEXT, decision_path TEXT, model TEXT, cost_microdollar INTEGER)";
// Added later; each may already exist.
const SCHEMA_CHANGE_STATEMENT_LIST = [
  "ALTER TABLE session_log ADD COLUMN visitor_key TEXT",
  "ALTER TABLE session_log ADD COLUMN review_finding_count INTEGER",
  "ALTER TABLE session_log ADD COLUMN is_clean_review INTEGER",
  "ALTER TABLE session_log ADD COLUMN is_pull_request_review INTEGER",
  "ALTER TABLE session_log ADD COLUMN graph_coverage TEXT",
  "ALTER TABLE session_log ADD COLUMN decision_path TEXT",
  "ALTER TABLE session_log ADD COLUMN model TEXT",
  "ALTER TABLE session_log ADD COLUMN cost_microdollar INTEGER",
];
// What the log is searched by. Without these every search reads the whole log, and D1's free plan stops at 5 million rows a day.
const INDEX_STATEMENT_LIST = [
  "CREATE INDEX IF NOT EXISTS session_log_visitor ON session_log(visitor_key, created_at)",
  "CREATE INDEX IF NOT EXISTS session_log_tool ON session_log(mcp_tool, created_at) WHERE mcp_tool IS NOT NULL",
  "CREATE INDEX IF NOT EXISTS session_log_path ON session_log(path, created_at)",
  "CREATE INDEX IF NOT EXISTS session_log_coverage ON session_log(created_at) WHERE graph_coverage IS NOT NULL",
];
// A visitor's tracked rows in sessions: a gap of over 30 minutes since their previous row starts the next session.
// The last review's outcome is the last character of the greatest "time, id, outcome", found in the same pass: looking it up per session read the log again for each one.
const VISITOR_SESSION_VIEW_STATEMENT_STRING = "CREATE VIEW visitor_session AS "
  + "WITH gap AS (SELECT id, visitor_key, created_at, mcp_tool, review_finding_count, is_clean_review, "
  + "CASE WHEN LAG(created_at) OVER visitor_window IS NULL OR (julianday(created_at) - julianday(LAG(created_at) OVER visitor_window)) * 1440 > 30 THEN 1 ELSE 0 END AS is_new_session "
  + "FROM session_log WHERE is_notrack IS NOT 1 AND visitor_key IS NOT NULL WINDOW visitor_window AS (PARTITION BY visitor_key ORDER BY created_at, id)), "
  + "numbered AS (SELECT *, SUM(is_new_session) OVER (PARTITION BY visitor_key ORDER BY created_at, id) AS session_number FROM gap) "
  + "SELECT visitor_key, session_number, MIN(created_at) AS started_at, MAX(created_at) AS ended_at, COUNT(*) AS request_count, group_concat(DISTINCT mcp_tool) AS mcp_tool_list, "
  + "COUNT(review_finding_count) AS review_round_count, "
  + "CAST(substr(MAX(CASE WHEN review_finding_count IS NOT NULL THEN created_at || printf('%015d', id) || is_clean_review END), -1) AS INTEGER) AS is_last_review_clean "
  + "FROM numbered GROUP BY visitor_key, session_number";
let schemaPromise;

/**
 * Gets the response and, for a session, adds its row to session_log and its Grafana data point once the response body has been sent, so streamed MCP answers count in full.
 *
 * @param {Request} request the HTTP request
 * @param {object} workerEnvironment Worker env with DB and STATS_ANALYTICS
 * @param {ExecutionContext} executionContext the request's context: waitUntil for the write; auth (OAuth client) as the resource server sets it;
 *   gets sessionDict, which says whether the request is ours (isNotrack) and where handlers put the caller, outcome, Anthropic usage, the prompt to keep and its answer;
 *   a handler whose response is fully built sets sessionDict.isLoggedBeforeResponse to have the row written before the response is returned
 * @param {object} handlerDict the caller's part, by name:
 * @param {() => Promise<Response>} handlerDict.getResponse answers the request
 * @param {(response: Response) => Promise<{userIdInteger: number|null, visitorKeyString: string|null}>} handlerDict.getVisitorDict says who called: the signed-in user, and the key that groups the visitor's rows
 * @returns {Promise<Response>} the same response, its body passed through
 */
export async function getLoggedResponse(request, workerEnvironment, executionContext, { getResponse, getVisitorDict }) {
  const startMillisecondInteger = Date.now();
  const sessionDict = { isNotrack: isNotrackRequest(request) };
  executionContext.sessionDict = sessionDict;
  const mcpDictPromise = getMcpDict(request);
  const loggedResponse = await getResponse();
  const sessionTypeString = getSessionTypeString(new URL(request.url), loggedResponse);
  if (!sessionTypeString) return loggedResponse;
  const addSessionRowForResponse = async () => {
    try {
      const mcpDict = await mcpDictPromise;
      const { userIdInteger, visitorKeyString } = await getVisitorDict(loggedResponse);
      addRequestDataPoint(workerEnvironment, request, loggedResponse, { sessionTypeString, isNotrack: sessionDict.isNotrack, mcpDict, visitorKeyString,
        reviewFindingCountInteger: sessionDict.reviewFindingCountInteger, isCleanReview: sessionDict.isCleanReview });
      if (!workerEnvironment.DB) return;
      await addSessionRow(workerEnvironment, request, loggedResponse, {
        sessionTypeString, startMillisecondInteger, sessionDict, mcpDict, userIdInteger, visitorKeyString,
        oauthClientIdString: executionContext.auth?.clientId,
      });
    } catch (sessionLogError) {
      console.error("session_log:", sessionLogError.message);
    }
  };
  if (sessionDict.isLoggedBeforeResponse) {
    await addSessionRowForResponse();
    return loggedResponse;
  }
  if (!loggedResponse.body) {
    executionContext.waitUntil(addSessionRowForResponse());
    return loggedResponse;
  }
  const { readable: readableStream, writable: writableStream } = new TransformStream();
  executionContext.waitUntil(loggedResponse.body.pipeTo(writableStream).catch(() => {
    sessionDict.outcomeString ??= "stream_error";
  }).then(addSessionRowForResponse));
  return new Response(readableStream, loggedResponse);
}

/**
 * Returns an account's use of our agent and its tools over the last days: chat messages and MCP tool calls that went through, with their tokens.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @param {number} userIdInteger the user's id
 * @param {number} dayInteger how many days back
 * @returns {Promise<Array<{surfaceString: string, callInteger: number, inputTokenInteger: number, outputTokenInteger: number, cacheReadTokenInteger: number, cacheWriteTokenInteger: number, largestCallPromptTokenInteger: number}>>} one row per chat or tool, most used first; largestCallPromptTokenInteger is the whole prompt (input + cache read + cache write) of its biggest call
 */
export async function getUsageRowListByUserId(workerEnvironment, userIdInteger, dayInteger) {
  await getSchemaReadyPromise(workerEnvironment);
  const { results: usageRowList } = await workerEnvironment.DB.prepare("SELECT CASE WHEN path = '/api/chat' THEN 'chat' ELSE mcp_tool END AS surfaceString, COUNT(*) AS callInteger, "
    + "COALESCE(SUM(input_tokens), 0) AS inputTokenInteger, COALESCE(SUM(output_tokens), 0) AS outputTokenInteger, "
    + "COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokenInteger, COALESCE(SUM(cache_write_tokens), 0) AS cacheWriteTokenInteger, "
    + "COALESCE(MAX(COALESCE(input_tokens, 0) + COALESCE(cache_read_tokens, 0) + COALESCE(cache_write_tokens, 0)), 0) AS largestCallPromptTokenInteger FROM session_log "
    + "WHERE user_id = ? AND created_at > ? AND status < 400 AND (path = '/api/chat' OR (session_type IN ('mcp', 'mcp_account') AND mcp_tool IS NOT NULL)) GROUP BY surfaceString ORDER BY callInteger DESC")
    .bind(userIdInteger, new Date(Date.now() - dayInteger * DAY_MILLISECOND_INTEGER).toISOString()).all();
  return usageRowList;
}

/**
 * Makes sure the session_log table, its indexes and the visitor_session view exist, once per Worker instance.
 *
 * @param {object} workerEnvironment Worker env with DB
 * @returns {Promise<void>} resolves when the schema is ready
 * @throws {Error} when D1 refuses a schema statement; the next call tries again
 */
export function getSchemaReadyPromise(workerEnvironment) {
  schemaPromise ??= addSchema(workerEnvironment).catch((schemaError) => {
    schemaPromise = null;
    throw schemaError;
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

function getSessionTypeString(requestUrl, loggedResponse) {
  if (SESSION_TYPE_BY_PATH_DICT[requestUrl.pathname]) return SESSION_TYPE_BY_PATH_DICT[requestUrl.pathname];
  if (requestUrl.pathname.startsWith("/api/")) return "account_api";
  if (requestUrl.pathname.startsWith("/.well-known/oauth")) return "oauth_discovery";
  const contentTypeString = loggedResponse.headers.get("content-type") || "";
  if (HTML_CONTENT_TYPE_REGEX.test(contentTypeString)) return "page_view";
  return AGENT_FETCH_CONTENT_TYPE_REGEX.test(contentTypeString) ? "agent_fetch" : null;
}

async function addSessionRow(workerEnvironment, request, loggedResponse, { sessionTypeString, startMillisecondInteger, sessionDict, mcpDict, userIdInteger, visitorKeyString, oauthClientIdString }) {
  const cfDict = request.cf || {};
  const usageDict = sessionDict.usage || {};
  const rowDict = {
    created_at: new Date(startMillisecondInteger).toISOString(), session_type: sessionTypeString, http_method: request.method, path: new URL(request.url).pathname,
    status: loggedResponse.status, duration_ms: Date.now() - startMillisecondInteger, ...mcpDict, mcp_session_id: request.headers.get("mcp-session-id"),
    user_id: userIdInteger, oauth_client_id: oauthClientIdString, caller: sessionDict.callerString, outcome: sessionDict.outcomeString,
    input_tokens: usageDict.input_tokens, output_tokens: usageDict.output_tokens, cache_read_tokens: usageDict.cache_read_input_tokens, cache_write_tokens: usageDict.cache_creation_input_tokens,
    model: usageDict.model, cost_microdollar: usageDict.cost_microdollar,
    ip: request.headers.get("cf-connecting-ip"), user_agent: request.headers.get("user-agent"), accept: request.headers.get("accept"),
    accept_language: request.headers.get("accept-language"), referer: request.headers.get("referer"), origin: request.headers.get("origin"),
    country: cfDict.country, region: cfDict.region, city: cfDict.city, postal_code: cfDict.postalCode, latitude: cfDict.latitude, longitude: cfDict.longitude, timezone: cfDict.timezone,
    asn: cfDict.asn, as_organization: cfDict.asOrganization, colo: cfDict.colo, http_protocol: cfDict.httpProtocol, tls_version: cfDict.tlsVersion,
    is_notrack: sessionDict.isNotrack ? 1 : 0, visitor_key: visitorKeyString, review_finding_count: sessionDict.reviewFindingCountInteger,
    is_clean_review: getIntegerFromBoolean(sessionDict.isCleanReview), is_pull_request_review: getIntegerFromBoolean(sessionDict.isPullRequestReview),
    graph_coverage: sessionDict.coverageString || null, decision_path: sessionDict.decisionPathString || null,
  };
  await getSchemaReadyPromise(workerEnvironment);
  const columnStringList = Object.keys(rowDict);
  const insertResult = await workerEnvironment.DB.prepare(`INSERT INTO session_log (${columnStringList.join(", ")}) VALUES (${columnStringList.map(() => "?").join(", ")})`)
    .bind(...Object.values(rowDict).map((columnValue) => columnValue ?? null)).run();
  if (sessionDict.promptString) await addReceivedPromptRow(workerEnvironment, { sessionLogIdInteger: insertResult.meta.last_row_id, createdAtString: rowDict.created_at, userIdInteger, promptString: sessionDict.promptString, answerString: sessionDict.answerString });
}

function getIntegerFromBoolean(booleanOrUndefined) {
  return booleanOrUndefined === undefined ? null : Number(booleanOrUndefined);
}

async function addSchema(workerEnvironment) {
  await workerEnvironment.DB.prepare(SCHEMA_STATEMENT_STRING).run();
  for (const statementString of SCHEMA_CHANGE_STATEMENT_LIST) {
    try {
      await workerEnvironment.DB.prepare(statementString).run();
    } catch (schemaError) {
      if (!/duplicate column/i.test(schemaError.message)) throw schemaError;
    }
  }
  await workerEnvironment.DB.batch(INDEX_STATEMENT_LIST.map((statementString) => workerEnvironment.DB.prepare(statementString)));
  const viewRow = await workerEnvironment.DB.prepare("SELECT sql AS statementString FROM sqlite_master WHERE type = 'view' AND name = 'visitor_session'").first();
  // One batch is one transaction, so nobody reads between the drop and the create.
  if (viewRow?.statementString !== VISITOR_SESSION_VIEW_STATEMENT_STRING) await workerEnvironment.DB.batch([workerEnvironment.DB.prepare("DROP VIEW IF EXISTS visitor_session"), workerEnvironment.DB.prepare(VISITOR_SESSION_VIEW_STATEMENT_STRING)]);
}
