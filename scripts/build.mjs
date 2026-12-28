// Checks the Torah graph, then copies it to ./public, which only this Worker reads. The Torah's Markdown is rendered from it on request.
import { cpSync } from "node:fs";
import { getValidTorahStore, ONTOLOGY_DIR_STRING } from "./ontology/torah_graph.mjs";

await getValidTorahStore();
cpSync(ONTOLOGY_DIR_STRING, "public/ontology", { recursive: true });
console.log("built the ontology");
