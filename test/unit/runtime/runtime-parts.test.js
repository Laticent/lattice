/**
 * Unit: the docs preview runtime carries only what every slide needs, and the rest sits in parts beside it
 * (lib/runtime/parts/table.mjs, tools/runtime-parts.js).
 *
 * THE STARTUP FILE IS A LIST. lib/runtime/parts/startup.json names every module the preview runtime may hold and the most
 * it may weigh. A module that is not on the list fails here, so code only some slides need cannot ride along unnoticed: put
 * it in a part, or add its line in a review that can see it. THE CEILING ONLY GOES DOWN: over it fails, and well under it
 * fails too, asking for the lower number, so a saving is kept.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { createEngine } = require('../../../lib/engine');
const { measurePreview, FULL_BUILDS } = require('../../../tools/build-runtime');
const { STAND_INS } = require('../../../tools/runtime-parts');
const { PARTS, partFile, partsBeforePatch, partsForHtml, partTags } = require('../../../lib/runtime/parts/table.mjs');
const { RUNTIME_DRAWN } = require('../../../lib/plugins/drawn.generated.mjs');
const STARTUP = require('../../../lib/runtime/parts/startup.json');

const ROOT = path.join(__dirname, '..', '..', '..');
let built;
before(async () => {
  built = await measurePreview();
});

test('the preview runtime holds the listed modules and no other', () => {
  const added = built.startup.modules.filter((m) => !STARTUP.modules.includes(m));
  const gone = STARTUP.modules.filter((m) => !built.startup.modules.includes(m));
  assert.deepEqual(added, [], 'new in the preview runtime, which every slide on the site loads: move it to a part (tools/runtime-parts.js), or list it in lib/runtime/parts/startup.json');
  assert.deepEqual(gone, [], 'no longer in the preview runtime: delete the line from lib/runtime/parts/startup.json');
});

test('the preview runtime is under its ceiling, and the ceiling follows it down', () => {
  const bytes = gzipSync(built.startup.text, { level: 6 }).length;
  assert.ok(bytes <= STARTUP.maxGzip, `the preview runtime is ${bytes} bytes compressed, over its ceiling of ${STARTUP.maxGzip}`);
  assert.ok(bytes >= STARTUP.maxGzip * 0.95, `the preview runtime shrank to ${bytes} bytes compressed: lower maxGzip in lib/runtime/parts/startup.json to keep the saving`);
});

test('nothing is on the page twice: a part carries no module the runtime holds, beyond its own stand-ins', () => {
  // Both pure and small: a logo's shape read off its SVG tag, and the QR card's text helpers (the video card uses them too).
  const small = ['lib/core/image-aspect.js', 'lib/layouts/connect/_qr-card/qr-card.js'];
  const held = new Set(built.startup.modules.filter((m) => !(m in STAND_INS) && !small.includes(m)));
  for (const [name, part] of Object.entries(built.parts)) {
    assert.deepEqual(part.modules.filter((m) => held.has(m)), [], `part "${name}": lend these to it in lib/runtime/parts/shared.js`);
  }
  assert.deepEqual(Object.keys(built.parts).sort(), PARTS.map((p) => p.name).sort(), 'a part in the table and a part in the build');
});

test('the full runtime (exports, VS Code, Marp) has no parts: everything is inline', async () => {
  for (const options of FULL_BUILDS) {
    const out = await esbuild.build({ ...options, sourcemap: false, write: false });
    assert.doesNotMatch(out.outputFiles[0].text, /FeybonRuntimeParts|feybon-part-|__feybonPartsFor/);
  }
});

test('no part is named after a plugin: a plugin reads a script holding its name as the host\'s own library tag', () => {
  for (const p of PARTS) for (const plugin of Object.keys(RUNTIME_DRAWN)) assert.ok(!partFile(p.name).includes(plugin), partFile(p.name));
});

test('every slide the runtime would ask a part for, its host sends that part ahead (the marks cover the selectors)', () => {
  const engine = createEngine();
  const render = (md) => engine.render(md, 'feybon').html;
  const decks = ['test/integration/baseline-decks/gallery.md', ...['flowchart', 'state-chart', 'image-callouts', 'collage', 'logo-wall', 'sketch', 'mermaid-diagram-surface', 'qr-cards'].map((d) => `examples/${d}.md`)];
  const met = new Set();
  for (const deck of decks) {
    const { document } = new JSDOM(render(fs.readFileSync(path.join(ROOT, deck), 'utf8'))).window;
    for (const section of document.querySelectorAll('section')) {
      const sent = partsForHtml(section.outerHTML);
      for (const p of PARTS) {
        const wants = [section, ...section.querySelectorAll('*')].some((el) => el.matches(p.select) && !(p.drawn && el.querySelector(p.drawn)));
        if (!wants) continue;
        met.add(p.name);
        assert.ok(sent.includes(p.name), `${deck}: a slide needs "${p.name}" and the host would not send it (${section.className})`);
      }
    }
  }
  assert.deepEqual(PARTS.map((p) => p.name).filter((n) => !met.has(n)), ['qr'], 'every part but the QR cards, which the engine always draws, is met by a deck here');
});

test('the tags: only what the markup needs, a needed part first, the nonce on each, none without a runtime URL', () => {
  const url = '/playground/v/abc/feybon-runtime.js?x';
  assert.equal(partTags('<section class="content"><p>plain</p></section>', url), '');
  assert.equal(
    partTags('<ol class="picture-callouts">', url, ' nonce="n"'),
    '<script nonce="n" src="/playground/v/abc/feybon-part-graph.js"></script><script nonce="n" src="/playground/v/abc/feybon-part-callouts.js"></script>',
  );
  assert.equal(partTags('<div data-fc-model="">', ''), '');
});

test('before a patch: no wait for a frame that has no parts to load, and never an answer from a deck\'s own element', () => {
  assert.equal(partsBeforePatch(null, ''), null);
  assert.equal(partsBeforePatch({}, ''), null);
  assert.equal(partsBeforePatch(Object.create({ __feybonPartsFor: () => 'inherited' }), ''), null);
  const win = { __feybonPartsFor: (names) => names.join() };
  assert.equal(partsBeforePatch(win, '<div data-fc-model=""><section class="collage">'), 'graph,tiles');
  assert.equal(partsBeforePatch(win, '<div data-fc-model=""><section class="collage">', ['graph', 'drawn']), 'tiles', 'a part whose slide rewrites the document');
});

test('a part publishes a function under its own name, and runs nothing until the runtime calls it', () => {
  for (const [name, part] of Object.entries(built.parts)) {
    const { window } = new JSDOM('', { runScripts: 'outside-only' });
    window.eval(part.text);
    assert.deepEqual(Object.keys(window.FeybonRuntimeParts), [name]);
    assert.equal(typeof window.FeybonRuntimeParts[name], 'function');
  }
});

/**
 * The built preview runtime in a page showing `body`, with its clock and its script loads in the test's hands: `asked` are
 * the part files its `<script>` tags name, `load`/`fail` settle the newest one, `pass(ms)` moves the clock.
 */
