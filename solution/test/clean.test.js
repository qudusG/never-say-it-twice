'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const store = require('../lib/store');
const state = require('../lib/state');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'nsit.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-cl-'));
const nsit = (dir, ...args) => spawnSync(process.execPath, [BIN, ...args, '--dir', dir], { encoding: 'utf8' });

function hook(name, dir, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'hooks', name)], { input: stdin, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
}

test('a contradicting rule is refused, and --replaces ends the old one', () => {
  const dir = tmp();
  assert.equal(nsit(dir, 'add', '--rule', 'Use pnpm, not npm', '--why', 'lockfile', '--who', 'user').status, 0);
  const clash = nsit(dir, 'add', '--rule', 'Use yarn, not npm', '--why', 'speed', '--who', 'user');
  assert.equal(clash.status, 1);
  assert.match(clash.stderr, /similar to m1 "Use pnpm, not npm".*--replaces m1/);

  const r = nsit(dir, 'add', '--rule', 'Use yarn, not npm', '--why', 'team moved to yarn', '--who', 'user', '--replaces', 'm1');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /saved m2: Use yarn, not npm \(replaces m1\)/);
  const [old, now] = store.load(dir).entries;
  assert.deepEqual([old.status, old.superseded.by, now.supersedes], ['superseded', 'm2', 'm1']);

  const ctx = hook('session-start.js', dir, {});
  assert.match(ctx, /Use yarn, not npm/);
  assert.doesNotMatch(ctx, /Use pnpm/);
  assert.equal(nsit(dir, 'add', '--rule', 'x y z', '--why', 'w', '--who', 'user', '--replaces', 'm1').status, 1, 'cannot replace an ended rule');
});

test('opposing choices are refused even when few words match', () => {
  const dir = tmp();
  const add = (rule) => nsit(dir, 'add', '--rule', rule, '--why', 'w', '--who', 'user');
  assert.equal(add('Use pnpm, not npm, for package management').status, 0);
  const r = add('Use bun instead of npm');
  assert.equal(r.status, 1);
  assert.match(r.stderr + r.stdout, /similar to m1/);
  assert.equal(add('Prefer npm over pnpm in scripts').status, 1, 'picks what m1 avoids');
  assert.equal(add('Use vitest, not jest').status, 0, 'a different choice is fine');
  assert.ok(!store.similarRule({ rule: 'Use pnpm, not npm', scope: { paths: [], tasks: [] } },
    { rule: 'Use pnpm, not npm', scope: { paths: ['api/**'], tasks: [] } }), 'other scope');
});

test('no duplicates: exact and near-duplicate rules are refused; other scopes or --distinct are fine', () => {
  const dir = tmp();
  nsit(dir, 'add', '--rule', 'Run the linter before every commit', '--why', 'w', '--who', 'user');
  assert.equal(nsit(dir, 'add', '--rule', 'run the linter  before every commit', '--why', 'w', '--who', 'user').status, 1);
  assert.equal(nsit(dir, 'add', '--rule', 'Always run the linter before each commit', '--why', 'w', '--who', 'user').status, 1);
  assert.equal(nsit(dir, 'add', '--rule', 'Run the linter before every commit', '--why', 'w', '--who', 'user', '--paths', 'api/**').status, 0);
  assert.equal(nsit(dir, 'add', '--rule', 'Write tests before every commit', '--why', 'w', '--who', 'user').status, 0);
  assert.equal(nsit(dir, 'add', '--rule', 'Run the linter before every push', '--why', 'w', '--who', 'user', '--distinct').status, 0);
  assert.equal(store.active(dir).length, 4);
});

