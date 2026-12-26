#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
/**
 * `npm run oracle`: the fleet's one view of its work (tools/oracle-core.mjs).
 *
 *   npm run oracle -- pass                  the pass: overlaps, duplicate goals, stale plans, superseded
 *                                           work, expired facts, gates opened (~25 lines)
 *   npm run oracle -- ledger                one block per line of work: goal, sessions, PRs, files,
 *                                           waits on, unblocks, needed by. Built fresh, never committed
 *   npm run oracle -- pass --all | ledger --all   every open PR, not only those pushed this week
 *   npm run oracle -- prior "<words>"       where earlier work on these words is written down: decision
 *                                           notes, the capabilities list, follow-ups, closed PRs
 *
 * `pass` and `ledger` read GitHub through tools/cc-query.mjs, the command center's `/oracle` word, with
 * no sessions: lines then come from the living comments alone. The command center passes its sessions
 * in a snapshot (the /oracle skill). `prior` reads the repo's files and one GitHub search.
 * Exit: 0 printed · 2 bad arguments · 3 gh failed.
 * Contract: engineering/workflow/fleet.md §🔮 Oracle.
 */
import { fileURLToPath } from 'node:url';
import { priorHits } from './oracle-core.mjs';

const { resolveRepo } = createRequire(import.meta.url)('./lib/repo-slug.js');

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);

/** The files `prior` reads: generated indexes when built, the source notes otherwise. */
function localSources() {
  const out = [];
  const read = (file) => {
    try {
      return fs.readFileSync(path.join(ROOT, file), 'utf8');
    } catch {
      return null;
    }
  };
  // The capabilities list is one table per page: each row is its own source, so a hit names one tool.
  let pages = [];
  try {
    pages = fs.readdirSync(path.join(ROOT, 'dist/engineering/capabilities')).filter((n) => n.endsWith('.md'));
  } catch {
    // Not built: `prior` still reads the notes below.
  }
  for (const page of pages) {
    const file = `dist/engineering/capabilities/${page}`;
    const text = read(file);
    if (text) for (const row of text.split('\n').filter((l) => /^\| [`*]/.test(l))) out.push({ name: `${file}: ${row.split('|')[1]?.trim()}`, text: row });
  }
  for (const dir of ['engineering/decisions', 'followups.d']) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(ROOT, dir), { recursive: true }).filter((n) => String(n).endsWith('.md'));
    } catch {
      continue;
    }
    for (const n of names) {
      const text = read(path.join(dir, String(n)));
      if (text) out.push({ name: `${dir}/${n}`, text });
    }
  }
  return out;
}

function prior(words) {
  const hits = priorHits(localSources(), words);
  // Closed PRs whose title or body holds the words: one search call.
  const q = `repo:${resolveRepo()} is:pr is:closed ${words}`;
  const r = spawnSync('gh', ['api', '-X', 'GET', 'search/issues', '-f', `q=${q}`, '-f', 'per_page=10', '--jq', '.items[] | "#\\(.number)\\t\\(.title)"'], { encoding: 'utf8', timeout: 30_000 });
  const prs = r.status === 0 ? r.stdout.trim().split('\n').filter(Boolean) : null;
  const out = [`PRIOR WORK — "${words}"`, `files (${hits.length})`];
  for (const h of hits.slice(0, 15)) out.push(`  ${h.name}`, `    ${h.line}`);
  if (hits.length > 15) out.push(`  … ${hits.length - 15} more`);
  if (!hits.length) out.push('  none');
  out.push(`closed PRs (${prs ? prs.length : '?'})`);
  if (!prs) out.push(`  not read: gh search failed (${(r.stderr || r.error?.code || '').trim().split('\n')[0]})`);
  else if (!prs.length) out.push('  none');
  for (const p of prs || []) out.push(`  ${p.replaceAll('\t', ' ')}`);
  return out.join('\n');
}

if (cmd === 'prior') {
  const words = rest.join(' ').trim();
  if (!words) {
    console.error('oracle: prior needs words, e.g. npm run oracle -- prior "stylesheet loader"');
    process.exit(2);
  }
  console.log(prior(words));
} else if (cmd === 'pass' || cmd === 'ledger') {
  // `--all` widens both to every open PR, not only those pushed this week.
  const all = rest.includes('--all') ? ['all'] : [];
  const snap = JSON.stringify({ now: new Date().toISOString(), sessions: [] });
  try {
    const words = ['oracle', ...(cmd === 'ledger' ? ['ledger'] : []), ...all];
    process.stdout.write(execFileSync(process.execPath, [path.join(ROOT, 'tools', 'cc-query.mjs'), '--snapshot', '-', ...words], { input: snap, encoding: 'utf8', timeout: 300_000 }));
  } catch (err) {
    console.error(`oracle: ${String(err.stderr || err.message).trim().split('\n')[0]}`);
    process.exit(3);
  }
} else {
  console.error('usage: npm run oracle -- pass | ledger | prior "<words>"');
  process.exit(2);
}
