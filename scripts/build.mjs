// Builds ./public, which only this Worker reads: the Torah's Markdown and its graph.
import { writeTorahFiles } from "./ontology/torah_files.mjs";

const principleMarkdownList = await writeTorahFiles("public");
console.log(`built the_torah.md (${principleMarkdownList.length} principles) and the ontology`);
