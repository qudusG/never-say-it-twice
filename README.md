# never-say-it-twice

A Claude Code plugin that learns your project while you work, so you never tell Claude the same thing twice.

It keeps short, structured project rules (what was agreed, why, who said it and when) and brings each one back only where it applies. Rules end when their condition is met, failed commands teach it the working fix, and a rule broken twice gets blocked by a hook.

Plain Node.js, no dependencies, **no network and no model calls**. Works the same on macOS, Linux and Windows.

## What it does

| Job | How |
|---|---|
| **1. Remember what was agreed, and why** | When you say "from now on…", "we decided…", "use X instead of Y", Claude is asked to save it with `nsit add`, including your reason and a short quote. Saving needs a reason; Claude asks for one rather than inventing it. Project-wide rules come back at the start of every session with who said them, when and why. |
| **2. Know when a rule stops applying** | `--expires date:2026-12-31`, `tag:v2`, `merged:feature/x`, `file:src/new.js` or `nofile:legacy/old.js`. At session start, rules whose condition is met end automatically and are reported once. Rules the code has moved past (their paths match no file, or a file they name is gone) are flagged for you to confirm. |
| **3. Apply a rule only where it belongs** | `--paths "api/**"` rules show up just before Claude reads or edits a matching file (or runs a command that touches one). `--tasks deploy,release` rules show up only when your prompt mentions that task. Nothing scoped is dumped at session start. |
| **4. Learn from what went wrong** | A failed command is remembered (redacted). When a different command that does the same job then works (`npm test` fails, `pnpm test` works), Claude is asked to save the fix. Running a command that just failed again gets a warning. |
| **5. Keep the instructions clean** | `nsit add` refuses duplicates and look-alikes in the same scope (so "use yarn" can't silently contradict "use pnpm"); `--replaces <id>` ends the old rule instead. `nsit tidy` / `/tidy` merges duplicates and drops long-ended entries. Decisions made just before a context compaction are kept and offered for saving afterwards. |
| **6. Stop a rule being broken again** | A rule can carry a `--block "<regex>"` pattern. Breaking it (even an attempt that fails) gets a warning and is counted; on the second violation it becomes hard and a `PreToolUse` hook **denies** the action from then on (`--hard` blocks at once). |

**Secrets are never kept.** Every rule field is checked before saving and refused if it holds a token, key, password or connection string; failed commands, errors and quotes are redacted before they are written, and anything still secret-looking is dropped.

## Install

Requires Claude Code and Node.js 18+ on your `PATH`.

In Claude Code, in any project:

```
/plugin marketplace add qudusG/never-say-it-twice
/plugin install never-say-it-twice@never-say-it-twice
```

From a checkout of this repo:

```bash
# try it on a project, with only this plugin loaded
./try-plugin ~/some-project

# or load it in any project
claude --plugin-dir /full/path/to/this-repo/solution
```

## Use

Mostly you don't do anything: the hooks notice decisions, failures and broken rules and ask Claude to act. You can also:

- `/remember <rule, and why>`: save a rule now.
- `/tidy`: clean up duplicates, look-alikes and ended rules with you.
- The CLI Claude uses (you can too): `node solution/bin/nsit.js add | list | expire | tidy`. Run it with no arguments for usage.

```bash
nsit add --rule "Use pnpm, not npm" --why "the lockfile is pnpm-lock.yaml" --who user --quote "we use pnpm here"
nsit add --rule "Keep the v1 API stable" --why "clients pin v1" --who user --paths "api/**" --expires tag:v2
nsit add --rule "Never force-push" --why "others build on main" --who user --block "git\s+push\b.*(--force|-f\b)"
nsit expire m3 --why "moved to yarn"
```

## What it writes, and where

Only inside the project you use it in:

| File | What | Keep it? |
|---|---|---|
| `.claude/nsit/memory.json` | The rules: `{id, rule, why, source:{who, when, quote}, scope:{paths, tasks}, expires, block, violations, status, supersedes}`. Ended rules stay for history until `tidy` drops them after 30 days. | Commit it to share rules with your team, or ignore it to keep them personal. |
| `.claude/nsit/state.json` | Runtime state: the last 20 failed commands (redacted) and decision quotes kept across a compaction. | Add to `.gitignore`. |

It reads your files only to match paths, reads the session transcript only at compaction, and runs local `git tag` / `git branch --merged` only for `tag:` and `merged:` conditions. It sends nothing anywhere.

## How it works

| Hook | What it does |
|---|---|
| `SessionStart` | Ends expired rules, shows project-wide rules, flags stale ones, offers decisions kept from before a compaction. |
| `UserPromptSubmit` | Shows rules for the task in your prompt; spots a decision and asks Claude to save it. |
| `PreToolUse` | Denies actions that break a hard rule; shows rules for the files touched; warns before a soft rule is broken or a failed command is repeated. |
| `PostToolUse`, `PostToolUseFailure` | Counts violations and hardens a rule at 2; remembers failures and asks Claude to save a fix that worked. |
| `PreCompact` | Keeps decision-like things you said, so they survive the summary. |

All hook output is short and capped. A hook that hits bad input or a broken file says nothing and never blocks.

Layout: `solution/hooks/` (hook scripts), `solution/lib/` (store, scope, conditions, failures, secrets), `solution/bin/nsit.js` (CLI), `solution/skills/project-memory/` (how Claude saves rules), `solution/commands/` (`/remember`, `/tidy`).

## Tests

```bash
node --test "solution/test/*.test.js"
```

A 3-minute walk-through of all six jobs is in [demo.md](demo.md).
