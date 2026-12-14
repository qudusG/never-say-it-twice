'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const state = require('../lib/state');
const { similar, normCmd, errorLine } = require('../lib/failures');

const ROOT = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-fl-'));

function hook(name, dir, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: ROOT };
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  return spawnSync(process.execPath, [path.join(ROOT, 'hooks', name)], { input: stdin, env, encoding: 'utf8' });
}
const ctx = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '');
const failed = (command, error = 'npm ERR! Missing script: "test"\nmore lines') =>
  ({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command }, error });
const failedExit = (command, stderr) =>
  ({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { exit_code: 1, stderr } });
const worked = (command) =>
  ({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: 'ok', stderr: '' } });

test('npm test fails, pnpm test works: Claude is asked to save the fix; the next session uses pnpm', () => {
  const dir = tmp();
  assert.equal(hook('post-tool.js', dir, failed('npm test')).stdout, '');
  assert.equal(state.load(dir).failures[0].cmd, 'npm test');
  assert.match(state.load(dir).failures[0].error, /Missing script/);

  const r = hook('post-tool.js', dir, worked('pnpm test'));
  assert.equal(r.status, 0, r.stderr);
  const c = ctx(r);
  assert.match(c, /`npm test` failed \(npm ERR! Missing script: "test"\), and `pnpm test` worked/);
  const add = c.match(/node "[^"]+" (add .*--who claude)/);
  assert.ok(add, c);
  assert.deepEqual(state.load(dir).failures, []);

  // Claude runs the suggested command; the next session starts with the rule.
  const args = add[1].match(/"[^"]*"|\S+/g).map((a) => a.replace(/^"|"$/g, ''));
  const saved = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'nsit.js'), ...args, '--dir', dir], { encoding: 'utf8' });
  assert.equal(saved.status, 0, saved.stderr);
  const start = ctx(hook('session-start.js', dir, { hook_event_name: 'SessionStart' }));
  assert.match(start, /Use pnpm test, not npm test — why: npm test fails: npm ERR! Missing script/);
});

test('parallel calls: the fix worked before the failure came in, Claude is still asked', () => {
  const dir = tmp();
  assert.equal(hook('post-tool.js', dir, worked('npm run test:unit')).stdout, '');
  const r = hook('post-tool.js', dir, failed('npm test'));
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.hookEventName, 'PostToolUseFailure');
  assert.match(ctx(r), /add --rule "Use npm run test:unit, not npm test" --why "npm test fails: npm ERR! Missing script/);
  assert.deepEqual(state.load(dir).failures, []);
});

test('the plugin\'s own nsit commands are never learned from or stored', () => {
  const dir = tmp();
  const nsit = (rule) => `node "/p/bin/nsit.js" add --rule "${rule}" --why "w" --who user --quote "q"`;
  assert.equal(hook('post-tool.js', dir, worked(nsit('Use pnpm, not npm'))).stdout, '');
  assert.equal(hook('post-tool.js', dir, failed(nsit('Use yarn instead of npm'), 'refused: similar to m1')).stdout, '');
  const s = state.load(dir);
  assert.deepEqual([s.failures, s.successes], [[], []]);
});

test('wrapping Claude adds (cd dir &&, 2>&1, | tail) is ignored', () => {
  const dir = tmp();
  hook('post-tool.js', dir, failed('cd /x/dummy && npm test 2>&1 | tail -20'));
  const c = ctx(hook('post-tool.js', dir, worked('cd /x/dummy && npm run test:unit 2>&1')));
  assert.match(c, /add --rule "Use npm run test:unit, not npm test"/);
  assert.ok(!similar('npm test 2>&1', 'npm run build 2>&1'));
});

test('a non-zero exit in PostToolUse counts as a failure too', () => {
  const dir = tmp();
  hook('post-tool.js', dir, failedExit('yarn build', 'error Command "build" not found.'));
  assert.equal(state.load(dir).failures[0].code, 1);
  assert.match(ctx(hook('post-tool.js', dir, worked('npm run build'))), /`yarn build` failed/);
});

