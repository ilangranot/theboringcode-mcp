// The Torah's Markdown, rendered from the graph whenever it is asked for: it is never written to a file.
const ONTOLOGY_NAMESPACE_STRING = "https://theboringcode.dev/ontology#";
const PREFIX_STRING = `PREFIX t: <${ONTOLOGY_NAMESPACE_STRING}>\n`;

/**
 * Renders the whole Torah as one Markdown page.
 *
 * @param {object} torahStore the Torah graph, an Oxigraph store
 * @returns {string} the page, with its front matter
 */
export function getWholeTorahMarkdownString(torahStore) {
  const torahBodyString = getPrincipleMarkdownList(torahStore).map(({ markdownString }) => markdownString).join("\n");
  return `---\ntitle: The Torah\ndescription: The principles of writing boring code.\nurl: https://theboringcode.dev/the_torah.md\n---\n\n# The Torah\n\n> This is the Torah. This is a major part of writing boring code.\n\n${torahBodyString}`;
}

/**
 * Returns each principle's published file name and Markdown, in Torah order.
 *
 * @param {object} torahStore the Torah graph, an Oxigraph store
 * @returns {{fileNameString: string, markdownString: string}[]} one entry per principle
 */
export function getPrincipleMarkdownList(torahStore) {
  const principleBindingList = torahStore.query(`${PREFIX_STRING}SELECT ?principle ?fileName ?title WHERE {
    ?principle a t:Principle ; t:order ?order ; t:fileName ?fileName ; t:title ?title } ORDER BY ?order`);
  return principleBindingList.map((principleBinding) => ({
    fileNameString: principleBinding.get("fileName").value,
    markdownString: getPrincipleMarkdownString(torahStore, principleBinding),
  }));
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
