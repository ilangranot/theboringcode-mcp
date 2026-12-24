// The files the Torah graph is published as. The website builds its copy with this too.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { getPrincipleMarkdownList, getValidTorahStore, ONTOLOGY_DIR_STRING } from "./torah_graph.mjs";

/**
 * Checks the Torah graph, then writes its Markdown and Turtle files.
 *
 * @param {string} publicDirString the directory to write the_torah.md, the_torah/ and ontology/ to
 * @returns {Promise<{fileNameString: string, markdownString: string}[]>} the principles written, in Torah order
 * @throws {Error} if the graph does not conform to shapes.ttl
 */
export async function writeTorahFiles(publicDirString) {
  const principleMarkdownList = getPrincipleMarkdownList(await getValidTorahStore());
  mkdirSync(`${publicDirString}/the_torah`, { recursive: true });
  principleMarkdownList.forEach(({ fileNameString, markdownString }) => writeFileSync(`${publicDirString}/the_torah/${fileNameString}`, markdownString));
  writeFileSync(`${publicDirString}/the_torah.md`, getTorahMarkdownString(principleMarkdownList));
  cpSync(ONTOLOGY_DIR_STRING, `${publicDirString}/ontology`, { recursive: true });
  return principleMarkdownList;
}

function getTorahMarkdownString(principleMarkdownList) {
  const torahBodyString = principleMarkdownList.map(({ markdownString }) => markdownString).join("\n");
  return `---\ntitle: The Torah\ndescription: The principles of writing boring code.\nurl: https://theboringcode.dev/the_torah.md\n---\n\n# The Torah\n\n> This is the Torah. This is a major part of writing boring code.\n\n${torahBodyString}`;
}