function livePage(body) {
  const dom = new JSDOM(`<!doctype html><html data-feybon-runtime><head></head><body><article class="feybon">${body}</article></body></html>`, { runScripts: 'outside-only', url: 'https://site.test/' });
  const { window } = dom;
  let now = 1e12;
  const timers = new Map();
  let id = 0;
  window.Date.now = () => now;
  window.setTimeout = (fn, ms = 0) => timers.set(++id, { fn, at: now + ms }) && id;
  window.clearTimeout = (n) => void timers.delete(n);
  window.requestAnimationFrame = (fn) => window.setTimeout(() => fn(now), 16);
  window.cancelAnimationFrame = window.clearTimeout;
  window.console.warn = () => {};
  const own = window.document.createElement('script');
  own.src = 'https://site.test/v/1/feybon-runtime.js';
  Object.defineProperty(window.document, 'currentScript', { configurable: true, get: () => own });
  const tags = [];
  const append = window.document.head.appendChild.bind(window.document.head);
  window.document.head.appendChild = (el) => {
    if (el.tagName === 'SCRIPT' && el.src) return tags.push(el) && el;
    return append(el);
  };
  const turn = () => new Promise((r) => setImmediate(r));
  const file = (t) => t.src.split('/').pop();
  const settle = async (name, ok) => {
    const t = tags.findLast((el) => file(el) === name);
    if (ok) window.eval(built.parts[name.match(/part-(\w+)/)[1]].text);
    t[ok ? 'onload' : 'onerror']();
    await turn();
  };
  return {
    window,
    asked: () => tags.map(file),
    load: (name) => settle(name, true),
    fail: (name) => settle(name, false),
    async pass(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].fn();
        await turn();
      }
      now = end;
    },
  };
}
const COLLAGE = '<section class="collage"><p>photos</p></section>';
const TILES = partFile('tiles');

