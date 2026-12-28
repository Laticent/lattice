/**
 * The computed-style fingerprint shared by the two style gates: `tools/style-needs-audit.mjs` (CLI
 * renders, `-c` subsets) and `tools/style-loader-gate.mjs` (the sheets the Playground's loader built).
 * One element, one hash of every computed property plus ::before and ::after; one list per media setting.
 * `pageFingerprint` and `pageTokenFingerprint` run INSIDE the page, so each must stay self-contained.
 */

export function pageFingerprint() {
  // A mounted Anima scene (`.scene-live`, docs/src/lib/anima/hydrate.ts) redraws the shapes inside its svg every
  // frame, so two reads never agree. Only those shapes are left out, here and in `pageKeys`, in step: the stage and
  // its svg box keep their styles (scene.styles.css), and only the runtime adds them, so no other pass sees them.
  const els = [...document.querySelectorAll('section, section *')].filter((el) => !el.matches('.scene-live svg *'));
  // Custom properties are left out of the hash on purpose: a token declared in a module the document
  // never uses is inert unless a rule reads it, and a rule that reads it shows up in the ordinary
  // properties. Reported separately (`tokens`) because script that reads tokens at run time (charts,
  // diagrams) does depend on them.
  const props = (cs) => {
    let s = '';
    for (let i = 0; i < cs.length; i++) if (!cs[i].startsWith('--')) s += `${cs[i]}:${cs.getPropertyValue(cs[i])};`;
    // A Mermaid diagram's ids come from a page-wide counter (`feybon-mmd-N`, mermaid.bake.js), and the Playground
    // draws a diagram once or twice depending on timing, so the same drawing reads `url(#feybon-mmd-1…)` on one load
    // and `url(#feybon-mmd-5…)` on another. The number is not style.
    return s.replace(/feybon-mmd-\d+/g, 'feybon-mmd-N');
  };
  const h = (s) => {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return x >>> 0;
  };
  return els.map((el) => h(props(getComputedStyle(el)) + props(getComputedStyle(el, '::before')) + props(getComputedStyle(el, '::after'))));
}

/**
 * Runs in the page. Brings every running animation to a state that does not depend on when it is read: a finite one
 * (an entrance fade) is finished, which is where a session that read it later already finds it; an endless one (a
 * spinner) is paused at its start. Pausing a fade at its start read it at `opacity: 0` in a slow session and at 1 in a
 * session where it had already ended, and listed one more animation (the Add-Slide desk's 2-of-68 on an image deck).
 * Through the Web Animations API, with no style tag: an injected style forced a relayout at an unlucky moment.
 */
export function pageSettleAnimations() {
  for (const a of document.getAnimations()) {
    try {
      if (a.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY) {
        a.pause();
        a.currentTime = 0;
      } else a.finish();
    } catch {
      // `finish()` throws on an animation at playbackRate 0; it stays where it is, which is the same on every read.
    }
  }
}

/**
 * Runs in the page. One entry per element, in `pageFingerprint`'s order (`section, section *`): a stable key (the slide,
 * then the element's path from its section by tag and position among same-tag siblings) and the group it belongs to:
 * the graph figure it sits in (a flowchart or state chart, named by slide and position), else its slide.
 */
export function pageKeys() {
  // The SAME list `pageFingerprint` hashes, so entry i of each describes one element. A slide is a top-level section: a
  // section nested in another (the engine allows a literal one) belongs to the slide it sits in, and is listed once.
  const top = (el) => {
    let s = null;
    for (let e = el; e; e = e.parentElement) if (e.tagName === 'SECTION') s = e;
    return s;
  };
  const slides = [...document.querySelectorAll('section')].filter((sec) => top(sec) === sec);
  const figureName = (fig, sec) => {
    const kind = fig.classList.contains('flowchart-figure') ? 'flowchart' : 'state chart';
    const same = [...sec.querySelectorAll(kind === 'flowchart' ? '.flowchart-figure' : '.state-chart-figure')];
    return `slide ${slides.indexOf(sec) + 1} ${kind} ${same.indexOf(fig) + 1}`;
  };
  return [...document.querySelectorAll('section, section *')].filter((el) => !el.matches('.scene-live svg *')).map((el) => {
    const sec = top(el);
    const n = slides.indexOf(sec) + 1;
    const steps = [];
    for (let e = el; e && e !== sec; e = e.parentElement) {
      const tag = e.tagName.toLowerCase();
      const nth = [...(e.parentElement?.children || [])].filter((c) => c.tagName === e.tagName).indexOf(e) + 1;
      steps.unshift(`${tag}:${nth}`);
    }
    const fig = el.closest('.flowchart-figure, .state-chart-figure');
    return { k: `s${n}/${steps.join('/')}`, g: fig && sec.contains(fig) ? figureName(fig, sec) : `slide ${n}` };
  });
}

