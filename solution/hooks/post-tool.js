#!/usr/bin/env node
'use strict';
// PostToolUse: a call went through that breaks a soft rule. Count the violation on the entry;
// at BLOCK_AT violations the rule turns hard and PreToolUse denies it from then on.
// Stores only the count and the hard flag, never the command or file content.

const store = require('../lib/store');
const { toolTargets, matchBlock } = require('../lib/scope');
const { redact } = require('../lib/secrets');
const { run } = require('../lib/hookio');

function context(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return '';
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const t = toolTargets(input, dir);
  if (!t.paths.length && !t.texts.length) return '';
  const broken = store.active(dir).filter((e) => e.block && !e.block.hard && matchBlock(e, t));
  if (!broken.length) return '';

  const lines = broken.map((e) => {
    const after = store.update(dir, e.id, (x) => {
      x.violations = (Number(x.violations) || 0) + 1;
      if (x.violations >= store.BLOCK_AT) x.block.hard = true;
    });
    return after.block.hard
      ? `- Rule ${e.id} "${e.rule}" was broken ${after.violations} times; a hook now blocks it.`
      : `- Rule ${e.id} "${e.rule}" was just broken (${after.violations} of ${store.BLOCK_AT}); undo it if you can.`;
  });
  return redact(['Project memory (never-say-it-twice): that action broke a project rule.', ...lines].join('\n'));
}

if (require.main === module) run('PostToolUse', context);

module.exports = { context };