test('the runtime loads what a host missed, and a load that fails is asked for again with nobody touching the slide', async () => {
  const page = livePage(COLLAGE);
  page.window.eval(built.startup.text);
  await page.pass(200);
  assert.deepEqual(page.asked(), [TILES]);
  await page.fail(TILES);
  await page.pass(2000);
  assert.deepEqual(page.asked(), [TILES], 'not at once');
  await page.pass(2000);
  assert.deepEqual(page.asked(), [TILES, TILES]);
  await page.load(TILES);
  await page.pass(60000);
  assert.deepEqual(page.asked(), [TILES, TILES], 'and never again once it is here');
});

test('the retries stop, and the network coming back starts them again', async () => {
  const page = livePage(COLLAGE);
  page.window.eval(built.startup.text);
  await page.pass(200);
  for (let i = 0; i < 10; i++) {
    await page.fail(TILES);
    await page.pass(100000);
  }
  assert.equal(page.asked().length, 5, 'the first ask and four retries');
  page.window.dispatchEvent(new page.window.Event('online'));
  assert.equal(page.asked().length, 6);
});

test('a part that hangs holds up no other part', async () => {
  const page = livePage(COLLAGE);
  page.window.eval(built.startup.text);
  await page.pass(200);
  page.window.document.querySelector('.feybon').insertAdjacentHTML('beforeend', '<section class="sketch"><p>ink</p></section>');
  await new Promise((r) => setImmediate(r));
  await page.pass(200);
  assert.deepEqual(page.asked(), [TILES, partFile('ink')]);
});

test('a patch waits for a part that hangs three seconds from when it was asked for, and no longer', async () => {
  const page = livePage('<section class="content"><p>plain</p></section>');
  page.window.eval(built.startup.text);
  await page.pass(200);
  assert.equal(partsBeforePatch(page.window, '<section class="content">'), null);
  let done = 0;
  partsBeforePatch(page.window, COLLAGE).then(() => done++);
  await page.pass(2000);
  assert.equal(done, 0, 'the old slide stays up');
  partsBeforePatch(page.window, COLLAGE).then(() => done++);
  await page.pass(1100);
  assert.equal(done, 2, 'a second patch does not start the clock again');
  assert.equal(partsBeforePatch(page.window, COLLAGE), null, 'past it, no slide is held');
  assert.deepEqual(page.asked(), [TILES], 'and it was asked for once');
});

test('every host that writes the runtime\'s script tag sends the parts ahead of it', () => {
  const src = path.join(ROOT, 'docs', 'src');
  const hosts = fs.readdirSync(src, { recursive: true }).map(String)
    .filter((f) => /\.(js|ts|tsx|astro)$/.test(f) && !/\.test\.|\.generated\./.test(f))
    .filter((f) => /ipt'?[^\n]*src="' \+ (?:runtimeUrl|rt) \+/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.ok(hosts.length >= 3, `the hosts this looks for: ${hosts}`);
  for (const f of hosts) assert.match(fs.readFileSync(path.join(src, f), 'utf8'), /partTags(?:For)?\([^\n]*\n[^\n]*src="' \+ (?:runtimeUrl|rt) \+/, `docs/src/${f} writes the runtime's tag with no parts ahead of it`);
});
