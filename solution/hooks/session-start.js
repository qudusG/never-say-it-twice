#!/usr/bin/env node
'use strict';
// SessionStart: end rules whose condition is met, bring back project-wide rules with their
// reason and source, flag rules the code has moved past, and bring back decisions the user
// made before a compaction that were never saved.
// Scoped rules are left out here; they show up only where they apply.

const store = require('../lib/store');
const state = require('../lib/state');
const { projectFiles, staleReason } = require('../lib/conditions');
const { redact } = require('../lib/secrets');
const { run, nsitCommand, formatRules } = require('../lib/hookio');

const MAX_STALE = 5;

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const unscoped =(e) => !e.scope || (!e.scope.paths.length && !e.scope.tasks.length);

// Decision quotes kept by PreCompact that are still not saved; shown once, then cleared.
function candidates(dir, entries) {
  const data = state.load(dir);
  if (!data.candidates.length) return [];
  const saved = new Set(entries.map((e) => norm(e.source && e.source.quote)));
  const left = data.candidates.map((c) => c && c.quote).filter((q) => typeof q === 'string' && q && !saved.has(norm(q)));
  data.candidates = [];
  state.save(dir, data);
  return left.map((q) => redact(q));
}

function context(input) {
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const ended = store.prune(dir);
  const entries = store.active(dir);
  const out = [];

  const lines = formatRules(entries.filter(unscoped));
  if (lines.length) out.push('Project memory (never-say-it-twice): rules agreed earlier in this project. Follow them.', ...lines);

  if (ended.length) {
    out.push('These rules have ended and no longer apply. In your first reply, tell the user in one line which rules ended and why:',
      ...ended.slice(0, MAX_STALE).map(({ entry, reason }) => redact(`- ${entry.rule} (${reason}) [${entry.id}]`)));
  }

  const files = entries.some((e) => (e.scope && e.scope.paths.length) || /\//.test(e.rule)) ? projectFiles(dir) : [];
  const stale = entries.map((e) => [e, staleReason(e, dir, files)]).filter(([, why]) => why).slice(0, MAX_STALE);
  if (stale.length) {
    out.push('These rules may be out of date (the code has moved on). Check with the user, then update or end them:',
      ...stale.map(([e, why]) => redact(`- ${e.rule}: ${why} [${e.id}]`)),
      `  To end one: ${nsitCommand()} expire <id> --why "..."`);
  }

  const cands = candidates(dir, entries);
  if (cands.length) {
    out.push('Before the conversation was compacted, the user said these, which look like project decisions.',
      'Save the ones that are lasting rules and not stored yet (ask for the reason if it is unclear):',
      ...cands.map((q) => `- "${q}"`));
  }

  if (!out.length) return '';
  out.push(`To save a new decision: ${nsitCommand()} add --rule "..." --why "..." --who user --quote "..."`);
  return out.join('\n');
}

if (require.main === module) run('SessionStart', context);

module.exports = { context };
