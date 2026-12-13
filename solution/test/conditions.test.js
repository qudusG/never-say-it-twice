'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { parse, met, staleReason, projectFiles } = require('../lib/conditions');
const store = require('../lib/store');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'nsit.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-co-'));
const nsit = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const git = (dir, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });

function sessionStart(dir) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const r = spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'session-start.js')], { input: '{}', env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
}
function repo() {
  const dir = tmp();
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

test('parse accepts the five kinds and refuses anything else', () => {
  for (const c of ['date:2026-12-31', 'tag:v2', 'tag:release/2.0', 'merged:feature/x', 'file:src/new.js', 'nofile:legacy\\old.js']) {
    assert.ok(parse(c), c);
  }
  for (const c of ['date:2026-13-01', 'date:tomorrow', 'tag:-x', 'tag:v*', 'tag:a b', 'file:../x', 'nofile:', 'when:v2', '', null]) {
    assert.equal(parse(c), null, String(c));
  }
});

test('"until v2" disappears after git tag v2', () => {
  const dir = repo();
  const a = nsit(['add', '--dir', dir, '--rule', 'Keep the v1 API stable', '--why', 'clients pin v1', '--who', 'user',
    '--expires', 'tag:v2']);
  assert.equal(a.status, 0, a.stderr);
  assert.match(sessionStart(dir), /Keep the v1 API stable/);

  git(dir, 'tag', 'v2');
  const ctx = sessionStart(dir);
  assert.match(ctx, /rules have ended[\s\S]*Keep the v1 API stable \(tag v2 exists\) \[m1\]/);
  assert.doesNotMatch(ctx, /Follow them\.\n- Keep the v1/);
  assert.equal(store.active(dir).length, 0);
  assert.equal(store.load(dir).entries[0].status, 'expired');
  assert.equal(sessionStart(dir), '', 'reported once, then gone');
});

test('date, merged, file and nofile conditions', () => {
  const dir = repo();
  const now = new Date('2026-12-13T12:00:00Z');
  assert.equal(met('date:2026-12-14', dir, now), '');
  assert.match(met('date:2026-12-13', dir, now), /has passed/);
  assert.equal(met('file:src/new.js', dir), '');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'new.js'), '');
  assert.match(met('file:src/new.js', dir), /exists/);
  assert.match(met('nofile:legacy/old.js', dir), /is gone/);
  git(dir, 'checkout', '-q', '-b', 'feature/x');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'wip');
  git(dir, 'checkout', '-q', 'main');
  assert.equal(met('merged:feature/x', dir), '');
  git(dir, 'merge', '-q', '--no-edit', 'feature/x');
  assert.match(met('merged:feature/x', dir), /is merged/);
});

test('a past date expires at session start', () => {
  const dir = tmp();
  nsit(['add', '--dir', dir, '--rule', 'Code freeze', '--why', 'release week', '--who', 'user', '--expires', 'date:2020-01-01']);
  assert.match(sessionStart(dir), /Code freeze \(2020-01-01 has passed\)/);
  assert.equal(store.active(dir).length, 0);
});

test('a stale api/** rule is flagged after api/ is deleted', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'api'));
  fs.writeFileSync(path.join(dir, 'api', 'x.js'), '');
  nsit(['add', '--dir', dir, '--rule', 'API returns JSON errors', '--why', 'w', '--who', 'user', '--paths', 'api/**']);
  assert.equal(sessionStart(dir), '');
  fs.rmSync(path.join(dir, 'api'), { recursive: true });
  const ctx = sessionStart(dir);
  assert.match(ctx, /may be out of date[\s\S]*API returns JSON errors: api\/\*\* matches no file \[m1\]/);
  assert.match(ctx, /nsit\.js" expire <id>/);
  assert.equal(store.active(dir).length, 1, 'stale rules are flagged, not removed');
});

test('a rule naming a file that is gone is flagged', () => {
  const dir = tmp();
  const e = { rule: 'Keep config in config/app.json', scope: { paths: [] } };
  assert.match(staleReason(e, dir, projectFiles(dir)), /config\/app\.json is gone/);
  fs.mkdirSync(path.join(dir, 'config'));
  fs.writeFileSync(path.join(dir, 'config', 'app.json'), '{}');
  assert.equal(staleReason(e, dir, projectFiles(dir)), '');
});

test('nsit expire ends a rule by hand and keeps it for history', () => {
  const dir = tmp();
  nsit(['add', '--dir', dir, '--rule', 'Use yarn', '--why', 'w', '--who', 'user']);
  const r = nsit(['expire', 'm1', '--why', 'moved to pnpm', '--dir', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /expired m1/);
  assert.equal(store.active(dir).length, 0);
  assert.equal(store.load(dir).entries[0].expired.reason, 'moved to pnpm');
  assert.equal(nsit(['expire', 'm1', '--dir', dir]).status, 1);
  assert.equal(nsit(['expire', 'm9', '--dir', dir]).status, 1);
  assert.equal(nsit(['expire', '--dir', dir]).status, 1);
});

test('bad conditions are refused by nsit add and never met', () => {
  const dir = tmp();
  const r = nsit(['add', '--dir', dir, '--rule', 'r', '--why', 'w', '--who', 'user', '--expires', 'when v2 ships']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /expires must be/);
  assert.equal(met('tag:v2', path.join(dir, 'not-a-repo')), '');
  assert.equal(met('garbage', dir), '');
  assert.equal(met('tag:v2', dir), '', 'no git repo: not met');
});

test('a broken store at session start stays silent', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, '.claude', 'nsit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'nsit', 'memory.json'), '{"entries": "nope"}');
  assert.equal(sessionStart(dir), '');
});
