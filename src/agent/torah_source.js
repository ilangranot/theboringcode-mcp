// The Torah as agents receive it: Markdown rendered from the graph, and SPARQL over the graph itself.
import { getTorahStore } from "../sparql/sparql_endpoint.js";
import { getPrincipleMarkdownList, getWholeTorahMarkdownString } from "./torah_markdown.js";

const PRINCIPLE_QUERY_STRING = `PREFIX t: <https://theboringcode.dev/ontology#>
SELECT ?fileName ?title WHERE { ?principle a t:Principle ; t:order ?order ; t:fileName ?fileName ; t:title ?title } ORDER BY ?order`;

/**
 * Gets the whole Torah, or one principle of it, as Markdown.
 *
 * @param {object} workerEnvironment Worker env with the ASSETS binding
 * @param {string} [principleNameString] a principle's title or file name, e.g. "Naming" or "01_naming"; omit for the whole Torah
 * @returns {Promise<string>} the Markdown
 * @throws {Error} if no principle has that name
 */
export async function getTorahMarkdownString(workerEnvironment, principleNameString) {
  const principleDict = principleNameString ? await getPrincipleDictByName(workerEnvironment, principleNameString) : null;
  if (principleNameString && !principleDict) throw new Error(`No principle named "${principleNameString}". Principles: ${(await getPrincipleDictList(workerEnvironment)).map((listedPrincipleDict) => listedPrincipleDict.titleString).join(", ")}.`);
  const torahStore = await getTorahStore(workerEnvironment);
  if (!principleDict) return getWholeTorahMarkdownString(torahStore);
  return getPrincipleMarkdownList(torahStore).find(({ fileNameString }) => fileNameString === principleDict.fileNameString).markdownString;
}

/**
 * Gets the Torah's principles in reading order.
 *
 * @param {object} workerEnvironment Worker env with the ASSETS binding
 * @returns {Promise<Array<{fileNameString: string, titleString: string}>>} the principles
 */
export async function getPrincipleDictList(workerEnvironment) {
  return (await getTorahStore(workerEnvironment)).query(PRINCIPLE_QUERY_STRING)
    .map((principleBinding) => ({ fileNameString: principleBinding.get("fileName").value, titleString: principleBinding.get("title").value }));
}

/**
 * Runs a read-only SPARQL SELECT or ASK query over the Torah graph.
 *
 * @param {object} workerEnvironment Worker env with the ASSETS binding
 * @param {string} queryString the SPARQL query
 * @returns {Promise<string>} the results as application/sparql-results+json
 * @throws {Error} if the query is invalid
 */
export async function getSparqlResultJsonString(workerEnvironment, queryString) {
  return (await getTorahStore(workerEnvironment)).query(queryString, { results_format: "application/sparql-results+json" });
}

async function getPrincipleDictByName(workerEnvironment, principleNameString) {
  const nameKeyString = getNameKeyString(principleNameString);
  return (await getPrincipleDictList(workerEnvironment)).find((listedPrincipleDict) => [listedPrincipleDict.titleString, listedPrincipleDict.fileNameString, listedPrincipleDict.fileNameString.slice(3)]
    .some((candidateString) => getNameKeyString(candidateString) === nameKeyString));
}

function getNameKeyString(nameString) {
  return nameString.toLowerCase().replace(/\.md$/, "").replace(/^\d{2}_/, "").replace(/[^a-z]/g, "");
}
