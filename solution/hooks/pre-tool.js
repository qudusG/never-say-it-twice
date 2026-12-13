#!/usr/bin/env node
'use strict';
// PreToolUse: deny a call that breaks a hard rule; otherwise show the rules for the files it
// touches, and warn when it would break a soft rule. Writes nothing to disk.

const store = require('../lib/store');
const { toolTargets, matchPaths, matchBlock } = require('../lib/scope');
const { redact } = require('../lib/secrets');
const { run, formatRules } = require('../lib/hookio');

function context(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return '';
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const t = toolTargets(input, dir);
  if (!t.paths.length && !t.texts.length) return '';
  const entries = store.active(dir);

  const hard = entries.find((e) => e.block && e.block.hard && matchBlock(e, t));
  if (hard) {
    return {
      deny: `Blocked by project rule ${hard.id}: ${hard.rule} — why: ${hard.why}. ` +
        'Do it another way that follows the rule, or ask the user whether the rule should change.',
    };
  }

  const out = [];
  const soft = entries.filter((e) => e.block && !e.block.hard && matchBlock(e, t));
  if (soft.length) {
    out.push('Project memory (never-say-it-twice): this action breaks a project rule. Do not do it; follow the rule instead.',
      ...formatRules(soft).map((l, i) => `${l} (broken ${soft[i].violations || 0}x; blocked by a hook at ${store.BLOCK_AT})`));
  }
  const scoped = entries.filter((e) => !soft.includes(e) && t.paths.some((p) => matchPaths(e, p)));
  const lines = formatRules(scoped);
  if (lines.length) {
    const where = redact(t.paths.slice(0, 3).join(', '));
    out.push(`Project memory (never-say-it-twice): rules for ${where}. Follow them.`, ...lines);
  }
  return out.join('\n');
}

if (require.main === module) run('PreToolUse', context);

module.exports = { context };
