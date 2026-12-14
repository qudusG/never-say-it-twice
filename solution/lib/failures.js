'use strict';
// Learning from failed commands: spot a failed Bash call, and a later different command that
// does the same job and works (npm test fails, pnpm test works).

const { redact, hasSecret } = require('./secrets');

const MAX_CMD = 300;
const MAX_ERROR = 160;

// Command as stored and compared: one line, single spaces, redacted, short. '' if unusable.
function normCmd(command) {
  if (typeof command !== 'string') return '';
  let c = redact(command.replace(/\s+/g, ' ').trim());
  if (c.length > MAX_CMD) c = c.slice(0, MAX_CMD - 1) + '…';
  return hasSecret(c) ? '' : c;
}

// First useful line of an error, redacted and short.
function errorLine(text) {
  if (typeof text !== 'string') return '';
  const line = redact(text).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const short = line.length > MAX_ERROR ? line.slice(0, MAX_ERROR - 1) + '…' : line;
  return hasSecret(short) ? '' : short;
}

const exitCodeOf = (r) => {
  if (!r || typeof r !== 'object') return null;
  for (const k of ['exit_code', 'exitCode', 'returnCode', 'code']) if (Number.isInteger(r[k])) return r[k];
  return null;
};

// For a Bash hook event: {failed, error, code}. Interrupted calls are neither failure nor success.
function outcome(input) {
  if (input.hook_event_name === 'PostToolUseFailure') {
    if (input.is_interrupt) return null;
    return { failed: true, error: errorLine(input.error), code: null };
  }
  const r = input.tool_response;
  if (r && typeof r === 'object' && r.interrupted) return null;
  const code = exitCodeOf(r);
  if (code !== null && code !== 0) {
    return { failed: true, error: errorLine((r.stderr || r.stdout || r.error || '')), code };
  }
  return { failed: false, error: '', code: 0 };
}

// The command without the wrapping Claude adds: "cd dir &&" in front, "2>&1" and "| tail -5" after.
function core(cmd) {
  if (typeof cmd !== 'string') return '';
  return cmd
    .replace(/^(\s*cd\s+\S+\s*&&\s*)+/, '')
    .replace(/\s*\|\s*(head|tail)\b[^|;&]*$/, '')
    .replace(/\s+\d?>&\d\b/g, '')
    .replace(/\s+\d?>\s*\/dev\/null\b/g, '')
    .trim();
}

const words = (cmd) => core(cmd).split(' ').filter((w) => w && !w.startsWith('-'));

// Different commands that do the same job: same last word ("npm test" / "pnpm test"),
// or most words shared ("npx jest api" / "npx vitest api").
function similar(a, b) {
  if (!a || !b || core(a) === core(b)) return false;
  const wa = words(a);
  const wb = words(b);
  if (!wa.length || !wb.length) return false;
  if (wa.length > 1 && wb.length > 1) {
    const [la, lb] = [wa[wa.length - 1], wb[wb.length - 1]];
    if (la === lb) return true;
    // Same tool, and one target extends the other: "npm test" / "npm run test:unit".
    const [short, long] = la.length <= lb.length ? [la, lb] : [lb, la];
    if (wa[0] === wb[0] && short.length >= 3 && /^[:._-]/.test(long.slice(short.length)) && long.startsWith(short)) return true;
  }
  const sa = new Set(wa);
  const shared = wb.filter((w) => sa.has(w)).length;
  return shared / Math.max(wa.length, wb.length) > 0.5;
}

module.exports = { normCmd, errorLine, outcome, similar, core };
