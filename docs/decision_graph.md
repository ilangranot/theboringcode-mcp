# Decisions on the graph

**TL;DR:** when TBC reviews a change, every judgment it makes is a step through a decision tree in the Torah graph. You can see which question led to which finding, and what the graph can't decide yet is logged instead of hidden. It's behind the `GRAPH_WALK` switch until the eval says it's at least as good as before.

## How a review works

1. **Coverage first.** Claude gets the trees instead of the whole Torah, and first lists any decision the request needs that no tree has.
2. **Covered:** Claude walks every tree, and a tree once more for each extra problem. It returns all its walks in one structured answer.
3. **The server checks every step** against the graph, then writes the review from the leaves and cites each path. Claude can't cite a rule the path doesn't reach.
4. **Not covered, or a walk that leaves the graph:** the gap is logged, and the caller gets today's answer with a "not covered by the decision graph yet" line.

## The vocabulary

| Term | What it is |
|---|---|
| `t:DecisionTree` | The decisions about one concern of one tool's answer |
| `t:Decision` | A question with a closed list of answers |
| `t:Answer` | A branch: `t:fromDecision`, `t:key`, `t:next` |
| Leaf | A `t:Rule` or `t:Statement` of the Torah, or a `t:Action` |
| `t:outcome` | What a leaf means: `finding`, `step`, `ask`, `note` or `pass` |

The data is in [decisions.ttl](../content/ontology/decisions.ttl). `npm run build` fails if a branch leads nowhere, a decision can't be reached, or there is a cycle.

## Every decision TBC takes today

| Tool | Decision | In the graph |
|---|---|---|
| review_code_changes | Is another file needed? | `context_tree` |
| review_code_changes | Naming, minimal LOC, structure, docs, standards | one tree each |
| review_code_changes | Which acceptance criteria are unmet? | `story_tree` |
| review_code_changes | Which steps are left before Done? | `completion_tree` |
| review_code_changes | Does an earlier decline stand? | Not yet: it is in the prompt |
| talk_to_theboringcode | Which rule answers the question, and how it applies | Not yet: every call is logged as a gap |
| get_the_torah, list_principles, query_the_torah, walk_the_graph | None: they only return data | Not needed |
| /account chat | Same as talk_to_theboringcode | Not yet, and not logged: it isn't an MCP call |

## Choices

- **Several small trees, not one big one.** One path has one end, but a review can have many findings.
- **One answer with all the walks, not one tool call per question.** A call per question would send the whole diff again about 15 times, and Claude Opus 5.5 doesn't accept forced tool calls. The server checks each step either way.
- **Leaves are the Torah's own rules**, so a rule is written once.
- **Cycles and unreachable decisions are SPARQL checks** next to SHACL: SHACL Core can't express them, and our validator has no SHACL-SPARQL.
- **Code owns the graph, the model judges each branch.** [Arbor](https://arxiv.org/abs/2602.14643) and [finite state graph control](https://arxiv.org/abs/2410.18528) split the work the same way.

## From a gap to a new branch

1. Read the gaps. The "Decision graph" row in Grafana shows how often and in which tool; D1 says what kind of decision was missing, in Claude's general words (it is told never to quote the caller; only the length, 200 characters, is enforced):
   `SELECT tool, decision, COUNT(*) FROM decision_gap WHERE is_notrack = 0 GROUP BY 1, 2 ORDER BY 3 DESC`
2. A gap that comes back gets a story: which tree, which question, which answers, which leaves.
3. Add it to `decisions.ttl`, build, and run `npm run eval:graph` before it ships.

## Eval, December 23, 2026

`npm run eval:graph`: 10 small changes (2 of them clean, 3 written after the trees and never used to tune them), 3 runs each, same model and effort.

| | Today's review | Graph walk |
|---|---|---|
| Planted problems found | 63 of 63 | 63 of 63 |
| Other findings per review | 2.0 | 0.2 |
| Clean changes called clean | 2 of 6 | 6 of 6 |
| Same lines reported across runs | 0.71 | 0.96 |
| Cost per review (as the Claude Code CLI reports it) | $0.021 | $0.037 |
| Seconds | 7.7 | 9.9 |

What it doesn't show: we wrote the cases, they are small, and the grading matches text. Some of today's "other findings" are fair points the graph raised less often or not at all: `CODEOWNERS`, Dependabot, element types in type hints, a missing test. The runs went through the Claude Code CLI, not the API.
