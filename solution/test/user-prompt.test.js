'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { detect } = require('../hooks/user-prompt');

const ROOT = path.join(__dirname, '..');
const HOOK = path.join(ROOT, 'hooks', 'user-prompt.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-up-'));

function hook(dir, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  return spawnSync(process.execPath, [HOOK], { input: stdin, env, encoding: 'utf8' });
}
const prompt = (text) => ({ hook_event_name: 'UserPromptSubmit', prompt: text });

const SHOULD = [
  'From now on, run the linter before every commit.',
  'Going forward we ship on Fridays only.',
  'Always use UTC in log timestamps.',
  'We never commit straight to main.',
  'We decided to keep the API at v1 until the release.',
  "We've agreed on tabs for Makefiles.",
  'Use pnpm instead of npm.',
  'Use vitest, not jest.',
  "Don't use moment.js in new code.",
  'Remember that staging resets every night.',
];
const SHOULD_NOT = [
  'Never mind, that was wrong.',
  'Why does it always crash on startup?',
  'What did we decide about logging?',
  'Can you add a test for the parser?',
  'It always crashes when I open settings.',
  'Fix the typo in the README.',
  '',
  '   ',
];

for (const text of SHOULD) test(`triggers: ${text}`, () => assert.ok(detect(text), text));
for (const text of SHOULD_NOT) test(`does not trigger: ${JSON.stringify(text)}`, () => assert.equal(detect(text), ''));

test('asks Claude to save the decision with nsit add and the quote', () => {
  const dir = tmp();
  const r = hook(dir, prompt('Thanks. From now on, use pnpm instead of npm because of the lockfile.'));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'UserPromptSubmit');
  assert.match(out.additionalContext, /nsit\.js" add --rule .* --why .* --who user --quote "From now on, use pnpm/);
  assert.match(out.additionalContext, /ask for one; do not invent it/);
  assert.doesNotMatch(out.additionalContext, /Thanks\./);
});

test('says nothing for an ordinary prompt', () => {
  const r = hook(tmp(), prompt('Please refactor the parser.'));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('a secret in the prompt is never printed', () => {
  const token = 'gh' + 'p_' + 'A'.repeat(36);
  const r = hook(tmp(), prompt(`From now on use the token ${token} for the deploy script.`));
  assert.equal(r.status, 0);
  assert.ok(!r.stdout.includes(token));
  assert.ok(!r.stdout.includes('A'.repeat(20)));
  assert.match(r.stdout, /\[secret\]/);
});

test('long quotes are shortened and double quotes cannot break the command', () => {
  const q = detect('Always say "hello" ' + 'very '.repeat(60) + 'politely.');
  assert.ok(q.length <= 120);
  assert.ok(!q.includes('"'));
});

test('bad input: prints nothing and exits 0', () => {
  for (const input of ['not json{', '', JSON.stringify({ prompt: 42 }), JSON.stringify({}), 'null']) {
    const r = hook(tmp(), input);
    assert.equal(r.status, 0, `input ${input}`);
    assert.equal(r.stdout, '', `input ${input}`);
  }
});

test('writes nothing to disk', () => {
  const dir = tmp();
  hook(dir, prompt('From now on, always run the tests first.'));
  assert.deepEqual(fs.readdirSync(dir), []);
});
