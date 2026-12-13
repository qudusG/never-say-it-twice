#!/usr/bin/env node
'use strict';
// PreToolUse: just before a tool touches a file, show the rules scoped to that file's path.
// Only adds context; never denies (blocking comes in Step 5). Writes nothing to disk.

const store = require('../lib/store');
const { toRel, matchPaths } = require('../lib/scope');
const { redact } = require('../lib/secrets');
const { run, formatRules } = require('../lib/hookio');

const MAX_BASH_PATHS = 20;

// Words in a shell command that look like file paths: contain a slash or end in an extension.
function bashPaths(command) {
  if (typeof command !== 'string') return [];
  return command
    .split(/[\s;|&<>()]+/)
    .map((w) => w.replace(/^['"]|['"]$/g, ''))
    .filter((w) => w && !w.startsWith('-') && !/^\w+:\/\//.test(w) && (/[\\/]/.test(w) || /\.\w{1,8}$/.test(w)))
    .slice(0, MAX_BASH_PATHS);
}

function targets(input) {
  const t = (input && input.tool_input) || {};
  if (input.tool_name === 'Bash') return bashPaths(t.command);
  return [t.file_path, t.notebook_path, t.path].filter((p) => typeof p === 'string');
}

function context(input) {
  if (!input || typeof input !== 'object') return '';
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const rels = targets(input).map((p) => toRel(p, dir)).filter(Boolean);
  if (!rels.length) return '';
  const hits = store.active(dir).filter((e) => rels.some((r) => matchPaths(e, r)));
  const lines = formatRules(hits);
  if (!lines.length) return '';
  const where = redact(rels.slice(0, 3).join(', '));
  return [`Project memory (never-say-it-twice): rules for ${where}. Follow them.`, ...lines].join('\n');
}

if (require.main === module) run('PreToolUse', context);

module.exports = { bashPaths, context };