test('tidy merges duplicates, drops old ended entries, reports look-alikes, and is idempotent', () => {
  const dir = tmp();
  const old = '2026-01-01T00:00:00.000Z';
  const e = (id, rule, extra = {}) => ({ id, rule, why: 'w', source: { who: 'user', when: old, quote: null },
    scope: { paths: [], tasks: [] }, expires: null, block: null, violations: 0, status: 'active', supersedes: null, ...extra });
  store.save(dir, { version: 1, entries: [
    e('m1', 'Use pnpm'),
    e('m2', 'use  PNPM', { violations: 1 }),
    e('m3', 'Code freeze', { status: 'expired', expired: { when: old, reason: 'x' } }),
    e('m4', 'Old rule', { status: 'superseded', superseded: { by: 'm5', when: new Date().toISOString() } }),
    e('m5', 'Deploy only on Fridays from main'),
    e('m6', 'Deploy only on Mondays from main'),
  ] });
  const r = nsit(dir, 'tidy');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /merged m2 into m1/);
  assert.match(r.stdout, /removed m3/);
  assert.match(r.stdout, /check m5 and m6/);
  const ids = store.load(dir).entries.map((x) => x.id);
  assert.deepEqual(ids, ['m1', 'm4', 'm5', 'm6'], 'recently ended m4 is kept for history');
  assert.equal(store.load(dir).entries[0].violations, 1);

  const before = fs.readFileSync(store.storePath(dir), 'utf8');
  const again = nsit(dir, 'tidy');
  assert.doesNotMatch(again.stdout, /merged|removed/);
  assert.equal(fs.readFileSync(store.storePath(dir), 'utf8'), before);
});

test('tidy --dry-run changes nothing; a clean store says so', () => {
  const dir = tmp();
  assert.match(nsit(dir, 'tidy').stdout, /clean: 0 active rules/);
  store.save(dir, { version: 1, entries: [
    { id: 'm1', rule: 'A', why: 'w', source: { who: 'u' }, scope: { paths: [], tasks: [] }, status: 'active' },
    { id: 'm2', rule: 'a', why: 'w', source: { who: 'u' }, scope: { paths: [], tasks: [] }, status: 'active' },
  ] });
  assert.match(nsit(dir, 'tidy', '--dry-run').stdout, /dry run[\s\S]*merged m2 into m1/);
  assert.equal(store.load(dir).entries.length, 2);
});

function transcript(dir, messages) {
  const file = path.join(dir, 'transcript.jsonl');
  const lines = messages.map(([role, content]) => JSON.stringify({ type: role, message: { role, content } }));
  fs.writeFileSync(file, lines.join('\n') + '\n{not json\n');
  return file;
}

test('decisions survive compaction: PreCompact keeps them, SessionStart asks to save the unsaved ones once', () => {
  const dir = tmp();
  nsit(dir, 'add', '--rule', 'Use UTC in logs', '--why', 'w', '--who', 'user', '--quote', 'Always use UTC in log timestamps.');
  const file = transcript(dir, [
    ['user', 'From now on, run the linter before every commit.'],
    ['assistant', 'From now on I will always do that.'],
    ['user', [{ type: 'text', text: 'Always use UTC in log timestamps.' }]],
    ['user', [{ type: 'tool_result', content: 'We decided to never deploy on Fridays.' }]],
    ['user', 'Can you fix the parser?'],
    ['user', 'From now on, run the linter before every commit.'],
  ]);
  assert.equal(hook('pre-compact.js', dir, { hook_event_name: 'PreCompact', transcript_path: file }), '');
  assert.deepEqual(state.load(dir).candidates.map((c) => c.quote), ['From now on, run the linter before every commit.']);

  const ctx = hook('session-start.js', dir, { hook_event_name: 'SessionStart', source: 'compact' });
  assert.match(ctx, /Before the conversation was compacted[\s\S]*- "From now on, run the linter before every commit\."/);
  assert.doesNotMatch(ctx, /- "Always use UTC/);
  assert.doesNotMatch(ctx, /never deploy on Fridays/);
  assert.doesNotMatch(hook('session-start.js', dir, { source: 'startup' }), /Before the conversation was compacted/);
});

test('a secret in the transcript is never stored as a candidate', () => {
  const dir = tmp();
  const token = 'gh' + 'p_' + 'F'.repeat(36);
  const file = transcript(dir, [['user', `From now on use the token ${token} for deploys.`]]);
  hook('pre-compact.js', dir, { transcript_path: file });
  const raw = fs.existsSync(state.statePath(dir)) ? fs.readFileSync(state.statePath(dir), 'utf8') : '';
  assert.ok(!raw.includes(token));
});

test('bad PreCompact input stays silent and writes nothing', () => {
  const dir = tmp();
  for (const input of ['not json', '', '{}', JSON.stringify({ transcript_path: 42 }),
    JSON.stringify({ transcript_path: path.join(dir, 'missing.jsonl') })]) {
    assert.equal(hook('pre-compact.js', dir, input), '', input);
  }
  assert.equal(fs.existsSync(state.statePath(dir)), false);
});
