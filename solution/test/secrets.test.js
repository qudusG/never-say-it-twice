'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { findSecrets, hasSecret, redact, MASK } = require('../lib/secrets');

// Fake secrets are built at runtime so this file never trips ./check's secret scan.
const x = (n, c = 'a') => c.repeat(n);
const fakes = {
  'api-key': 'sk-' + 'ant-' + x(30),
  'github-token': 'gh' + 'p_' + x(36, 'B'),
  'npm-token': 'npm' + '_' + x(36, 'c'),
  'aws-key': 'AK' + 'IA' + x(16, 'Z'),
  'slack-token': 'xo' + 'xb-' + x(20, '1'),
  'bearer': 'Authorization: Bear' + 'er ' + x(40, 'k'),
  'url-password': 'postgres://admin' + ':hunter2' + 'pass@db.local/app',
  'secret-assignment': 'DB_PASS' + 'WORD=correcthorse',
  'private-key': '-'.repeat(5) + 'BEGIN RSA PRIVATE KEY' + '-'.repeat(5) + '\nMIIabc\n' + '-'.repeat(5) + 'END RSA PRIVATE KEY' + '-'.repeat(5),
};

for (const [type, value] of Object.entries(fakes)) {
  test(`finds and hides ${type}`, () => {
    const text = `note: ${value} end`;
    assert.ok(findSecrets(text).includes(type), `expected ${type} in ${findSecrets(text)}`);
    const out = redact(text);
    assert.ok(out.includes(MASK));
    assert.equal(hasSecret(out), false, `still a secret after redact: ${out}`);
    assert.ok(out.startsWith('note: ') && out.endsWith(' end'), `surrounding text kept: ${out}`);
  });
}

test('keeps the harmless part of a URL and an assignment', () => {
  assert.equal(redact(fakes['url-password']), 'postgres://admin:' + MASK + '@db.local/app');
  assert.equal(redact(fakes['secret-assignment']), 'DB_PASS' + 'WORD=' + MASK);
});

test('leaves normal project text alone', () => {
  const normal = [
    'Use pnpm, not npm, because the lockfile is pnpm-lock.yaml.',
    'Run npm_config_cache=/tmp npm ci in CI.',
    'The token refresh logic lives in src/auth/token.ts.',
    'git push origin main',
    'See https://example.com/docs for details.',
    'Ask the risk-team before changing the schema.',
  ];
  for (const line of normal) {
    assert.deepEqual(findSecrets(line), [], line);
    assert.equal(redact(line), line);
  }
});

test('handles empty and non-string input', () => {
  assert.deepEqual(findSecrets(''), []);
  assert.deepEqual(findSecrets(undefined), []);
  assert.equal(redact(undefined), undefined);
});
