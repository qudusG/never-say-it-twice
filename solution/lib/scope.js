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

module.exports = { toRel, globToRegExp, matchPaths, matchTasks };
