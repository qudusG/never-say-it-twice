'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const HOOK = path.join(ROOT, 'hooks', 'session-start.js');
const BIN = path.join(ROOT, 'bin', 'nsit.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-ss-'));

function hook(dir, input = { hook_event_name: 'SessionStart', source: 'startup' }) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  return spawnSync(process.execPath, [HOOK], { input: stdin, env, encoding: 'utf8' });
}
const nsit = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const contextOf = (r) => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;

test('a decision saved in session A comes back with its reason in session B', () => {
  const dir = tmp();
  const add = nsit(['add', '--dir', dir, '--rule', 'Use pnpm, not npm', '--why', 'the lockfile is pnpm-lock.yaml',
    '--who', 'user', '--when', '2026-12-01T10:00:00Z', '--quote', 'we use pnpm here']);
  assert.equal(add.status, 0, add.stderr);

  const r = hook(dir);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  const ctx = out.hookSpecificOutput.additionalContext;
  assert.match(ctx, /Use pnpm, not npm — why: the lockfile is pnpm-lock\.yaml \(user, 2026-12-01\) \[m1\]/);
  assert.match(ctx, /nsit\.js" add --rule/);
});

test('scoped rules are not shown at session start', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'api'));
  fs.writeFileSync(path.join(dir, 'api', 'x.js'), '');
  nsit(['add', '--dir', dir, '--rule', 'Global rule', '--why', 'w', '--who', 'user']);
  nsit(['add', '--dir', dir, '--rule', 'API rule', '--why', 'w', '--who', 'user', '--paths', 'api/**']);
  nsit(['add', '--dir', dir, '--rule', 'Deploy rule', '--why', 'w', '--who', 'user', '--tasks', 'deploy']);
  const ctx = contextOf(hook(dir));
  assert.match(ctx, /Global rule/);
  assert.ok(!ctx.includes('API rule') && !ctx.includes('Deploy rule'));
});

test('output is capped', () => {
  const dir = tmp();
  for (let i = 1; i <= 20; i++) nsit(['add', '--dir', dir, '--rule', `Rule number ${i}`, '--why', 'w', '--who', 'user', '--distinct']);
  const ctx = contextOf(hook(dir));
  assert.equal((ctx.match(/^- Rule number/gm) || []).length, 15);
  assert.match(ctx, /Rule number 20/);
});

test('an empty project prints nothing', () => {
  const r = hook(tmp());
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('bad stdin or a broken store never crashes the hook', () => {
  assert.equal(hook(tmp(), 'not json').status, 0);
  const dir = tmp();
  fs.mkdirSync(path.join(dir, '.claude', 'nsit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'nsit', 'memory.json'), '{broken');
  const r = hook(dir);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
