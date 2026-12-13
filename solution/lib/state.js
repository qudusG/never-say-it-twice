'use strict';
// Runtime state in .claude/nsit/state.json: recent failed commands (redacted, capped).
// A missing or broken file reads as empty, so a bad state never breaks a hook.

const fs = require('fs');
const path = require('path');

const MAX_FAILURES = 20;

function statePath(dir) {
  return path.join(dir || process.env.CLAUDE_PROJECT_DIR || process.cwd(), '.claude', 'nsit', 'state.json');
}

function load(dir) {
  try {
    const data = JSON.parse(fs.readFileSync(statePath(dir), 'utf8'));
    if (data && Array.isArray(data.failures)) return data;
  } catch {
    // missing or broken: start empty
  }
  return { version: 1, failures: [] };
}

function save(dir, data) {
  const file = statePath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  data.failures = data.failures.slice(-MAX_FAILURES);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

module.exports = { MAX_FAILURES, statePath, load, save };