test('re-running the same command after a fix, or an unrelated success, learns nothing', () => {
  const dir = tmp();
  hook('post-tool.js', dir, failed('npm test'));
  assert.equal(hook('post-tool.js', dir, worked('git status')).stdout, '');
  assert.equal(state.load(dir).failures.length, 1);
  assert.equal(hook('post-tool.js', dir, worked('npm test')).stdout, '');
  assert.equal(state.load(dir).failures.length, 0);
});

test('PreToolUse warns before a recently failed command is run again unchanged', () => {
  const dir = tmp();
  hook('post-tool.js', dir, failed('npm test'));
  const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
  assert.match(ctx(hook('pre-tool.js', dir, bash('npm  test'))), /`npm test` failed recently \(npm ERR! Missing script/);
  assert.equal(hook('pre-tool.js', dir, bash('pnpm test')).stdout, '');
});

test('similar: same job, different command', () => {
  assert.ok(similar('npm test', 'pnpm test'));
  assert.ok(similar('npx jest api', 'npx vitest api'));
  assert.ok(similar('yarn build', 'npm run build'));
  assert.ok(similar('npm test', 'npm run test:unit'));
  assert.ok(!similar('npm test', 'npm run testing'));
  assert.ok(!similar('npm test', 'yarn test:unit'));
  assert.ok(!similar('npm test', 'npm test'));
  assert.ok(!similar('npm install', 'npm test'));
  assert.ok(!similar('npm test', 'git status'));
  assert.ok(!similar('ls', 'pwd'));
});

test('a secret in a failed command or its error is never stored or printed', () => {
  const dir = tmp();
  const token = 'gh' + 'p_' + 'E'.repeat(36);
  hook('post-tool.js', dir, failed(`curl -H "Authorization: Bearer ${token}" api/x`, `401 for token ${token}`));
  const raw = fs.readFileSync(state.statePath(dir), 'utf8');
  assert.ok(!raw.includes(token));
  assert.match(raw, /\[secret\]/);
  const r = hook('post-tool.js', dir, worked('curl -H "Authorization: Bearer [secret]" api/x --retry 2'));
  assert.ok(!r.stdout.includes(token));
  assert.equal(normCmd(42), '');
  assert.equal(errorLine(undefined), '');
});

test('state keeps only the most recent failures', () => {
  const dir = tmp();
  const data = state.load(dir);
  for (let i = 0; i < 30; i++) data.failures.push({ cmd: `cmd${i}`, error: '', code: 1, when: '' });
  state.save(dir, data);
  const kept = state.load(dir).failures;
  assert.equal(kept.length, state.MAX_FAILURES);
  assert.equal(kept[kept.length - 1].cmd, 'cmd29');
});

test('bad input, interrupts and a broken state file stay silent', () => {
  const dir = tmp();
  const inputs = ['not json{', '', 'null', '[]', '{}',
    JSON.stringify({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'npm test' }, is_interrupt: true }),
    JSON.stringify({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 42 }, error: 'x' }),
    JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: 'npm test' })];
  for (const input of inputs) {
    const r = hook('post-tool.js', dir, input);
    assert.equal(r.status, 0, input);
    assert.equal(r.stdout, '', input);
  }
  assert.equal(fs.existsSync(state.statePath(dir)), false);

  fs.mkdirSync(path.dirname(state.statePath(dir)), { recursive: true });
  fs.writeFileSync(state.statePath(dir), '{broken');
  assert.equal(hook('pre-tool.js', dir, { tool_name: 'Bash', tool_input: { command: 'npm test' } }).stdout, '');
  assert.equal(hook('post-tool.js', dir, failed('npm test')).status, 0);
  assert.equal(state.load(dir).failures[0].cmd, 'npm test');
});
