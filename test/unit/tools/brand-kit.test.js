// Feybon's logo files, the site's symbol and the site's share card stay what their sources say.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const LOGO = path.join(ROOT, 'design', 'logo');
const PUBLIC = path.join(ROOT, 'docs', 'public');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

test('no Feybon logo file holds live text, whose look depends on the viewer\'s fonts', () => {
  const files = [LOGO, PUBLIC].flatMap(dir => fs.readdirSync(dir).filter(f => /^feybon-.*\.svg$/.test(f)).map(f => path.join(dir, f)));
  assert.ok(files.length >= 8, 'found the logo files');
  const live = files.filter(f => /<text|font-family/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(ROOT, f));
  assert.deepEqual(live, []);
});

test('the logo files are what generate.py draws, in design/logo and on the site', () => {
  const made = JSON.parse(execFileSync('python3', ['-c', `import sys, json; sys.path.insert(0, sys.argv[1])
from generate import build, lockup
print(json.dumps({"feybon-mark.svg": build(), "feybon-mark-min.svg": build(minimal=True), "feybon-lockup.svg": lockup("light"), "feybon-lockup-dark.svg": lockup("dark")}))`, LOGO], { encoding: 'utf8' }));
  for (const [f, svg] of Object.entries(made)) for (const dir of [LOGO, PUBLIC]) assert.equal(read(dir, f), svg, path.relative(ROOT, path.join(dir, f)));
});

test('beside the name, the symbol\'s middle is on the capital F\'s middle, two dots away, with nothing cut off', () => {
  for (const f of ['feybon-lockup.svg', 'feybon-lockup-dark.svg']) {
    const svg = read(LOGO, f);
    const num = re => svg.match(re).slice(1).map(Number);
    const [w, h] = num(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const [gx, gy, k] = num(/<g transform="translate\((-?[\d.]+) (-?[\d.]+)\) scale\(([\d.]+)\)"/);
    const [nx, baseline] = num(/<path transform="translate\(([\d.]+) ([\d.]+)\)"/);
    const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.1, // the drawing's own rounding
      `${f}: ${what}: ${a.toFixed(2)}, wanted ${b.toFixed(2)}`);
    const circles = dots(svg).filter(d => !/#(?:FAF7F2|15110D)$/.test(d)).map(d => d.split(',').map(Number)); // not the ground-colored rings
    const xs = circles.map(([x, , r]) => [gx + (x - r) * k, gx + (x + r) * k]), ys = circles.map(([, y, r]) => [gy + (y - r) * k, gy + (y + r) * k]);
    const [left, right, top, bottom] = [Math.min(...xs.flat()), Math.max(...xs.flat()), Math.min(...ys.flat()), Math.max(...ys.flat())];
    const name = svg.match(/<path transform="[^"]+" fill="[^"]+" d="([^"]+)"/)[1];
    // The F is the first letter: its outline starts on its flat top and its lowest point is the baseline.
    const capTop = Number(name.match(/^M[\d.]+ (-?[\d.]+)/)[1]);
    near((top + bottom) / 2, baseline + capTop / 2, 'the symbol\'s middle against the F\'s');
    const { bounds: [x0, , x1, y1] } = JSON.parse(read(LOGO, 'source', 'wordmark.json'));
    near(bottom - top, 62 / 49 * -capTop, 'the symbol\'s height against the F\'s');
    const dot = 16 * k;
    near(nx + x0 - right, 2 * dot, 'the gap');
    near(left, dot, 'clear space left');
    near(top, dot, 'clear space above');
    near(w - (nx + x1), dot, 'clear space right');
    near(h - (baseline + y1), dot, 'clear space below');
  }
});

/** The dots of a drawing as "cx,cy,r,color", without the gap circles around them. */
const dots = text => [...text.matchAll(/<circle [^>]+>/g)].map(m => m[0]).filter(c => /(?:fill|stroke)="#/.test(c) && !/class="halo"/.test(c))
  .map(c => ['cx', 'cy', 'r'].map(a => Number(c.match(new RegExp(` ${a}="([\\d.]+)"`))[1]).toFixed(1)).concat(c.match(/(?:fill|stroke)="(#\w+)"/)[1]).join());

test('the site\'s symbol and the Studio\'s have the logo\'s dots, and the site\'s lines take the page\'s color', () => {
  const logo = dots(read(LOGO, 'feybon-mark-min.svg'));
  assert.equal(logo.length, 6);
  const site = read(ROOT, 'docs', 'src', 'components', 'site', 'BrandMark.tsx');
  assert.deepEqual(dots(site), logo);
  assert.deepEqual(dots(read(ROOT, 'docs', 'src', 'components', 'studio', 'FeybonMark.tsx')), logo);
  assert.match(site, /<path className="brand-bond"/);
  // The phone menu draws the header's symbol by its id: without the id it would be blank.
  const id = read(ROOT, 'docs', 'src', 'components', 'site', 'NavActions.tsx').match(/<use href="#([\w-]+)"/)[1];
  assert.ok(read(ROOT, 'docs', 'src', 'components', 'site', 'SiteHeader.astro').includes(` id="${id}" />`));
  assert.match(read(ROOT, 'docs', 'src', 'styles', 'native-widgets.css'), /\.brand-bond\s*\{\s*fill: var\(--brand-bond\);/);
});

test('the site\'s line color is navy on a light surface and sky on a dark one, in every palette and mode', () => {
  const { paletteCss } = require('../../../tools/build-docs-portal');
  const blocks = paletteCss().match(/color-scheme:(?:light|dark);--brand-bond:#\w+/g);
  assert.ok(blocks?.length > 20);
  for (const b of blocks) assert.ok(b === 'color-scheme:light;--brand-bond:#003D66' || b === 'color-scheme:dark;--brand-bond:#4FA8DA', b);
});

test('the share card was made from today\'s logo, address and slides', () => {
  const { OUT, sourceHash, stampOf } = require('../../../tools/make-og-card');
  assert.equal(stampOf(fs.readFileSync(OUT)), sourceHash(), 'run: npm run build && node tools/make-og-card.js');
});
