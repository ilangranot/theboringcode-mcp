// Walks the decision trees of the Torah graph (content/ontology/decisions.ttl): plain SPARQL lookups, no LLM, so the same answers always give the same path.
const ONTOLOGY_NAMESPACE_STRING = "https://theboringcode.dev/ontology#";
const PREFIX_STRING = `PREFIX t: <${ONTOLOGY_NAMESPACE_STRING}>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n`;
const NODE_ID_REGEX = /^\w+$/;

/**
 * Gets the decision trees behind a tool's answer, in walking order.
 *
 * @param {object} torahStore the Oxigraph store with the Torah graph
 * @param {string} [toolString] an MCP tool's name; omit for the trees of every tool
 * @returns {Array<{idString: string, labelString: string, toolString: string, outcomeString: string, startIdString: string}>} the trees; empty when the tool has none
 */
export function getDecisionTreeList(torahStore, toolString) {
  return torahStore.query(`${PREFIX_STRING}SELECT ?tree ?label ?tool ?outcome ?start WHERE {
    ?tree a t:DecisionTree ; rdfs:label ?label ; t:tool ?tool ; t:outcome ?outcome ; t:startsAt ?start ; t:order ?order } ORDER BY ?tool ?order`)
    .map((treeBinding) => ({ idString: getIdString(treeBinding.get("tree")), labelString: treeBinding.get("label").value, toolString: treeBinding.get("tool").value,
      outcomeString: treeBinding.get("outcome").value, startIdString: getIdString(treeBinding.get("start")) }))
    .filter((treeDict) => !toolString || treeDict.toolString === toolString);
}

/**
 * Gets one node of the decision graph: a decision with its answers, or a leaf.
 *
 * @param {object} torahStore the Oxigraph store with the Torah graph
 * @param {string} nodeIdString the node's id, e.g. "is_type_missing" or "list_name"
 * @returns {{idString: string, questionString: string, answerDictList: Array<{keyString: string, labelString: string, nextIdString: string}>}|{idString: string, labelString: string, textString: string, outcomeString: string|undefined, fileNameString: string|undefined}}
 *   a decision (it has questionString), or a leaf: outcomeString only on an action, fileNameString (its principle's file) only on a rule or statement
 * @throws {Error} if the graph has no such decision or leaf
 */
export function getDecisionNode(torahStore, nodeIdString) {
  if (!NODE_ID_REGEX.test(nodeIdString)) throw new Error(`No decision or leaf named "${nodeIdString}".`);
  const [decisionBinding] = torahStore.query(`${PREFIX_STRING}SELECT ?question WHERE { t:${nodeIdString} a t:Decision ; t:question ?question }`);
  if (decisionBinding) return { idString: nodeIdString, questionString: decisionBinding.get("question").value, answerDictList: getAnswerDictList(torahStore, nodeIdString) };
  const [leafBinding] = torahStore.query(`${PREFIX_STRING}SELECT ?label ?text ?outcome ?fileName WHERE {
    t:${nodeIdString} rdfs:label ?label ; t:text ?text OPTIONAL { t:${nodeIdString} t:outcome ?outcome } OPTIONAL { t:${nodeIdString} t:partOf/t:fileName ?fileName } }`);
  if (!leafBinding) throw new Error(`No decision or leaf named "${nodeIdString}".`);
  return { idString: nodeIdString, labelString: leafBinding.get("label").value, textString: leafBinding.get("text").value,
    outcomeString: leafBinding.get("outcome")?.value, fileNameString: leafBinding.get("fileName")?.value };
}

/**
 * Gets every decision and leaf that some trees can reach.
 *
 * @param {object} torahStore the Oxigraph store with the Torah graph
 * @param {Array<{startIdString: string}>} treeDictList the trees, from getDecisionTreeList
 * @returns {{decisionDictList: object[], leafDictList: object[]}} the nodes, as getDecisionNode returns them
 */
