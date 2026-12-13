'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'nsit.js');
const run = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-cli-'));

test('add then list', () => {
  const dir = tmp();
  const add = run(['add', '--dir', dir, '--rule', 'API handlers return JSON errors', '--why', 'the app expects JSON',
    '--who', 'user', '--paths', 'api/**,src/api/**', '--tasks', 'api']);
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stdout, /saved m1/);
  const list = run(['list', '--dir', dir]);
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /m1 {2}API handlers return JSON errors {2}\[api\/\*\*, src\/api\/\*\*, task:api\]\n {4}why: the app expects JSON/);
  const json = JSON.parse(run(['list', '--dir', dir, '--json']).stdout);
  assert.equal(json[0].why, 'the app expects JSON');
});

test('list on an empty project', () => {
  assert.match(run(['list', '--dir', tmp()]).stdout, /no entries/);
});

test('a secret is refused with exit 1 and not echoed', () => {
  const dir = tmp();
  const fake = 'gh' + 'p_' + 'B'.repeat(36);
  const r = run(['add', '--dir', dir, '--rule', `Use token ${fake}`, '--why', 'ci', '--who', 'user']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /secret/);
  assert.ok(!r.stderr.includes(fake) && !r.stdout.includes(fake));
});

test('missing fields and unknown commands exit 1', () => {
  assert.equal(run(['add', '--dir', tmp(), '--rule', 'x']).status, 1);
  assert.equal(run(['nope']).status, 1);
});
