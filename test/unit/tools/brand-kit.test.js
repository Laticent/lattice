// The brand kit (design/logo): its files are what the generator writes, and hold what the guide says.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const KIT = path.join(ROOT, 'design', 'logo');
const PUBLIC = path.join(ROOT, 'docs', 'public');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

test('every vector file is what generate.py writes', () => {
  execFileSync('python3', [path.join(KIT, 'generate.py'), '--check'], { stdio: 'pipe' });
});

test('the name is outlined: no Feybon logo file holds live text, whose look depends on the viewer\'s fonts', () => {
  const kit = fs.existsSync(path.join(KIT, 'svg')) ? fs.readdirSync(path.join(KIT, 'svg'), { recursive: true }).map(f => path.join(KIT, 'svg', f)) : [];
  const web = fs.readdirSync(PUBLIC).filter(f => /^feybon-/.test(f)).map(f => path.join(PUBLIC, f));
  const files = [...kit, ...web].filter(f => f.endsWith('.svg'));
  assert.ok(files.length >= 4, 'found the logo files');
  const live = files.filter(f => /<text|font-family/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(ROOT, f));
  assert.deepEqual(live, []);
});

test('the engine\'s built-in logo is still the kit\'s small adaptive symbol', () => {
  assert.equal(read(ROOT, 'lib', 'base', '_logo', 'feybon-mark-min.svg'), read(KIT, 'svg', 'feybon-mark-min.svg'));
});

