'use strict';
// Runtime state in .claude/nsit/state.json: recent failed and successful commands, and decision candidates
// kept across compaction (both redacted, capped).
// A missing or broken file reads as empty, so a bad state never breaks a hook.

const fs = require('fs');
const path = require('path');

const MAX_FAILURES = 20;
const MAX_CANDIDATES = 10;
const MAX_SUCCESSES = 10;

function statePath(dir) {
  return path.join(dir || process.env.CLAUDE_PROJECT_DIR || process.cwd(), '.claude', 'nsit', 'state.json');
}

function load(dir) {
  try {
    const data = JSON.parse(fs.readFileSync(statePath(dir), 'utf8'));
    if (data && typeof data === 'object') {
      return { ...data, failures: Array.isArray(data.failures) ? data.failures : [],
        candidates: Array.isArray(data.candidates) ? data.candidates : [],
        successes: Array.isArray(data.successes) ? data.successes : [] };
    }
  } catch {
    // missing or broken: start empty
  }
  return { version: 1, failures: [], candidates: [], successes: [] };
}

function save(dir, data) {
  const file = statePath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  data.failures = (data.failures || []).slice(-MAX_FAILURES);
  data.candidates = (data.candidates || []).slice(-MAX_CANDIDATES);
  data.successes = (data.successes || []).slice(-MAX_SUCCESSES);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

module.exports = { MAX_FAILURES, MAX_CANDIDATES, MAX_SUCCESSES, statePath, load, save };
