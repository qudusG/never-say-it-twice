#!/usr/bin/env node
'use strict';
// CLI Claude calls to keep project memory: nsit add | list

const store = require('../lib/store');

const USAGE = `usage:
  nsit add --rule "..." --why "..." --who user [--quote "..."] [--when ISO]
           [--paths "a/**,b/**"] [--tasks deploy,release] [--expires date:YYYY-MM-DD]
           [--block "<regex>" [--hard]] [--dir path]
  nsit list [--json] [--dir path]`;

function parse(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument: ${a}`);
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) opts[key] = true;
    else opts[key] = argv[++i];
  }
  return opts;
}

const csv = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

function main(argv) {
  const [cmd, ...rest] = argv;
  const o = parse(rest);
  if (cmd === 'add') {
    const e = store.add(o.dir, {
      rule: o.rule,
      why: o.why,
      source: { who: o.who, when: o.when, quote: o.quote },
      scope: { paths: csv(o.paths), tasks: csv(o.tasks) },
      expires: typeof o.expires === 'string' ? o.expires : null,
      block: typeof o.block === 'string' ? { pattern: o.block, hard: o.hard === true } : null,
    });
    console.log(`saved ${e.id}: ${e.rule}`);
  } else if (cmd === 'list') {
    const entries = store.active(o.dir);
    if (o.json) return console.log(JSON.stringify(entries, null, 2));
    if (!entries.length) return console.log('no entries');
    for (const e of entries) {
      const scope = [...e.scope.paths, ...e.scope.tasks.map((t) => `task:${t}`)].join(', ') || 'everywhere';
      const block = !e.block ? '' : e.block.hard ? '  (blocked)' : `  (blocked after ${store.BLOCK_AT - (e.violations || 0)} more)`;
      console.log(`${e.id}  ${e.rule}  [${scope}]${block}`);
    }
  } else {
    console.error(USAGE);
    process.exitCode = 1;
  }
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(`nsit: ${err.message}`);
  process.exitCode = 1;
}
