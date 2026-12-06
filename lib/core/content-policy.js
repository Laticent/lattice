/**
 * lib/core/content-policy.js
 *
 * THE SECURITY SPINE'S POLICY TABLE (engineering/decisions/2026-11-03-security-findings-spine.md §1).
 * The facts the renderer blocks on, in one place, where the linter's rules can read them too:
 *
 *   - which attributes name an address, which fetch when the markup renders, and which fetch on a click;
 *   - which tags and attributes the slide sanitizer strips, and which attribute names are event handlers;
 *   - which style text is script, and where a `</style>` would end the element early.
 *
 * Two consumers, and neither reads the other:
 *   - the RENDERER blocks: `remote-ref.js` (the web-reference scanner), `sanitize-slide-html.mjs` and
 *     `sanitize-style-text.js` import their lists from here and keep their own logic;
 *   - the LINTER warns: lint-core's security rules (`web-image`, `web-request`, `stripped-markup`, `style-ends-early`,
 *     `markup-unsure`; spine S1 and S2) read these lists, with the address facts from `media-sources.js` (below).
 * Sharing a list keeps the two from drifting on that list only. What source construct leads to a fetch is a reader's
 * question, and the spine's S2 differential (lint against render, each run alone) is what checks that.
 *
 * NOT THE WHOLE POLICY. What the slide sanitizer finally keeps is DOMPurify's default profile, minus `FORBID_TAGS`,
 * plus `ADD_TAGS` / `ADD_ATTR` (which stay in sanitize-slide-html.mjs, beside the reasoning for each). remote-ref.js
 * keeps the element sets its own logic needs (`NESTED_DOC`, `WEB_MEDIA`, `URL_PAINT_ATTRS` …).
 *
 * The other half of the spine's address question, "is this address another site?", lives in
 * `media-sources.js` (`isRemoteRef`), which is already the one table for it (2026-10-16-media-plugins.md §3
 * D2). It is not re-exported here, because this file must require nothing (below).
 *
 * DATA AND PURE PREDICATES ONLY. Nothing here reads markup: the readers stay where they are (`scanHtml`,
 * `cssRefSpans`, the Markdown reading). And nothing here REQUIRES anything, on purpose: the docs dev server
 * (docs/src/plugins/vite-cjs-lib-dev.mjs), the code door's sanitizer page (lib/packages/code-door-worker.js)
 * and the function-plot capture page (lib/export/locked-figures.js) each load a CommonJS leaf by inlining
 * its body, which works only for a file of this shape. An ESM consumer default-imports it (`import
 * contentPolicy from './content-policy.js'`), the shape `lib/core/policy-page-script.js` knows how to inline.
 *
 * ADDING A FACT. A new list of fetch attributes, stripped tags or handlers goes HERE, never as a private
 * copy in a consumer: a second copy is how the linter and the renderer would drift apart.
 */

// ── Attributes that reach the network ─────────────────────────────────────────────────────────────

/**
 * Attributes whose value the browser FETCHES, on render or on a click. An `<a href>` is a link, not a
 * fetch, so `attrIsRemote` (remote-ref.js) skips `href` on `a` and `area`; on every other element
 * (`<image>`, `<use>`, `<feImage>`, `<link>`) it loads. `ping` stays: it posts on every click.
 */
const FETCH_ATTRS = new Set([
  'src', 'srcset', 'imagesrcset', 'href', 'xlink:href', 'poster', 'background', 'data', 'action',
  'formaction', 'ping', 'lowsrc', 'dynsrc', 'longdesc', 'codebase', 'archive', 'manifest', 'icon', 'profile',
]);

/**
 * The attributes, besides a media element's own, whose address loads when the markup RENDERS.
 * FETCH_ATTRS less the ones that act only on a click or a submit (`action`, `ping`, `longdesc`).
 * `action` and `ping` are refused by `CLICK_FETCH_ATTRS` below (with `formaction` and `attributionsrc`),
 * where no policy stands behind the host; `longdesc` is not.
 */
const RENDER_FETCH_ATTRS = new Set(['src', 'srcset', 'imagesrcset', 'href', 'xlink:href', 'poster', 'background', 'data', 'lowsrc', 'dynsrc', 'codebase', 'archive', 'manifest', 'icon', 'profile']);

/** The elements on which `href` (and `xlink:href`) LOADS what it names; on `<a>`, `<area>` and a MathML element it is a link, followed on a click. */
const HREF_FETCH_TAGS = new Set(['use', 'feimage', 'link', 'script']);

/**
 * Attributes that fetch when the reader acts, or on render (`attributionsrc`, a list of reporting
 * addresses): `ping` posts to each address it lists on a click, `action` and `formaction` send a form on
 * a submit. A deck can carry a web one as quietly as an image, and a host that runs no content-security
 * policy (`connect-src` and `form-action` are closed in subresource-csp.mjs) has nothing else standing
 * between the click and the stranger's server. Read by name on any element: refusing too much costs an
 * attribute no deck should carry, and listing the elements a browser honors them on is a list that goes
 * stale. An origin the user approved still passes, which is the door a plugin uses.
 */
