#!/usr/bin/env node
'use strict';
// PreCompact: before the conversation is summarised, keep the user's decision-like messages
// (redacted quotes only) as candidates in state.json. SessionStart after the compaction asks
// Claude to save the ones not stored yet, so a decision is not lost in the summary.

const fs = require('fs');
const store = require('../lib/store');
const state = require('../lib/state');
const { detect } = require('./user-prompt');
const { run } = require('../lib/hookio');

const MAX_BYTES = 2 * 1024 * 1024;

// Text the user typed (not tool results), from the last MAX_BYTES of a JSONL transcript.
function userTexts(file) {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(Math.min(size, MAX_BYTES));
  try { fs.readSync(fd, buf, 0, buf.length, size - buf.length); } finally { fs.closeSync(fd); }
  const out = [];
  for (const line of buf.toString('utf8').split('\n')) {
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const msg = rec && rec.type === 'user' && rec.message;
    if (!msg || msg.role !== 'user') continue;
    if (typeof msg.content === 'string') out.push(msg.content);
    else if (Array.isArray(msg.content)) {
      for (const part of msg.content) if (part && part.type === 'text' && typeof part.text === 'string') out.push(part.text);
    }
  }
  return out;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function context(input) {
  const file = input && typeof input.transcript_path === 'string' && input.transcript_path;
  if (!file || !fs.existsSync(file)) return '';
  const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  let saved = [];
  try { saved = store.active(dir).map((e) => norm(e.source && e.source.quote)); } catch { saved = []; }
  const data = state.load(dir);
  const known = new Set([...saved, ...data.candidates.map((c) => norm(c.quote))]);
  const when = new Date().toISOString();
  let added = 0;
  for (const text of userTexts(file)) {
    const quote = detect(text);
    if (!quote || known.has(norm(quote))) continue;
    known.add(norm(quote));
    data.candidates.push({ quote, when });
    added++;
  }
  if (added) state.save(dir, data);
  return ''; // nothing to say now; SessionStart (source: compact) brings them back
}

if (require.main === module) run('PreCompact', context);

module.exports = { userTexts, context };