/**
 * The live comparison, keyed rather than positional. Each session is `{ live, keys }`: `live` the per-element hashes from
 * `pageFingerprint` (any entries past `keys.length`, such as the animation names, are compared as extras), `keys` from
 * `pageKeys`. Matching by index let one element more in one figure shift every element after it: a flowchart that drew
 * four more SVG elements read as 119-128 differences (`examples/flowchart.md`). Here a group whose element set differs
 * between `a` and `b` is ONE structural difference, named, unless it also differs between `a` and `a2` (the two loads of
 * the same sheet), where it is noise; either way the rest of its slide goes with it. Every other element differs only
 * when `a` and `a2` agree and `b` does not.
 */
export function compareLive(a, a2, b) {
  // Keys and hashes must describe the same elements: every session lists one hash per key, then the same number of
  // extras. Out of step, a key would read another element's hash and the extras would slip into the elements, so the
  // read is reported as a failure, named, never compared.
  const extraCount = a.live.length - a.keys.length;
  const off = [['whole-sheet', a], ['whole-sheet again', a2], ['loader', b]].filter(([, x]) => x.live.length - x.keys.length !== extraCount || x.live.length < x.keys.length).map(([n]) => n);
  if (off.length || extraCount < 0) {
    return { differing: 1, structural: [`keys out of step with hashes (${off.join(', ') || 'whole-sheet'})`], noisy: [], where: {}, elements: a.keys.length };
  }
  const index = (x) => {
    const byKey = new Map();
    const groups = new Map();
    x.keys.forEach(({ k, g }, i) => {
      byKey.set(k, x.live[i]);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(k);
    });
    return { byKey, groups, extras: x.live.slice(x.keys.length) };
  };
  const A = index(a);
  const A2 = index(a2);
  const B = index(b);
  const shape = (ix, g) => (ix.groups.get(g) || []).join('|');
  const changed = [];
  const noisy = [];
  for (const g of new Set([...A.groups.keys(), ...B.groups.keys()])) {
    if (shape(A, g) === shape(B, g)) continue;
    (shape(A, g) !== shape(A2, g) ? noisy : changed).push(g);
  }
  // A figure that drew a different size moves the elements around it (their computed width, height, position), so
  // its whole slide is part of the one difference it names, not a crowd of others.
  const slideOf = (g) => g.replace(/^(slide \d+).*$/, '$1');
  const skip = new Set([...noisy, ...changed, ...[...noisy, ...changed].map(slideOf)]);
  let differing = 0;
  const where = {};
  for (const [g, ks] of A.groups) {
    if (skip.has(g)) continue;
    for (const k of ks) {
      if (A2.byKey.get(k) === A.byKey.get(k) && B.byKey.get(k) !== A.byKey.get(k)) { differing++; where[g] = (where[g] || 0) + 1; }
    }
  }
  A.extras.forEach((h, i) => { if (A2.extras[i] === h && B.extras[i] !== h) differing++; });
  return { differing: differing + changed.length, structural: changed.map((g) => `${g} drew a different structure`), noisy, where, elements: a.keys.length };
}

// Custom properties on the section only (they inherit down), as one hash per slide.
export function pageTokenFingerprint() {
  const h = (s) => {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return x >>> 0;
  };
  return [...document.querySelectorAll('section')].map((el) => {
    const cs = getComputedStyle(el);
    let s = '';
    for (let i = 0; i < cs.length; i++) if (cs[i].startsWith('--')) s += `${cs[i]}:${cs.getPropertyValue(cs[i])};`;
    return h(s);
  });
}

export async function open(browser, file) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`file://${file}`);
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

export async function fingerprints(page) {
  const out = {};
  for (const [name, setup] of [
    ['screen', { media: 'screen', colorScheme: 'light' }],
    ['print', { media: 'print', colorScheme: 'light' }],
    ['dark', { media: 'screen', colorScheme: 'dark' }],
  ]) {
    await page.emulateMedia(setup);
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' }).catch(() => {});
    out[name] = await page.evaluate(pageFingerprint);
    if (name === 'screen') out.tokens = await page.evaluate(pageTokenFingerprint);
  }
  return out;
}

