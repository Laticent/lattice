/**
 * lib/core/output-profiles.js — THE HOST'S OUTPUT PROFILES (spec/LPM.md §3.6), kept apart from the security spine's
 * table (./content-policy.js) on purpose: that table is in the Studio's startup JavaScript through the slide sanitizer,
 * which needs only each profile's slide tags (`PROFILE_SLIDE_TAGS` there), while this file carries every profile with
 * its reasons (about 3.5 KB gzip, the route budget's measure on #3864). `outputProfileErrors` holds the two together:
 * the build fails when content-policy's slide tags are not exactly these profiles'.
 */
const { FETCH_ATTRS, CLICK_FETCH_ATTRS, URL_PAINT_ATTRS, FORBID_TAGS, isEventHandlerAttr, PROFILE_SLIDE_TAGS } = require('./content-policy.js');


/**
 * THE HOST'S OUTPUT PROFILES (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §4.1;
 * 2026-11-01-plugin-contract-hollywood.md, "walls and sanitizers belong to the host, and they only narrow").
 *
 * A plugin DECLARES what its renderers emit (`render.output` in its manifest, a key of this table, `html` when absent)
 * and the HOST picks the profile. No manifest names a tag, an attribute or a style property: a plugin cannot widen what
 * the host admits, only choose a kind the host already reviewed and, through `limits`, ask for tighter bounds. A new
 * kind, or a looser one, is a change to THIS table, reviewed with the `why` every entry carries (HARD RULE #22: "a new
 * allowlist entry carries its justification"). `outputProfileErrors` (below) is the census the build and the tests
 * run over it, so an entry with no `why`, a fetching or scripting attribute, or an unknown namespace fails by name.
 *
 * `html` is not in the table: it is the slide sanitizer's own profile (sanitize-slide-html.mjs), the floor every
 * kind sits on. A kind here NARROWS that floor for its output, and adds to it only the `slideTags` a sanitized slide
 * must keep for the kind's accessible half.
 *
 * THREE READERS, ONE TABLE. Each enforces the profile its own way, and each may narrow further, never widen:
 *   - the host's KaTeX wall (lib/plugins/host-katex-wall.js) checks every typeset against `groups` and `styles`
 *     with parse5, the CLI's bound;
 *   - the Export-to-Marp bake (lib/export/marp-bundle-math.js) re-writes the typeset from what its own grammar read,
 *     tag by tag, with a stricter style-value grammar (no color functions);
 *   - the slide sanitizer (sanitize-slide-html.mjs) adds every profile's `slideTags` to DOMPurify's profile.
 *
 * Shape of a kind:
 *   why          what output of this kind is, and why it needs more than the slide floor's default
 *   slideTags    { tag: why }: elements the slide sanitizer must keep for this kind
 *   groups       [{ why, tags: ['<ns>:<tag>'], attrs: [name] }]: the elements, and the attributes each may carry.
 *                A tag in two groups carries the union. `ns` is the namespace the HTML parser files it under
 *                (`html`, `svg`, `mathml`). `xmlns` is checked against the element's own namespace by the reader.
 *   styles       { why, props: [name], positions: [keyword], functions: [name] }: inline style, by property; a
 *                `position` other than `positions` is refused (`fixed` would let output cover the slide)
 *   limits       { key: { max | only, to, why } }: the HOST'S CEILING for each bound a plugin of this kind runs under.
 *                A manifest's `limits` may only lower a `max` and must equal an `only` (`effectiveLimits`). `to` says
 *                who applies it: `library`, an option the host passes the typesetter LAST on every call, so no
 *                caller's options can widen it; `wall`, a bound of the host's wall around the library (the CLI).
 */
