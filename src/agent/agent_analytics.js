// Counts interactions with our agent and its tools in Workers Analytics Engine: one data point each, no personal data, no content.
// Columns: index1 = caller; blob1 = surface (mcp, review, chat), blob2 = tool, blob3 = caller (anonymous, trial, own_key, no_key),
// blob4 = outcome (tool, agent, fallback_rate_limited, fallback_no_key, fallback_error), blob5 = notrack for our own calls (else tracked), blob6 = decision graph coverage (covered, gap,
// rules when only the deterministic review decided, no_decision when nothing was decided; empty while GRAPH_WALK is off), blob7 = the model that answered (empty without one); double1-4 = input, output, cache-read and
// cache-write tokens, double5 = milliseconds, double6 = cost in microdollars. Count with SUM(_sample_interval).

/**
 * Adds one interaction to the AGENT_ANALYTICS dataset (nothing where the binding is absent, e.g. local tests), and its caller, outcome and usage to the session's log.
 *
 * @param {object} workerEnvironment Worker env with the AGENT_ANALYTICS binding
 * @param {{surfaceString: string, toolString: string, callerString: string, outcomeString: string, usage?: object, coverageString?: string, startMillisecondInteger: number, sessionDict?: object}} interactionDict what happened,
 *   the Anthropic usage if the agent answered, when it started, and the session's log entry to fill in (its isNotrack marks our own calls)
 */
export function addInteractionDataPoint(workerEnvironment, { surfaceString, toolString, callerString, outcomeString, usage: claudeUsageDict = {}, coverageString = "", startMillisecondInteger, sessionDict = {} }) {
  Object.assign(sessionDict, { callerString, outcomeString, usage: claudeUsageDict, coverageString });
  workerEnvironment.AGENT_ANALYTICS?.writeDataPoint({
    indexes: [callerString],
    blobs: [surfaceString, toolString, callerString, outcomeString, sessionDict.isNotrack ? "notrack" : "tracked", coverageString, claudeUsageDict.model || ""],
    doubles: [claudeUsageDict.input_tokens || 0, claudeUsageDict.output_tokens || 0, claudeUsageDict.cache_read_input_tokens || 0, claudeUsageDict.cache_creation_input_tokens || 0, Date.now() - startMillisecondInteger, claudeUsageDict.cost_microdollar || 0],
  });
}
