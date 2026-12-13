'use strict';
// Reads, checks and writes .claude/nsit/memory.json in the target project.

const fs = require('fs');
const path = require('path');
const { hasSecret } = require('./secrets');

const MAX_RULE = 200;
const MAX_TEXT = 500;
const BLOCK_AT = 2; // violations before a soft block becomes a hard (denied) one

function projectDir(dir) {
  return dir || process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

function storePath(dir) {
  return path.join(projectDir(dir), '.claude', 'nsit', 'memory.json');
}

function load(dir) {
  const file = storePath(dir);
  if (!fs.existsSync(file)) return { version: 1, entries: [] };
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data || !Array.isArray(data.entries)) throw new Error(`bad store: ${file}`);
  return data;
}

function save(dir, data) {
  const file = storePath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean);

// A block is {pattern, hard}: a regex for actions that break the rule. Soft until broken twice.
// Errors never repeat the pattern, which could hold a secret.
function buildBlock(b) {
  if (!b) return null;
  const pattern = String(typeof b === 'object' ? b.pattern || '' : b).trim();
  if (!pattern) return null;
  if (pattern.length > MAX_RULE) throw new Error(`block is longer than ${MAX_RULE} characters`);
  try {
    new RegExp(pattern);
  } catch {
    throw new Error('block is not a valid regular expression');
  }
  return { pattern, hard: Boolean(typeof b === 'object' && b.hard) };
}

// Returns a complete entry (without id) or throws with a reason that never repeats a secret.
function build(input, now = new Date()) {
  const src = input.source || {};
  const entry = {
    rule: String(input.rule || '').trim(),
    why: String(input.why || '').trim(),
    source: {
      who: String(src.who || '').trim(),
      when: String(src.when || now.toISOString()),
      quote: src.quote ? String(src.quote).trim() : null,
    },
    scope: { paths: list(input.scope && input.scope.paths), tasks: list(input.scope && input.scope.tasks) },
    expires: input.expires || null,
    block: buildBlock(input.block),
    violations: 0,
    status: 'active',
    supersedes: input.supersedes || null,
  };
  if (!entry.rule) throw new Error('rule is required');
  if (!entry.why) throw new Error('why is required');
  if (!entry.source.who) throw new Error('source.who is required');
  if (entry.rule.length > MAX_RULE) throw new Error(`rule is longer than ${MAX_RULE} characters`);
  if (strings(entry).some((s) => s.length > MAX_TEXT)) throw new Error(`a field is longer than ${MAX_TEXT} characters`);
  if (strings(entry).some(hasSecret)) throw new Error('refused: the entry contains a secret');
  return entry;
}

function nextId(entries) {
  const n = entries.map((e) => Number(String(e.id).replace(/^m/, ''))).filter(Number.isFinite);
  return 'm' + (Math.max(0, ...n) + 1);
}

function add(dir, input, now) {
  const entry = build(input, now);
  const data = load(dir);
  if (data.entries.some((e) => e.status === 'active' && norm(e.rule) === norm(entry.rule))) {
    throw new Error('refused: the same rule is already stored');
  }
  const saved = { id: nextId(data.entries), ...entry };
  data.entries.push(saved);
  save(dir, data);
  return saved;
}

function active(dir) {
  return load(dir).entries.filter((e) => e.status === 'active');
}

// Changes one entry in place and saves; returns the changed entry or null if the id is unknown.
function update(dir, id, change) {
  const data = load(dir);
  const entry = data.entries.find((e) => e.id === id);
  if (!entry) return null;
  change(entry);
  if (strings(entry).some(hasSecret)) throw new Error('refused: the entry contains a secret');
  save(dir, data);
  return entry;
}

module.exports = { BLOCK_AT, storePath, load, save, build, add, active, update };
