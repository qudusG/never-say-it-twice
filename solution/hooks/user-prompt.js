#!/usr/bin/env node
'use strict';
// UserPromptSubmit: spot a decision in the user's message and ask Claude to save it.
// Writes nothing to disk; the quote is redacted before it is printed.

const { redact, hasSecret } = require('../lib/secrets');
const { run, nsitCommand } = require('../lib/hookio');

const MAX_QUOTE = 120;

const PATTERNS = [
  /\bfrom now on\b/i,
  /\bgoing forward\b/i,
  // "Always ...", "we never ...", "please always ..." but not "it always crashes" or "never mind".
  /(?:^|\b(?:we|you|please|should|must|let'?s|to)\s+)(?:always|never)\s+(?!mind\b)\w/i,
  /\bwe(?:'ve| have)?\s+(?:decided|agreed)\b/i,
  /\buse\s+\S+(?:\s+\S+){0,3}\s+instead of\s+\S+/i,
  /\buse\s+\S+,?\s+not\s+\S+/i,
  /\b(?:don'?t|do not)\s+use\b/i,
  /\bremember (?:that|this)\b/i,
];

const sentences = (text) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

// Returns the first sentence that reads like a decision (redacted, shortened), or ''.
function detect(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim()) return '';
  const hit = sentences(redact(prompt)).find((s) => !s.endsWith('?') && PATTERNS.some((re) => re.test(s)));
  if (!hit) return '';
  let quote = hit.replace(/"/g, "'");
  if (quote.length > MAX_QUOTE) quote = quote.slice(0, MAX_QUOTE - 1).trimEnd() + '…';
  return hasSecret(quote) ? '' : quote;
}

function context(input) {
  const quote = detect(input && input.prompt);
  if (!quote) return '';
  return [
    `Project memory (never-say-it-twice): the user's message looks like a project decision: "${quote}"`,
    'If it is a lasting rule for this project, save it before you go on:',
    `  ${nsitCommand()} add --rule "<short rule>" --why "<their reason>" --who user --quote "${quote}"`,
    'Add --paths "glob" or --tasks word if it only applies to part of the project.',
    'If they gave no reason, ask for one; do not invent it. Never put a secret in any field.',
    'If it is not a lasting rule, ignore this.',
  ].join('\n');
}

if (require.main === module) run('UserPromptSubmit', context);

module.exports = { detect, context };
