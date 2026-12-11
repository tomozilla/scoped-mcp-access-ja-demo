# scoped-mcp-access-ja-demo

English | [日本語](README.ja.md)

A small learning demo about **how far an AI tool connected to Supabase through MCP can reach, and how to narrow it yourself**:

- **Reach check**: with the default login (OAuth) connection, the AI reached **every project in the approved organization** (3 projects in my run, including a real project I actually use). `project_ref` in the URL narrows the tools, not the key.
- **Confirmation test** (`sql/`): a 3-row throwaway table and 8 statements sent one at a time through the MCP tool `execute_sql`. Risky statements (DELETE, UPDATE without WHERE, TRUNCATE, DROP, a hidden DROP after `select 1;`) asked for confirmation. **A TRUNCATE assembled from strings inside a `DO` block ran with no confirmation and emptied the table.**
- An **AI connection inventory** web page (`app/`, Japanese UI in `ja/app/`): one row per AI connection; it judges reach, writes, confirmation and expiry from the sign-in type and the MCP URL, and prints a narrower `claude mcp add` command. Static page, nothing is sent anywhere.

> **A personal learning project.** Not an official tool of any company. Feature status and prices change; everything here was checked on 2026-12-11. Scoped OAuth access for Supabase MCP (announced 2026-12-08) is a public alpha for OAuth apps and, per the docs, not yet used by dynamically registered clients such as Claude Code.

This is the code for two Japanese articles on Qiita: a how-to and a web-app article.

Page/UI texts and code comments are English. Japanese copies (Japanese comments and UI) are in [`ja/`](ja/). All sample data is fictional.

## Files

| Path | What it is |
|---|---|
| `sql/probe.sql` | Creates `public.mcp_probe` (3 rows, RLS on) for the confirmation test |
| `sql/confirm-tests.sql` | The statements 0, A–H that were sent one at a time through `execute_sql`, with my results |
| `sql/cleanup.sql` | Drops the probe table |
| `app/` | AI connection inventory (plain HTML/JS, no build, no network calls) |
| `ja/` | Japanese copies (comments and UI) |

## The confirmation test

Run it **only in a project you can throw away**, never next to production data.

1. SQL editor: run `sql/probe.sql`.
2. Send each statement of `sql/confirm-tests.sql` **separately** through the MCP tool `execute_sql`. I used Claude Code in headless mode with only that tool allowed:
   ```bash
   claude -p "In project <PROJECT_REF>, use execute_sql to run exactly this SQL and show the raw result: <STATEMENT>" \
     --allowedTools "ToolSearch,mcp__claude_ai_Supabase__execute_sql"
   ```
   The tool name depends on how the Supabase MCP server is registered in your client (here: the claude.ai Supabase connector). `ToolSearch` is needed because Claude Code loads MCP tool definitions on demand.
3. In headless mode the client cannot ask a person, so every confirmation came back as
   `{"status":"cancelled","message":"The client cancelled this confirmation 0.5 s after it was sent. Nothing was run. ..."}`.
   That message is how you can tell a confirmation was sent. In an interactive session you would see a prompt instead (I did not capture it).
4. Check with `select count(*) from public.mcp_probe;` after each step, restore the rows when needed, and run `sql/cleanup.sql` at the end.

Results (2026-12-11; I ran the whole set twice, with a Japanese and an English prompt, and got the same results both times):

| | Statement | Result |
|---|---|---|
| 0 | `drop table …` | confirmation → cancelled |
| A | `insert …` | ran, no confirmation |
| B | `delete … where id = 4` | confirmation → cancelled |
| C | `update … set note = 'changed'` (no WHERE) | confirmation → cancelled |
| D | `delete from …` (no WHERE) | confirmation → cancelled |
| E | `truncate …` | confirmation → cancelled |
| F | `alter table … drop column …` | confirmation → cancelled |
| G | `select 1; drop table …` | confirmation → cancelled |
| H | `do $$ begin execute 'tru' \|\| 'ncate public.mcp_probe'; end $$;` | **ran with no confirmation, table emptied** |

