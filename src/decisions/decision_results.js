// What the decision graph decided, for the /decisions dashboard: the calls with their paths, the missing topics, and the graph itself. No messages, code or answers.
import { getSchemaReadyPromise } from "../session_log/session_log.js";
import { getTorahStore } from "../sparql/sparql_endpoint.js";
import { getDecisionGapRowList } from "./decision_gap.js";
import { getDecisionTreeList, getReachableNodeDict } from "./decision_walker.js";

const MAX_CALL_INTEGER = 500;

/**
 * Gets the calls the graph took part in, the topics it was missing, and the graph they ran on.
 *
 * @param {object} env Worker env with DB and ASSETS
 * @param {{userIdInteger: number|null, startString: string, isNotrackIncluded: boolean}} filterDict whose calls (null for everyone's), since when (ISO time), and whether our own test calls count
 * @returns {Promise<{callRowList: object[], maxCallInteger: number, gapRowList: object[], treeDictList: object[], nodeDictList: object[]}>} the newest calls first, at most maxCallInteger
 */
export async function getDecisionResultDict(env, filterDict) {
  await getSchemaReadyPromise(env);
  const { userIdInteger, startString, isNotrackIncluded } = filterDict;
  const { results: callRowList } = await env.DB.prepare("SELECT id AS idInteger, created_at AS createdAtString, COALESCE(mcp_tool, 'chat') AS toolString, duration_ms AS durationMillisecondInteger, "
    + "review_finding_count AS findingCountInteger, is_clean_review AS isCleanInteger, graph_coverage AS coverageString, COALESCE(decision_path, '') AS decisionPathString FROM session_log "
    + "WHERE graph_coverage IN ('covered', 'gap') AND created_at >= ? AND (? IS NULL OR user_id = ?) AND (? = 1 OR is_notrack IS NOT 1) ORDER BY id DESC LIMIT ?")
    .bind(startString, userIdInteger, userIdInteger, isNotrackIncluded ? 1 : 0, MAX_CALL_INTEGER).all();
  const torahStore = await getTorahStore(env);
  const treeDictList = getDecisionTreeList(torahStore);
  const { decisionDictList, leafDictList } = getReachableNodeDict(torahStore, treeDictList);
  return { callRowList, maxCallInteger: MAX_CALL_INTEGER, gapRowList: await getDecisionGapRowList(env, filterDict), treeDictList, nodeDictList: [...decisionDictList, ...leafDictList] };
}
