'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { bashPaths } = require('../hooks/pre-tool');

const ROOT = path.join(__dirname, '..');
const HOOK = path.join(ROOT, 'hooks', 'pre-tool.js');
const BIN = path.join(ROOT, 'bin', 'nsit.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-pt-'));

function hook(dir, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  return spawnSync(process.execPath, [HOOK], { input: stdin, env, encoding: 'utf8' });
}
const nsit = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const tool = (name, toolInput) => ({ hook_event_name: 'PreToolUse', tool_name: name, tool_input: toolInput });

function project() {
  const dir = tmp();
  const a = nsit(['add', '--dir', dir, '--rule', 'API handlers return JSON errors', '--why', 'clients parse them',
    '--who', 'user', '--when', '2026-12-01T10:00:00Z', '--paths', 'api/**']);
  assert.equal(a.status, 0, a.stderr);
  nsit(['add', '--dir', dir, '--rule', 'Global rule', '--why', 'w', '--who', 'user']);
  nsit(['add', '--dir', dir, '--rule', 'Deploy rule', '--why', 'w', '--who', 'user', '--tasks', 'deploy']);
  return dir;
}

test('an api/** rule shows when editing api/x.js', () => {
  const dir = project();
  const r = hook(dir, tool('Edit', { file_path: path.join(dir, 'api', 'x.js') }));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.match(out.additionalContext, /rules for api\/x\.js/);
  assert.match(out.additionalContext, /API handlers return JSON errors — why: clients parse them \(user, 2026-12-01\) \[m1\]/);
  assert.ok(!out.additionalContext.includes('Global rule') && !out.additionalContext.includes('Deploy rule'));
  assert.equal(out.permissionDecision, undefined);
});

test('the api/** rule does not show for tests/x.js', () => {
  const dir = project();
  for (const name of ['Edit', 'Write', 'Read']) {
    const r = hook(dir, tool(name, { file_path: path.join(dir, 'tests', 'x.js') }));
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '', name);
  }
});

test('Windows-style and relative paths match too', () => {
  const dir = project();
  const win = path.join(dir, 'api', 'x.js').replace(/\//g, '\\');
  assert.match(hook(dir, tool('Write', { file_path: win })).stdout, /API handlers/);
  assert.match(hook(dir, tool('Read', { file_path: 'api/x.js' })).stdout, /API handlers/);
});

test('Bash commands that touch api/ files show the rule', () => {
  const dir = project();
  assert.match(hook(dir, tool('Bash', { command: 'cat api/x.js | head' })).stdout, /API handlers/);
  assert.equal(hook(dir, tool('Bash', { command: 'npm test' })).stdout, '');
  assert.equal(hook(dir, tool('Bash', { command: 'cat tests/x.js' })).stdout, '');
});

test('bashPaths picks path-like words only', () => {
  assert.deepEqual(bashPaths('git diff -- api/x.js "src\\a.ts" && npm test'), ['api/x.js', 'src\\a.ts']);
  assert.deepEqual(bashPaths('curl https://example.com/a.js'), []);
  assert.deepEqual(bashPaths(undefined), []);
});

test('a secret in the path is never printed', () => {
  const dir = tmp();
  nsit(['add', '--dir', dir, '--rule', 'Config rule', '--why', 'w', '--who', 'user', '--paths', 'cfg/**']);
  const token = 'gh' + 'p_' + 'B'.repeat(36);
  const r = hook(dir, tool('Bash', { command: `cat cfg/${token}.json` }));
  assert.match(r.stdout, /Config rule/);
  assert.ok(!r.stdout.includes(token));
});

test('bad input: prints nothing and exits 0', () => {
  const dir = project();
  const inputs = ['not json{', '', 'null', '[]', JSON.stringify({}), JSON.stringify(tool('Edit', {})),
    JSON.stringify(tool('Edit', { file_path: 42 })), JSON.stringify(tool('Edit', { file_path: '/elsewhere/api/x.js' }))];
  for (const input of inputs) {
    const r = hook(dir, input);
    assert.equal(r.status, 0, `input ${input}`);
    assert.equal(r.stdout, '', `input ${input}`);
  }
  const broken = tmp();
  fs.mkdirSync(path.join(broken, '.claude', 'nsit'), { recursive: true });
  fs.writeFileSync(path.join(broken, '.claude', 'nsit', 'memory.json'), '{broken');
  const r = hook(broken, tool('Edit', { file_path: 'api/x.js' }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
