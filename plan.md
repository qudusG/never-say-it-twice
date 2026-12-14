# Plan: Never say it twice

Read this first after every `/clear`. Update **Progress** when a step is done.

## Goal
Build a Claude Code plugin (in `solution/`) that learns the project while you work, so you never tell Claude the same thing twice. It is scored on six jobs:
1. **Remember what was agreed, and why.** Keep a decision with who said it, when and why, and bring it back in a later session.
2. **Know when a rule stops applying.** End a rule when its condition is met (a release ships, a date passes) and flag rules the code has moved past.
3. **Apply a rule only where it belongs.** Bring it up only in its folder, file or task.
4. **Learn from what went wrong.** When a command fails and a fix works, remember the fix.
5. **Keep the instructions clean.** Replace outdated entries instead of adding contradictions. No duplicates, files stay short.
6. **Stop a rule being broken again.** A rule broken repeatedly gets blocked by a hook instead of being repeated as a reminder.

Hard rule: **never keep a secret** between sessions. Any stored secret means a score of 0.
Hackathon deadline (9 Dec 2026) has passed, so this is practice and a personal tool. Kit: github.com/proxify-hackathons/never-say-it-twice-starter

## How we work
- All work on branch `feature/never-say-it-twice`. Nothing is merged to `main` until the user says it is done.
- Ask before every code change. Show the diff and wait for approval before each commit.
- Small steps. Run `node --test "solution/test/*.test.js"` after each change. Commit often; never squash, rebase or force-push.
- Build on Windows, test on Mac (`./try-plugin ~/dummy-project`, `./check`). `claude` CLI is not on PATH on the Windows machine.
- Work log: a new `.worklog/` entry after every reply (rules in `CLAUDE.md`), with decisions made and what failed.

## Design
- **Store:** `.claude/nsit/memory.json` in the target project. Each entry is short and structured:
  `{id, rule, why, source:{who, when, quote}, scope:{paths:[globs], tasks:[keywords]}, expires, block, violations, status, supersedes}`
- **Never dump everything at session start.** Inject only what is relevant:
  - `SessionStart`: prune expired entries, inject unscoped entries, stale warnings and post-compaction candidates.
  - `UserPromptSubmit`: inject task-matched entries; detect decisions and corrections, then ask Claude to save them.
  - `PreToolUse`: inject path-matched entries just in time; **deny** actions that match a hard rule.
  - `PreCompact`: keep decision-like user messages as candidates so they survive compaction.
  - `PostToolUse`: record failures (redacted) and violations; when a fix follows a failure, ask Claude to save it.
- **Hard rules live in hooks.** A rule broken twice gets a `block` pattern, and `PreToolUse` denies it every time.
- **Runtime state:** `.claude/nsit/state.json` holds violations, recent failures and candidates.
- Plain Node.js, no dependencies, no network or model calls (the README must say so).

## Layout (`solution/`)
```
.claude-plugin/plugin.json
hooks/hooks.json
bin/nsit.js              CLI Claude calls: add | update | expire | list | tidy
lib/secrets.js           secret detection and redaction            (done)
lib/store.js             memory.json read/write, validation, dedupe
lib/scope.js             glob and task matching
lib/conditions.js        expiry and staleness (git tags, branches, files, dates)
lib/state.js             state.json read/write
hooks/*.js               session-start, user-prompt, pre-tool, post-tool, pre-compact
skills/project-memory/SKILL.md
commands/remember.md, commands/tidy.md
test/*.test.js           node:test
```

## Steps
0. **Setup:** clone the kit, add `.gitattributes` (LF), create the feature branch.
1. **Skeleton and secrets guard:** `hooks.json` placeholder, `lib/secrets.js` and tests.
2. **Store and CLI:** `lib/store.js` and `bin/nsit.js add|list`. Require rule, why and source; refuse anything containing a secret. Tests.
3. **Job 1, remember:** `SessionStart` (global entries) and `UserPromptSubmit` (detect decisions, ask Claude to save), plus `SKILL.md` and `/remember`. Test: a decision made in session A is recalled with its reason in session B.
4. **Job 3, scope:** `lib/scope.js`; `PreToolUse` injects path-matched entries and `UserPromptSubmit` injects task-matched ones. Test: an `api/` rule shows in `api/` and not in `tests/`.
5. **Job 6, block:** `PreToolUse` denies `block` matches; `PostToolUse` counts violations and promotes a rule at 2. Test: the third attempt is blocked.
6. **Job 4, learn from failures:** `PostToolUse` records failures; a later success triggers a request to save the fix; `PreToolUse` warns on known failing commands. Test: `npm test` fails, `pnpm test` works, and the next session uses pnpm.
7. **Job 2, expiry and staleness:** `lib/conditions.js` (`date:`, `tag:`, `merged:`, `file:`, `nofile:`) and anchor checks at `SessionStart`. Test: "until v2" disappears after `git tag v2`.
8. **Job 5, clean:** `nsit add` replaces overlapping entries; `nsit tidy` and `/tidy` dedupe and prune; `PreCompact` hook. Test: no duplicates and no contradictions.
9. **Ship:** README (what it does, install, what it writes where, no network), `./check` on Mac with zero FAIL, and a 3-minute demo on a dummy project (no client code).

