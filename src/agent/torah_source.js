// The Torah as agents receive it: Markdown generated from the graph at build time, and SPARQL over the graph itself.
import { getTorahStore } from "../sparql/sparql_endpoint.js";

const PRINCIPLE_QUERY_STRING = `PREFIX t: <https://theboringcode.dev/ontology#>
SELECT ?fileName ?title WHERE { ?principle a t:Principle ; t:order ?order ; t:fileName ?fileName ; t:title ?title } ORDER BY ?order`;

/**
 * Gets the whole Torah, or one principle of it, as Markdown.
 *
 * @param {object} env Worker env with the ASSETS binding
 * @param {string} [principleNameString] a principle's title or file name, e.g. "Naming" or "01_naming"; omit for the whole Torah
 * @returns {Promise<string>} the Markdown
 * @throws {Error} if no principle has that name
 */
export async function getTorahMarkdownString(env, principleNameString) {
  const principleDict = principleNameString ? await getPrincipleDictByName(env, principleNameString) : null;
  if (principleNameString && !principleDict) throw new Error(`No principle named "${principleNameString}". Principles: ${(await getPrincipleDictList(env)).map((dict) => dict.titleString).join(", ")}.`);
  const pathString = principleDict ? `/the_torah/${principleDict.fileNameString}` : "/the_torah.md";
  return (await env.ASSETS.fetch(new Request(`https://assets.local${pathString}`))).text();
}

/**
 * Gets the Torah's principles in reading order.
 *
 * @param {object} env Worker env with the ASSETS binding
 * @returns {Promise<Array<{fileNameString: string, titleString: string}>>} the principles
 */
export async function getPrincipleDictList(env) {
  return (await getTorahStore(env)).query(PRINCIPLE_QUERY_STRING)
    .map((binding) => ({ fileNameString: binding.get("fileName").value, titleString: binding.get("title").value }));
}

/**
 * Runs a read-only SPARQL SELECT or ASK query over the Torah graph.
 *
 * @param {object} env Worker env with the ASSETS binding
 * @param {string} queryString the SPARQL query
 * @returns {Promise<string>} the results as application/sparql-results+json
 * @throws {Error} if the query is invalid
 */
export async function getSparqlResultJsonString(env, queryString) {
  return (await getTorahStore(env)).query(queryString, { results_format: "application/sparql-results+json" });
}

async function getPrincipleDictByName(env, principleNameString) {
  const nameKeyString = getNameKeyString(principleNameString);
  return (await getPrincipleDictList(env)).find((dict) => [dict.titleString, dict.fileNameString, dict.fileNameString.slice(3)]
    .some((candidateString) => getNameKeyString(candidateString) === nameKeyString));
}

function getNameKeyString(nameString) {
  return nameString.toLowerCase().replace(/\.md$/, "").replace(/^\d{2}_/, "").replace(/[^a-z]/g, "");
}