const CLICK_FETCH_ATTRS = new Set(['ping', 'action', 'formaction', 'attributionsrc']);

/**
 * The media elements whose address the renderer swaps for the drawn placeholder (`img`, `source`, `video`, `audio`,
 * SVG `image`), and the attributes on them that fetch. `href` is a fetch only on SVG `<image>`.
 */
const WEB_MEDIA = new Set(['img', 'source', 'video', 'audio', 'image']);
const MEDIA_FETCH_ATTRS = new Set(['src', 'srcset', 'poster', 'href', 'xlink:href']);

/** The SVG presentation attributes whose value can be a `url()` the browser fetches. */
const URL_PAINT_ATTRS = new Set(['fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker-start', 'marker-mid', 'marker-end', 'cursor']);

/**
 * SMIL elements that can SET an attribute over time: `<set attributeName="href" to="…">` fetches on the frame it
 * applies, with no `href` in the markup to see.
 */
const SMIL = new Set(['set', 'animate', 'animatemotion', 'animatetransform', 'animatecolor']);

/**
 * The scripts a sample slide may load: Lattice's own vendored builds, by file name, behind any
 * run of `./` and `../` and an optional `dist/` (and Mermaid's published build, below). The
 * names are the ones `lib/export/marp-bundle.js` `RUNTIME_SCRIPT_SRCS` emits, plus the unminified
 * runtime the diagram gallery loads; a unit test (`test/unit/core/gallery-remote-refs.test.js`)
 * fails if that list grows a name this one lacks.
 */
// The `.min.js` spellings are the same files under their names before 2026-09-29, when the
// minified suffix became `-min`; a package gallery written against the old names stays admissible.
const VENDORED_SCRIPTS = Object.freeze([
  'mermaid-v11-min.js', 'lattice-dagre-min.js', 'lattice-runtime-min.js', 'lattice-runtime.js',
  'mermaid-v11.min.js', 'lattice-dagre.min.js', 'lattice-runtime.min.js',
]);
// `node_modules/mermaid/dist/mermaid.min.js` is Mermaid's own published build, the path a deck in
// a development tree loads it by (test/integration/baseline-decks/gallery.md does). Compared as
// plain strings, never compiled into a pattern, so no name can widen what matches.
const VENDORED_SCRIPT_PATHS = new Set([
  ...VENDORED_SCRIPTS,
  ...VENDORED_SCRIPTS.map((n) => `dist/${n}`),
  'node_modules/mermaid/dist/mermaid.min.js',
  // The mermaid plugin's OWN copy (its manifest's `payload.vendored`), which every surface ships —
  // the path the diagram gallery loads it by for a VS Code preview of the tree.
  'lib/plugins/mermaid/vendor/mermaid.min.js',
]);

/** Is this (already parsed) script reference one of the vendored builds? */
function isVendoredScript(ref) {
  // Drop the query and fragment, then any run of `./` and `../`; what is left must be one of the
  // paths above exactly. Only C0 controls and spaces are trimmed, as the URL parser trims them:
  // `.trim()` also took a trailing no-break space, which the browser keeps and fetches.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the URL parser strips them, so must we.
  const path = String(ref).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '').replace(/[?#].*$/s, '').replace(/^(?:\.\.?\/)+/, '');
  return VENDORED_SCRIPT_PATHS.has(path);
}

// ── What the slide sanitizer strips ───────────────────────────────────────────────────────────────

/**
 * Tags a rendered slide never legitimately carries, which `sanitize-slide-html.mjs` hands DOMPurify as
 * `FORBID_TAGS`. CSS comes from the frame's or the document's own `<style>`, so a `<style>` or `<link>` in
 * CONTENT is only ever an exfiltration or override vector. An array, because that is the shape DOMPurify's
 * config takes.
 */
const FORBID_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'base', 'link', 'meta'];
/** Attributes the sanitizer strips on top of DOMPurify's default profile (`FORBID_ATTR`). */
const FORBID_ATTR = ['srcdoc'];

/**
 * Is this attribute an event handler (`onclick`, `onerror`, …)? DOMPurify's default profile strips every
 * one; the table names the rule so the linter can ask the same question of the source.
 * @param {string} name  the attribute's name, any case
 */
const isEventHandlerAttr = (name) => /^on/i.test(String(name));

/**
 * The stripped tags the linter warns on (`stripped-markup`): the ones that run, embed or redirect something. The
 * other three, `style`, `link` and `meta`, are stripped too, but an author writes a `<style>` block as deck CSS (the
 * CLI export keeps it), and a `<link>` or a refresh `<meta>` is a fetch, which the web-address rules report.
 */
const ACTIVE_STRIPPED_TAGS = new Set(FORBID_TAGS.filter((t) => t !== 'style' && t !== 'link' && t !== 'meta'));

