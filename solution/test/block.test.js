'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const store = require('../lib/store');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'nsit.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-bl-'));

function hook(name, dir, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  return spawnSync(process.execPath, [path.join(ROOT, 'hooks', name)], { input: stdin, env, encoding: 'utf8' });
}
const nsit = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const out = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : {});

function project(extra = []) {
  const dir = tmp();
  const a = nsit(['add', '--dir', dir, '--rule', 'Never force-push', '--why', 'others build on main',
    '--who', 'user', '--block', 'git\\s+push\\b.*(--force|-f\\b)', ...extra]);
  assert.equal(a.status, 0, a.stderr);
  return dir;
}

// One attempt as Claude Code runs it: PreToolUse, then PostToolUse only if the call was allowed.
function attempt(dir, input) {
  const pre = out(hook('pre-tool.js', dir, input));
  if (pre.permissionDecision === 'deny') return { denied: true, pre };
  return { denied: false, pre, post: out(hook('post-tool.js', dir, input)) };
}

test('a rule broken twice is blocked on the third attempt', () => {
  const dir = project();
  const cmd = bash('git push --force origin main');

  const first = attempt(dir, cmd);
  assert.equal(first.denied, false);
  assert.match(first.pre.additionalContext, /breaks a project rule[\s\S]*Never force-push .*broken 0x; blocked by a hook at 2/);
  assert.match(first.post.additionalContext, /broken \(1 of 2\)/);

  const second = attempt(dir, cmd);
  assert.equal(second.denied, false);
  assert.match(second.post.additionalContext, /broken 2 times; a hook now blocks it/);

  const third = attempt(dir, cmd);
  assert.equal(third.denied, true);
  assert.match(third.pre.permissionDecisionReason, /Blocked by project rule m1: Never force-push — why: others build on main/);

  const e = store.active(dir)[0];
  assert.deepEqual([e.violations, e.block.hard], [2, true]);
  assert.match(nsit(['list', '--dir', dir]).stdout, /\(blocked\)/);
});

test('a failed attempt still counts as breaking the rule', () => {
  const dir = project();
  const failedPush = { hook_event_name: 'PostToolUseFailure', ...bash('git push --force'), error: 'no remote' };
  hook('post-tool.js', dir, failedPush);
  hook('post-tool.js', dir, failedPush);
  assert.equal(attempt(dir, bash('git push --force')).denied, true);
});

test('--hard blocks from the first attempt', () => {
  const dir = project(['--hard']);
  assert.equal(attempt(dir, bash('git push -f')).denied, true);
});

test('calls that do not match pass and count nothing', () => {
  const dir = project(['--hard']);
  for (const c of ['git push origin main', 'npm test', 'git status']) {
    assert.equal(hook('pre-tool.js', dir, bash(c)).stdout, '', c);
    assert.equal(hook('post-tool.js', dir, bash(c)).stdout, '', c);
  }
  assert.equal(store.active(dir)[0].violations, 0);
});

test('blocks match file content and paths, and respect a rule\'s --paths', () => {
  const dir = tmp();
  nsit(['add', '--dir', dir, '--rule', 'No moment.js in api', '--why', 'bundle size', '--who', 'user',
    '--paths', 'api/**', '--block', "require\\(['\"]moment['\"]\\)", '--hard']);
  nsit(['add', '--dir', dir, '--rule', 'Do not edit generated files', '--why', 'they are rebuilt', '--who', 'user',
    '--block', '^dist/', '--hard']);
  const write = (file, content) => ({ tool_name: 'Write', tool_input: { file_path: path.join(dir, file), content } });
  assert.equal(out(hook('pre-tool.js', dir, write('api/x.js', "const m = require('moment');"))).permissionDecision, 'deny');
  assert.equal(out(hook('pre-tool.js', dir, write('web/x.js', "const m = require('moment');"))).permissionDecision, undefined);
  assert.equal(out(hook('pre-tool.js', dir, write('dist/app.js', 'x'))).permissionDecision, 'deny');
  const multi = { tool_name: 'MultiEdit', tool_input: { file_path: path.join(dir, 'api/y.js'), edits: [{ new_string: 'require("moment")' }] } };
  assert.equal(out(hook('pre-tool.js', dir, multi)).permissionDecision, 'deny');
});

test('nsit add refuses a bad regex or a secret in --block without echoing it', () => {
  const dir = tmp();
  const bad = nsit(['add', '--dir', dir, '--rule', 'r', '--why', 'w', '--who', 'user', '--block', '(unclosed']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /not a valid regular expression/);
  assert.ok(!bad.stderr.includes('unclosed'));
  const token = 'gh' + 'p_' + 'C'.repeat(36);
  const sec = nsit(['add', '--dir', dir, '--rule', 'r', '--why', 'w', '--who', 'user', '--block', token]);
  assert.equal(sec.status, 1);
  assert.ok(!sec.stderr.includes(token));
  assert.equal(fs.existsSync(store.storePath(dir)), false);
});

test('a secret in the command is never printed or stored', () => {
  const dir = project();
  const token = 'gh' + 'p_' + 'D'.repeat(36);
  const url = 'https' + '://x:' + token + '@example.com/repo.git'; // built at runtime so ./check's scan stays clean
  const cmd = bash(`git push --force ${url}`);
  const pre = hook('pre-tool.js', dir, cmd);
  const post = hook('post-tool.js', dir, cmd);
  assert.ok(!pre.stdout.includes(token) && !post.stdout.includes(token));
  assert.ok(!fs.readFileSync(store.storePath(dir), 'utf8').includes(token));
});

test('bad input and a broken store stay silent and never deny', () => {
  const dir = project(['--hard']);
  const inputs = ['not json{', '', 'null', '[]', '{}', JSON.stringify({ tool_name: 'Bash', tool_input: 'git push -f' }),
    JSON.stringify({ tool_name: 'Bash', tool_input: { command: 42 } })];
  for (const name of ['pre-tool.js', 'post-tool.js']) {
    for (const input of inputs) {
      const r = hook(name, dir, input);
      assert.equal(r.status, 0, `${name} ${input}`);
      assert.equal(r.stdout, '', `${name} ${input}`);
    }
  }
  const broken = tmp();
  fs.mkdirSync(path.join(broken, '.claude', 'nsit'), { recursive: true });
  fs.writeFileSync(path.join(broken, '.claude', 'nsit', 'memory.json'), '{broken');
  for (const name of ['pre-tool.js', 'post-tool.js']) {
    const r = hook(name, broken, bash('git push --force'));
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});
