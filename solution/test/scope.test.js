'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { toRel, globToRegExp, matchPaths, matchTasks } = require('../lib/scope');

const entry = (paths = [], tasks = []) => ({ scope: { paths, tasks } });

test('toRel: POSIX and Windows paths become project-relative with forward slashes', () => {
  assert.equal(toRel('/home/me/proj/api/x.js', '/home/me/proj'), 'api/x.js');
  assert.equal(toRel('C:\\Users\\me\\proj\\api\\x.js', 'C:\\Users\\me\\proj'), 'api/x.js');
  assert.equal(toRel('c:/users/me/proj/api/x.js', 'C:\\Users\\me\\proj\\'), 'api/x.js');
  assert.equal(toRel('api\\x.js', '/any'), 'api/x.js');
  assert.equal(toRel('./api/x.js', '/any'), 'api/x.js');
});

test('toRel: paths outside the project give an empty string', () => {
  assert.equal(toRel('/home/me/other/api/x.js', '/home/me/proj'), '');
  assert.equal(toRel('/home/me/project2/x.js', '/home/me/proj'), '');
  assert.equal(toRel('../x.js', '/home/me/proj'), '');
  assert.equal(toRel('', '/p'), '');
  assert.equal(toRel(42, '/p'), '');
});

test('globs: **, *, ?, {a,b} and bare file patterns', () => {
  const m = (g, p) => globToRegExp(g).test(p);
  assert.ok(m('api/**', 'api/x.js'));
  assert.ok(m('api/**', 'api/v1/deep/x.js'));
  assert.ok(!m('api/**', 'tests/x.js'));
  assert.ok(!m('api/**', 'myapi/x.js'));
  assert.ok(m('src/**/*.ts', 'src/a.ts'));
  assert.ok(m('src/**/*.ts', 'src/a/b/c.ts'));
  assert.ok(!m('src/*.ts', 'src/a/b.ts'));
  assert.ok(m('*.sql', 'db/migrations/001.sql'));
  assert.ok(m('file?.js', 'file1.js'));
  assert.ok(m('{api,web}/**', 'web/index.js'));
  assert.ok(m('./api/', 'api/x.js'));
  assert.ok(!m('a.js', 'aXjs'));
});

test('matchPaths needs a scoped path that matches', () => {
  assert.ok(matchPaths(entry(['api/**']), 'api/x.js'));
  assert.ok(!matchPaths(entry(['api/**']), 'tests/x.js'));
  assert.ok(!matchPaths(entry([]), 'api/x.js'));
  assert.ok(!matchPaths(entry(['api/**']), ''));
  assert.ok(!matchPaths({}, 'api/x.js'));
});

test('matchTasks: whole words, any case', () => {
  assert.ok(matchTasks(entry([], ['deploy']), 'Please Deploy to staging'));
  assert.ok(matchTasks(entry([], ['release notes']), 'write the release notes.'));
  assert.ok(matchTasks(entry([], ['c++']), 'fix the C++ build'));
  assert.ok(!matchTasks(entry([], ['api']), 'make it rapid'));
  assert.ok(!matchTasks(entry([], ['deploy']), 'fix the parser'));
  assert.ok(!matchTasks(entry([], []), 'deploy'));
  assert.ok(!matchTasks(entry([], ['deploy']), null));
});
