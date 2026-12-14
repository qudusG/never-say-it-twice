'use strict';
// Shared plumbing for hook scripts: read the event JSON, print extra context, never crash.

const fs = require('fs');
const path = require('path');
const { redact } = require('./secrets');

function readInput() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function pluginRoot() {
  return process.env.CLAUDE_PLUGIN_ROOT || path.join(__dirname, '..');
}

// How Claude should call the CLI, as one quoted command.
function nsitCommand() {
  return `node "${path.join(pluginRoot(), 'bin', 'nsit.js').replace(/\\/g, '/')}"`;
}

const MAX_ENTRIES = 15;
const MAX_CHARS = 2000;

function ruleLine(e) {
  const day = String(e.source.when || '').slice(0, 10);
  return redact(`- ${e.rule} — why: ${e.why} (${e.source.who}${day ? ', ' + day : ''}) [${e.id}]`);
}

// One line per rule, newest kept, capped in count and size.
function formatRules(entries) {
  const lines = [];
  let size = 0;
  for (const e of entries.slice(-MAX_ENTRIES)) {
    const l = ruleLine(e);
    if (size + l.length > MAX_CHARS) break;
    lines.push(l);
    size += l.length;
  }
  return lines;
}

// A hook body returns '' (say nothing), a string (extra context) or {deny: reason} (PreToolUse only).
function emit(event, out) {
  if (!out) return;
  const extra = typeof out === 'string'
    ? { additionalContext: out }
    : out.deny ? { permissionDecision: 'deny', permissionDecisionReason: redact(String(out.deny)) } : null;
  if (!extra) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, ...extra } }) + '\n');
}

// Runs a hook body; any error means "say nothing" so a session is never broken.
function run(event, body) {
  try {
    const input = readInput();
    // post-tool.js serves PostToolUseFailure too: answer with the event that called it.
    const name = event === 'PostToolUse' && input.hook_event_name === 'PostToolUseFailure' ? 'PostToolUseFailure' : event;
    emit(name, body(input));
  } catch {
    // stay silent
  }
  process.exitCode = 0;
}

module.exports = { readInput, nsitCommand, formatRules, emit, run };
