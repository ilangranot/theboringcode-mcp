// Compares a review that walks the decision graph with today's review (the whole Torah as a prompt): same cases, same model, same effort.
// Usage: npm run build && npm run eval:graph -- [runs per case, default 3] [only this case]. Uses BEDROCK_API_KEY or ANTHROPIC_API_KEY, else the signed-in Claude Code CLI.
// EVAL_WAYS picks what to compare: today, graph, routed, and the levels of models.json (light, standard, deep), e.g. EVAL_WAYS=light,standard,deep.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import { getValidTorahStore } from "../../scripts/ontology/torah_graph.mjs";
import { getWholeTorahMarkdownString } from "../../src/agent/torah_markdown.js";
import { getLevelDict } from "../../src/agent/model_settings.js";
import { getOurModelDict } from "../../src/agent/our_key.js";
import { getClaudeCliResponse } from "./claude_cli_fetch.mjs";
import { getConsistencyNumber, getGradeDict } from "./grade_review.mjs";

const EVAL_DIR_STRING = import.meta.dirname;
const CASES_DIR_STRING = join(EVAL_DIR_STRING, "cases");
const PARALLEL_CALL_INTEGER = 8;
const torahStore = await getValidTorahStore();
mock.module("../../src/sparql/sparql_endpoint.js", { namedExports: { getTorahStore: async () => torahStore } });
mock.module("../../src/agent/torah_source.js", { namedExports: { getTorahMarkdownString: async () => getWholeTorahMarkdownString(torahStore) } });
const { getAgentReplyDict } = await import("../../src/agent/torah_agent.js");
const { getGraphReplyDict } = await import("../../src/decisions/graph_agent.js");
// Besides the two ways, each level of models.json is one: its model walks the graph, and tries again itself. "routed" is what our key does: the task's level, then the next one up.
const ALL_WAY_DICT = { today: (requestDict) => getAgentReplyDict({}, requestDict), graph: (requestDict) => getGraphReplyDict({}, "review_code_changes", requestDict),
  routed: async (requestDict) => getGraphReplyDict({}, "review_code_changes", { ...requestDict, ...await getOurModelDict(process.env, "review_code_changes", requestDict.diffString) }),
  ...Object.fromEntries(["light", "standard", "deep"].map((levelString) => [levelString, (requestDict) => getGraphReplyDict({}, "review_code_changes", { ...requestDict, ...getLevelDict(levelString) })])) };
const WAY_DICT = Object.fromEntries((process.env.EVAL_WAYS ?? "today,graph").split(",").map((wayString) => [wayString, ALL_WAY_DICT[wayString]]));

if (!process.env.ANTHROPIC_API_KEY && !process.env.BEDROCK_API_KEY) globalThis.fetch = getClaudeCliResponse;
await runEval(Number(process.argv[2] ?? 3), process.argv[3]);

async function runEval(runCountInteger, onlyCaseString) {
  const caseStringList = readdirSync(CASES_DIR_STRING).filter((caseString) => !onlyCaseString || caseString === onlyCaseString);
  const jobDictList = caseStringList.flatMap((caseString) => Object.keys(WAY_DICT).flatMap((wayString) => Array.from({ length: runCountInteger }, (_, runInteger) => ({ caseString, wayString, runInteger }))));
  const resultDictList = [];
  const runNextJob = async () => {
    for (let jobDict = jobDictList.shift(); jobDict; jobDict = jobDictList.shift()) {
      resultDictList.push(await getResultDict(jobDict));
      console.log(jobDict.caseString, jobDict.wayString, jobDict.runInteger, resultDictList.at(-1).errorString ?? resultDictList.at(-1).foundIdList.join(","));
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_CALL_INTEGER }, runNextJob));
  const runDirString = join(EVAL_DIR_STRING, "runs", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(runDirString, { recursive: true });
  writeFileSync(join(runDirString, "results.json"), JSON.stringify(resultDictList, null, 2));
  const reportString = getReportString(caseStringList, resultDictList, runCountInteger);
  writeFileSync(join(runDirString, "report.md"), reportString);
  console.log(`\n${reportString}\n${runDirString}`);
}

