// Reviews code changes (a unified diff) against the Torah's checkable rules: naming, docs on public only, public before private.
// Deterministic and stateless: nothing is stored, no LLM. Covers Python, JavaScript/TypeScript and Java.

const SITE_URL_STRING = "https://theboringcode.dev";
const RULE_URL_DICT = {
  naming: `${SITE_URL_STRING}/the_torah/01_naming.md`,
  docs: `${SITE_URL_STRING}/the_torah/04_docs.md`,
  structure: `${SITE_URL_STRING}/the_torah/03_structure.md`,
};
const LANGUAGE_BY_EXTENSION_DICT = { py: "python", js: "javascript", mjs: "javascript", cjs: "javascript", ts: "javascript", tsx: "javascript", jsx: "javascript", java: "java" };
const NAMED_TYPE_PATTERN_LIST_BY_LANGUAGE_DICT = {
  python: [
    { regex: /(?:^|[(,]\s*|^\s*)([A-Za-z_]\w*)\s*:\s*(list|dict|str|bool)\b/gi, getTypeString: (match) => match[2].toLowerCase() },
    { regex: /^\s*([A-Za-z_]\w*)\s*=\s*(\[|\{|f?["']|True\b|False\b|list\(|sorted\(|dict\()/g, getTypeString: (match) => getTypeStringByValue(match[2]) },
  ],
  javascript: [
    { regex: /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(\[|["'`]|true\b|false\b)/g, getTypeString: (match) => getTypeStringByValue(match[2]) },
    { regex: /(?:^|[(,]\s*|\b(?:const|let|var)\s+)([A-Za-z_$][\w$]*)\??\s*:\s*(string|boolean|[A-Za-z_$][\w$]*\[\]|Array<)/g, getTypeString: (match) => getTypeStringByValue(match[2]) },
  ],
  java: [
    { regex: /\b(List<[^>]*>|Map<[^>]*>|String|boolean)\s+([a-z]\w*)\s*[=;,)]/g, getTypeString: (match) => getTypeStringByValue(match[1]), nameGroupInteger: 2 },
  ],
};

/**
 * Reviews a unified diff (e.g. `git diff`, new files included) against the Torah's checkable rules.
 *
 * @param {string} diffString the unified diff
 * @returns {Array<{fileString: string, lineInteger: number, ruleString: string, messageString: string}>} the findings, empty when clean
 */
export function getReviewFindingList(diffString) {
  return getAddedFileDictList(diffString).flatMap((addedFileDict) => {
    const languageString = LANGUAGE_BY_EXTENSION_DICT[addedFileDict.fileString.split(".").pop()];
    if (!languageString) return [];
    return [...getNamingFindingList(addedFileDict, languageString), ...getStructureAndDocsFindingList(addedFileDict, languageString)]
      .sort((first, second) => first.lineInteger - second.lineInteger);
  });
}

/**
 * Renders review findings as text for an agent: one line per finding with the Torah rule to read, or "" when clean.
 *
 * @param {Array<{fileString: string, lineInteger: number, ruleString: string, messageString: string}>} findingList the findings
 * @returns {string} the report, empty when there are no findings
 */
export function getReviewReportString(findingList) {
  if (!findingList.length) return "";
  const lineList = findingList.map((finding) => `- ${finding.fileString}:${finding.lineInteger} ${finding.messageString} (${RULE_URL_DICT[finding.ruleString]})`);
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
    for (const pattern of NAMED_TYPE_PATTERN_LIST_BY_LANGUAGE_DICT[languageString]) {
      for (const match of codeString.matchAll(pattern.regex)) {
        const nameString = match[pattern.nameGroupInteger || 1];
        const typeString = pattern.getTypeString(match);
        if (typeString && !["self", "cls", "this"].includes(nameString) && !isNameCarryingType(nameString, typeString)) {
          findingList.push(getFinding(addedFileDict, addedLine, "naming", `\`${nameString}\` holds a ${typeString}: ${getNamingAdviceString(typeString)}`));
        }
      }
    }
  }
  return findingList;
}

function getStructureAndDocsFindingList(addedFileDict, languageString) {
  const findingList = [];
  const privateSeenByIndentDict = {};
  addedFileDict.addedLineList.forEach((addedLine, lineIndexInteger) => {
    const methodDict = getMethodDict(addedLine.textString, languageString);
    if (!methodDict) return;
    if (methodDict.isPrivate) privateSeenByIndentDict[methodDict.indentInteger] = true;
    else if (privateSeenByIndentDict[methodDict.indentInteger]) {
      findingList.push(getFinding(addedFileDict, addedLine, "structure", `public \`${methodDict.nameString}\` comes after a private method: public on top, private at the bottom`));
    }
    if (methodDict.isPrivate && isMethodDocumented(addedFileDict.addedLineList, lineIndexInteger, languageString)) {
      findingList.push(getFinding(addedFileDict, addedLine, "docs", `private \`${methodDict.nameString}\` has docs: document public methods only`));
    }
  });
  return findingList;
}

function getMethodDict(lineString, languageString) {
  const indentInteger = lineString.match(/^\s*/)[0].length;
  if (languageString === "python") {
    const match = lineString.match(/^\s*(?:async\s+)?def\s+(\w+)\s*\(/);
    if (!match || /^__\w+__$/.test(match[1])) return null;
    return { nameString: match[1], isPrivate: match[1].startsWith("_"), indentInteger };
  }
  if (languageString === "java") {
    const match = lineString.match(/^\s*(public|private|protected)\s+[\w<>\[\],\s]*?\b(\w+)\s*\([^;]*$/);
    return match && !/\b(class|interface|enum|record|new)\b/.test(lineString) ? { nameString: match[2], isPrivate: match[1] === "private", indentInteger } : null;
  }
  const match = lineString.match(/^\s*(?:export\s+)?(?:async\s+)?(?:function\s+(#?\w+)|(?:(private|public|protected)\s+)?(?:static\s+)?(?:async\s+)?(#?\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{)/);
  if (!match || /^(if|for|while|switch|catch|return|function)$/.test(match[3] || "")) return null;
  const nameString = match[1] || match[3];
  return { nameString, isPrivate: nameString.startsWith("#") || match[2] === "private", indentInteger };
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

function getFinding(addedFileDict, addedLine, ruleString, messageString) {
  return { fileString: addedFileDict.fileString, lineInteger: addedLine.lineInteger, ruleString, messageString };
}
