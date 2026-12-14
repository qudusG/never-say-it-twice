'use strict';
// Decides where a rule applies: path globs (Windows or POSIX paths) and task keywords.

const path = require('path');

const slash = (p) => String(p).replace(/\\/g, '/');

// Path relative to the project with forward slashes, or '' if it is outside the project.
function toRel(file, projectDir) {
  if (typeof file !== 'string' || !file.trim()) return '';
  let f = slash(file.trim());
  const root = slash(projectDir || '').replace(/\/+$/, '');
  const isAbs = /^[A-Za-z]:\//.test(f) || f.startsWith('/');
  if (isAbs) {
    if (!root) return '';
    const win = /^[A-Za-z]:\//.test(root);
    const [a, b] = win ? [f.toLowerCase(), root.toLowerCase()] : [f, root];
    if (a !== b && !a.startsWith(b + '/')) return '';
    f = f.slice(root.length + 1);
  }
  f = path.posix.normalize(f.replace(/^\.\//, ''));
  return f === '.' || f.startsWith('../') || f === '..' ? '' : f;
}

const reEscape = (s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&');

// Glob to RegExp: ** any folders, * and ? within one name, {a,b} alternatives.
function globToRegExp(glob) {
  let g = slash(glob).trim().replace(/^\.?\//, '');
  if (!g.includes('/')) g = '**/' + g;
  if (g.endsWith('/')) g += '**';
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      i++;
      if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = g.indexOf('}', i);
      if (end < 0) { re += '\\{'; continue; }
      re += '(?:' + g.slice(i + 1, end).split(',').map(reEscape).join('|') + ')';
      i = end;
    } else re += reEscape(c);
  }
  return new RegExp('^' + re + '$');
}

function matchPaths(entry, relPath) {
  const globs = (entry && entry.scope && entry.scope.paths) || [];
  if (!relPath || !globs.length) return false;
  return globs.some((g) => {
    try { return globToRegExp(g).test(relPath); } catch { return false; }
  });
}

function matchTasks(entry, prompt) {
  const tasks = (entry && entry.scope && entry.scope.tasks) || [];
  if (typeof prompt !== 'string' || !tasks.length) return false;
  const text = prompt.toLowerCase();
  return tasks.some((t) => {
    const word = String(t).toLowerCase().trim();
    return word && new RegExp(`(?:^|[^a-z0-9_])${reEscape(word)}(?:$|[^a-z0-9_])`).test(text);
  });
}

const MAX_BASH_PATHS = 20;
const MAX_TEXT = 20000;

// Words in a shell command that look like file paths: contain a slash or end in an extension.
function bashPaths(command) {
  if (typeof command !== 'string') return [];
  return command
    .split(/[\s;|&<>()]+/)
    .map((w) => w.replace(/^['"]|['"]$/g, ''))
    .filter((w) => w && !w.startsWith('-') && !/^\w+:\/\//.test(w) && (/[\\/]/.test(w) || /\.\w{1,8}$/.test(w)))
    .slice(0, MAX_BASH_PATHS);
}

const strs = (...v) => v.flat().filter((s) => typeof s === 'string' && s);

// What a tool call touches: project-relative paths, and texts (command or new file content).
function toolTargets(input, projectDir) {
  const t = (input && typeof input === 'object' && input.tool_input) || {};
  if (typeof t !== 'object') return { paths: [], texts: [] };
  if (input.tool_name === 'Bash') {
    return { paths: bashPaths(t.command).map((p) => toRel(p, projectDir)).filter(Boolean), texts: strs(t.command) };
  }
  const edits = Array.isArray(t.edits) ? t.edits.map((e) => e && e.new_string) : [];
  return {
    paths: strs(t.file_path, t.notebook_path, t.path).map((p) => toRel(p, projectDir)).filter(Boolean),
    texts: strs(t.content, t.new_string, t.new_source, edits),
  };
}

// True if the call breaks the entry's block pattern (only inside the entry's paths, if it has any).
function matchBlock(entry, targets) {
  const pattern = entry && entry.block && entry.block.pattern;
  if (typeof pattern !== 'string' || !pattern) return false;
  let re;
  try { re = new RegExp(pattern); } catch { return false; }
  const scoped = entry.scope && entry.scope.paths && entry.scope.paths.length;
  if (scoped && targets.paths.length && !targets.paths.some((p) => matchPaths(entry, p))) return false;
  return [...targets.texts, ...targets.paths].some((s) => re.test(s.slice(0, MAX_TEXT)));
}

module.exports = { toRel, globToRegExp, matchPaths, matchTasks, bashPaths, toolTargets, matchBlock };
