'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../lib/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-store-'));
const base = { rule: 'Use pnpm, not npm', why: 'the lockfile is pnpm-lock.yaml', source: { who: 'user' } };
// Built at runtime so ./check's secret scan stays clean.
const fakeKey = 'sk-' + 'ant-' + 'a'.repeat(30);

test('load returns an empty store when the file is missing', () => {
  assert.deepEqual(store.load(tmp()), { version: 1, entries: [] });
});

test('add fills defaults and survives a reload', () => {
  const dir = tmp();
  const now = new Date('2026-12-13T00:00:00Z');
  const e = store.add(dir, base, now);
  assert.equal(e.id, 'm1');
  assert.equal(e.source.when, now.toISOString());
  assert.deepEqual(e.scope, { paths: [], tasks: [] });
  assert.equal(e.status, 'active');
  assert.equal(e.violations, 0);
  assert.equal(e.expires, null);
  assert.equal(store.add(dir, { ...base, rule: 'Second rule' }).id, 'm2');
  assert.deepEqual(store.load(dir).entries[0], e);
});

test('rule, why and who are required', () => {
  assert.throws(() => store.build({ ...base, rule: ' ' }), /rule is required/);
  assert.throws(() => store.build({ ...base, why: '' }), /why is required/);
  assert.throws(() => store.build({ ...base, source: {} }), /who is required/);
});

test('a long rule is refused', () => {
  assert.throws(() => store.build({ ...base, rule: 'x'.repeat(201) }), /longer than 200/);
});

test('a secret in any field is refused and never repeated', () => {
  const cases = [
    { ...base, rule: `Use key ${fakeKey}` },
    { ...base, why: `because ${fakeKey}` },
    { ...base, source: { who: 'user', quote: `here: ${fakeKey}` } },
    { ...base, scope: { paths: [fakeKey] } },
  ];
  for (const input of cases) {
    assert.throws(() => store.build(input), (err) => /secret/.test(err.message) && !err.message.includes(fakeKey));
  }
});

test('a refused entry leaves no file behind', () => {
  const dir = tmp();
  assert.throws(() => store.add(dir, { ...base, why: fakeKey }));
  assert.equal(fs.existsSync(store.storePath(dir)), false);
});

test('the same rule is refused, ignoring case and spacing', () => {
  const dir = tmp();
  store.add(dir, base);
  assert.throws(() => store.add(dir, { ...base, rule: '  use PNPM,   not npm ' }), /already stored/);
  assert.equal(store.load(dir).entries.length, 1);
});
