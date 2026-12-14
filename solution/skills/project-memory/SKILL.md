---
name: project-memory
description: Save and recall project decisions so the user never has to repeat them. Use when the user states a lasting rule ("from now on", "always", "never", "we decided", "use X instead of Y", "remember that"), corrects you, or a fix works after a failure, or when a never-say-it-twice hook asks you to save something.
---

# Project memory (never-say-it-twice)

Rules live in `.claude/nsit/memory.json` in the project. Use only the CLI to change it:

```
node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" list
node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" add --rule "..." --why "..." --who user --quote "..."
```

## When to save
- The user states a lasting rule or decision for this project.
- The user corrects something you did, and the correction should hold next time.
- A command failed and a different one worked: save the fix.

Don't save one-off requests, questions, or anything only true for this task.

## How to save
1. Run `list` first. If a rule already covers it, don't add a duplicate. If the new decision changes an existing rule, add `--replaces <id>` so the old one ends instead of contradicting it. `add` refuses rules that look like an existing one; follow its hint.
2. `--rule`: one short imperative line ("Use pnpm, not npm").
3. `--why`: the user's reason. If they gave none, ask for one; never invent it.
4. `--who`: `user`, or the name they gave. `--quote`: a few of their own words.
5. Scope it if it applies only to part of the project: `--paths "api/**"` or `--tasks deploy,release`.
6. If it has an end ("until v2 ships", "until Friday"), add `--expires`: `date:2026-12-31`, `tag:v2`, `merged:feature/x`, `file:src/new.js` (ends when it appears) or `nofile:legacy/old.js` (ends when it is gone). The rule then ends by itself.
7. Tell the user in one line what you saved.

## When a rule ends
- The user says a rule no longer applies, or a session-start warning says it is out of date and the user agrees:
  `node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" expire <id> --why "..."`.

## Never
- Never put a secret (token, password, key, connection string) in any field. The CLI refuses it; reword without it.
- Never edit `memory.json` by hand.