/**
 * Does this address run script when followed or loaded (`javascript:`, `vbscript:`)? DOMPurify's default profile
 * strips such an attribute. `parsed` is the address as the URL parser reads it (media-sources.js `urlAsParsed`).
 * @param {string} parsed
 */
const isScriptUrl = (parsed) => /^(?:javascript|vbscript):/i.test(String(parsed));

// ── The address question a refusal asks of a STRING ─────────────────────────────────────────────

/**
 * Would a URL parser read this string as a NETWORK address: a scheme, `//`, or a backslash pair? Leading control
 * characters and spaces are skipped, and tab, LF and CR deleted anywhere, as a URL parser does (`ht\9 tps://x` is
 * `https://x`; the checker, 2026-10-19: Chromium fetched it). The test the theme, layout and package gates
 * (css-scan.js) and the code door (door-attr.mjs) ask of a string held in a custom property, which an
 * `image-set(var(…))` elsewhere fetches: a label (`--sep:"/"`, `--t:"10:30"`) is text.
 * @param {string} v
 */
const ADDRESS_START = /^(?:(?:https?|wss?|ftp|file|blob|javascript|vbscript):|\/\/|\\\\|\\\/|\/\\)/i;
function isAddressString(v) {
  const u = String(v).replace(/[\t\n\r]/g, '');
  let k = 0;
  while (k < u.length && u.charCodeAt(k) <= 32) k++;
  return ADDRESS_START.test(u.slice(k));
}

// ── Style text ────────────────────────────────────────────────────────────────────────────────────

/**
 * Legacy script-in-inline-style vectors (`expression()`, `-moz-binding`, `behavior:`, a `javascript:` or
 * `vbscript:` address). A `style` that matches is dropped whole by the slide sanitizer. `url()` is
 * deliberately NOT here: a resource load is a fetch, which the web-reference scanner owns, not script.
 */
const STYLE_SCRIPT_RE = /expression\s*\(|(?:javascript|vbscript)\s*:|-moz-binding|behavior\s*:/i;

/** `style`, lower-cased char codes — compared without allocating a substring. */
const STYLE_CODES = [0x73, 0x74, 0x79, 0x6c, 0x65]; // s t y l e

/**
 * Is there a `</style` at `i`, where `text[i]` is `<` and `text[i + 1]` is `/`? That is the sequence that
 * ends a `<style>` element in the HTML tokenizer's RAWTEXT state, whatever CSS comment or string it sits
 * in, so every byte after it parses as markup (2026-08-17-theme-css-is-a-preview-sink.md §2).
 *
 * DELIBERATELY WIDER THAN THE SPEC. HTML closes the element only when `</style` is followed by whitespace,
 * `/` or `>`, so `</styles>` is strictly text. Matching the prefix outright cannot be wrong in the unsafe
 * direction, and keeps a second tokenizer rule out of a security guard. Case-insensitive.
 *
 * A char test rather than a regex because `sanitize-style-text.js` runs it at every `</` of a ~1.5 MB
 * sheet on every srcdoc write; see that file for the measurement.
 * @param {string} text
 * @param {number} i
 */
function styleEndAt(text, i) {
  for (let k = 0; k < 5; k++) {
    // `| 0x20` lower-cases an ASCII letter and leaves the comparison false for anything
    // that is not one, so this is the case-insensitive match with no `toLowerCase` copy.
    if ((text.charCodeAt(i + 2 + k) | 0x20) !== STYLE_CODES[k]) return false;
  }
  return true;
}

/**
 * Would this text end a `<style>` element early? True when it holds a `</style` anywhere (`styleEndAt`).
 * @param {string} css
 */
function endsStyleEarly(css) {
  const text = String(css ?? '');
  for (let i = text.indexOf('</'); i >= 0; i = text.indexOf('</', i + 2)) if (styleEndAt(text, i)) return true;
  return false;
}

// ── Output profiles: what a plugin's typed output may carry ──────────────────────────────────────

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

/** Every profile's `slideTags`, the elements the slide sanitizer adds to DOMPurify's default profile for them. */
const PROFILE_SLIDE_TAGS = Object.freeze([...new Set(Object.values(OUTPUT_PROFILES).flatMap((p) => Object.keys(p.slideTags)))]);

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

module.exports = { FETCH_ATTRS, RENDER_FETCH_ATTRS, HREF_FETCH_TAGS, CLICK_FETCH_ATTRS, WEB_MEDIA, MEDIA_FETCH_ATTRS, URL_PAINT_ATTRS, SMIL, FORBID_TAGS, FORBID_ATTR, ACTIVE_STRIPPED_TAGS, isScriptUrl, VENDORED_SCRIPTS, isVendoredScript, isAddressString, isEventHandlerAttr, STYLE_SCRIPT_RE, styleEndAt, endsStyleEarly, OUTPUT_PROFILES, OUTPUT_KINDS, PROFILE_SLIDE_TAGS, profileTags, effectiveLimits, libraryLimits, limitsErrors, outputProfileErrors };