const MATHML_PRESENTATION = ['mrow', 'mi', 'mn', 'mo', 'mtext', 'mspace', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot',
  'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'mlabeledtr', 'mpadded', 'mphantom', 'mstyle', 'menclose'];
const MATHML_PRESENTATION_ATTRS = ['class', 'style', 'mathvariant', 'mathcolor', 'mathbackground', 'mathsize', 'displaystyle',
  'scriptlevel', 'stretchy', 'fence', 'separator', 'largeop', 'movablelimits', 'lspace', 'rspace', 'minsize', 'maxsize', 'accent',
  'accentunder', 'linethickness', 'linebreak', 'rowspacing', 'rowlines', 'columnalign', 'columnspacing', 'columnlines', 'width',
  'height', 'depth', 'voffset', 'notation', 'valign'];

const OUTPUT_PROFILES = deepFreeze({
  mathml: {
    why: 'Typeset math, as KaTeX writes it with `trust` off: a box layout of spans it positions with inline style, SVG strokes for stretchy glyphs, and a MathML mirror a screen reader reads. Measured on KaTeX 0.18.2 over every command name in its source and every shipped formula, in all three output modes (test/unit/plugins/katex-wall.test.js).',
    slideTags: {
      semantics: "MathML's wrapper for the formula and its annotation. DOMPurify's default MathML profile drops it, and with it the mirror's structure.",
      annotation: 'Holds the TeX source for assistive technology. Dropped, its text was left as a bare node inside <math> and read aloud after the formula. `annotation-xml` stays out: it is an HTML integration point, a known mutation-XSS hinge.',
    },
    groups: [
      { why: "The visual half: nested boxes positioned by inline style. `aria-hidden` hides them from a screen reader (the mirror speaks); `title` holds a parse error's message, as text.", tags: ['html:span'], attrs: ['class', 'style', 'aria-hidden', 'title'] },
      { why: 'Stretchy glyphs (`\\widehat`, long arrows, `\\sqrt`, braces) drawn as path data. No attribute here takes an address.', tags: ['svg:svg'], attrs: ['xmlns', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'style'] },
      { why: 'The path data of a stretchy glyph.', tags: ['svg:path'], attrs: ['d'] },
      { why: 'Rules inside a stretchy glyph (`\\cancel`, `\\overline` in SVG).', tags: ['svg:line'], attrs: ['x1', 'y1', 'x2', 'y2', 'stroke-width'] },
      { why: "The mirror's root: `display` tells a reader inline from block.", tags: ['mathml:math'], attrs: ['xmlns', 'display'] },
      { why: 'The mirror pairs the formula with its source.', tags: ['mathml:semantics'], attrs: [] },
      { why: 'The TeX source; `encoding` names it `application/x-tex`, free text the readers only ever encode.', tags: ['mathml:annotation'], attrs: ['encoding'] },
      { why: "MathML presentation markup: KaTeX's buildMathML emits these elements and these enumerated or length-valued attributes. `mglyph` and `maction` are absent (only trusted commands write them), and no attribute takes an address.", tags: MATHML_PRESENTATION.map((t) => `mathml:${t}`), attrs: MATHML_PRESENTATION_ATTRS },
      { why: 'KaTeX nests MathML inside `<mi>` and `<mo>` (`\\bmod`, `\\coloneqq`, `\\stackrel`). Those are text integration points, so the HTML parser files what is inside them as HTML unknown elements: inert, and rendered as they always were. Refusing them sent those formulas to the full sanitizer, which emptied the mirror (the checker, 2026-10-20).', tags: MATHML_PRESENTATION.map((t) => `html:${t}`), attrs: MATHML_PRESENTATION_ATTRS },
    ],
    styles: {
      why: 'KaTeX positions and sizes glyph boxes and colors them (`\\color`, `\\colorbox`, `\\fcolorbox`). Every property is named; a value holds words, numbers, units, `#hex` and the functions below only, so no `url(`, `image-set(`, escape, at-rule, comment or quote can appear.',
      props: ['background-color', 'border', 'border-bottom-width', 'border-color', 'border-right-style', 'border-right-width', 'border-style',
        'border-top-width', 'border-width', 'bottom', 'color', 'height', 'left', 'margin', 'margin-left', 'margin-right', 'margin-top',
        'min-width', 'padding-left', 'position', 'text-shadow', 'top', 'vertical-align', 'width'],
      positions: ['relative', 'absolute'],
      functions: ['var', 'calc', 'rgb', 'rgba', 'hsl', 'hsla'],
    },
    limits: {
      maxSize: { max: 20, to: 'library', why: 'The largest size, in em, a formula may set by hand (`\\rule`, `\\kern`, `\\raisebox`). KaTeX\'s default is no limit, so `\\rule{1000000em}{1em}` drew a box a million em wide. Every shipped formula renders byte-identical at 1.5 (2026-12-04 census).' },
      maxExpand: { max: 1000, to: 'library', why: "Macro expansions per formula: past it, KaTeX stops with a parse error, so `\\def\\a{\\a\\a}` ends. KaTeX's own default; every shipped formula needs 6." },
      trust: { only: false, to: 'library', why: 'Off, `\\href`, `\\url`, `\\includegraphics` and `\\htmlClass` render as inert error text. No plugin may turn it on.' },
      timeMs: { max: 5000, to: 'wall', why: "Per formula, on the CLI, by the wall's interrupt handler: a formula that never finishes is stopped." },
      memoryBytes: { max: 128 * 1024 * 1024, to: 'wall', why: "The wall's WebAssembly memory maximum: a formula that grows without end fails inside." },
      stackBytes: { max: 256 * 1024, to: 'wall', why: "QuickJS's stack inside the wall: runaway recursion fails inside as a stack overflow." },
    },
  },
});

/** The output kinds a manifest may declare: `html` (the slide floor) and every key of `OUTPUT_PROFILES`. */
const OUTPUT_KINDS = Object.freeze(['html', ...Object.keys(OUTPUT_PROFILES)]);


/**
 * `{ '<ns>:<tag>': Set<attr> }` for one kind: the union of its groups. The form a reader checks a node against.
 * @param {string} kind
 */
function profileTags(kind) {
  const p = Object.hasOwn(OUTPUT_PROFILES, kind) ? OUTPUT_PROFILES[kind] : null;
  if (!p) return null;
  const out = {};
  for (const g of p.groups) for (const t of g.tags) for (const a of g.attrs) (out[t] ??= new Set()).add(a);
  for (const g of p.groups) for (const t of g.tags) out[t] ??= new Set();
  return out;
}

/**
 * The bounds a plugin of `kind` runs under: each of the host's ceilings, lowered to what the manifest asks where it
 * asks for less. A manifest can never raise one (a `max` takes the smaller value; an `only` ignores the request), and
 * a key the kind does not bound is dropped. The resolver refuses such a manifest at build time too; this is the
 * runtime half, so a manifest that reached a host some other way still cannot widen a bound.
 * @param {string} kind
 * @param {Record<string, unknown>} [declared]
 * @returns {Record<string, number | boolean>}
 */
function effectiveLimits(kind, declared = {}) {
  const p = Object.hasOwn(OUTPUT_PROFILES, kind) ? OUTPUT_PROFILES[kind] : null;
  const out = {};
  if (!p) return out;
  for (const [key, ceiling] of Object.entries(p.limits)) {
    const asked = declared && Object.hasOwn(declared, key) ? declared[key] : undefined;
    if (Object.hasOwn(ceiling, 'only')) out[key] = ceiling.only;
    else out[key] = typeof asked === 'number' && Number.isFinite(asked) && asked >= 0 && asked < ceiling.max ? asked : ceiling.max;
  }
  return out;
}

/**
 * The `library` half of `effectiveLimits`: the options the host passes the typesetter last, on every call.
 * @param {string} kind
 * @param {Record<string, unknown>} [declared]
 */
function libraryLimits(kind, declared) {
  const p = Object.hasOwn(OUTPUT_PROFILES, kind) ? OUTPUT_PROFILES[kind] : null;
  const all = effectiveLimits(kind, declared);
  return Object.fromEntries(Object.entries(all).filter(([k]) => p.limits[k].to === 'library'));
}

/**
 * Why a manifest's `limits` cannot stand for `kind`, or []. A key the kind does not bound, a value of the wrong type, a
 * `max` above the host's ceiling or an `only` asked differently: each is refused by name, so a manifest that tries to
 * widen a bound fails the build rather than being quietly clamped.
 * @param {string} kind
 * @param {Record<string, unknown>} declared
 */
function limitsErrors(kind, declared) {
  const p = Object.hasOwn(OUTPUT_PROFILES, kind) ? OUTPUT_PROFILES[kind] : null;
  if (!declared) return [];
  if (!p) return [`declares limits, but its output kind "${kind}" has no bounds the host applies; declare render.output as one of ${Object.keys(OUTPUT_PROFILES).join(', ')}`];
  const errors = [];
  for (const [key, v] of Object.entries(declared)) {
    const ceiling = Object.hasOwn(p.limits, key) ? p.limits[key] : null;
    if (!ceiling) errors.push(`limits.${key}: the "${kind}" output kind has no such bound (${Object.keys(p.limits).join(', ')})`);
    else if (Object.hasOwn(ceiling, 'only')) {
      if (v !== ceiling.only) errors.push(`limits.${key} must be ${JSON.stringify(ceiling.only)}: ${ceiling.why}`);
    } else if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) errors.push(`limits.${key} must be a number of zero or more`);
    else if (v > ceiling.max) errors.push(`limits.${key} is ${v}, above the host's ceiling of ${ceiling.max}: a plugin may only narrow a bound`);
  }
  return errors;
}