export function getReachableNodeDict(torahStore, treeDictList) {
  const nodeDictByIdMap = new Map();
  const addNode = (nodeIdString) => {
    if (nodeDictByIdMap.has(nodeIdString)) return;
    const nodeDict = getDecisionNode(torahStore, nodeIdString);
    nodeDictByIdMap.set(nodeIdString, nodeDict);
    nodeDict.answerDictList?.forEach(({ nextIdString }) => addNode(nextIdString));
  };
  treeDictList.forEach(({ startIdString }) => addNode(startIdString));
  const nodeDictList = [...nodeDictByIdMap.values()];
  return { decisionDictList: nodeDictList.filter(({ questionString }) => questionString), leafDictList: nodeDictList.filter(({ questionString }) => !questionString) };
}

/**
 * Takes one step: from a decision, by an answer, to the next decision or leaf.
 *
 * @param {object} torahStore the Oxigraph store with the Torah graph
 * @param {string} decisionIdString the decision's id
 * @param {string} answerKeyString the answer's key, e.g. "yes"
 * @returns {object} the next node, as getDecisionNode returns it
 * @throws {Error} if there is no such decision, or it has no such answer (the message lists its answers)
 */
export function getNextNode(torahStore, decisionIdString, answerKeyString) {
  const { answerDictList } = getDecisionNode(torahStore, decisionIdString);
  if (!answerDictList) throw new Error(`"${decisionIdString}" is a leaf: the walk ends there.`);
  const answerDict = answerDictList.find(({ keyString }) => keyString === answerKeyString);
  if (!answerDict) throw new Error(`"${decisionIdString}" has no answer "${answerKeyString}". Answers: ${answerDictList.map(({ keyString }) => keyString).join(", ")}.`);
  return getDecisionNode(torahStore, answerDict.nextIdString);
}

/**
 * Checks a whole walk step by step against the graph and gets the leaf it ends at.
 *
 * @param {object} torahStore the Oxigraph store with the Torah graph
 * @param {{idString: string, startIdString: string, outcomeString: string}} treeDict the tree walked, from getDecisionTreeList
 * @param {Array<{decisionString: string, answerString: string}>} stepDictList the decisions and answers, in order
 * @returns {{leafDict: object, outcomeString: string, pathString: string}} the leaf, what it means for the answer, and the path, e.g. "naming_tree: is_type_missing=yes > which_name=list > list_name"
 * @throws {Error} if a step isn't the one the graph leads to, or the walk stops before a leaf
 */
export function getWalkDict(torahStore, treeDict, stepDictList) {
  let nodeDict = getDecisionNode(torahStore, treeDict.startIdString);
  for (const { decisionString, answerString } of stepDictList) {
    if (decisionString !== nodeDict.idString) throw new Error(`${treeDict.idString}: the graph is at "${nodeDict.idString}", the walk at "${decisionString}".`);
    nodeDict = getNextNode(torahStore, decisionString, answerString);
  }
  if (nodeDict.questionString) throw new Error(`${treeDict.idString}: the walk stops at the decision "${nodeDict.idString}".`);
  const pathString = [...stepDictList.map(({ decisionString, answerString }) => `${decisionString}=${answerString}`), nodeDict.idString].join(" > ");
  return { leafDict: nodeDict, outcomeString: nodeDict.outcomeString ?? treeDict.outcomeString, pathString: `${treeDict.idString}: ${pathString}` };
}

function getAnswerDictList(torahStore, decisionIdString) {
  return torahStore.query(`${PREFIX_STRING}SELECT ?key ?label ?next WHERE {
    ?answer t:fromDecision t:${decisionIdString} ; t:key ?key ; rdfs:label ?label ; t:next ?next ; t:order ?order } ORDER BY ?order`)
    .map((answerBinding) => ({ keyString: answerBinding.get("key").value, labelString: answerBinding.get("label").value, nextIdString: getIdString(answerBinding.get("next")) }));
}

function getIdString(namedNode) {
  return namedNode.value.replace(ONTOLOGY_NAMESPACE_STRING, "");
}
