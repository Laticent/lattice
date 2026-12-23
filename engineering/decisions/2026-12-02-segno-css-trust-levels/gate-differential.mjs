#!/usr/bin/env node
/**
 * gate-differential — `gateCss` and `gateThemeCss` on this tree against the same gates in another tree (the base branch),
 * over every tracked sheet under palettes/ and lib/ plus a seeded corpus of hostile mutations. The build PR for
 * `checkCss` claims the gates refuse what they refused before, plus the count check: this prints every finding that
 * differs once the two new rules (`css-count`, `css-depth`) and the new `check` field are set aside. Findings are
 * compared IN ORDER: the first one is the message an import refusal shows.
 *
 *   git archive origin/main lib | tar -x -C /tmp/base && ln -s "$PWD/node_modules" /tmp/base/node_modules
 *   node engineering/decisions/2026-12-02-segno-css-trust-levels/gate-differential.mjs /tmp/base [seeds]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BASE = path.resolve(process.argv[2] ?? '');
const SEEDS = Number(process.argv[3] ?? 3000);
if (!fs.existsSync(path.join(BASE, 'lib/layout/gate.js'))) throw new Error('pass the base tree (a folder holding lib/)');
const require = createRequire(import.meta.url);
const now = { comp: require(path.join(ROOT, 'lib/layout/gate.js')), theme: require(path.join(ROOT, 'lib/palette/gate.js')) };
const was = { comp: require(path.join(BASE, 'lib/layout/gate.js')), theme: require(path.join(BASE, 'lib/palette/gate.js')) };

const files = execFileSync('git', ['ls-files', 'palettes/*.css', 'lib/*.css'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
const sheets = files.map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);

// Hostile fragments, spliced into shipped sheets at seeded offsets.
const BITS = [
  '@import url(//evil/x.css);', "@import 'ardesia';", '@imp\\6frt "x";', 'section.x{background:url(//evil/a)}', 'a{b:u\\72l(//e)}',
  'b{c:image-set("//e" 1x)}', 'c{d:-webkit-image-set(url(//e) 1x)}', '/* url( */', 'e{content:"url("}', 'f{g:url(#a")")}',
  '@property --q{syntax:"*";inherits:false}', '@page{margin:0}', '@keyframes spin{to{opacity:1}}', 'section.x ~ section{}',
  '.x{& + section{}}', '@scope (section.x){p{}}', 'g{--q:"https://e/y"}', 'h{i:expression(alert(1))}', 'j{k:-moz-binding:url(x)}',
  ':is('.repeat(40), '{'.repeat(40), '\\', '"', "'", '(', ')', '{', '}', ';', '/*', '*/', 'url(', 'image(', '@font-face{font-family:q}',
];
let s = 0x9e3779b9;
const rnd = (n) => ((s = (s * 1664525 + 1013904223) >>> 0) % n);
function* corpus() {
  for (const [f, css] of sheets) yield [f, css];
  for (let i = 0; i < SEEDS; i++) {
    let css = sheets[rnd(sheets.length)][1].slice(0, 4000);
    for (let k = 1 + rnd(4); k > 0; k--) { const at = rnd(css.length + 1); css = css.slice(0, at) + BITS[rnd(BITS.length)] + css.slice(at); }
    yield [`seed ${i}`, css];
  }
}
const norm = (fs_) => fs_.filter((f) => f.rule !== 'css-count' && f.rule !== 'css-depth').map(({ check, ...f }) => JSON.stringify(f));
const nameOf = (f) => (/\/([a-z][a-z0-9-]*)\.styles\.css$/.exec(f) ?? [])[1] ?? 'x';
let n = 0;
const diffs = [];
for (const [label, css] of corpus()) {
  n++;
  const name = nameOf(label);
  const a = norm(was.comp.gateCss(css, name).findings);
  const b = norm(now.comp.gateCss(css, name).findings);
  if (a.join('\n') !== b.join('\n')) diffs.push([label, 'gateCss', a.filter((x) => !b.includes(x)), b.filter((x) => !a.includes(x))]);
  const ta = norm(was.theme.gateThemeCss(css, { knownThemes: ['lattice', 'ardesia'] }).findings);
  const tb = norm(now.theme.gateThemeCss(css, { knownThemes: ['lattice', 'ardesia'] }).findings);
  if (ta.join('\n') !== tb.join('\n')) diffs.push([label, 'gateThemeCss', ta.filter((x) => !tb.includes(x)), tb.filter((x) => !ta.includes(x))]);
}
console.log(`${n} sheets (${sheets.length} tracked, ${n - sheets.length} seeded), ${diffs.length} that differ beyond css-count and css-depth`);
for (const [label, gate, gone, added] of diffs.slice(0, 20)) console.log(`\n${label} · ${gate}\n  gone:  ${gone.join('\n         ')}\n  added: ${added.join('\n         ')}`);
process.exit(diffs.length ? 1 : 0);
