#!/usr/bin/env node
'use strict';
// PostToolUse / PostToolUseFailure:
// - a call went through that breaks a soft rule: count the violation on the entry; at BLOCK_AT
//   the rule turns hard and PreToolUse denies it from then on (stores only the count);
// - a Bash call failed: remember it (redacted) in state.json;
// - a later, different Bash call that does the same job worked: ask Claude to save the fix.

const store = require('../lib/store');
const state = require('../lib/state');
const { toolTargets, matchBlock } = require('../lib/scope');
const { normCmd, outcome, similar } = require('../lib/failures');
const { redact } = require('../lib/secrets');
const { run, nsitCommand } = require('../lib/hookio');

function violations(input, dir) {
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
  return ['Project memory (never-say-it-twice): that action broke a project rule.', ...lines].join('\n');
}

function failures(input, dir) {
  if (input.tool_name !== 'Bash' || !input.tool_input || typeof input.tool_input !== 'object') return '';
  const cmd = normCmd(input.tool_input.command);
  const result = cmd && outcome(input);
  if (!result) return '';
  const data = state.load(dir);

  if (result.failed) {
    data.failures = data.failures.filter((f) => f.cmd !== cmd);
    data.failures.push({ cmd, error: result.error, code: result.code, when: new Date().toISOString() });
    state.save(dir, data);
    return '';
  }

  const fixed = data.failures.filter((f) => f.cmd === cmd || similar(f.cmd, cmd));
  if (!fixed.length) return '';
  data.failures = data.failures.filter((f) => !fixed.includes(f));
  state.save(dir, data);
  const was = fixed.filter((f) => f.cmd !== cmd).pop();
  if (!was) return ''; // the same command now works: nothing to learn
  const q = (s) => s.replace(/"/g, "'");
  const why = `${q(was.cmd)} fails${was.error ? ': ' + q(was.error) : ''}`;
  return [
    `Project memory (never-say-it-twice): \`${was.cmd}\` failed earlier${was.error ? ` (${was.error})` : ''}, and \`${cmd}\` just worked.`,
    'If that is a lasting fix for this project (not a one-off), save it so it is not repeated:',
    `  ${nsitCommand()} add --rule "Use ${q(cmd)}, not ${q(was.cmd)}" --why "${why}" --who claude`,
    'Reword the rule if needed; add --tasks or --paths if it only applies there. Never put a secret in any field.',
  ].join('\n');
}

function context(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return '';
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  // Trying a forbidden action counts as breaking the rule, even if the command then failed.
  let fromRules = '';
  try { fromRules = violations(input, dir); } catch { fromRules = ''; }
  return redact([fromRules, failures(input, dir)].filter(Boolean).join('\n\n'));
}

if (require.main === module) run('PostToolUse', context);

module.exports = { context };
