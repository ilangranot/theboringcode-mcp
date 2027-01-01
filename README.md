# The Boring Code: MCP server

**TL;DR:** the agent behind [theboringcode.dev](https://theboringcode.dev). It gives your coding agent the Torah, the rules for writing boring code, and reviews every change it makes.

```bash
claude mcp add --transport http theboringcode https://mcp.theboringcode.dev/mcp
```

Signed in, it also remembers your earlier reviews, reads your private pull requests and your Jira stories:

```bash
claude mcp add --transport http theboringcode https://mcp.theboringcode.dev/mcp/account
```

What it can do, the plugin, the hook and the GitHub Action: [theboringcode-dev](https://github.com/ilangranot/theboringcode-dev#readme).

## What is kept

- **Every call:** a log line with the time, IP address, client, tool, outcome and tokens. It has no expiry date.
- **Every review and question:** up to 2,000 characters of the message and 8,000 of the answer, for 30 days. The answer can quote your code. Of a diff sent without signing in, only its size is kept.
- **Signed in (`/mcp` or `/mcp/account`):** also the start of each diff, for 30 days, so the next review remembers the last one. You can delete it at [/account](https://theboringcode.dev/account).
- **Who else gets it:** reviews are written by Claude, so the change goes to Anthropic.

The full policy: [privacy](https://theboringcode.dev/privacy).

## What is where

| Path | What it is |
|---|---|
| `src/agent/` | The MCP tools, `/review`, the agent and its memory |
| `src/sign_in/` | Signing in: people through the website, our own machines through Auth0, the hook and CI with a review token |
| `src/decisions/` | The [decision graph](docs/decision_graph.md) every review and answer walks |
| `src/session_log/` | The log and the 30-day prompts behind [/decisions](https://theboringcode.dev/decisions) |
| `content/ontology/` | The Torah and the decision trees, as a graph. Edit the Torah here; its Markdown is rendered from it on request, never written to a file |
| `evals/graph_walk/` | The graph against the whole Torah, on the same cases |

## How it fits with the website

- **The website keeps accounts, sign-in and every secret.** This Worker has none: it asks the website's `AccountService` over a private Service Binding for what one call needs.
- **They share a database**, so the website can show and delete what is logged here.
- **The website uses this repo as a package**, pinned to a commit, for its chat and its Torah pages. After a change to the Torah, move the pin in its `package.json`.
- **Old addresses keep working:** the website passes `theboringcode.dev/mcp`, `/mcp/account` and `/review` to this Worker.

## Who gets in

- **`/mcp/account`** always needs an account. **`/mcp`** and **`/review`** need one where `SIGN_IN_REQUIRED` is `"on"` in `wrangler.jsonc`: staging now, production later.
- **Agents** sign in with OAuth when they connect. **The hook and the GitHub Action** send a review token from [/account](https://theboringcode.dev/account).
- **Our own machines** send a token from Auth0 (client credentials, audience `<MCP_ORIGIN>/mcp`). This Worker checks it with Auth0's public keys, so it holds no secret.

## Work on it

```bash
npm ci
npm test
npm run eval:graph      # reviews; needs ANTHROPIC_API_KEY or a signed-in Claude Code CLI
npm run eval:questions  # questions
```

Branch from `develop`. After the tests pass, `develop` deploys itself to `mcp-staging.theboringcode.dev` and `main` to `mcp.theboringcode.dev`.

## License

Source available under the [Business Source License 1.1](LICENSE) (`BUSL-1.1`): free for your own internal use under $2M in annual revenue, no competing products, and each version becomes MIT four years after it is published. The [longer summary](https://github.com/ilangranot/theboringcode-dev#license) is in the website's repo; the license is what counts.
