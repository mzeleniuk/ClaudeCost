---
name: claude-cost
description: Report how much the user has spent on Claude Code, using the local claude-cost CLI that estimates spend from session transcripts. Use when the user asks about their Claude spending, cost, bill, budget, or token usage, for example "how much have I spent this month?", "what did Claude cost me this week?", or "which model costs me the most?".
allowed-tools: Bash(node *claude-cost.ts*)
---

# Claude Code spending

`claude-cost.ts` in this folder starts the CLI. Run it with node from any directory. It requires Node.js 24.15 or newer and makes no network calls. Table reports run directly from the source without an installation or build step. `--dashboard` builds its page with Vite, so it needs `npm ci` once in the clone first. Use the path exactly as below. Don't add `..` to it, because this folder is usually a symlink and the CLI won't be where `..` points.

```bash
node "${CLAUDE_SKILL_DIR}/claude-cost.ts" --monthly --by-model
```

Pick flags from the question:

| Question                      | Flags                           |
| ----------------------------- | ------------------------------- |
| This month (the default)      | `--monthly --by-model`          |
| Today                         | `--since today --by-model`      |
| Last week, last 30 days       | `--since 7d`, `--since 30d`     |
| Since a date                  | `--since 2026-10-15`            |
| Last month, or month by month | `--by-month`                    |
| Which project costs the most  | `--by-project`                  |
| Day by day                    | `--by-day`                      |
| All time                      | no flags                        |
| A chart, a visual overview    | `--dashboard`                   |
| Projected total for the month | `--forecast`                    |
| Is this month over $200?      | `--budget 200`                  |
| This week against last week   | `--since 7d --compare previous` |
| This month against last month | `--monthly --compare previous`  |

There is no end-date flag. For "last month", run `--by-month` and read that month's rows. `--by-month` already splits each month by model, and the CLI rejects it combined with `--by-model`.

`--dashboard` writes an HTML page with charts instead of printing a table, and prints a `file://` link to it. It does not open a browser, so give the user that link to open. Use it only when the user wants to see a chart. It cannot be combined with the other report flags, and its numbers are not readable as text, so answer questions from the table or `--json`. The page lists project names and what each cost, so do not paste its contents anywhere.

`--budget` and `--forecast` add a block for the current month under the table, or a `budget` key in `--json`, whatever `--since` says. A budget the month has passed also prints a warning on stderr. Give the spent and projected amounts and say whether the budget is passed. The forecast is not available during the first day of the month.

`--compare previous` adds a block under the table that sets the period against the one before it, or a `compare` key in `--json`. It needs `--since` or `--monthly`. For `--monthly` the previous period is the same stretch of the last month, up to the same day and time, so say "so far this month" and not "last month's total". Add `--by-model` to see which model drove the change. It cannot be combined with `--by-month` or `--dashboard`.

Add `--json` when you need to compare or add up numbers yourself. Otherwise the table is short enough to show as is.

`--by-project` and `--by-day` break the totals down by project or by local day. Use one of `--by-model`, `--by-project`, `--by-day` and `--by-month` at a time, and none of them with `--compare` or `--dashboard`. With `--by-day`, messages without a timestamp are left out of every day, so the days may add up to less than the total without a grouping. The output says how many.

`--csv` prints CSV for a spreadsheet. Offer it when the user wants to open the numbers in one. It has no total row, and its warnings go to stderr. Do not use it to answer a question yourself, because `--json` carries more.

## Reading the output

The user may run more than one Claude config directory. Each one shows up as a profile with its own table, followed by an "All profiles" total. Lead with the overall total, then the split by profile or model if it helps answer the question.

The figures are estimates priced from `pricing.config.json`. Say so once, briefly. The report ends with the bill to check: the GCP Billing export for Vertex AI, AWS Cost Explorer for Amazon Bedrock, or the Claude Console usage page for the Claude API. Repeat that name.

If a table has lines such as "Fast mode added $48.00 over 2 messages", those are Claude API charges that are already in the total. Give the amount, since it is the cost of fast mode, US-only inference or web search that the user chose. A line that says a model was marked fast but has no fast mode is a note, not an error.

If the output lists unknown models or models "Not offered at the ... endpoint", mention it. Unknown models cost $0 in the report, so the total is too low. The endpoint warning usually means the region setting is wrong. Only Vertex AI prints that warning. Amazon Bedrock and the Claude API have no list of models per endpoint to check.
