# Decisions on the graph

**TL;DR:** every judgment TBC makes, in a review, an answer or a chat, is a step through a decision tree in the Torah graph. You can see which question led to which finding or answer, and what the graph has no rule for is logged by its topic instead of hidden. The `GRAPH_WALK` switch turns it on. While it is on, nothing is answered from outside the graph.

## How a review works

1. **Coverage first.** Claude gets the trees instead of the whole Torah, and lists any decision the review needs that no tree has.
2. **Covered:** Claude walks every tree, and a tree once more for each extra problem. It returns all its walks in one structured answer.
3. **The server checks every step** against the graph, then writes the review from the leaves and cites each path. Claude can't cite a rule the path doesn't reach.
4. **A decision no tree has** is logged as a gap, and the review says it wasn't judged. The rest of the review keeps its paths.
5. **A walk that leaves the graph** is refused, and Claude gets one more try with the reason. If that fails too, the caller gets the rule checker's review.

## The rule checker

`/review` (the plugin's hook and the GitHub Action), and any review Claude can't answer (rate limit, no key, an error), come from plain rules without AI: [torah_review.js](../src/agent/torah_review.js). Each finding has a fixed path on the graph, and a test walks every one. These reviews are logged as `rules`. A clean one has no path: the rules look only for a few problems, so they can't say a tree was walked to its end.

## How a question or a chat message works

1. Claude walks `question_tree` once per topic, to the rule that answers it, and writes the answer from the leaves it reached, in the same call.
2. The server checks every step and adds the rules and paths below the answer. It can't check that the prose follows the rule.
3. **A topic no rule names** ends at `best_practice`: it is answered from industry practice, says so, and is logged by its topic, e.g. "choosing a database index type".
4. A question that comes with a diff walks the review's trees too.

## The vocabulary

| Term | What it is |
|---|---|
| `t:DecisionTree` | The decisions about one concern of one tool's answer |
| `t:Decision` | A question with a closed list of answers |
| `t:Answer` | A branch: `t:fromDecision`, `t:key`, `t:next` |
| Leaf | A `t:Rule` or `t:Statement` of the Torah, or a `t:Action` |
| `t:outcome` | What a leaf means: `finding`, `step`, `guidance`, `ask`, `note` or `pass` |

The data is in [decisions.ttl](../content/ontology/decisions.ttl). `npm run build` fails if a branch leads nowhere, a decision can't be reached, or there is a cycle.

## Every decision TBC takes today

| Tool | Decision | In the graph |
|---|---|---|
| review_code_changes | Is another file needed? | `context_tree` |
| review_code_changes | Naming, minimal LOC, structure, docs, standards, self-explanatory code | one tree each |
| review_code_changes | Which acceptance criteria are unmet? | `story_tree` |
| review_code_changes | Which steps are left before Done? | `completion_tree` |
| review_code_changes | Does an earlier decline stand? | `decline_tree` |
| talk_to_theboringcode | Which rule answers the question | `question_tree`, and the review's trees when a diff comes with it |
| get_the_torah, list_principles, query_the_torah, walk_the_graph | None: they only return data | Not needed |
| /account chat | Same as talk_to_theboringcode | `question_tree`; its gaps are logged as talk_to_theboringcode |

## Choices

- **Several small trees, not one big one.** One path has one end, but a review can have many findings.
- **One answer with all the walks, not one tool call per question.** A call per question would send the whole diff again about 15 times, and Claude Opus 5.5 and later don't accept forced tool calls. The server checks each step either way.
- **Leaves are the Torah's own rules**, so a rule is written once.
- **No yes/no question in front of a list of problems.** It repeats the list, so a problem added later is ruled out before it is reached. The list starts the tree and ends with "None of these".
- **Cycles and unreachable decisions are SPARQL checks** next to SHACL: SHACL Core can't express them, and our validator has no SHACL-SPARQL.
- **Code owns the graph, the model judges each branch.** [Arbor](https://arxiv.org/abs/2602.14643) and [finite state graph control](https://arxiv.org/abs/2410.18528) split the work the same way.

## See what it decided

[/decisions](https://theboringcode.dev/decisions), signed in, is the dashboard: the prompts TBC got, grouped by visitor and session, each with a pane of details and its path written out, and the graph from [/graph](https://theboringcode.dev/graph) with each line as thick as it was often taken and the picked prompt's path in amber. You see your own prompts; the account in `OWNER_USER_ID` can switch to everyone's. Calls without a path are listed with the reason. Its code is in the [website's repo](https://github.com/ilangranot/theboringcode-dev), `src/decisions/` and `public/`. Prompts and TBC's answers are kept 30 days, without the diff or files; an answer can quote code. A session is one visitor's calls from one client, at most 30 minutes apart. The look is [Tabler](https://github.com/tabler/tabler)'s CSS (MIT), and the graph is [vis-network](https://github.com/visjs/vis-network) (MIT or Apache-2.0), the library behind /graph; the build copies both from npm, and only this page loads them.

## From a gap to a new branch

1. Read the gaps on [/decisions](https://theboringcode.dev/decisions). The "Decision graph" row in Grafana shows how often and in which tool; D1 says what kind of decision was missing, in Claude's general words (it is told never to quote the caller; only the length, 200 characters, is enforced):
   `SELECT tool, decision, COUNT(*) FROM decision_gap WHERE is_notrack = 0 GROUP BY 1, 2 ORDER BY 3 DESC`
2. A gap that comes back gets a story: which tree, which question, which answers, which leaves.
3. Add it to `decisions.ttl`, build, and run `npm run eval:graph` before it ships.

## Eval

### Reviews, December 24, 2026

`npm run eval:graph`: 11 small changes (2 of them clean, 3 written after the trees and never used to tune them, 1 with declined findings), 3 runs each, same model and effort.

| | Whole Torah | Graph walk |
|---|---|---|
| Planted problems found | 66 of 66 | 66 of 66 |
| Other findings per review | 2.3 | 0.3 |
| Clean changes called clean | 1 of 6 | 6 of 6 |
| Same lines reported across runs | 0.69 | 0.95 |
| Cost per review (as the Claude Code CLI reports it) | $0.025 | $0.039 |
| Seconds | 8.6 | 11.3 |

The question about declined findings was reworded after this run, because it rejected a fair decline in 2 of 3 runs. That case was then right in 6 of 6.

What it doesn't show: we wrote the cases, they are small, and the grading matches text. Some of today's "other findings" are fair points the graph raised less often or not at all: `CODEOWNERS`, Dependabot, element types in type hints, a missing test. The runs went through the Claude Code CLI, not the API.

### Questions, December 24, 2026

`npm run eval:questions`: 15 questions (3 on topics the Torah has no rule for), 2 runs each, same model and effort.

| | Whole Torah | Graph |
|---|---|---|
| Answered as expected | 30 of 30 | 30 of 30 |
| Right rule reached | - | 30 of 30 |
| Gap logged only when expected | - | 30 of 30 |
| Cost per answer (as the Claude Code CLI reports it) | $0.025 | $0.027 |
| Seconds | 7.4 | 7.0 |

The same limits apply: we wrote the questions, and "as expected" is a text match on the key point.

### With `self_explanatory_tree`, December 24, 2026

Run again after the tree was added, with one more change and two more questions.

| | Whole Torah | Graph walk |
|---|---|---|
| Planted problems found, 12 changes, 3 runs each | 72 of 72 | 71 of 72 (the miss: a pipeline problem) |
| Other findings per review | 2.6 | 0.5 |
| Clean changes called clean | 0 of 6 | 6 of 6 |
| Seconds per review | 10.1 | 12.2 |
| Questions answered as expected, 17 questions, 2 runs each | 34 of 34 | 34 of 34, all at the right rule |

One answer in `structure_tree` was reworded after this run, so it no longer overlaps the new tree. The three cases it touches were run again: every planted problem was found and the clean change was called clean.

After the whole-Torah fallback was removed, three of the reviews with the most to find (`held_out_pipeline`, `self_explanatory_python`, `structure_and_docs_js`) ran 3 times each: 24 of 24 planted problems found, no failed walks.

### Without the questions in front of the problem lists, January 1, 2027

`structure_tree`, `docs_tree` and `self_explanatory_tree` start at their list of problems. Graph walk only, 14 changes, 2 runs each; the new one plants the three problems whose rules were added last.

| | Graph walk |
|---|---|
| Planted problems found | 56 of 56 |
| Other findings per review | 0.3 |
| Clean changes called clean | 3 of 4, then 6 of 6 when the missed one ran again, as with the old trees |
| Seconds per review | 11.5 |
