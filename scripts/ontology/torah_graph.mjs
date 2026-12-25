// The Torah as a graph: loads content/ontology/*.ttl, validates it with SHACL, renders its Markdown.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import oxigraph from "oxigraph";
import SHACLValidator from "rdf-validate-shacl";

/** Where the graph's Turtle files are. */
export const ONTOLOGY_DIR_STRING = join(import.meta.dirname, "../../content/ontology");
const PREFIX_STRING = "PREFIX t: <https://theboringcode.dev/ontology#>\n";
const ONTOLOGY_NAMESPACE_STRING = "https://theboringcode.dev/ontology#";

// What shapes.ttl can't say: SHACL Core has no recursion over a path, and the validator has no SHACL-SPARQL.
const DECISION_PROBLEM_LIST = [
  { messageString: "is on a cycle", patternString: "?node a t:Decision ; (^t:fromDecision/t:next)+ ?node" },
  { messageString: "is not reachable from any tree", patternString: "{ ?node a t:Decision } UNION { ?node a t:Action } FILTER NOT EXISTS { ?tree t:startsAt/(^t:fromDecision/t:next)* ?node }" },
  { messageString: "has two answers with the same key", patternString: "?first t:fromDecision ?node ; t:key ?key . ?second t:fromDecision ?node ; t:key ?key . FILTER(?first != ?second)" },
];

/**
 * Loads the Torah graph and checks it against the SHACL shapes.
 *
 * @return {Promise<oxigraph.Store>} the Torah graph
 * @throws {Error} if the graph does not conform to shapes.ttl
 */
export async function getValidTorahStore() {
  const torahStore = getStoreFromFileNameList(["ontology.ttl", "torah.ttl", "decisions.ttl"]);
  await validateTorahStore(torahStore);
  return torahStore;
}

/**
 * Checks a Torah graph against shapes.ttl, and its decision trees for cycles, unreachable nodes and doubled answers.
 *
 * @param {oxigraph.Store} torahStore the graph to check
 * @return {Promise<void>} resolves if the graph conforms
 * @throws {Error} listing each violation if it does not
 */
export async function validateTorahStore(torahStore) {
  const validationReport = await new SHACLValidator(getStoreFromFileNameList(["shapes.ttl"]).match()).validate(torahStore);
  if (!validationReport.conforms) {
    const messageList = validationReport.results.map((validationResult) => `${validationResult.focusNode.value} ${validationResult.path?.value ?? ""}: ${validationResult.message.map((validationMessage) => validationMessage.value).join(", ")}`);
    throw new Error(`Torah graph breaks shapes.ttl:\n${messageList.join("\n")}`);
  }
  const problemStringList = DECISION_PROBLEM_LIST.flatMap(({ messageString, patternString }) => torahStore
    .query(`${PREFIX_STRING}SELECT DISTINCT ?node WHERE { ${patternString} }`).map((invalidNodeBinding) => `${invalidNodeBinding.get("node").value} ${messageString}`));
  if (problemStringList.length) throw new Error(`Torah graph has broken decision trees:\n${problemStringList.join("\n")}`);
}

/**
 * Returns each principle's published file name and Markdown, in Torah order.
 *
 * @param {oxigraph.Store} torahStore the Torah graph
 * @return {{fileNameString: string, markdownString: string}[]} one entry per principle
 */
export function getPrincipleMarkdownList(torahStore) {
  const principleBindingList = torahStore.query(`${PREFIX_STRING}SELECT ?principle ?fileName ?title WHERE {
    ?principle a t:Principle ; t:order ?order ; t:fileName ?fileName ; t:title ?title } ORDER BY ?order`);
  return principleBindingList.map((principleBinding) => ({
    fileNameString: principleBinding.get("fileName").value,
    markdownString: getPrincipleMarkdownString(torahStore, principleBinding),
  }));
}

function getStoreFromFileNameList(fileNameList) {
  const torahStore = new oxigraph.Store();
  fileNameList.forEach((fileNameString) => torahStore.load(readFileSync(`${ONTOLOGY_DIR_STRING}/${fileNameString}`, "utf8"), { format: "text/turtle" }));
  return torahStore;
}

function getPrincipleMarkdownString(torahStore, principleBinding) {
  const blockBindingList = torahStore.query(`${PREFIX_STRING}SELECT ?type ?text ?language ?code WHERE {
    ?block t:partOf <${principleBinding.get("principle").value}> ; a ?type ; t:order ?order .
    OPTIONAL { ?block t:text ?text } OPTIONAL { ?block t:language ?language ; t:code ?code } } ORDER BY ?order`);
  let markdownString = `## ${principleBinding.get("title").value}`;
  let previousTypeString = "";
  for (const blockBinding of blockBindingList) {
    const typeString = blockBinding.get("type").value.replace(ONTOLOGY_NAMESPACE_STRING, "");
    markdownString += (typeString === "Rule" && previousTypeString === "Rule" ? "\n" : "\n\n") + getBlockMarkdownString(typeString, blockBinding);
    previousTypeString = typeString;
  }
  return `${markdownString}\n`;
}

function getBlockMarkdownString(typeString, blockBinding) {
  if (typeString === "Rule") return `- ${blockBinding.get("text").value}`;
  if (typeString === "Example") return `\`\`\`${blockBinding.get("language").value}\n${blockBinding.get("code").value}\n\`\`\``;
  return blockBinding.get("text").value;
}
