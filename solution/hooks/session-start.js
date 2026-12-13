#!/usr/bin/env node
'use strict';
// SessionStart: bring back project-wide rules with their reason and source.
// Scoped rules are left out here; they show up only where they apply.

const store = require('../lib/store');
const { run, nsitCommand } = require('../lib/hookio');

const MAX_ENTRIES = 15;
const MAX_CHARS = 2000;

const unscoped = (e) => !e.scope || (!e.scope.paths.length && !e.scope.tasks.length);

function line(e) {
  const day = String(e.source.when || '').slice(0, 10);
  return `- ${e.rule} — why: ${e.why} (${e.source.who}${day ? ', ' + day : ''}) [${e.id}]`;
}

function context(input) {
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const entries = store.active(dir).filter(unscoped).slice(-MAX_ENTRIES);
  if (!entries.length) return '';
  const lines = [];
  let size = 0;
  for (const e of entries) {
    const l = line(e);
    if (size + l.length > MAX_CHARS) break;
    lines.push(l);
    size += l.length;
  }
  return [
    'Project memory (never-say-it-twice): rules agreed earlier in this project. Follow them.',
    ...lines,
    `To save a new decision: ${nsitCommand()} add --rule "..." --why "..." --who user --quote "..."`,
  ].join('\n');
}

if (require.main === module) run('SessionStart', context);

module.exports = { context };
