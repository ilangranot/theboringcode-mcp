// The Torah as agents receive it: Markdown rendered from the graph, and SPARQL over the graph itself.
import { getTorahStore } from "../sparql/sparql_endpoint.js";
import { getPrincipleMarkdownList, getWholeTorahMarkdownString } from "./torah_markdown.js";

const PRINCIPLE_QUERY_STRING = `PREFIX t: <https://theboringcode.dev/ontology#>
SELECT ?fileName ?title WHERE { ?principle a t:Principle ; t:order ?order ; t:fileName ?fileName ; t:title ?title } ORDER BY ?order`;
const RULE_QUERY_STRING = `PREFIX t: <https://theboringcode.dev/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?title ?fileName ?label ?text WHERE { ?rule t:text ?text ; t:partOf ?principle . ?principle t:title ?title ; t:fileName ?fileName . OPTIONAL { ?rule rdfs:label ?label } }`;
const MAX_MATCHING_RULE_INTEGER = 4;
// Softens the edge a long rule has: it shares words with almost any question.
const LONG_RULE_WORD_INTEGER = 5;
// Word stems, as getWordSet cuts them, that say nothing about the topic.
const COMMON_WORD_SET = new Set(["the", "and", "for", "you", "your", "are", "was", "what", "how", "why", "when", "which", "who", "can", "does", "should", "would", "could", "this", "that", "with", "from", "have", "has", "not", "but", "its", "will", "about", "into", "they", "them", "ther", "then", "than", "use", "want", "need", "mak", "just", "any", "all", "one", "code", "torah", "rul"]);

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
 * Answers a question without AI: the Torah's rules that share the most telling words with it.
 *
 * @param {object} workerEnvironment Worker env with the ASSETS binding
 * @param {string} questionString the question
 * @returns {Promise<string>} up to 4 passages as Markdown, each with its chapter, or a line that says none matches
 */
export async function getMatchingRuleString(workerEnvironment, questionString) {
  const ruleDictList = (await getTorahStore(workerEnvironment)).query(RULE_QUERY_STRING).map((ruleBinding) => {
    const [titleString, fileNameString, labelString, textString] = ["title", "fileName", "label", "text"].map((variableString) => ruleBinding.get(variableString)?.value ?? "");
    return { titleString, fileNameString, textString, wordSet: getWordSet(`${titleString} ${labelString} ${textString}`) };
  });
  const getRuleCountInteger = (wordString) => ruleDictList.filter(({ wordSet }) => wordSet.has(wordString)).length;
  // A word that few rules hold says more about what is asked than one that most hold.
  const wordWeightList = [...getWordSet(questionString)].map((wordString) => [wordString, getRuleCountInteger(wordString)]).filter(([, countInteger]) => countInteger).map(([wordString, countInteger]) => [wordString, Math.log(1 + ruleDictList.length / countInteger)]);
  const scoredRuleList = ruleDictList.map((ruleDict) => ({ ...ruleDict, scoreNumber: wordWeightList.reduce((sumNumber, [wordString, weightNumber]) => sumNumber + (ruleDict.wordSet.has(wordString) ? weightNumber : 0), 0) / Math.log(LONG_RULE_WORD_INTEGER + ruleDict.wordSet.size) }))
    .filter(({ scoreNumber }) => scoreNumber > 0).sort((firstRuleDict, secondRuleDict) => secondRuleDict.scoreNumber - firstRuleDict.scoreNumber).slice(0, MAX_MATCHING_RULE_INTEGER);
  if (!scoredRuleList.length) return "No rule of the Torah shares a word with this question. get_the_torah returns all of them.";
  return `The Torah's closest rules:\n${scoredRuleList.map(({ titleString, fileNameString, textString }) => `- ${textString} (${titleString}, https://theboringcode.dev/the_torah/${fileNameString})`).join("\n")}`;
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

function getWordSet(textString) {
  return new Set((textString.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((wordString) => wordString.replace(/(ing|es|s|e)$/, "")).filter((stemString) => stemString.length > 2 && !COMMON_WORD_SET.has(stemString)));
}

function getNameKeyString(nameString) {
  return nameString.toLowerCase().replace(/\.md$/, "").replace(/^\d{2}_/, "").replace(/[^a-z]/g, "");
}
