---
description: Save a project rule or decision so it is never said twice
argument-hint: <the rule, and why>
---

Save this as a project rule using the project-memory skill: $ARGUMENTS

1. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" list` and check it isn't already saved.
2. Turn it into one short `--rule` and a `--why`. If no reason is given, ask for one first; don't invent it.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" add --rule "..." --why "..." --who user --quote "..."`, adding `--paths`, `--tasks` or `--expires` if they apply.
4. Never include a secret. Reply in one line with what was saved.
