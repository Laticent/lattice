#!/usr/bin/env node
/**
 * cli-packages-bench — a command-line render of one deck with 0, 5 and 20 installed component packages, timed. The CLI
 * re-gates every installed component before each render (`withInstalledComponents` → `refusePackage` → `gateCss`), so
 * this is where the trust checks' cost reaches a user who never opens the Studio (the decision note, § When the checks
 * run). Each package is a real shipped component sheet, renamed, so the gate reads real CSS of real sizes: the largest
 * sheets under lib/components and lib/plugins, in size order.
 *
 *   node engineering/decisions/2026-12-02-segno-css-trust-levels/cli-packages-bench.mjs [tree ...]
 *
 * Each `tree` is a checkout holding lattice.js (default: this one); pass the base branch's to compare. Prints the median
 * of RUNS renders per tree and package count, as a markdown table; the trees take turns each round. The deck renders to `.html`: no browser, so the
 * figure is the engine and the gates, not Chromium.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TREES = process.argv.slice(2).length ? process.argv.slice(2).map((t) => path.resolve(t)) : [ROOT];
const COUNTS = [0, 5, 20];
const RUNS = 7;

// The 20 largest component sheets, each renamed to its package name throughout.
const sheets = execFileSync('git', ['ls-files', 'lib/components/*.styles.css', 'lib/plugins/*.styles.css'], { cwd: ROOT, encoding: 'utf8' })
  .trim().split('\n')
  .map((f) => ({ f, size: fs.statSync(path.join(ROOT, f)).size }))
  .sort((a, b) => b.size - a.size)
  .slice(0, 20);

function store(n) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), `lattice-bench-${n}-`));
  for (let i = 0; i < n; i++) {
    const orig = path.basename(sheets[i].f).replace(/\.styles\.css$/, '');
    const name = `bench-pkg-${i}`;
    const dir = path.join(home, 'packages', 'component', name);
    fs.mkdirSync(dir, { recursive: true });
    const css = fs.readFileSync(path.join(ROOT, sheets[i].f), 'utf8').split(orig).join(name);
    fs.writeFileSync(path.join(dir, `${name}.manifest.json`), JSON.stringify({ name, type: 'component', format: 1 }));
    fs.writeFileSync(path.join(dir, `${name}.styles.css`), css);
    fs.writeFileSync(path.join(dir, `${name}.gallery.md`), `<!-- @meta{class=${name}} -->\n\n## ${name}\n`);
  }
  return home;
}

const deckDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-bench-deck-'));
const deck = path.join(deckDir, 'deck.md');
fs.writeFileSync(deck, '---\npalette: indaco\n---\n\n# One slide\n\nA paragraph.\n\n---\n\n<!-- @meta{class=bench-pkg-0} -->\n\n## Two\n');

const homes = Object.fromEntries(COUNTS.map((n) => [n, store(n)]));
// Interleaved: each round renders every tree and count once, so machine drift lands on every arm alike.
const times = new Map();
const key = (tree, n) => `${tree}\u0000${n}`;
for (let k = 0; k < RUNS + 1; k++) {
  for (const n of COUNTS) {
    for (const tree of TREES) {
      const t0 = process.hrtime.bigint();
      const r = spawnSync(process.execPath, [path.join(tree, 'lattice.js'), deck, path.join(deckDir, 'out.html')], { encoding: 'utf8', env: { ...process.env, LATTICE_HOME: homes[n] } });
      const t = Number(process.hrtime.bigint() - t0) / 1e6;
      if (r.status !== 0) throw new Error(`${tree} with ${n} packages failed: ${r.stderr.slice(0, 400)}`);
      if (k > 0) times.set(key(tree, n), [...(times.get(key(tree, n)) ?? []), t]); // round 0 warms the disk cache
    }
  }
}
const rows = [...times].map(([k, ms]) => {
  const [tree, n] = k.split('\u0000');
  ms.sort((a, b) => a - b);
  return { tree, n: Number(n), ms: ms[ms.length >> 1] };
});
console.log(`| Tree | 0 packages ms | 5 packages ms | 20 packages ms |\n|---|---|---|---|`);
for (const tree of TREES) {
  const at = (n) => Math.round(rows.find((r) => r.tree === tree && r.n === n).ms);
  console.log(`| ${path.relative(process.cwd(), tree) || '.'} | ${at(0)} | ${at(5)} | ${at(20)} |`);
}
console.log(`\nPackages: ${sheets.map((s) => `${path.basename(s.f)} (${Math.round(s.size / 1024)} KB)`).join(', ')}.`);