/** Every path in the guide's text, with `@{1,2,3}x` written out. */
function guideFiles() {
  const found = [...read(KIT, 'README.md').matchAll(/`((?:svg|png|tokens)\/[^`\s]+\.\w+)`/g)].map(m => m[1]);
  return new Set(found.flatMap(f => (f.includes('{1,2,3}') ? [1, 2, 3].map(n => f.replace('{1,2,3}', n)) : [f])));
}

test('the guide names every file in the kit, and no file that is not there', () => {
  const onDisk = ['svg', 'png', 'tokens'].flatMap(dir => fs.readdirSync(path.join(KIT, dir), { recursive: true, withFileTypes: true })
    .filter(e => e.isFile()).map(e => path.relative(KIT, path.join(e.parentPath, e.name)).split(path.sep).join('/')));
  assert.deepEqual([...guideFiles()].sort(), onDisk.sort());
});

test('every picture and link in the guide exists, and every figure is shown', () => {
  const text = read(KIT, 'README.md');
  const links = [...text.matchAll(/\]\(([^)#:]+)\)/g)].map(m => m[1]);
  assert.deepEqual(links.filter(l => !fs.existsSync(path.join(KIT, l))), []);
  for (const f of fs.readdirSync(path.join(KIT, 'figures'))) assert.ok(links.includes(`figures/${f}`), `${f} is not in the guide`);
});

test('the guide\'s switch to the small symbol is the measured smallest size', () => {
  const { smallest } = JSON.parse(read(KIT, 'source', 'minsize.json'));
  const said = re => [...read(KIT, 'README.md').matchAll(re)].map(m => Number(m[1]));
  for (const [name, sizes] of [['mark', said(/[Uu]nder (\d+) px(?! wide)/g)], ['lockup', said(/[Uu]nder (\d+) px wide/g)]]) {
    assert.ok(sizes.length >= 2, name);
    assert.ok(sizes.every(s => s === smallest[name]), `guide says ${sizes}, measured ${smallest[name]}`);
  }
});

test('a PNG is the size its name says', () => {
  const size = f => { const b = fs.readFileSync(path.join(KIT, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const width = { 'feybon-mark': 128, 'feybon-mark-min': 32, 'feybon-tile': 128, 'feybon-lockup': 360, 'feybon-lockup-min': 120, 'feybon-wordmark': 240 };
  for (const f of guideFiles()) {
    if (!f.endsWith('.png')) continue;
    const [w, h] = size(f);
    const scaled = f.match(/\/(feybon-[a-z-]+?)-(?:on-light|on-dark|cream|night)@(\d)x/);
    const fixed = f.match(/-(\d+)x(\d+)\.png$/) || f.match(/-(\d+)(?:-maskable)?\.png$/);
    if (scaled) assert.equal(w, width[scaled[1]] * scaled[2], f);
    else assert.deepEqual([w, h], [Number(fixed[1]), Number(fixed[2] || fixed[1])], f);
  }
});

test('the kit\'s app icons and favicon are the site\'s own', () => {
  const same = { 'app/apple-touch-icon-180.png': 'icons/apple-touch-icon.png', 'app/icon-192.png': 'icons/icon-192.png', 'app/icon-512.png': 'icons/icon-512.png',
    'app/icon-512-maskable.png': 'icons/icon-512-maskable.png', 'favicon/favicon.ico': 'favicon.ico' };
  for (const [kit, web] of Object.entries(same)) assert.ok(fs.readFileSync(path.join(KIT, 'png', kit)).equals(fs.readFileSync(path.join(PUBLIC, web))), kit);
});

/** The circles of a drawing as "cx,cy,r,color", without the gap circles of the older drawings. */
const circles = text => [...text.matchAll(/<circle [^>]+>/g)].map(m => m[0]).filter(c => /fill="#|stroke="#/.test(c) && !/class="halo"/.test(c))
  .map(c => ['cx', 'cy', 'r'].map(a => Number(c.match(new RegExp(` ${a}="([\\d.]+)"`))[1]).toFixed(1)).concat((c.match(/(?:fill|stroke)="(#\w+)"/) || [])[1]).join());

test('beside the name, the symbol\'s middle is on the capital F\'s middle, two dots away, with one dot clear all around', () => {
  const { bounds: [x0, , x1, y1], path: name } = JSON.parse(read(KIT, 'source', 'wordmark.json'));
  // The F is the first letter: its outline starts on its flat top.
  const capTop = Number(name.match(/^M[\d.]+ (-?[\d.]+)/)[1]);
  const files = fs.readdirSync(path.join(KIT, 'svg'), { recursive: true }).filter(f => /lockup/.test(f));
  assert.equal(files.length, 10);
  for (const f of files) {
    const text = read(KIT, 'svg', f);
    const num = re => text.match(re).slice(1).map(Number);
    const [w, h] = num(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const [gx, gy, k] = num(/<g transform="translate\((-?[\d.]+) (-?[\d.]+)\) scale\(([\d.]+)\)"/);
    const [nx, baseline] = num(/<path transform="translate\(([\d.]+) ([\d.]+)\)"/);
    const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.1, // the drawing's own rounding
      `${f}: ${what}: ${a.toFixed(2)}, wanted ${b.toFixed(2)}`);
    const drawn = [...text.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map(m => m.slice(1).map(Number));
    const edges = (at, i) => drawn.flatMap(c => [at + (c[i] - c[2]) * k, at + (c[i] + c[2]) * k]);
    const [left, right, top, bottom] = [Math.min(...edges(gx, 0)), Math.max(...edges(gx, 0)), Math.min(...edges(gy, 1)), Math.max(...edges(gy, 1))];
    const dot = 2 * k * Math.min(...drawn.filter(([x, y]) => Math.hypot(x - 64, y - 64) > 1).map(c => c[2]));
    near((top + bottom) / 2, baseline + capTop / 2, 'the symbol\'s middle against the F\'s');
    near(bottom - top, (/min/.test(f) ? 70 : 62) / 49 * -capTop, 'the symbol\'s height against the F\'s');
    near(nx + x0 - right, 2 * dot, 'the gap');
    near(left, dot, 'clear space left');
    near(top, dot, 'clear space above');
    near(w - (nx + x1), dot, 'clear space right');
    near(h - (baseline + y1), dot, 'clear space below');
  }
});

test('the site\'s symbol is the kit\'s small symbol, with its lines in the page\'s own color', () => {
  const kit = read(KIT, 'svg', 'feybon-mark-min-on-light.svg');
  const site = read(ROOT, 'docs', 'src', 'components', 'site', 'BrandMark.tsx');
  assert.equal(site.match(/<path className="brand-bond" d="([^"]+)"/)[1], kit.match(/<path fill="#003D66" d="([^"]+)"/)[1]);
  assert.deepEqual(circles(site), circles(kit));
  assert.match(read(ROOT, 'docs', 'src', 'styles', 'native-widgets.css'), /\.brand-bond\s*\{\s*fill: var\(--brand-bond\);/);
});

test('a page that points to the header\'s symbol has the header on it', () => {
  const docs = (...p) => read(ROOT, 'docs', 'src', ...p);
  const id = docs('components', 'site', 'BrandLockup.tsx').match(/<use href="#([\w-]+)"/)[1];
  assert.ok(docs('components', 'site', 'BrandMark.tsx').includes(`<g id="${id}"`));
  assert.match(docs('components', 'site', 'SiteHeader.astro'), /<HeaderLogo /);
  for (const f of ['pages/index.astro', 'pages/features.astro', 'pages/comparison.astro', 'layouts/CatalogLayout.astro']) {
    assert.match(docs(f), /<BrandLockup /, f);
    assert.match(docs(f), /<SiteHeader /, f);
  }
});

test('the Studio\'s inline symbol has the kit\'s dots, lines and line colors', () => {
  const studio = read(ROOT, 'docs', 'src', 'components', 'studio', 'FeybonMark.tsx');
  const adaptive = read(KIT, 'svg', 'feybon-mark-min.svg');
  assert.deepEqual(circles(studio), circles(read(KIT, 'svg', 'feybon-mark-min-on-light.svg')));
  const lines = text => [...text.matchAll(/<line [^>]+>/g)].map(m => ['x1', 'y1', 'x2', 'y2'].map(a => Number(m[0].match(new RegExp(` ${a}="([\\d.]+)"`))[1])))
    .map(([a, b, c, d]) => [[a, b], [c, d]].sort().join(' ')).sort();
  assert.equal(lines(studio).length, 4);
  assert.deepEqual(lines(studio), lines(adaptive));
  assert.equal(studio.match(/strokeWidth="([\d.]+)" strokeLinecap/)[1], adaptive.match(/stroke-width[=:]"?([\d.]+)/)[1]);
  const { navy, sky } = JSON.parse(read(KIT, 'tokens', 'tokens.json'));
  assert.match(studio, new RegExp(`const bond = dark \\? '${sky.hex}' : '${navy.hex}'`));
  assert.match(studio, /stroke=\{bond\}/);
});

test('the site\'s line color is navy on a light surface and sky on a dark one, in every palette and mode', () => {
  const { paletteCss } = require('../../../tools/build-docs-portal');
  const blocks = paletteCss().match(/color-scheme:(?:light|dark);--brand-bond:#\w+/g);
  assert.ok(blocks.length > 20);
  for (const b of blocks) assert.ok(b === 'color-scheme:light;--brand-bond:#003D66' || b === 'color-scheme:dark;--brand-bond:#4FA8DA', b);
});

test('the share card was made from today\'s logo, address and slides', () => {
  const { OUT, sourceHash, stampOf } = require('../../../tools/make-og-card');
  assert.equal(stampOf(fs.readFileSync(OUT)), sourceHash(), 'run: npm run build && node tools/make-og-card.js');
});
