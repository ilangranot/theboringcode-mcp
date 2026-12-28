// Reviews code changes (a unified diff) against the Torah's checkable rules: naming, docs on public only, public before private.
// Deterministic and stateless: nothing is stored, no LLM. Covers Python, JavaScript/TypeScript and Java. Each finding has its path on the decision graph.

const SITE_URL_STRING = "https://theboringcode.dev";
const RULE_URL_DICT = {
  naming: `${SITE_URL_STRING}/the_torah/01_naming.md`,
  docs: `${SITE_URL_STRING}/the_torah/04_docs.md`,
  structure: `${SITE_URL_STRING}/the_torah/03_structure.md`,
};
// Where each finding is on the decision graph (content/ontology/decisions.ttl). test/torah_review.test.mjs walks every path, so none can leave the graph.
const getNamingPathString = (answerKeyString, leafIdString) => `naming_tree: are_names_added=yes > is_type_missing=yes > which_name=${answerKeyString} > ${leafIdString}`;
const NAMING_PATH_BY_TYPE_DICT = { list: getNamingPathString("list", "list_name"), string: getNamingPathString("string", "string_name"), str: getNamingPathString("string", "string_name"),
  bool: getNamingPathString("boolean", "boolean_name"), dict: getNamingPathString("other", "name_tells_what_and_type") };
