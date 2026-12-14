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
const { normCmd, outcome, similar, core } = require('../lib/failures');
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
  // The plugin's own CLI (nsit add refusing a rule) is not a project command to learn from.
  if (!cmd || /\bnsit\.js\b/.test(cmd)) return '';
  const result = outcome(input);
  if (!result) return '';
  const data = state.load(dir);
  const now = Date.now();
  const when = new Date(now).toISOString();
  const same = (a, b) => core(a) === core(b);

  if (result.failed) {
    data.failures = data.failures.filter((f) => !same(f.cmd, cmd));
    // Calls can run in parallel: a similar command may already have worked just before this failure.
    const fix = data.successes
      .filter((s) => similar(s.cmd, cmd) && now - Date.parse(s.when) < RECENT_MS).pop();
    if (fix) {
      state.save(dir, data);
      return fixPrompt({ cmd, error: result.error }, fix.cmd);
    }
    data.failures.push({ cmd, error: result.error, code: result.code, when });
    state.save(dir, data);
    return '';
  }

  data.successes = data.successes.filter((s) => !same(s.cmd, cmd));
  data.successes.push({ cmd, when });
  const fixed = data.failures.filter((f) => same(f.cmd, cmd) || similar(f.cmd, cmd));
  data.failures = data.failures.filter((f) => !fixed.includes(f));
  state.save(dir, data);
  const was = fixed.filter((f) => !same(f.cmd, cmd)).pop();
  if (!was) return ''; // nothing failed before, or the same command now works: nothing to learn
  return fixPrompt(was, cmd);
}

const RECENT_MS = 10 * 60 * 1000;

function fixPrompt(was, cmd) {
  const q = (s) => s.replace(/"/g, "'");
  const [bad, good] = [core(was.cmd), core(cmd)];
  const why = `${q(bad)} fails${was.error ? ': ' + q(was.error) : ''}`;
  return [
    `Project memory (never-say-it-twice): \`${bad}\` failed${was.error ? ` (${was.error})` : ''}, and \`${good}\` worked.`,
    'If that is a lasting fix for this project (not a one-off), save it now so it is not repeated:',
    `  ${nsitCommand()} add --rule "Use ${q(good)}, not ${q(bad)}" --why "${why}" --who claude`,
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
