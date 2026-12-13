#!/usr/bin/env node
'use strict';
// SessionStart (startup, clear, compact): print plan.md and tell Claude to pick up its "Next step",
// so no hand-written prompt is needed after /clear. Silent if plan.md is missing.

const fs = require('fs');
const path = require('path');

try {
  const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const plan = fs.readFileSync(path.join(dir, 'plan.md'), 'utf8');
  process.stdout.write(
    plan.trimEnd() +
      '\n\n---\nHandoff: this is a fresh context. The work to do is the "Next step" section of plan.md above.\n' +
      'When the user says go, continue or similar, start that step right away: read the files it needs, ' +
      'follow "How we work" in plan.md and CLAUDE.md, and do not ask them to paste a prompt.\n'
  );
} catch {
  // no plan.md: say nothing
}