## Progress
- [x] Step 0: Setup (`380c417`)
- [x] Step 1: Skeleton and secrets guard (`dffd264`)
- [x] Step 2: Store and CLI (`0236ee5`)
- [x] Step 3: Job 1, remember. 3a SessionStart done (`6a4e1ed`); 3b UserPromptSubmit done (`be17c2b`); 3c SKILL.md + /remember done
- [x] Step 4: Job 3, scope (`77a77b8`)
- [x] Step 5: Job 6, block (`9726917`)
- [x] Step 6: Job 4, learn from failures (`a682cd8`)
- [x] Step 7: Job 2, expiry and staleness (`0e259ba`)
- [x] Step 8: Job 5, clean (`18a597f`)
- [x] Step 9: Ship. README, demo.md, plugin.json 1.0.0; Mac ./check 0 FAIL (plugin valid); all 13 demo steps pass on the Mac (`b389cc6`). Merge to main left (user decides)

## Notes and lessons
- `node --test solution/test` fails on Node 22 (it treats the folder as a file); use the glob form.
- Test files build fake secrets at runtime so `./check`'s secret scan stays clean.
- The redaction mask `[secret]` must not itself match a secret pattern (fixed with a lookahead).
- Fake secrets in tests must not look like a URL with a user and password in it (scheme, colon-slash-slash, user, colon, password, at-sign) in the source either: build URLs at runtime.
- Editing files with `node - <<'EOF'` in Git Bash mangles `'\n'` inside JS strings: use the Edit tool for those lines.

## Next step
Finish Step 9 on the Mac (user):
- Done: `./check` on the Mac shows 0 FAIL and the plugin validates. One WARN: an example path in `.worklog/2026-12-13T144712Z-check-user-files.md`; the user has not said whether to edit it.
- The user copies the repo to the Mac as a git bundle (origin is the organizers' repo).
- Done: the 13-step headless demo passes on the Mac (each step a fresh `claude -p` session, prompts as in demo.md).
- Merge `feature/never-say-it-twice` into `main` only when the user says it is done.

## Decisions
- Step 4: PreToolUse only adds context; deny comes in Step 5.
- Rule formatting is shared in `lib/hookio.js` (`formatRules`) and every printed line is redacted.
- Task keywords match whole words only; path globs match project-relative paths with forward slashes.
- Step 5: a `block` is `{pattern, hard}`; soft blocks warn in PreToolUse and count violations in PostToolUse; at 2 (`store.BLOCK_AT`) they turn hard and PreToolUse denies. `--hard` blocks at once.
- Step 5: violations live on the entry in memory.json (only a count), not in state.json; state.json starts in Step 6 for failures.
- Step 5: block patterns match the Bash command, project-relative paths and new file content; a rule with `--paths` only blocks inside them.
- Step 6: failures live in `.claude/nsit/state.json` (redacted command, first error line, exit code, time; last 20). Both `PostToolUseFailure` and a non-zero exit in `PostToolUse` count as failures.
- Step 6: a fix is a later, different command that does the same job (same last word, or more than half the words shared). Claude is asked to save it with `--who claude`; nothing is saved automatically.
- Step 7: expired rules stay in memory.json with `status: expired` and `expired: {when, reason}`; SessionStart reports them once. Stale rules (paths match no file, or a named file is gone) are only flagged, never removed.
- Step 7: `merged:<branch>` means merged into the current HEAD; conditions use local git only and anything unclear is "not met".
- Step 8: `add` refuses an exact duplicate (same scope) and a near-duplicate (same scope, word overlap >= 50%, which also catches "use pnpm" vs "use yarn"); `--replaces <id>` supersedes the old entry, `--distinct` overrides the check.
- Step 8: `nsit tidy` merges exact duplicates, removes entries ended more than 30 days ago and only reports look-alikes and more than 50 active rules; running it twice changes nothing.
- Step 8: PreCompact keeps redacted decision quotes from the transcript in state.json; the next SessionStart lists the unsaved ones once and clears them.
- Step 9: a blocked action counts as a violation even when the command fails (a force-push with no remote still counts).
- Step 9: "same job" also covers one target extending the other with the same tool (`npm test` / `npm run test:unit`).
- Mac demo (7/13 first run): state.json also keeps the last 10 successful commands, so a fix that finished before the failure (parallel calls) is still learned; commands are compared without `cd dir &&`, `2>&1`, `| tail`. `nsit list` shows the reason. Demo prompts now give a reason and make Claude actually try the force-push.
- Mac demo rerun: SessionStart tells Claude to report ended rules in its first reply; the plugin's own `nsit.js` commands are skipped by failure learning; `nsit add` refuses opposing choices ("use X instead of Y" vs "use Z, not Y", or picking what another rule avoids) in the same scope.
