#!/usr/bin/env node
'use strict';
// CLI Claude calls to keep project memory: nsit add | list | expire | tidy

const store = require('../lib/store');

const USAGE = `usage:
  nsit add --rule "..." --why "..." --who user [--quote "..."] [--when ISO]
           [--paths "a/**,b/**"] [--tasks deploy,release] [--expires date:YYYY-MM-DD|tag:v2|merged:branch|file:path|nofile:path]
           [--block "<regex>" [--hard]] [--replaces <id>] [--distinct] [--dir path]
  nsit list [--json] [--dir path]
  nsit expire <id> [--why "..."] [--dir path]
  nsit tidy [--dry-run] [--dir path]`;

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
  const id = cmd === 'expire' && rest[0] && !rest[0].startsWith('--') ? rest.shift() : null;
  const o = parse(rest);
  if (cmd === 'add') {
    const e = store.add(o.dir, {
      rule: o.rule,
      why: o.why,
      source: { who: o.who, when: o.when, quote: o.quote },
      scope: { paths: csv(o.paths), tasks: csv(o.tasks) },
      expires: typeof o.expires === 'string' ? o.expires : null,
      block: typeof o.block === 'string' ? { pattern: o.block, hard: o.hard === true } : null,
    }, undefined, { replaces: typeof o.replaces === 'string' ? o.replaces : null, distinct: o.distinct === true });
    console.log(`saved ${e.id}: ${e.rule}${e.supersedes ? ` (replaces ${e.supersedes})` : ''}`);
  } else if (cmd === 'expire') {
    if (!id) throw new Error('expire needs an id, e.g. nsit expire m3');
    const e = store.expire(o.dir, id, typeof o.why === 'string' ? o.why : 'ended by hand');
    if (!e) throw new Error(`no entry ${id}`);
    console.log(`expired ${e.id}: ${e.rule}`);
  } else if (cmd === 'tidy') {
    const r = store.tidy(o.dir, new Date(), { dryRun: o['dry-run'] === true });
    const lines = [
      ...r.merged.map(([keep, drop]) => `merged ${drop} into ${keep} (same rule)`),
      ...r.removed.map((id) => `removed ${id} (ended more than 30 days ago)`),
      ...r.similar.map(([a, b]) => `check ${a} and ${b}: they look alike; replace one with nsit add --replaces, or expire one`),
    ];
    if (r.active > r.max) lines.push(`${r.active} active rules (more than ${r.max}): expire the ones that no longer matter`);
    if (lines.length && o['dry-run']) lines.unshift('(dry run, nothing changed)');
    console.log(lines.length ? lines.join('\n') : `clean: ${r.active} active rules`);
  } else if (cmd === 'list') {
    const entries = store.active(o.dir);
    if (o.json) return console.log(JSON.stringify(entries, null, 2));
    if (!entries.length) return console.log('no entries');
    for (const e of entries) {
      const scope = [...e.scope.paths, ...e.scope.tasks.map((t) => `task:${t}`)].join(', ') || 'everywhere';
      const block = !e.block ? '' : e.block.hard ? '  (blocked)' : `  (blocked after ${store.BLOCK_AT - (e.violations || 0)} more)`;
      const until = e.expires ? `  (until ${e.expires})` : '';
      console.log(`${e.id}  ${e.rule}  [${scope}]${until}${block}\n    why: ${e.why}`);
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
