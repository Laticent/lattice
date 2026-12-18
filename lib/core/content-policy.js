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
 * run of `./` and `../` and an optional `dist/` (and each plugin library's published build, below). The
 * names are the ones `lib/export/marp-bundle.js` `RUNTIME_SCRIPT_SRCS` emits, plus the unminified
 * runtime the diagram gallery loads; a unit test (`test/unit/core/gallery-remote-refs.test.js`)
 * fails if that list grows a name this one lacks.
 */
// The `.min.js` spellings are the same files under their names before 2026-09-29, when the
// minified suffix became `-min`; a package gallery written against the old names stays admissible.
const VENDORED_SCRIPTS = Object.freeze([
  'lattice-dagre-min.js', 'lattice-runtime-min.js', 'lattice-runtime.js',
  'lattice-dagre.min.js', 'lattice-runtime.min.js',
  // A plugin's library, under the name an exported kit ships it by (its manifest's `payload.<lib>.exportName`) and the
  // old `.min.js` spelling of that name. Written by tools/build-plugin-registry.js; `--check` refuses a hand edit.
  // BEGIN GENERATED PLUGIN SCRIPT NAMES
  'mermaid-v11-min.js', 'mermaid-v11.min.js',
  // END GENERATED PLUGIN SCRIPT NAMES
]);
// A library's published build is the path a deck in a development tree loads it by
// (test/integration/baseline-decks/gallery.md does). Compared as plain strings, never compiled into a
// pattern, so no name can widen what matches.
const VENDORED_SCRIPT_PATHS = new Set([
  ...VENDORED_SCRIPTS,
  ...VENDORED_SCRIPTS.map((n) => `dist/${n}`),
  // Each plugin library's published build (its manifest's `payload.<lib>.from`, an `npm:` path, under node_modules/) and
  // the plugin's OWN copy (`payload.<lib>.vendored.file`, under its folder), which every surface ships: the paths a deck
  // in a development tree and the diagram gallery's VS Code preview load it by. Written by tools/build-plugin-registry.js.
  // BEGIN GENERATED PLUGIN SCRIPT PATHS
  'node_modules/mermaid/dist/mermaid.min.js',
  'lib/plugins/mermaid/vendor/mermaid.min.js',
  // END GENERATED PLUGIN SCRIPT PATHS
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

// ── Output profiles: the slide sanitizer's share ──────────────────────────────────────────────────

/**
 * The elements the slide sanitizer adds to DOMPurify's default profile for the host's OUTPUT PROFILES (typed math's
 * accessible half), each justified in ./output-profiles.js, which holds the profiles and fails the build when this list
 * is not exactly theirs. Only the names live here: this table is in every page's startup JavaScript.
 */
const PROFILE_SLIDE_TAGS = Object.freeze(['semantics', 'annotation']);

// ── Where a link may go ────────────────────────────────────────────────────────────────────────────

/**
 * Where may a deck link go? To another slide (`#id`), a web page (`https:`), an email (`mailto:`) or a phone number
 * (`tel:`), and nowhere else: `http:`, `javascript:`, `data:`, `file:`, any other scheme, a protocol-relative `//`
 * and a relative path all answer null. The slide sanitizer, the engine's markdown links, the PDF and PPTX writers and
 * the click guards all ask this one question (2026-12-18 owner decision: links admit only these four kinds).
 *
 * The string is read the way a URL parser reads it: control characters and spaces at either end are skipped, and a
 * tab, LF or CR anywhere is deleted (`java\tscript:` is `javascript:`). An `https:` address must be spelled with its
 * two slashes and a host and with no user part (`https://name@host`), so a parser's lenient spellings
 * (`https:host`, `https:\\host`) and a borrowed name fail closed.
 *
 * SELF-CONTAINED ON PURPOSE: it names nothing outside its own body, so the click guards and the exported player,
 * which are injected as text, carry it with `String(linkHrefKind)` (frame-agents.mjs, player-core.mjs). ES5 only.
 *
 * @param {unknown} href  the attribute value, or a Markdown link's destination
 * @returns {'slide' | 'https' | 'mailto' | 'tel' | null}
 */
function linkHrefKind(href) {
  // The string as a URL parser reads it: control characters and spaces off both ends, tab, LF and CR deleted.
  function trimmed(v) {
    var s = v == null ? '' : String(v);
    var out = '';
    var i = 0;
    for (; i < s.length; i++) if (s[i] !== '\t' && s[i] !== '\n' && s[i] !== '\r') out += s[i];
    var from = 0;
    var to = out.length;
    for (; from < to && out.charCodeAt(from) < 33; from++);
    for (; to > from && out.charCodeAt(to - 1) < 33; to--);
    return out.slice(from, to);
  }
  // An https address with a host: at least one character up to the path, query or fragment, no space or control
  // character, no user part (`https://name@host` puts a name the reader trusts in front of the host that answers),
  // and one the URL parser takes (a host holding a no-break space is no address).
  function httpsOk(u) {
    if (u.slice(0, 8).toLowerCase() !== 'https://') return false;
    var k = 8;
    for (; k < u.length && '/\\?#'.indexOf(u.charAt(k)) < 0; k++) {
      if (u.charAt(k) === '@' || u.charCodeAt(k) <= 32) return false;
    }
    if (k === 8) return false;
    try {
      if (typeof URL === 'function') new URL(u);
    } catch (_e) {
      return false;
    }
    return true;
  }
  var u = trimmed(href);
  if (u.charAt(0) === '#') return u.length > 1 ? 'slide' : null;
  var m = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  var scheme = m ? m[1].toLowerCase() : '';
  if (scheme === 'https') return httpsOk(u) ? 'https' : null;
  if (scheme === 'mailto' || scheme === 'tel') return u.length > scheme.length + 1 ? scheme : null;
  return null;
}

/**
 * The address a reader sees before following a link (its `title`, shown on hover and in a long-press preview): the
 * web address as the browser will request it (an international host in its ASCII form, so a look-alike letter shows
 * as what it is), the email address with any recipients its query adds, or the phone number; an invisible or
 * direction-changing character shows as its escape. Null for a slide jump, which never leaves the deck, and for
 * any address `linkHrefKind` refuses. It replaces an author's own link title: the tooltip is where the link goes.
 * @param {unknown} href
 * @returns {string | null}
 */
function linkAddressLabel(href) {
  var kind = linkHrefKind(href);
  if (kind === null || kind === 'slide') return null;
  var u = String(href).replace(/[\t\n\r]/g, '').trim();
  var label = null;
  if (kind === 'https') {
    try {
      label = new URL(u).href;
    } catch (_e) {
      return null;
    }
  } else {
    // An email's whole address, its query too (a `cc=` or `bcc=` adds a recipient the reader should see), decoded.
    label = u.slice(kind.length + 1);
    try {
      label = decodeURIComponent(label);
    } catch (_e) {}
  }
  // A character that changes how text displays without being seen (a bidi control, a zero-width space) is shown as
  // its escape, so the label reads in the order it is written.
  label = label.replace(/[\p{Cf}\p{Cc}]/gu, (c) => encodeURIComponent(c));
  return label || null;
}

/**
 * The attributes the engine and the slide sanitizer put on an allowed link, so every way of opening it is safe:
 * a click (which the click guards also take: lib/core/link-open.mjs), and the browser's own ways that no script sees,
 * a context menu's "Open in new tab", a long-press on a phone, a drag to the tab bar. A web link opens in a new tab
 * with no opener and no referrer; every link shows its real address on hover (`title`). A slide link gets nothing.
 * @param {unknown} href
 * @returns {Record<string, string>}
 */
function linkSafeAttrs(href) {
  var kind = linkHrefKind(href);
  var label = linkAddressLabel(href);
  var out = {};
  if (label) out.title = label;
  if (kind === 'https') {
    out.target = '_blank';
    out.rel = 'noopener noreferrer';
    out.referrerpolicy = 'no-referrer';
  }
  return out;
}

/** The link elements whose `href` (or SVG `xlink:href`) navigates on a click, as `localName`s. */
const LINK_TAGS = new Set(['a', 'area']);

module.exports = { FETCH_ATTRS, RENDER_FETCH_ATTRS, HREF_FETCH_TAGS, CLICK_FETCH_ATTRS, WEB_MEDIA, MEDIA_FETCH_ATTRS, URL_PAINT_ATTRS, SMIL, FORBID_TAGS, FORBID_ATTR, ACTIVE_STRIPPED_TAGS, isScriptUrl, linkHrefKind, linkAddressLabel, linkSafeAttrs, LINK_TAGS, VENDORED_SCRIPTS, isVendoredScript, isAddressString, isEventHandlerAttr, STYLE_SCRIPT_RE, styleEndAt, endsStyleEarly, PROFILE_SLIDE_TAGS };