const SHORT_NAME_PATH_STRING = getNamingPathString("short", "no_short_names");
const PUBLIC_BELOW_PRIVATE_PATH_STRING = "structure_tree: is_logic_added=yes > which_structure_problem=public_below_private > public_on_top";
const PRIVATE_DOCUMENTED_PATH_STRING = "docs_tree: is_doc_wrong=yes > which_doc_problem=private_documented > no_private_docs";
const LANGUAGE_BY_EXTENSION_DICT = { py: "python", js: "javascript", mjs: "javascript", cjs: "javascript", ts: "javascript", tsx: "javascript", jsx: "javascript", java: "java" };
const NAMED_TYPE_PATTERN_LIST_BY_LANGUAGE_DICT = {
  python: [
    { regex: /(?:^|[(,]\s*|^\s*)([A-Za-z_]\w*)\s*:\s*(list|dict|str|bool)\b/gi, getTypeString: (namedTypeMatch) => namedTypeMatch[2].toLowerCase() },
    { regex: /^\s*([A-Za-z_]\w*)\s*=\s*(\[|\{|f?["']|True\b|False\b|list\(|sorted\(|dict\()/g, getTypeString: (namedTypeMatch) => getTypeStringByValue(namedTypeMatch[2]) },
  ],
  javascript: [
    { regex: /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(\[|["'`]|true\b|false\b)/g, getTypeString: (namedTypeMatch) => getTypeStringByValue(namedTypeMatch[2]) },
    { regex: /(?:^|[(,]\s*|\b(?:const|let|var)\s+)([A-Za-z_$][\w$]*)\??\s*:\s*(string|boolean|[A-Za-z_$][\w$]*\[\]|Array<)/g, getTypeString: (namedTypeMatch) => getTypeStringByValue(namedTypeMatch[2]) },
  ],
  java: [
    { regex: /\b(List<[^>]*>|Map<[^>]*>|String|boolean)\s+([a-z]\w*)\s*[=;,)]/g, getTypeString: (namedTypeMatch) => getTypeStringByValue(namedTypeMatch[1]), nameGroupInteger: 2 },
  ],
};

// Every name a line declares, whatever its type. One bare lower-case or upper-case word does not describe its ADT; a capitalized one is a class or a component.
const DECLARED_NAME_REGEX_BY_LANGUAGE_DICT = {
  python: /^\s*(?:for\s+)?([A-Za-z]\w*)\b\s*(?::[^=]+)?(?:=(?!=)|in\b)/g,
  javascript: /\b(?:const|let|var)\s+([A-Za-z$][\w$]*)(?![\w$])\s*(?:=|:|;|of\b|in\b)/g,
  java: /\b(?:[A-Z]\w*(?:<[^>]*>)?|int|long|double|float|boolean|char|var)\s+([a-z]\w*)\s*(?:=(?!=)|:)/g,
};
const SHORT_NAME_REGEX = /^(?:[a-z]+|[A-Z]+)\d*$/;

/**
 * Reviews a unified diff (e.g. `git diff`, new files included) against the Torah's checkable rules.
 *
 * @param {string} diffString the unified diff
 * @returns {Array<{fileString: string, lineInteger: number, ruleString: string, messageString: string, pathString: string}>} the findings with their paths on the decision graph, empty when clean
 */
export function getReviewFindingList(diffString) {
  return getAddedFileDictList(diffString).flatMap((addedFileDict) => {
    const languageString = LANGUAGE_BY_EXTENSION_DICT[addedFileDict.fileString.split(".").pop()];
    if (!languageString) return [];
    return [...getNamingFindingList(addedFileDict, languageString), ...getStructureAndDocsFindingList(addedFileDict, languageString)]
      .sort((firstFindingDict, secondFindingDict) => firstFindingDict.lineInteger - secondFindingDict.lineInteger);
  });
}

/**
 * Renders review findings as text for an agent: one line per finding with the Torah rule to read and its path on the decision graph, or "" when clean.
 *
 * @param {Array<{fileString: string, lineInteger: number, ruleString: string, messageString: string, pathString: string}>} findingList the findings
 * @returns {string} the report, empty when there are no findings
 */
export function getReviewReportString(findingList) {
  if (!findingList.length) return "";
  const lineList = findingList.map((reviewFindingDict) => `- ${reviewFindingDict.fileString}:${reviewFindingDict.lineInteger} ${reviewFindingDict.messageString} (${RULE_URL_DICT[reviewFindingDict.ruleString]}) [${reviewFindingDict.pathString}]`);
  return `theboringcode.dev review: ${findingList.length} change(s) break the Torah. Fix them, then review again.\n${lineList.join("\n")}\n`;
}

function getAddedFileDictList(diffString) {
  const addedFileDictList = [];
  let currentFileDict = null;
  let nextLineInteger = 0;
  for (const diffLineString of diffString.split("\n")) {
    const fileMatch = diffLineString.match(/^\+\+\+ (?:b\/)?(.+)$/);
    const hunkMatch = diffLineString.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (fileMatch) addedFileDictList.push(currentFileDict = { fileString: fileMatch[1].trim(), addedLineList: [] });
    else if (hunkMatch) nextLineInteger = Number(hunkMatch[1]);
    else if (currentFileDict && diffLineString.startsWith("+")) currentFileDict.addedLineList.push({ lineInteger: nextLineInteger++, textString: diffLineString.slice(1) });
    else if (currentFileDict && !diffLineString.startsWith("-") && !diffLineString.startsWith("\\")) nextLineInteger++;
  }
  return addedFileDictList.filter((addedFileDict) => addedFileDict.fileString !== "/dev/null");
}

function getNamingFindingList(addedFileDict, languageString) {
  const findingList = [];
  for (const addedLine of addedFileDict.addedLineList) {
    const codeString = addedLine.textString.replace(/(#|\/\/).*$/, "");
    const reportedNameList = [];
    for (const namedTypePatternDict of NAMED_TYPE_PATTERN_LIST_BY_LANGUAGE_DICT[languageString]) {
      for (const namedTypeMatch of codeString.matchAll(namedTypePatternDict.regex)) {
        const nameString = namedTypeMatch[namedTypePatternDict.nameGroupInteger || 1];
        const typeString = namedTypePatternDict.getTypeString(namedTypeMatch);
        if (typeString && !["self", "cls", "this"].includes(nameString) && !isNameCarryingType(nameString, typeString)) {
          findingList.push(getFinding(addedFileDict, addedLine, "naming", `\`${nameString}\` holds a ${typeString}: ${getNamingAdviceString(typeString)}`, NAMING_PATH_BY_TYPE_DICT[typeString]));
          reportedNameList.push(nameString);
        }
      }
    }
    const unreportedNameList = getDeclaredShortNameList(codeString, languageString).filter((nameString) => !reportedNameList.includes(nameString));
    findingList.push(...getShortNameFindingList(addedFileDict, addedLine, unreportedNameList));
  }
  return findingList;
}

function getShortNameFindingList(addedFileDict, addedLine, unreportedNameList) {
  return unreportedNameList.map((nameString) => getFinding(addedFileDict, addedLine, "naming",
    `\`${nameString}\` does not describe its ADT: name the data structure it holds and which one it is (requestUrl / request_url)`, SHORT_NAME_PATH_STRING));
}

function getDeclaredShortNameList(codeString, languageString) {
  return Array.from(codeString.matchAll(DECLARED_NAME_REGEX_BY_LANGUAGE_DICT[languageString]), (declaredNameMatch) => declaredNameMatch[1])
    .filter((nameString) => SHORT_NAME_REGEX.test(nameString));
}

function getStructureAndDocsFindingList(addedFileDict, languageString) {
  const findingList = [];
  const privateSeenByIndentDict = {};
  addedFileDict.addedLineList.forEach((addedLine, lineIndexInteger) => {
    const methodDict = getMethodDict(addedLine.textString, languageString);
    if (!methodDict) return;
    if (methodDict.isPrivate) privateSeenByIndentDict[methodDict.indentInteger] = true;
    else if (privateSeenByIndentDict[methodDict.indentInteger]) {
      findingList.push(getFinding(addedFileDict, addedLine, "structure", `public \`${methodDict.nameString}\` comes after a private method: public on top, private at the bottom`, PUBLIC_BELOW_PRIVATE_PATH_STRING));
    }
    if (methodDict.isPrivate && isMethodDocumented(addedFileDict.addedLineList, lineIndexInteger, languageString)) {
      findingList.push(getFinding(addedFileDict, addedLine, "docs", `private \`${methodDict.nameString}\` has docs: document public methods only`, PRIVATE_DOCUMENTED_PATH_STRING));
    }
  });
  return findingList;
}

function getMethodDict(lineString, languageString) {
  const indentInteger = lineString.match(/^\s*/)[0].length;
  if (languageString === "python") {
    const methodMatch = lineString.match(/^\s*(?:async\s+)?def\s+(\w+)\s*\(/);
    if (!methodMatch || /^__\w+__$/.test(methodMatch[1])) return null;
    return { nameString: methodMatch[1], isPrivate: methodMatch[1].startsWith("_"), indentInteger };
  }
  if (languageString === "java") {
    const methodMatch = lineString.match(/^\s*(public|private|protected)\s+[\w<>\[\],\s]*?\b(\w+)\s*\([^;]*$/);
    return methodMatch && !/\b(class|interface|enum|record|new)\b/.test(lineString) ? { nameString: methodMatch[2], isPrivate: methodMatch[1] === "private", indentInteger } : null;
  }
  const methodMatch = lineString.match(/^\s*(?:export\s+)?(?:async\s+)?(?:function\s+(#?\w+)|(?:(private|public|protected)\s+)?(?:static\s+)?(?:async\s+)?(#?\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{)/);
  if (!methodMatch || /^(if|for|while|switch|catch|return|function)$/.test(methodMatch[3] || "")) return null;
  const nameString = methodMatch[1] || methodMatch[3];
  return { nameString, isPrivate: nameString.startsWith("#") || methodMatch[2] === "private", indentInteger };
}

function isMethodDocumented(addedLineList, lineIndexInteger, languageString) {
  if (languageString === "python") return /^\s*[rbuf]?("""|''')/.test(addedLineList[lineIndexInteger + 1]?.textString || "");
  const previousLineString = addedLineList.slice(0, lineIndexInteger).reverse().find((addedLine) => addedLine.textString.trim())?.textString || "";
  return previousLineString.trim().endsWith("*/");
}

function getTypeStringByValue(valueString) {
  if (/^(\[|list\(|sorted\(|List<|[\w$]+\[\]|Array<)/.test(valueString)) return "list";
  if (/^(\{|dict\(|Map<)/.test(valueString)) return "dict";
  if (/^(f?["'`]|String$|string$)/.test(valueString)) return "string";
  if (/^(True|False|true|false|boolean)$/.test(valueString)) return "bool";
  return "";
}

function isNameCarryingType(nameString, typeString) {
  const flatNameString = nameString.replace(/[_#$]/g, "").toLowerCase();
  if (typeString === "bool") return flatNameString.startsWith("is");
  if (typeString === "dict") return /(dict|map)$/.test(flatNameString);
  if (typeString === "str" || typeString === "string") return /(string|str)$/.test(flatNameString);
  return flatNameString.endsWith(typeString);
}

function getNamingAdviceString(typeString) {
  return { bool: "booleans start with `is` (isSomeBoolean / is_some_boolean)", list: "end the name with `List` (someDataTypeList / some_data_type_list)",
    dict: "end the name with `Dict` or `Map`", str: "end the name with `String` (someDescriptiveNamingString)", string: "end the name with `String` (someDescriptiveNamingString)" }[typeString];
}

function getFinding(addedFileDict, addedLine, ruleString, messageString, pathString) {
  return { fileString: addedFileDict.fileString, lineInteger: addedLine.lineInteger, ruleString, messageString, pathString };
}
