#!/usr/bin/env node
'use strict';
// SessionStart: end rules whose condition is met, bring back project-wide rules with their
// reason and source, and flag rules the code has moved past.
// Scoped rules are left out here; they show up only where they apply.

const store = require('../lib/store');
const { projectFiles, staleReason } = require('../lib/conditions');
const { redact } = require('../lib/secrets');
const { run, nsitCommand, formatRules } = require('../lib/hookio');

const MAX_STALE = 5;

const unscoped = (e) => !e.scope || (!e.scope.paths.length && !e.scope.tasks.length);

function context(input) {
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const ended = store.prune(dir);
  const entries = store.active(dir);
  const out = [];

  const lines = formatRules(entries.filter(unscoped));
  if (lines.length) out.push('Project memory (never-say-it-twice): rules agreed earlier in this project. Follow them.', ...lines);

  if (ended.length) {
    out.push('These rules have ended and no longer apply:',
      ...ended.slice(0, MAX_STALE).map(({ entry, reason }) => redact(`- ${entry.rule} (${reason}) [${entry.id}]`)));
  }

  const files = entries.some((e) => (e.scope && e.scope.paths.length) || /\//.test(e.rule)) ? projectFiles(dir) : [];
  const stale = entries.map((e) => [e, staleReason(e, dir, files)]).filter(([, why]) => why).slice(0, MAX_STALE);
  if (stale.length) {
    out.push('These rules may be out of date (the code has moved on). Check with the user, then update or end them:',
      ...stale.map(([e, why]) => redact(`- ${e.rule}: ${why} [${e.id}]`)),
      `  To end one: ${nsitCommand()} expire <id> --why "..."`);
  }

  if (!out.length) return '';
  out.push(`To save a new decision: ${nsitCommand()} add --rule "..." --why "..." --who user --quote "..."`);
  return out.join('\n');
}

if (require.main === module) run('SessionStart', context);

module.exports = { context };