/**
 * The census of one profile, or of all of them: why each entry cannot stand, or []. Run by the plugin build and the
 * tests, so the table cannot gain an entry with no justification, an attribute that fetches, scripts or names an
 * event handler, an element whose content the HTML parser reads as raw text, or a namespace the readers do not know.
 * @param {Record<string, any>} [profiles]
 */
const PROFILE_NAMESPACES = new Set(['html', 'svg', 'mathml']);
const PROFILE_REFUSED_TAGS = new Set(['annotation-xml', 'mglyph', 'maction', 'foreignobject', 'a', 'img', 'image', 'use', ...FORBID_TAGS,
  'textarea', 'title', 'xmp', 'noscript', 'noembed', 'noframes', 'plaintext', 'template', 'svg:style', 'animate', 'set']);
function outputProfileErrors(profiles = OUTPUT_PROFILES) {
  const errors = [];
  // The slide sanitizer reads its tags from content-policy.js, which must name exactly the profiles' slide tags.
  if (profiles === OUTPUT_PROFILES) {
    const derived = [...new Set(Object.values(profiles).flatMap((p) => Object.keys(p.slideTags || {})))].sort();
    if (JSON.stringify(derived) !== JSON.stringify([...PROFILE_SLIDE_TAGS].sort())) errors.push(`content-policy.js PROFILE_SLIDE_TAGS ${JSON.stringify(PROFILE_SLIDE_TAGS)} is not the profiles' slide tags ${JSON.stringify(derived)}`);
  }
  const needWhy = (where, why) => {
    if (typeof why !== 'string' || why.trim().length < 12) errors.push(`${where}: no justification (\`why\`)`);
  };
  for (const [kind, p] of Object.entries(profiles)) {
    if (kind === 'html') errors.push('"html" is the slide floor, never a profile');
    needWhy(kind, p.why);
    for (const [tag, why] of Object.entries(p.slideTags || {})) {
      needWhy(`${kind} slideTags.${tag}`, why);
      if (PROFILE_REFUSED_TAGS.has(tag.toLowerCase())) errors.push(`${kind} slideTags.${tag}: a tag the slide floor never admits`);
    }
    for (const [i, g] of (p.groups || []).entries()) {
      const at = `${kind} groups[${i}]`;
      needWhy(at, g.why);
      for (const t of g.tags || []) {
        const [ns, name, extra] = String(t).split(':');
        if (extra !== undefined || !PROFILE_NAMESPACES.has(ns) || !/^[a-z][a-z0-9-]*$/i.test(name || '')) errors.push(`${at}: "${t}" is not <html|svg|mathml>:<tag>`);
        else if (PROFILE_REFUSED_TAGS.has(name.toLowerCase())) errors.push(`${at}: "${t}" is an element no profile admits`);
      }
      for (const a of g.attrs || []) {
        const n = String(a).toLowerCase();
        if (isEventHandlerAttr(n)) errors.push(`${at}: "${a}" is an event handler`);
        if (FETCH_ATTRS.has(n) || CLICK_FETCH_ATTRS.has(n) || URL_PAINT_ATTRS.has(n) || n === 'srcdoc' || n.includes(':')) errors.push(`${at}: "${a}" can name an address`);
      }
    }
    const st = p.styles;
    if (st) {
      needWhy(`${kind} styles`, st.why);
      for (const f of st.functions || []) if (/url|image|element|cross-fade|expression|attr/i.test(f)) errors.push(`${kind} styles: the function "${f}" can fetch or script`);
      for (const pos of st.positions || []) if (pos === 'fixed' || pos === 'sticky') errors.push(`${kind} styles: position "${pos}" lets output cover the slide`);
      for (const prop of st.props || []) if (/^(?:behavior|-moz-binding|background-image|list-style-image|content|cursor|mask|filter|src)/i.test(prop)) errors.push(`${kind} styles: "${prop}" can fetch or script`);
    }
    for (const [key, c] of Object.entries(p.limits || {})) {
      needWhy(`${kind} limits.${key}`, c.why);
      if (Object.hasOwn(c, 'only') === Object.hasOwn(c, 'max')) errors.push(`${kind} limits.${key}: give either \`max\` or \`only\``);
      if (Object.hasOwn(c, 'max') && !(Number.isFinite(c.max) && c.max >= 0)) errors.push(`${kind} limits.${key}: \`max\` must be a finite number`);
      if (c.to !== 'library' && c.to !== 'wall') errors.push(`${kind} limits.${key}: \`to\` must be "library" or "wall"`);
    }
  }
  return errors;
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

module.exports = { OUTPUT_PROFILES, OUTPUT_KINDS, profileTags, effectiveLimits, libraryLimits, limitsErrors, outputProfileErrors };
