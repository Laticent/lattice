/**
 * The computed-style fingerprint shared by the two style gates: `tools/style-needs-audit.mjs` (CLI
 * renders, `-c` subsets) and `tools/style-loader-gate.mjs` (the sheets the Playground's loader built).
 * One element, one hash of every computed property plus ::before and ::after; one list per media setting.
 * `pageFingerprint` and `pageTokenFingerprint` run INSIDE the page, so each must stay self-contained.
 */

export function pageFingerprint() {
  const els = [...document.querySelectorAll('section, section *')];
  // Custom properties are left out of the hash on purpose: a token declared in a module the document
  // never uses is inert unless a rule reads it, and a rule that reads it shows up in the ordinary
  // properties. Reported separately (`tokens`) because script that reads tokens at run time (charts,
  // diagrams) does depend on them.
  const props = (cs) => {
    let s = '';
    for (let i = 0; i < cs.length; i++) if (!cs[i].startsWith('--')) s += `${cs[i]}:${cs.getPropertyValue(cs[i])};`;
    return s;
  };
  const h = (s) => {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return x >>> 0;
  };
  return els.map((el) => h(props(getComputedStyle(el)) + props(getComputedStyle(el, '::before')) + props(getComputedStyle(el, '::after'))));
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
  const strip = [].concat(fileName);
  const ser = (cs) => {
    const a = [];
    for (let i = 0; i < cs.length; i++) a.push(`${cs[i]}:${cs.getPropertyValue(cs[i])}`);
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
  const strip = [].concat(fileName);
  const el = [...document.querySelectorAll('section, section *')][index];
  if (!el) return null;
  const out = {};
  for (const p of ['', '::before', '::after', '::marker']) {
    const cs = getComputedStyle(el, p || null);
    for (let i = 0; i < cs.length; i++) out[`${p}${cs[i]}`] = strip.reduce((t, f) => t.split(f).join('FILE'), cs.getPropertyValue(cs[i]));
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