// The cross-commit fingerprint (tools/css-gate.mjs, the css-architecture line's "looks the same" gate). Unlike
// pageFingerprint it keeps custom properties: a refactor that moves values into slots changes exactly those. Properties
// are sorted (Chrome enumerates custom properties in an unstable order), ::marker joins ::before and ::after, and the
// page's own file name is normalized out (a `url(#id)` resolves to the page's address). `fileName` may be a list of
// strings to normalize, longest first: a gate comparing two checkouts also passes each tree's root, which images
// resolve against. Returns one hash per element;
// pageElementDetail returns the readable string for one element, to name what differs.
export function pageFingerprintFull(fileName) {
  // `fileName` is the strip list (a name or names), or `{ strip, skip }`: `skip` names custom properties a change is
  // allowed to add, left out of the comparison (css-gate `--allow-props`, css-architecture §5). A name ending in `*`
  // skips every property with that prefix (the player's numbered `--lp-ld-*` slots).
  const opts = fileName && !Array.isArray(fileName) && typeof fileName === 'object' ? fileName : { strip: fileName, skip: [] };
  const strip = [].concat(opts.strip);
  const skip = new Set((opts.skip || []).filter((n) => !n.endsWith('*')));
  const prefixes = (opts.skip || []).filter((n) => n.endsWith('*')).map((n) => n.slice(0, -1));
  const skipped = (n) => skip.has(n) || prefixes.some((p) => n.startsWith(p));
  const ser = (cs) => {
    const a = [];
    for (let i = 0; i < cs.length; i++) if (!skipped(cs[i])) a.push(`${cs[i]}:${cs.getPropertyValue(cs[i])}`);
    return strip.reduce((t, f) => t.split(f).join('FILE'), a.sort().join(';'));
  };
  const h = (s) => {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return x >>> 0;
  };
  return [...document.querySelectorAll('section, section *')].map((el) =>
    h(['', '::before', '::after', '::marker'].map((p) => ser(getComputedStyle(el, p || null))).join('|')),
  );
}

export function pageElementDetail([index, fileName]) {
  const opts = fileName && !Array.isArray(fileName) && typeof fileName === 'object' ? fileName : { strip: fileName, skip: [] };
  const strip = [].concat(opts.strip);
  const skip = new Set((opts.skip || []).filter((n) => !n.endsWith('*')));
  const prefixes = (opts.skip || []).filter((n) => n.endsWith('*')).map((n) => n.slice(0, -1));
  const skipped = (n) => skip.has(n) || prefixes.some((p) => n.startsWith(p));
  const el = [...document.querySelectorAll('section, section *')][index];
  if (!el) return null;
  const out = {};
  for (const p of ['', '::before', '::after', '::marker']) {
    const cs = getComputedStyle(el, p || null);
    for (let i = 0; i < cs.length; i++) if (!skipped(cs[i])) out[`${p}${cs[i]}`] = strip.reduce((t, f) => t.split(f).join('FILE'), cs.getPropertyValue(cs[i]));
  }
  const path = [];
  for (let n = el; n && n !== document.body; n = n.parentElement) path.unshift(n.tagName.toLowerCase() + (n.className && typeof n.className === 'string' ? `.${n.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''));
  return { path: path.join(' > '), props: out };
}

// Open a page and wait until the runtime has settled: network idle, then quiet, retrying a read that a runtime
// navigation (a hash or split step) interrupts.
export async function openSettled(browser, file, { width = 1280, height = 720 } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`file://${file}`, { waitUntil: 'networkidle', timeout: 180_000 });
  await page.evaluate(() => document.fonts.ready);
  // A plain .html lays its far slides out one at a time (lib/export/offscreen-layout.js): read it once that is done.
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-fey-opening'), undefined, { polling: 50 });
  await page.waitForTimeout(1500);
  return page;
}

export async function evaluateSettled(page, fn, arg) {
  for (let t = 0; ; t++) {
    try {
      return await page.evaluate(fn, arg);
    } catch (e) {
      if (t >= 4 || !/context was destroyed|navigation/i.test(String(e.message))) throw e;
      await page.waitForTimeout(1500);
    }
  }
}
