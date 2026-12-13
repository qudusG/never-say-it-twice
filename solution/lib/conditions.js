'use strict';
// When a rule stops applying (expiry conditions) and when the code has moved past it (staleness).
// Uses the file system and local git only: no network. Anything unclear counts as "not met".

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { globToRegExp } = require('./scope');

const NAME = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,99}$/;
const SAFE_PATH = (p) => NAME.test(p) && !p.split('/').includes('..');

// {kind, value} or null. date:YYYY-MM-DD, tag:<name>, merged:<branch>, file:<path>, nofile:<path>.
function parse(cond) {
  const m = typeof cond === 'string' && cond.trim().match(/^(date|tag|merged|file|nofile):(.+)$/);
  if (!m) return null;
  const [, kind, raw] = m;
  const value = raw.trim().replace(/\\/g, '/');
  if (kind === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const d = new Date(value + 'T00:00:00Z');
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : { kind, value };
  }
  if (kind === 'file' || kind === 'nofile') return SAFE_PATH(value) ? { kind, value } : null;
  return NAME.test(value) ? { kind, value } : null;
}

const isValid = (cond) => parse(cond) !== null;

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', timeout: 5000, windowsHide: true });
  return r.status === 0 ? r.stdout : null;
}

// True only when the condition is clearly met; a reason is returned for the session message.
function met(cond, dir, now = new Date()) {
  const c = parse(cond);
  if (!c || !dir) return '';
  try {
    if (c.kind === 'date') return now.toISOString().slice(0, 10) >= c.value ? `${c.value} has passed` : '';
    if (c.kind === 'file') return fs.existsSync(path.join(dir, c.value)) ? `${c.value} exists` : '';
    if (c.kind === 'nofile') return fs.existsSync(path.join(dir, c.value)) ? '' : `${c.value} is gone`;
    if (c.kind === 'tag') {
      const out = git(dir, ['tag', '--list', c.value]);
      return out && out.split(/\r?\n/).includes(c.value) ? `tag ${c.value} exists` : '';
    }
    if (c.kind === 'merged') {
      const out = git(dir, ['branch', '--merged', 'HEAD', '--format=%(refname:short)']);
      return out && out.split(/\r?\n/).includes(c.value) ? `branch ${c.value} is merged` : '';
    }
  } catch {
    return '';
  }
  return '';
}

const SKIP = new Set(['.git', 'node_modules', '.claude', '.worklog']);
const MAX_FILES = 20000;

// Project files as relative POSIX paths (capped; skips .git, node_modules, .claude).
function projectFiles(dir) {
  const out = [];
  const walk = (rel) => {
    if (out.length >= MAX_FILES) return;
    let items;
    try { items = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      if (out.length >= MAX_FILES) return;
      const p = rel ? `${rel}/${it.name}` : it.name;
      if (it.isDirectory()) { if (!SKIP.has(it.name)) walk(p); } else out.push(p);
    }
  };
  if (dir) walk('');
  return out;
}

// Why a rule looks out of date, or ''. Its path globs match no file, or a file it names is gone.
function staleReason(entry, dir, files) {
  const globs = (entry.scope && entry.scope.paths) || [];
  if (globs.length) {
    const res = globs.map((g) => { try { return globToRegExp(g); } catch { return null; } }).filter(Boolean);
    if (res.length && !files.some((f) => res.some((re) => re.test(f)))) return `${globs.join(', ')} matches no file`;
  }
  const named = String(entry.rule || '').match(/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]*\.[A-Za-z0-9]+/g) || [];
  const gone = named.find((p) => SAFE_PATH(p) && !fs.existsSync(path.join(dir, p)));
  return gone ? `${gone} is gone` : '';
}

module.exports = { parse, isValid, met, projectFiles, staleReason };