async function getResultDict({ caseString, wayString, runInteger }) {
  const { jiraIssueString, expectedProblemList, messageString = "Review my changes." } = getCaseDict(caseString);
  const startMillisecondInteger = Date.now();
  try {
    const { replyString, usage: claudeUsageDict, coverageString, gapStringList = [], decisionPathString } = await WAY_DICT[wayString]({ messageString, ...getChangeDict(caseString), jiraIssueString,
      apiKeyString: process.env.ANTHROPIC_API_KEY ?? "claude-cli", bedrockApiKeyString: process.env.BEDROCK_API_KEY, effortString: "low" });
    return { caseString, wayString, runInteger, ...getGradeDict(replyString, expectedProblemList), secondNumber: (Date.now() - startMillisecondInteger) / 1000, usage: claudeUsageDict, coverageString, gapStringList, decisionPathString, replyString };
  } catch (reviewError) {
    return { caseString, wayString, runInteger, errorString: reviewError.message };
  }
}

function getCaseDict(caseString) {
  return JSON.parse(readFileSync(join(CASES_DIR_STRING, caseString, "expected.json"), "utf8"));
}

function getChangeDict(caseString) {
  const caseDirString = join(CASES_DIR_STRING, caseString);
  const afterDirString = join(caseDirString, "after");
  const fileDictList = readdirSync(afterDirString, { recursive: true, withFileTypes: true }).filter((directoryEntry) => directoryEntry.isFile() && directoryEntry.name !== ".gitkeep")
    .map((directoryEntry) => join(directoryEntry.parentPath, directoryEntry.name)).map((pathString) => ({ pathString: pathString.slice(afterDirString.length + 1), contentString: readFileSync(pathString, "utf8") }));
  return { diffString: getDiffString(caseDirString), fileDictList };
}

function getDiffString(caseDirString) {
  try {
    return execFileSync("git", ["diff", "--no-index", "--no-prefix", "before", "after"], { cwd: caseDirString, encoding: "utf8" });
  } catch ({ stdout: commandOutputString }) {
    // git diff --no-index exits 1 when there are differences.
    return commandOutputString.split(/^(?=diff --git )/m).filter((partString) => !partString.includes(".gitkeep")).join("").replace(/(^|\s)before\//gm, "$1a/").replace(/(^|\s)after\//gm, "$1b/");
  }
}

function getReportString(caseStringList, resultDictList, runCountInteger) {
  const lineList = [`# Graph walk against today's review, ${runCountInteger} runs per case`, "", "| case | way | planted problems found | other findings per run | said clean | same lines across runs | tokens out | seconds | cost | gaps | errors |", `|${"---|".repeat(11)}`];
  [...caseStringList, null].forEach((caseString) => Object.keys(WAY_DICT).forEach((wayString) => {
    const allRunList = resultDictList.filter((resultDict) => resultDict.wayString === wayString && (!caseString || resultDict.caseString === caseString));
    const runList = allRunList.filter(({ errorString }) => !errorString);
    const getAverageString = (getNumber) => (runList.length ? (runList.reduce((sumNumber, runDict) => sumNumber + getNumber(runDict), 0) / runList.length).toFixed(1) : "-");
    const plantedInteger = runList.reduce((sumInteger, runDict) => sumInteger + getCaseDict(runDict.caseString).expectedProblemList.length, 0);
    const consistencyNumberList = (caseString ? [caseString] : caseStringList).map((oneCaseString) => getConsistencyNumber(runList.filter((runDict) => runDict.caseString === oneCaseString).map(({ locationList }) => locationList))).filter((consistencyNumber) => !Number.isNaN(consistencyNumber));
    lineList.push(`| ${caseString ?? "**all**"} | ${wayString} | ${runList.reduce((sumInteger, { foundIdList }) => sumInteger + foundIdList.length, 0)}/${plantedInteger} | ${getAverageString(({ extraFindingList }) => extraFindingList.length)} | ${runList.filter(({ isClean }) => isClean).length}/${runList.length} | ${(consistencyNumberList.reduce((sumNumber, consistencyNumber) => sumNumber + consistencyNumber, 0) / consistencyNumberList.length).toFixed(2)} | ${getAverageString(({ usage: claudeUsageDict }) => claudeUsageDict.output_tokens)} | ${getAverageString(({ secondNumber }) => secondNumber)} | $${(runList.reduce((sumNumber, { usage: claudeUsageDict }) => sumNumber + claudeUsageDict.cost_microdollar, 0) / runList.length / 1000000).toFixed(4)} | ${runList.filter(({ coverageString }) => coverageString === "gap").length} | ${allRunList.length - runList.length} |`);
  }));
  return `${lineList.join("\n")}\n`;
}