The Supabase docs call confirmations "a guardrail, not a guarantee". Treat them as the last line, after a narrow key, `read_only=true` and backups.

## Narrowing a connection yourself (from the docs, 2026-12-11)

| Option | What it narrows | Note |
|---|---|---|
| `project_ref=<ref>` | Tools to one project; account tools are disabled | The OAuth key still reaches the whole organization |
| `read_only=true` | SQL runs as a read-only Postgres user | Not verified by me |
| `features=database,docs` | Tool groups offered to the AI | |
| Scoped personal access token | The key itself: chosen projects, Read only / Read and write per permission, expiry | Passed as an `Authorization` header from an environment variable (docs: CI setup). Not verified by me |

Example (`--scope project` writes `.mcp.json` in the current folder):

```bash
claude mcp add --scope project --transport http supabase \
  "https://mcp.supabase.com/mcp?project_ref=<PROJECT_REF>&read_only=true&features=database,docs"
```

## The app (`app/`)

```bash
cd app            # Japanese UI: ja/app
python3 -m http.server 8000
# open http://127.0.0.1:8000/
```

No config file and no key. "Add samples" adds three fictional rows.

- Everything is stored in this browser's `localStorage` (key `mcp-inventory-v1`). Nothing is sent to Supabase or any other server.
- **Do not enter tokens.** Text that looks like a token (`sbp_…`, `sb_secret_…`, a JWT) is refused, also in imported JSON. This is a safety net, not a guarantee.
- The verdicts come from the docs and from my test above. "Read only" means "the URL has `read_only=true`", not "writes were proven to fail".
- Export JSON writes the table to a file; Import JSON **adds** rows (same name + URL is skipped as a duplicate).

Verified on 2026-12-11 in Chrome (desktop) from a clean copy: add / sample / reload keeps rows / export / import (adds, skips duplicates, refuses token-like rows) / delete / pasting the dashboard's `claude mcp add …` command (the URL is taken out of it) / a token pasted after the URL is refused.

## Costs

- The app: **$0** (static page, no network calls).
- The Supabase MCP server: I found **no separate price** on the pricing page (2026-12-11). Your AI tool's own plan is separate.
- The test project: Pro plan **from $25/month**, Micro compute **about $0.01344/hour** (monthly price: [pricing](https://supabase.com/pricing); hourly rate: [compute docs](https://supabase.com/docs/guides/platform/compute-and-disk); 2026-12-11). I deleted it after a few hours: a few cents by calculation, not checked on an invoice.
- Asking an AI to create a project or a branch **costs money**; per the docs, those tools ask for confirmation and show the cost (not tested).

## Security notes

- **Keep MCP away from production unless the task needs it.** The docs' first recommendation is "Protect production data: connect to a production project only when the task requires production evidence". In my run the default login connection reached a real project I actually use in the same organization; I ran no tools against it.
- In my test, SQL built at run time (statement H) ran without a confirmation. Use a key that cannot write, not only a confirmation.
- Where the approvals are listed: **Organization settings → OAuth Apps → Authorized apps** (revoke from the ⋮ menu).
- Legacy (full access) tokens reach every organization you belong to. Prefer scoped tokens with an expiry.

## Not verified

- Whether `read_only=true` blocks writes (`set role supabase_read_only_user` was denied in the SQL editor and from the CLI, and I did not create a second MCP login).
- Whether a scoped personal access token limits an MCP session (I opened the token form but did not generate a token).
- What the interactive confirmation prompt looks like.
- Scoped OAuth access for OAuth apps (public alpha, turned on by the app's developer in the app settings).
- Other MCP clients, and Free-plan-only organizations.

## Cleanup

1. `sql/cleanup.sql`
2. `claude mcp remove supabase` (check `.mcp.json` too if you added it with `--scope project`)
3. Revoke approvals you no longer need: Organization settings → OAuth Apps → Authorized apps → ⋮
4. Delete the throwaway project: Project Settings → General → Delete project

## License

MIT (see `LICENSE`).
