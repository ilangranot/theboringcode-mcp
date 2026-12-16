// The Torah as a graph: loads content/ontology/*.ttl, validates it with SHACL, renders its Markdown.
import { readFileSync } from "node:fs";
import oxigraph from "oxigraph";
import SHACLValidator from "rdf-validate-shacl";

const ONTOLOGY_DIR_STRING = "content/ontology";
const PREFIX_STRING = "PREFIX t: <https://theboringcode.dev/ontology#>\n";
const ONTOLOGY_NAMESPACE_STRING = "https://theboringcode.dev/ontology#";

/**
 * Loads the Torah graph and checks it against the SHACL shapes.
 *
 * @return {Promise<oxigraph.Store>} the Torah graph
 * @throws {Error} if the graph does not conform to shapes.ttl
 */
export async function getValidTorahStore() {
  const torahStore = getStoreFromFileNameList(["ontology.ttl", "torah.ttl"]);
  await validateTorahStore(torahStore);
  return torahStore;
}

/**
 * Checks a Torah graph against shapes.ttl.
 *
 * @param {oxigraph.Store} torahStore the graph to check
 * @return {Promise<void>} resolves if the graph conforms
 * @throws {Error} listing each violation if it does not
 */
export async function validateTorahStore(torahStore) {
  const validationReport = await new SHACLValidator(getStoreFromFileNameList(["shapes.ttl"]).match()).validate(torahStore);
  if (!validationReport.conforms) {
    const messageList = validationReport.results.map((result) => `${result.focusNode.value} ${result.path?.value ?? ""}: ${result.message.map((message) => message.value).join(", ")}`);
    throw new Error(`Torah graph breaks shapes.ttl:\n${messageList.join("\n")}`);
  }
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
  const store = new oxigraph.Store();
  fileNameList.forEach((fileNameString) => store.load(readFileSync(`${ONTOLOGY_DIR_STRING}/${fileNameString}`, "utf8"), { format: "text/turtle" }));
  return store;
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
