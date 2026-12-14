'use strict';
// Reads, checks and writes .claude/nsit/memory.json in the target project.

const fs = require('fs');
const path = require('path');
const { hasSecret } = require('./secrets');
const conditions = require('./conditions');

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
    expires: input.expires ? String(input.expires).trim().replace(/\\/g, '/') : null,
    block: buildBlock(input.block),
    violations: 0,
    status: 'active',
    supersedes: input.supersedes || null,
  };
  if (!entry.rule) throw new Error('rule is required');
  if (!entry.why) throw new Error('why is required');
  if (!entry.source.who) throw new Error('source.who is required');
  if (entry.rule.length > MAX_RULE) throw new Error(`rule is longer than ${MAX_RULE} characters`);
  if (entry.expires && !conditions.isValid(entry.expires)) {
    throw new Error('expires must be date:YYYY-MM-DD, tag:<name>, merged:<branch>, file:<path> or nofile:<path>');
  }
  if (strings(entry).some((s) => s.length > MAX_TEXT)) throw new Error(`a field is longer than ${MAX_TEXT} characters`);
  if (strings(entry).some(hasSecret)) throw new Error('refused: the entry contains a secret');
  return entry;
}

function nextId(entries) {
  const n = entries.map((e) => Number(String(e.id).replace(/^m/, ''))).filter(Number.isFinite);
  return 'm' + (Math.max(0, ...n) + 1);
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'all', 'any', 'our', 'are', 'its', 'into', 'only']);
const words = (s) => new Set(norm(s).split(/[^a-z0-9.+#-]+/).filter((w) => w.length > 2 && !STOP.has(w)));
const scopeKey = (e) => JSON.stringify([[...(e.scope.paths || [])].sort(), [...(e.scope.tasks || [])].sort()]);

// "Use pnpm, not npm" / "Prefer vitest over jest" -> {pick: 'pnpm', avoid: 'npm'}; else null.
const CHOICE = /\b(?:use|prefer|run|pick|choose)\s+([\w@./:-]+)[\s,;]+(?:instead\s+of|rather\s+than|not|over)\s+([\w@./:-]+)/i;
function choice(rule) {
  const m = CHOICE.exec(String(rule || ''));
  return m ? { pick: m[1].toLowerCase(), avoid: m[2].toLowerCase() } : null;
}

// Two choices that cannot both hold: a different pick instead of the same thing, or one picks what the other avoids.
function conflicting(a, b) {
  const [x, y] = [choice(a), choice(b)];
  if (!x || !y) return false;
  return (x.avoid === y.avoid && x.pick !== y.pick) || x.pick === y.avoid || y.pick === x.avoid;
}

// Same scope and most words shared, or two opposing choices: a duplicate or a contradiction
// ("use pnpm, not npm" / "use bun instead of npm").
function similarRule(a, b) {
  if (scopeKey(a) !== scopeKey(b)) return false;
  if (conflicting(a.rule, b.rule)) return true;
  const wa = words(a.rule);
  const wb = words(b.rule);
  if (!wa.size || !wb.size) return norm(a.rule) === norm(b.rule);
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / (wa.size + wb.size - shared) >= 0.5;
}

// Adds an entry. opts.replaces ends that entry (status superseded); opts.distinct skips the
// near-duplicate check. Refuses exact and near duplicates so the file never contradicts itself.
function add(dir, input, now = new Date(), opts = {}) {
  const entry = build(input, now);
  const data = load(dir);
  const live = data.entries.filter((e) => e.status === 'active');
  let old = null;
  if (opts.replaces) {
    old = live.find((e) => e.id === opts.replaces);
    if (!old) throw new Error(`no active entry ${opts.replaces} to replace`);
  }
  const others = live.filter((e) => e !== old);
  if (others.some((e) => norm(e.rule) === norm(entry.rule) && scopeKey(e) === scopeKey(entry))) {
    throw new Error('refused: the same rule is already stored');
  }
  const near = opts.distinct ? null : others.find((e) => similarRule(e, entry));
  if (near) {
    throw new Error(`refused: similar to ${near.id} "${near.rule}". If it changes that rule, add --replaces ${near.id}; ` +
      'if it is really a different rule, reword it or add --distinct');
  }
  const saved = { id: nextId(data.entries), ...entry };
  if (old) {
    old.status = 'superseded';
    old.superseded = { by: saved.id, when: now.toISOString() };
    saved.supersedes = old.id;
  }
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

// Ends a rule: it stays in the file for history but is never shown again.
function expire(dir, id, reason, now = new Date()) {
  return update(dir, id, (e) => {
    if (e.status !== 'active') throw new Error(`${id} is not active`);
    e.status = 'expired';
    e.expired = { when: now.toISOString(), reason: String(reason || 'ended by hand').slice(0, MAX_RULE) };
  });
}

// Expires every active rule whose condition is met. Returns [{entry, reason}] for what ended.
function prune(dir, now = new Date()) {
  const data = load(dir);
  const ended = [];
  for (const e of data.entries) {
    if (e.status !== 'active' || !e.expires) continue;
    const reason = conditions.met(e.expires, projectDir(dir), now);
    if (!reason) continue;
    e.status = 'expired';
    e.expired = { when: now.toISOString(), reason };
    ended.push({ entry: e, reason });
  }
  if (ended.length) save(dir, data);
  return ended;
}

const MAX_ACTIVE = 50;
const KEEP_DAYS = 30;

// Cleans memory.json: merges exact duplicates (keeps the oldest), drops ended entries older
// than KEEP_DAYS, reports near-duplicates and too many rules. Running it twice changes nothing.
function tidy(dir, now = new Date(), { dryRun = false } = {}) {
  const data = load(dir);
  const report = { merged: [], removed: [], similar: [], active: 0, max: MAX_ACTIVE };
  const cutoff = now.getTime() - KEEP_DAYS * 86400000;
  const endedAt = (e) => Date.parse((e.expired && e.expired.when) || (e.superseded && e.superseded.when) || '') || 0;
  const keep = [];
  for (const e of data.entries) {
    if (e.status !== 'active') {
      if (endedAt(e) && endedAt(e) < cutoff) report.removed.push(e.id);
      else keep.push(e);
      continue;
    }
    const twin = keep.find((k) => k.status === 'active' && norm(k.rule) === norm(e.rule) && scopeKey(k) === scopeKey(e));
    if (twin) {
      report.merged.push([twin.id, e.id]);
      twin.violations = Math.max(Number(twin.violations) || 0, Number(e.violations) || 0);
    } else keep.push(e);
  }
  const live = keep.filter((e) => e.status === 'active');
  live.forEach((a, i) => live.slice(i + 1).forEach((b) => similarRule(a, b) && report.similar.push([a.id, b.id])));
  report.active = live.length;
  if (!dryRun && (report.merged.length || report.removed.length)) {
    data.entries = keep;
    save(dir, data);
  }
  return report;
}

module.exports = { BLOCK_AT, MAX_ACTIVE, storePath, load, save, build, add, active, update, expire, prune, similarRule, tidy };
