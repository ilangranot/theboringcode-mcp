// Read-only SPARQL 1.1 Protocol endpoint over the Torah graph (/ontology/*.ttl), backed by Oxigraph (WASM).
import { initSync, Store } from "oxigraph/web.js";
import oxigraphWasmModule from "oxigraph/web_bg.wasm";

const ONTOLOGY_PATH_LIST = ["/ontology/ontology.ttl", "/ontology/torah.ttl", "/ontology/decisions.ttl"];
const SELECT_RESULTS_TYPE_STRING = "application/sparql-results+json";
const GRAPH_RESULTS_TYPE_STRING = "text/turtle";
const CORS_HEADER_DICT = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};
let torahStorePromise;

/**
 * Answers a SPARQL 1.1 Protocol query request (GET ?query=, POST form or application/sparql-query).
 * SELECT and ASK return application/sparql-results+json; CONSTRUCT and DESCRIBE return text/turtle.
 *
 * @param {Request} request the HTTP request to /sparql
 * @param {object} workerEnvironment Worker env with the ASSETS binding
 * @returns {Promise<Response>} the query results, or 400 with the error message
 */
export async function getSparqlResponse(request, workerEnvironment) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADER_DICT });
  const queryString = await getQueryStringFromRequest(request);
  if (!queryString) return getErrorResponse("Missing SPARQL query: send ?query= or POST it.", 400);
  try {
    const torahStore = await getTorahStore(workerEnvironment);
    const contentTypeString = isGraphQuery(queryString) ? GRAPH_RESULTS_TYPE_STRING : SELECT_RESULTS_TYPE_STRING;
    const resultString = torahStore.query(queryString, { results_format: contentTypeString });
    return new Response(resultString, { headers: { ...CORS_HEADER_DICT, "Content-Type": `${contentTypeString}; charset=utf-8` } });
  } catch (queryError) {
    return getErrorResponse(String(queryError), 400);
  }
}

/**
 * Gets the Torah graph (ontology.ttl, torah.ttl and decisions.ttl), loaded once per isolate.
 *
 * @param {object} workerEnvironment Worker env with the ASSETS binding
 * @returns {Promise<Store>} the Oxigraph store
 */
export function getTorahStore(workerEnvironment) {
  torahStorePromise ??= getLoadedTorahStore(workerEnvironment).catch((storeLoadError) => { torahStorePromise = undefined; throw storeLoadError; });
  return torahStorePromise;
}

async function getQueryStringFromRequest(request) {
  if (request.method === "GET") return new URL(request.url).searchParams.get("query");
  if (request.method !== "POST") return null;
  const contentTypeString = request.headers.get("content-type") || "";
  if (contentTypeString.startsWith("application/sparql-query")) return request.text();
  return (await request.formData()).get("query");
}

async function getLoadedTorahStore(workerEnvironment) {
  initSync({ module: oxigraphWasmModule });
  const torahStore = new Store();
  for (const ontologyPathString of ONTOLOGY_PATH_LIST) {
    const turtleResponse = await workerEnvironment.ASSETS.fetch(new Request(`https://assets.local${ontologyPathString}`));
    torahStore.load(await turtleResponse.text(), { format: "text/turtle" });
  }
  return torahStore;
}

function isGraphQuery(queryString) {
  const queryBodyString = queryString.replace(/<[^>]*>/g, "").replace(/#[^\n]*/g, "").replace(/\bPREFIX\s+[^\s:]*:|\bBASE\b/gi, "");
  return /^\s*(CONSTRUCT|DESCRIBE)\b/i.test(queryBodyString);
}

function getErrorResponse(messageString, statusInteger) {
  return new Response(messageString, { status: statusInteger, headers: { ...CORS_HEADER_DICT, "Content-Type": "text/plain; charset=utf-8" } });
}
