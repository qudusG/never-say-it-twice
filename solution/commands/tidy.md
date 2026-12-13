---
description: Clean up project memory (duplicates, contradictions, ended rules)
---

Tidy the project memory with the project-memory skill.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" tidy` and `node "${CLAUDE_PLUGIN_ROOT}/bin/nsit.js" list`.
2. For each "check mX and mY" line, decide with the user which rule holds. Keep one: `add --replaces <old id>` with the merged wording, or `expire <id> --why "..."`.
3. If there are more active rules than the limit, suggest which ones to expire and ask before expiring.
4. Never put a secret in any field. Reply in a few lines with what changed.
