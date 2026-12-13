#!/usr/bin/env node
'use strict';
// SessionStart: bring back project-wide rules with their reason and source.
// Scoped rules are left out here; they show up only where they apply.

const store = require('../lib/store');
const { run, nsitCommand, formatRules } = require('../lib/hookio');

const unscoped = (e) => !e.scope || (!e.scope.paths.length && !e.scope.tasks.length);

function context(input) {
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const lines = formatRules(store.active(dir).filter(unscoped));
  if (!lines.length) return '';
  return [
    'Project memory (never-say-it-twice): rules agreed earlier in this project. Follow them.',
    ...lines,
    `To save a new decision: ${nsitCommand()} add --rule "..." --why "..." --who user --quote "..."`,
  ].join('\n');
}

if (require.main === module) run('SessionStart', context);

module.exports = { context };
