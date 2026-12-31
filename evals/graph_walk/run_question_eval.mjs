// Compares answers to questions from the decision graph with today's answers (the whole Torah as a prompt): same questions, same model, same effort.
// Usage: npm run build && npm run eval:questions -- [runs per question, default 2]. Uses BEDROCK_API_KEY or ANTHROPIC_API_KEY, else the signed-in Claude Code CLI.
// EVAL_WAYS picks what to compare: today, graph, routed, and the levels of models.json (light, standard, deep), e.g. EVAL_WAYS=light,standard,deep.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import { getValidTorahStore } from "../../scripts/ontology/torah_graph.mjs";
import { getWholeTorahMarkdownString } from "../../src/agent/torah_markdown.js";
import { getLevelDict } from "../../src/agent/model_settings.js";
import { getOurModelDict } from "../../src/agent/our_key.js";
import { getClaudeCliResponse } from "./claude_cli_fetch.mjs";

const EVAL_DIR_STRING = import.meta.dirname;
const PARALLEL_CALL_INTEGER = 8;
const TOOL_STRING = "talk_to_theboringcode";
const torahStore = await getValidTorahStore();
mock.module("../../src/sparql/sparql_endpoint.js", { namedExports: { getTorahStore: async () => torahStore } });
mock.module("../../src/agent/torah_source.js", { namedExports: { getTorahMarkdownString: async () => getWholeTorahMarkdownString(torahStore) } });
const { getAgentReplyDict } = await import("../../src/agent/torah_agent.js");
const { getGraphReplyDict } = await import("../../src/decisions/graph_agent.js");
// Besides the two ways, each level of models.json is one: its model walks the graph, and tries again itself. "routed" is what our key does: the task's level, then the next one up.
const ALL_WAY_DICT = { today: (requestDict) => getAgentReplyDict({}, requestDict), graph: (requestDict) => getGraphReplyDict({}, TOOL_STRING, requestDict),
  routed: async (requestDict) => getGraphReplyDict({}, TOOL_STRING, { ...requestDict, ...await getOurModelDict(process.env, TOOL_STRING, requestDict.diffString) }),
  ...Object.fromEntries(["light", "standard", "deep"].map((levelString) => [levelString, (requestDict) => getGraphReplyDict({}, TOOL_STRING, { ...requestDict, ...getLevelDict(levelString) })])) };
const WAY_DICT = Object.fromEntries((process.env.EVAL_WAYS ?? "today,graph").split(",").map((wayString) => [wayString, ALL_WAY_DICT[wayString]]));

if (!process.env.ANTHROPIC_API_KEY && !process.env.BEDROCK_API_KEY) globalThis.fetch = getClaudeCliResponse;
await runEval(Number(process.argv[2] ?? 2));

async function runEval(runCountInteger) {
  const caseDictList = JSON.parse(readFileSync(join(EVAL_DIR_STRING, "question_cases.json"), "utf8"));
  const jobDictList = caseDictList.flatMap((caseDict) => Object.keys(WAY_DICT).flatMap((wayString) => Array.from({ length: runCountInteger }, () => ({ caseDict, wayString }))));
  const resultDictList = [];
  const runNextJob = async () => {
    for (let jobDict = jobDictList.shift(); jobDict; jobDict = jobDictList.shift()) resultDictList.push(await getResultDict(jobDict));
  };
  await Promise.all(Array.from({ length: PARALLEL_CALL_INTEGER }, runNextJob));
  const runDirString = join(EVAL_DIR_STRING, "runs", `questions-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  mkdirSync(runDirString, { recursive: true });
  writeFileSync(join(runDirString, "results.json"), JSON.stringify(resultDictList, null, 2));
  console.log(`${getReportString(resultDictList)}\n${runDirString}`);
}

async function getResultDict({ caseDict: { idString, messageString, patternString, leafIdString, isGapExpected }, wayString }) {
  const startMillisecondInteger = Date.now();
  try {
    const { replyString, usage: claudeUsageDict, coverageString, decisionPathString, gapStringList } = await WAY_DICT[wayString]({ messageString, apiKeyString: process.env.ANTHROPIC_API_KEY ?? "claude-cli", bedrockApiKeyString: process.env.BEDROCK_API_KEY, effortString: "medium" });
    return { idString, wayString, isAnswered: new RegExp(patternString, "i").test(replyString.split("Decided on the graph:")[0]), isRightLeaf: decisionPathString?.includes(`> ${leafIdString}`),
      isGapRight: coverageString && (coverageString === "gap") === isGapExpected, gapStringList, decisionPathString, secondNumber: (Date.now() - startMillisecondInteger) / 1000, usage: claudeUsageDict, replyString };
  } catch (answerError) {
    return { idString, wayString, errorString: answerError.message };
  }
}

function getReportString(resultDictList) {
  const lineList = ["| way | answered as expected | right rule reached | gap logged only when expected | seconds | cost | errors |", `|${"---|".repeat(7)}`];
  for (const wayString of Object.keys(WAY_DICT)) {
    const allRunList = resultDictList.filter((resultDict) => resultDict.wayString === wayString);
    const runList = allRunList.filter(({ errorString }) => !errorString);
    const getCountString = (keyString) => (wayString === "today" && keyString !== "isAnswered" ? "-" : `${runList.filter((resultDict) => resultDict[keyString]).length}/${runList.length}`);
    const getAverageNumber = (getNumber) => runList.reduce((sumNumber, resultDict) => sumNumber + getNumber(resultDict), 0) / runList.length;
    lineList.push(`| ${wayString} | ${getCountString("isAnswered")} | ${getCountString("isRightLeaf")} | ${getCountString("isGapRight")} | ${getAverageNumber(({ secondNumber }) => secondNumber).toFixed(1)} | $${getAverageNumber(({ usage: claudeUsageDict }) => claudeUsageDict.cost_microdollar / 1000000).toFixed(4)} | ${allRunList.length - runList.length} |`);
  }
  const missStringList = resultDictList.filter(({ isAnswered, isRightLeaf, isGapRight, wayString }) => !isAnswered || (wayString !== "today" && !(isRightLeaf && isGapRight)))
    .map(({ idString, wayString, errorString, decisionPathString, gapStringList }) => `- ${idString} (${wayString}): ${errorString ?? `${decisionPathString} gaps: ${gapStringList}`}`);
  return [...lineList, "", "Misses:", ...missStringList].join("\n");
}
