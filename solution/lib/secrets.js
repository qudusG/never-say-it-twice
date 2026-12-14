'use strict';
// Finds secrets in text and replaces them before anything is kept between sessions.
// Patterns are written so this file itself never looks like a secret to ./check.

const MASK = '[secret]';

const PATTERNS = [
  { type: 'private-key', re: /-{5}BEGIN [A-Z ]*PRIVATE KEY-{5}[\s\S]*?(-{5}END [A-Z ]*PRIVATE KEY-{5}|$)/g },
  { type: 'api-key', re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g },
  { type: 'github-token', re: /\b(?:gh[poshur]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g },
  { type: 'npm-token', re: /\bnpm_[A-Za-z0-9]{30,}/g },
  { type: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { type: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { type: 'bearer', re: /\b([Bb]earer\s+)[A-Za-z0-9._~+/-]{20,}=*/g, keep: 1 },
  // user:password@ inside a URL: keep the scheme and user, hide the password.
  { type: 'url-password', re: /\b([a-z][a-z0-9+.-]*:\/{2}[^\/\s:@]+:)(?!\[secret\])[^\/\s@]+(?=@)/gi, keep: 1 },
  // KEY=value or "key": "value" where the key name says it is secret.
  {
    type: 'secret-assignment',
    re: /\b([A-Za-z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIALS?)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?)(?!\[secret\])([^\s"',;]{4,})/gi,
    keep: 1,
  },
];

function findSecrets(text) {
  if (typeof text !== 'string' || text === '') return [];
  const found = [];
  for (const { type, re } of PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) found.push(type);
  }
  return found;
}

function hasSecret(text) {
  return findSecrets(text).length > 0;
}

function redact(text) {
  if (typeof text !== 'string') return text;
  let out = text;
  for (const { re, keep } of PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, (...m) => (keep ? m[keep] : '') + MASK);
  }
  return out;
}

module.exports = { findSecrets, hasSecret, redact, MASK };
