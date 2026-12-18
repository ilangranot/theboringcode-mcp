// Counts interactions with our agent and its tools in Workers Analytics Engine: one data point each, no personal data, no content.
// Columns: index1 = caller; blob1 = surface (mcp, review, chat), blob2 = tool, blob3 = caller (anonymous, trial, own_key, no_key),
// blob4 = outcome (tool, agent, fallback_rate_limited, fallback_no_key, fallback_error); double1-4 = input, output, cache-read and
// cache-write tokens, double5 = milliseconds. Count with SUM(_sample_interval).

/**
 * Adds one interaction to the AGENT_ANALYTICS dataset; does nothing where the binding is absent (local tests).
 *
 * @param {object} env Worker env with the AGENT_ANALYTICS binding
 * @param {{surfaceString: string, toolString: string, callerString: string, outcomeString: string, usage?: object, startMillisecondInteger: number}} interactionDict what happened, the Anthropic usage if the agent answered, and when it started
 */
export function addInteractionDataPoint(env, { surfaceString, toolString, callerString, outcomeString, usage = {}, startMillisecondInteger }) {
  env.AGENT_ANALYTICS?.writeDataPoint({
    indexes: [callerString],
    blobs: [surfaceString, toolString, callerString, outcomeString],
    doubles: [usage.input_tokens || 0, usage.output_tokens || 0, usage.cache_read_input_tokens || 0, usage.cache_creation_input_tokens || 0, Date.now() - startMillisecondInteger],
  });
}
