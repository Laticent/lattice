/**
 * lib/export/marp-bundle-html.js — the HTML an Export-to-Marp bundle lets Marp pass through: an
 * ALLOWLIST, not a denylist (engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 13).
 *
 * The bundle's `marp.config.cjs` used to set `html: true`, because the runtime arrives as
 * `<script>` tags at the end of the deck, and marp-core escapes every tag when `html` is off. That
 * flag passed the deck's own HTML through too, so the bundle strips what can run from the deck's
 * markdown (lib/core/live-author-html.js `withoutLiveAuthorHtml`). A strip is a denylist, and a
 * denylist breaks quietly on the tag nobody remembered (`<base>` nearly was one).
 *
 * So the config now sets marp-core's `html` option to an allowlist: the tags and attributes the
 * shipped decks write, plus the plain authoring set below. marp-core runs every raw-HTML token
 * through js-xss with it; a tag it does not name is shown as text and an attribute it does not
 * name is dropped. `<script>` is not on it. The runtime's own tags get through a marp-cli
 * `engine:` plugin (`latticeBundle`) that passes an `html_block` through ONLY when it is, byte
 * for byte, one of the bundle's trailing blocks: a runtime `<script src>` naming one of the
 * bundle's own files, or one of the two inert JSON data blocks (lib/core/data-block.js, whose
 * payload never holds a raw `<`). An author who writes the same block gets the same harmless tag.
 *
 * The strip stays in front. It is what protects a recipient who opens the deck in a tool that
 * does not read this config (VS Code's preview, with its own `markdown.marp.html`), and it means the deck
 * file itself is unchanged by this module: only what marp-cli makes of it is.
 *
 * WHY THE VALUE FILTER. marp-core replaces js-xss's own attribute-value check with one that only
 * escapes, so an allowed `href` would carry `javascript:` straight through. Every URL attribute
 * here takes `safeUrl`, which drops a `javascript:`, `vbscript:` or non-image `data:` value
 * (after the entity decoding and invisible-character removal marp-core already did).
 *
 * The config is generated text, so the code it carries is written ONCE, here, as source
 * (`bundleConfig`, written out by `configSource`), and test/unit/core/marp-bundle-html.test.js
 * evaluates that same source to test it.
 */

const { KATEX_ALLOWLIST } = require('./marp-bundle-math');
const { shellFrom, MODERN_CLI_TOOLS, GRAMMAR_NAME } = require('../plugins/code/shared/shell.hljs.js');

// Attributes every allowed element may carry.
const GLOBAL = Object.freeze(['class', 'style', 'id', 'title', 'lang', 'dir', 'role', 'aria-label', 'aria-hidden', 'aria-describedby']);
// SVG presentation attributes the shipped decks' inline drawings use, and their close kin.
const SVG_PAINT = Object.freeze([
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'stroke-miterlimit', 'opacity', 'transform',
  'clip-path', 'clip-rule', 'mask', 'marker-start', 'marker-mid', 'marker-end', 'vector-effect',
]);

/**
 * Tag → the attributes it may carry beyond `GLOBAL`. The measured set (every tag and attribute in
 * the raw HTML of the 422 shipped `marp: true` decks, through the bundle, on 2026-10-07) is a
 * subset; the rest is the plain authoring vocabulary a deck can reasonably write, plus the MathML
 * a baked equation carries (lib/export/marp-bundle-math.js `KATEX_ALLOWLIST`). Not here, on
 * purpose: `script`, `object`, `embed`, `form` and its controls, `base`, `meta`, `link`,
 * `style` (Marp reads a deck's `<style>` before render, so it never reaches this filter), SVG
 * `image`/`foreignObject`/`animate*` (each can load or run something), MathML `maction`, `mglyph`
 * and `annotation-xml`, and any `on…`.
 */
const TAGS = Object.freeze({
  // Text.
  a: ['href', 'target', 'rel'], abbr: [], b: [], bdi: [], bdo: [], blockquote: ['cite'], br: [], cite: [],
  code: [], del: [], dfn: [], em: [], i: [], ins: [], kbd: [], mark: [], q: ['cite'], s: [], samp: [],
  small: [], span: [], strong: [], sub: [], sup: [], time: ['datetime'], u: [], var: [], wbr: [],
  // Blocks (`align` is legacy, and still how pasted HTML centers things).
  div: ['data-dock', 'align'], p: ['align'], pre: [], hr: [], center: [],
  h1: ['align'], h2: ['align'], h3: ['align'], h4: ['align'], h5: ['align'], h6: ['align'],
  figure: [], figcaption: [], details: ['open'], summary: [], section: [], header: [], footer: [],
  aside: [], ul: [], ol: ['start', 'reversed', 'type'], li: ['value'], dl: [], dt: [], dd: [],
  // Tables.
  table: ['align', 'width'], caption: [], colgroup: ['span', 'width'], col: ['span', 'width'], thead: [], tbody: [],
  tfoot: [], tr: ['align', 'valign'], th: ['colspan', 'rowspan', 'scope', 'abbr', 'align', 'valign', 'width'],
  td: ['colspan', 'rowspan', 'align', 'valign', 'width'],
  // Media. A web image is a feature in any Marp deck (§ 11, "What it does not do"), and so is a
  // video or a remote frame: what it loads runs in its own origin, not the deck's. A frame takes
  // an `https:` page only, and never `srcdoc`.
  img: ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'align', 'loading', 'decoding'],
  picture: [], source: ['src', 'srcset', 'sizes', 'type', 'media'],
  video: ['src', 'poster', 'width', 'height', 'controls', 'autoplay', 'muted', 'loop', 'playsinline', 'preload'],
  audio: ['src', 'controls', 'autoplay', 'muted', 'loop', 'preload'],
  iframe: ['src', 'width', 'height', 'allowfullscreen', 'loading', 'referrerpolicy', 'sandbox', 'frameborder'],
  // Inline SVG drawings, paint servers and clips included: Foundry Motion keeps them on purpose
  // (docs/src/components/studio/motion/svg-intake.ts), and a gradient fill that points at a
  // missing <linearGradient> paints nothing at all.
  svg: ['viewbox', 'xmlns', 'width', 'height', 'preserveaspectratio', 'data-lattice-motion', ...SVG_PAINT],
  g: [...SVG_PAINT], title: [], desc: [], defs: [], symbol: ['viewbox', 'preserveaspectratio'],
  use: ['href', 'xlink:href', 'x', 'y', 'width', 'height', ...SVG_PAINT],
  path: ['d', 'pathlength', ...SVG_PAINT],
  circle: ['cx', 'cy', 'r', ...SVG_PAINT],
  ellipse: ['cx', 'cy', 'rx', 'ry', ...SVG_PAINT],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry', ...SVG_PAINT],
  line: ['x1', 'y1', 'x2', 'y2', ...SVG_PAINT],
  polyline: ['points', ...SVG_PAINT],
  polygon: ['points', ...SVG_PAINT],
  text: ['x', 'y', 'dx', 'dy', 'text-anchor', 'dominant-baseline', 'font-size', 'font-weight', 'font-family', 'letter-spacing', ...SVG_PAINT],
  tspan: ['x', 'y', 'dx', 'dy', 'text-anchor', 'dominant-baseline', 'font-size', 'font-weight', 'font-family', 'letter-spacing', ...SVG_PAINT],
  lineargradient: ['x1', 'y1', 'x2', 'y2', 'gradientunits', 'gradienttransform', 'spreadmethod'],
  radialgradient: ['cx', 'cy', 'r', 'fx', 'fy', 'fr', 'gradientunits', 'gradienttransform', 'spreadmethod'],
  stop: ['offset', 'stop-color', 'stop-opacity'],
  clippath: ['clippathunits', 'transform'],
  mask: ['x', 'y', 'width', 'height', 'maskunits', 'maskcontentunits'],
  pattern: ['x', 'y', 'width', 'height', 'patternunits', 'patterncontentunits', 'patterntransform', 'viewbox'],
  marker: ['viewbox', 'refx', 'refy', 'markerwidth', 'markerheight', 'markerunits', 'orient', 'preserveaspectratio'],
  // MathML: what a baked equation carries. The producer writes math typeset (KaTeX), and marp-core
  // passes it through this same list (engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 15).
  ...Object.fromEntries(Object.entries(KATEX_ALLOWLIST).filter(([tag]) => !['span', 'svg', 'path', 'line'].includes(tag))),
});

// The attributes whose value is a URL, per tag, and the filter each takes instead of `true`:
// `safeUrl` (nothing that can run), `safeSrcset` (the same, per candidate), `httpsOnly` (a frame's
// page) and `localRef` (an SVG `<use>` points inside the document, never at a file or a URL).
const URL_ATTRS = Object.freeze({
  a: { href: 'safeUrl' }, blockquote: { cite: 'safeUrl' }, q: { cite: 'safeUrl' },
  img: { src: 'safeUrl', srcset: 'safeSrcset' }, source: { src: 'safeUrl', srcset: 'safeSrcset' },
  video: { src: 'safeUrl', poster: 'safeUrl' }, audio: { src: 'safeUrl' },
  iframe: { src: 'httpsOnly' }, use: { href: 'localRef', 'xlink:href': 'localRef' },
});

/** The allowlist as data: tag → attribute names (GLOBAL included), sorted. */
const MARP_HTML_ALLOWLIST = Object.freeze(Object.fromEntries(Object.entries(TAGS).map(
  ([tag, attrs]) => [tag, Object.freeze([...new Set([...GLOBAL, ...attrs])].sort())],
)));

/**
 * The config's code: given the allowlist, the URL filters and the runtime's file names, return
 * the `html` option marp-core reads and the marp-cli functional `engine`. SELF-CONTAINED — it
 * names nothing outside its own body — because `configSource` writes it into the bundle's
 * `marp.config.cjs` as source (`bundleConfig.toString()`), where it runs with nothing but marp-cli
 * installed. The unit tests call this same function.
 * @param {Record<string, string[]>} allowlist  tag → attribute names
 * @param {Record<string, Record<string, string>>} urlAttrs  tag → attribute → filter name
 * @param {string[]} runtimeSrcs  the bundle's runtime files, the only `<script src>` let through
 * @param {{ build: Function, tools: string[], name: string }} [shell]  the code plugin's shell grammar
 *   (`shellFrom` and its inputs, lib/plugins/code/shared/shell.hljs.js); absent, bash stays stock
 * @param {string[]} [stylesheets]  the bundle's own stylesheets, the only `<link rel="stylesheet">` let through (the VS Code-shaped
 *   one the trailer links, marp-bundle.js VSCODE_STYLESHEET)
 */
function bundleConfig(allowlist, urlAttrs, runtimeSrcs, shell, stylesheets = []) {
  // A URL that can run nothing: no javascript:, vbscript: or non-image data: (marp-core has
  // already decoded entities and removed invisible characters from an attribute value).
  const safeUrl = (value) => {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the URL parser drops them, so must we.
    const v = String(value).replace(/[\u0000-\u0020]/g, '').toLowerCase();
    if (/^(?:javascript|vbscript):/.test(v)) return '';
    if (v.startsWith('data:') && !/^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/.test(v)) return '';
    return value;
  };
  const filters = {
    safeUrl,
    safeSrcset: (value) => (String(value).split(',').every((c) => safeUrl(c.trim()) !== '') ? value : ''),
    httpsOnly: (value) => (/^https:\/\//i.test(String(value).trim()) ? value : ''),
    localRef: (value) => (/^#[\w.:-]+$/.test(String(value).trim()) ? value : ''),
  };
  const html = {};
  for (const [tag, attrs] of Object.entries(allowlist)) {
    html[tag] = {};
    for (const a of attrs) html[tag][a] = filters[(urlAttrs[tag] || {})[a]] || true;
  }
  // The bundle's own trailing blocks, the only raw HTML that skips the allowlist: the runtime's
  // <script src> tags and the two inert JSON data blocks (a payload with no raw "<"). Matched a
  // LINE at a time from the END of a block, because an author's unclosed <pre> or <textarea> on the
  // last slide runs on to the first line holding a closing tag, and so swallows a runtime line.
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const trusted = [
    new RegExp(`^<script src="(?:${runtimeSrcs.map(esc).join('|')})"></script>$`),
    ...(stylesheets.length ? [new RegExp(`^<link rel="stylesheet" href="(?:${stylesheets.map(esc).join('|')})">$`)] : []),
    /^<script type="application\/lattice-(?:front-matter|export-settings)">[^<]*<\/script>$/,
  ];
  // THE LIVE FRONT MATTER. Marp strips front matter and the runtime cannot fetch the `.md` over
  // `file://`, so the top of the file never reaches the page on its own. Here the engine is in the
  // loop: it reads the front matter Marp itself parsed and writes THAT into the trailer, where the
  // runtime merges it with the settings block (engineering/decisions/
  // 2026-11-03-marp-bundle-live-front-matter.md). A bundle exported before that note still carries a
  // BAKED copy in the trailer; this replaces it, so a recipient who edits the top gets the top's
  // answer, not the export's. A deck with no front matter writes an empty one, so a stale copy cannot
  // outlive the YAML it was taken from.
  const frontMatterLine = /^<script type="application\/lattice-front-matter">[^<]*<\/script>$/;
  const settingsLine = /^<script type="application\/lattice-export-settings">[^<]*<\/script>$/;
  const settingsOpen = '<script type="application/lattice-settings">';
  const liveBlock = (yaml) => `<script type="application/lattice-front-matter">${JSON.stringify(yaml).replace(/</g, '\\u003c')}</script>`;
  // Math never reaches this filter as TeX: the producer bakes it to KaTeX markup, which this list
  // passes like any other HTML, and the config turns marp-core's own typesetter off (§ 15).
  function latticeBundle(md) {
    // null until this render's parse has run the rule: a host whose markdown-it cannot take the rule
    // keeps the baked copy exactly as before, rather than having it replaced by an empty one.
    let liveFrontMatter = null;
    // `front_matter` is markdown-it-front-matter's token, the one Marpit reads its own directives
    // from; `meta` is the YAML between the fences. An inline parse (a header or footer) has no front
    // matter and must not clear the deck's.
    try {
      md.core.ruler.push('lattice_live_front_matter', (state) => {
        if (state.inlineMode) return;
        const fm = state.tokens.find((t) => t.type === 'front_matter');
        liveFrontMatter = fm && typeof fm.meta === 'string' ? fm.meta : '';
      });
    } catch { /* the baked copy, as before */ }
    const sanitized = md.renderer.rules.html_block;
    md.renderer.rules.html_block = (tokens, idx, ...rest) => {
      const token = tokens[idx];
      const lines = token.content.replace(/\n$/, '').split('\n');
      // THE SETTINGS BLOCK (lib/core/settings-block.js): the deck-wide Lattice settings, raw YAML the
      // recipient edits. Never passed through as written — re-emitted as a JSON string with every "<"
      // escaped, so nothing a person types into it can end the element or reach the page as markup.
      if (lines.length >= 2 && lines[0] === settingsOpen && lines[lines.length - 1] === '</script>') {
        return `${settingsOpen}${JSON.stringify(lines.slice(1, -1).join('\n')).replace(/</g, '\\u003c')}</script>\n`;
      }
      let cut = lines.length;
      while (cut > 0 && trusted.some((t) => t.test(lines[cut - 1]))) cut--;
      if (cut === lines.length) return sanitized(tokens, idx, ...rest);
      // The baked copy goes, and the live one is written where the export settings sit: every
      // bundle carries that line (lib/export/marp-bundle.js resolves it at the choke point), so the
      // live block is written exactly once even when the producer baked none.
      const trailer = liveFrontMatter === null ? lines.slice(cut) : lines.slice(cut).flatMap((line) => {
        if (frontMatterLine.test(line)) return [];
        return settingsLine.test(line) ? [liveBlock(liveFrontMatter), line] : [line];
      });
      if (!trailer.length) {
        if (cut === 0) return '';
        const whole = token.content;
        token.content = `${lines.slice(0, cut).join('\n')}\n`;
        try { return sanitized(tokens, idx, ...rest); } finally { token.content = whole; }
      }
      lines.splice(cut, lines.length - cut, ...trailer);
      // \`</title></svg>\` first: a deck that ends inside an open <title> (allowed, for SVG) makes the
      // browser read these lines as the title's text, and one that ends inside an open <svg> makes
      // them SVG <script> elements, which never load their src. Peeling cannot help there, because
      // the browser does it after markdown-it is done. \`</title>\` ends an open title and \`</svg>\` the
      // author's open SVG around it; with nothing open both are ignored, and neither climbs past the
      // slide's <section>. \`</title>\` alone was a regression a checker caught: it closed an SVG title
      // and left the parser in the SVG. \`</iframe>\` closes a frame the deck left open (raw text to the browser),
      // \`</math>\` an open MathML island (\`</svg>\` does not close it), and the second \`</svg>\` a nested SVG, since
      // each trailer line is its own block and would otherwise close one level apiece. With nothing open each is ignored.
      const own = `</title></svg></svg></math></iframe>${lines.slice(cut).join('\n')}\n`;
      if (cut === 0) return own;
      const whole = token.content;
      token.content = `${lines.slice(0, cut).join('\n')}\n`;
      try {
        return sanitized(tokens, idx, ...rest) + own;
      } finally {
        token.content = whole;
      }
    };
  }
  // The bundle's own trailer comments (the guard, the lint switch, the front-matter snapshot note) are
  // not the author's speaker notes. Marked as parsed before Marpit collects notes, it leaves them out;
  // a Marpit that renamed that rule only shows them again, so a missing rule must not break the render.
  const isOwnComment = (c) => /^\s*(?:Lattice:|markdownlint-disable MD033\s*$)/.test(c);
  function hideOwnNotes(state) {
    const visit = (tokens) => {
      for (const t of tokens) {
        if (t.type === 'marpit_comment' && isOwnComment(t.content)) {
          t.meta = t.meta || {};
          t.meta.marpitCommentParsed = t.meta.marpitCommentParsed ?? 'lattice';
        } else if (t.type === 'marpit_comment') {
          // A deck that ends in an unclosed \`<!--\` runs on into the guard line, whose own \`-->\` closes it:
          // the author's note then CARRIES the guard text. Cut the note at the guard.
          // Anchored to the END: the guard's own \`-->\` is what closed the comment, so it is always last.
          t.content = t.content.replace(/\s*<!-- Lattice: ends any HTML block left open above: <\/pre><\/script><\/style><\/textarea> \?> \]\]>\s*$/, '');
        }
        if (t.children) visit(t.children);
      }
    };
    visit(state.tokens);
  }
  // HIDDEN SLIDES (engineering/decisions/2026-11-06-hidden-slides.md). Marp has no hide of its own, so the bundle
  // carries one. It is NOT registered as a Marp directive: Marpit reads directives inside blockquotes, list items,
  // inline text and multi-key comments, and a plain \`hide:\` there would carry onto every later slide, hiding slides
  // Lattice shows (a checker measured it). The bundle reads exactly what Lattice reads instead: a TOP-LEVEL comment
  // block that is only \`_hide: <value>\` (the export writes every hide that way, lib/core/bake-splits.js
  // \`bakeHidden\`), the last one on a slide winning. Those comments are marked handled, so they are no presenter
  // note; any other \`hide\` comment stays the note Lattice reads it as. A hidden slide leaves BEFORE
  // \`marpit_inline_svg\` wraps it (after it, an empty <svg> printed as a blank PDF page: 8 pages for 6 slides on
  // marp-cli 4.5.1) and before \`marpit_directives_apply\` numbers the slides, so the rest read 1..N as in Lattice.
  function latticeHideSlides(md) {
    const HIDE = /^\s*_hide\s*:\s*(\S*)\s*$/;
    // The value rule of lib/core/hide-directive.mjs \`hideValue\`, restated (this code is serialized into the bundle):
    // on, off, or null for a value that is neither, which is no directive at all and stays the note it is.
    const value = (v) => {
      const s = String(v).replace(/^(['"])(.*)\1$/, '$2');
      if (/^(?:|true|yes|on|1)$/i.test(s)) return true;
      if (/^(?:false|no|off|0)$/i.test(s)) return false;
      return null;
    };
    // A comment counts only ALONE ON ITS LINE, as Lattice reads it: \`<!-- _hide: true --> trailing\` is one HTML
    // block to Lattice (no directive) but a comment plus text to Marpit.
    const alone = (state, t) => {
      if (!t.map) return true;
      const line = String(state.src || '').split(/\r?\n/)[t.map[0]];
      // EXACTLY one comment: `<!-- _hide: true --><!-- note -->` is one HTML block to Lattice (no directive).
      if (line === undefined) return true;
      // String tests, not a regex: the line opens with \`<!--\`, and its first \`-->\` is the one it ends on.
      const l = line.replace(/^[ \t]+|[ \t]+$/g, '');
      return l.startsWith('<!--') && l.length >= 7 && l.indexOf('-->', 4) === l.length - 3;
    };
    try {
      md.core.ruler.before('marpit_inline_svg', 'lattice_hide_slides', (state) => {
        if (state.inlineMode) return;
        // Pass 1: each slide's hide state, from its own top-level \`_hide\` comments, last one winning.
        const hiddenAt = new Set();
        let slide = -1;
        let depth = 0;
        let state_ = null;
        for (const t of state.tokens) {
          if (t.type === 'marpit_slide_open') { slide += 1; depth = 0; state_ = null; continue; }
          if (t.type === 'marpit_slide_close') { if (state_) hiddenAt.add(slide); continue; }
          if (t.nesting === 1) depth += 1;
          if (t.nesting === -1) depth -= 1;
          if (t.type !== 'marpit_comment' || !t.block || depth !== 0) continue;
          const m = HIDE.exec(String(t.content ?? ''));
          if (!m || !alone(state, t)) continue;
          const v = value(m[1]);
          if (v === null) continue;
          t.meta = t.meta || {};
          t.meta.marpitCommentParsed = t.meta.marpitCommentParsed ?? 'lattice';
          state_ = v;
        }
        if (!hiddenAt.size) return;
        // Pass 2: drop the hidden slides, their notes with them.
        const out = [];
        let at = -1;
        let nest = 0;
        let dropping = false;
        for (const t of state.tokens) {
          if (t.type === 'marpit_slide_open' && nest === 0) { at += 1; dropping = hiddenAt.has(at); }
          if (t.type === 'marpit_slide_open') nest += 1;
          if (!dropping) out.push(t);
          if (t.type === 'marpit_slide_close') { nest -= 1; if (nest === 0) dropping = false; }
        }
        state.tokens = out;
      });
    } catch { /* every slide renders, as before */ }
  }
  function latticeBundleNotes(md) {
    latticeBundle(md);
    latticeHideSlides(md);
    try { md.core.ruler.before('marpit_collect', 'lattice_hide_notes', hideOwnNotes); } catch { /* notes as before */ }
  }
  // marp-core highlights with its OWN highlight.js, whose bash knows POSIX built-ins and nothing a
  // command list is made of. Rebuild bash on that instance from its own stock definition, so the
  // recipient sees the colors Lattice draws (engineering/decisions/2026-10-15-code-plugin.md, defect
  // 9). Anything unexpected keeps stock bash: a missing grammar must never break the render.
  function ownShell(hl) {
    if (!shell || !hl || typeof hl.getLanguage !== 'function') return;
    try {
      const stock = hl.getLanguage('bash');
      if (!stock || stock.name === shell.name || typeof stock.rawDefinition !== 'function') return;
      const raw = stock.rawDefinition;
      hl.registerLanguage('bash', () => shell.build(raw(), shell.tools, shell.name));
    } catch { /* stock bash, as before */ }
  }
  return {
    html,
    engine: ({ marp }) => {
      ownShell(marp.highlightjs);
      return marp.use(latticeBundleNotes);
    },
  };
}

/**
 * The config's code, as the source the bundle's `marp.config.cjs` carries: defines `html` and
 * `engine`, with the shell grammar's builder written in beside it as source.
 * @param {readonly string[]} runtimeSrcs  the bundle's runtime files (marp-bundle.js RUNTIME_SCRIPT_SRCS)
 * @param {readonly string[]} [stylesheets]  the bundle's own linked stylesheets (marp-bundle.js VSCODE_STYLESHEET)
 */
function configSource(runtimeSrcs, stylesheets = []) {
  return `const { html, engine } = (${bundleConfig.toString()})(
  ${JSON.stringify(MARP_HTML_ALLOWLIST)},
  ${JSON.stringify(URL_ATTRS)},
  ${JSON.stringify([...runtimeSrcs])},
  { build: (${shellFrom.toString()}), tools: ${JSON.stringify(MODERN_CLI_TOOLS)}, name: ${JSON.stringify(GRAMMAR_NAME)} },
  ${JSON.stringify([...stylesheets])},
);
`;
}

/**
 * What the allowlist will refuse in this deck, so the producer can SAY so at export rather than
 * leave the recipient to find a tag printed as text, or a drawing gone blank because its gradient
 * was dropped (the inversion pass's strongest point). Reads the deck the way the strip does
 * (lib/core/live-author-html.js: code blanked, one forward tag scan). `<style>` is left out (Marp
 * reads it before the filter), and so are the tags the strip already removes and reports.
 * @param {string} markdown  the deck, without the bundle's trailing block
 * @returns {{ tags: Record<string, number>, attrs: Record<string, number>, unclosed: string[] }}
 *   `tag` → count, `tag[attr]` → count; `unclosed` is `['title']` when a <title> left open swallows slides
 */
function refusedHtml(markdown) {
  const { _internal: { scanTags, maskMarkdown, ATTR } } = require('../core/live-author-html');
  const src = String(markdown ?? '');
  const tags = {};
  const attrs = {};
  if (!src.includes('<')) return { tags, attrs, unclosed: [] };
  const mask = maskMarkdown(src);
  for (const t of scanTags(src, mask)) {
    if (t.name === 'style' || t.name === 'script' || t.name === 'base' || t.name === 'meta') continue;
    const allowed = MARP_HTML_ALLOWLIST[t.name];
    if (!allowed) {
      tags[t.name] = (tags[t.name] || 0) + 1;
      continue;
    }
    for (const a of t.attrs.matchAll(ATTR)) {
      const n = a[1].toLowerCase();
      if (/^on[a-z]+$/.test(n) || n === 'srcdoc' || n === '/') continue;
      if (!allowed.includes(n)) attrs[`${t.name}[${n}]`] = (attrs[`${t.name}[${n}]`] || 0) + 1;
    }
  }
  return { tags, attrs, unclosed: unclosedTitle(src) };
}

/**
 * `['title']` when an HTML <title> is still open at a slide break or the end of the deck, else `[]`.
 * A <title> is raw text to the browser: once open, everything up to the next `</title>` (slide breaks,
 * the following slides) is its text. Read in document order, as the browser reads it: a self-closing
 * `<title/>` is still open in HTML, and a <title> inside an <svg> is an SVG element that closes with it.
 * Code and comments are not markup. The bundle's engine closes a title before its own runtime lines,
 * so this is about the author's slides, which no engine can give back.
 */
function unclosedTitle(markdown) {
  const md = require('markdown-it')({ html: true });
  let svgDepth = 0;
  let titleOpen = false;
  let lost = false;
  const visit = (tokens) => {
    for (const t of tokens) {
      if (t.type === 'hr') {
        if (titleOpen) lost = true;
        svgDepth = 0;
      }
      if (t.children) visit(t.children);
      if (t.type !== 'html_block' && t.type !== 'html_inline') continue;
      for (const m of withoutComments(t.content).matchAll(/<(\/?)(svg|title)(?=[\s/>])[^<>]*?(\/?)>/gi)) {
        const [, close, name, selfClose] = m;
        if (name.toLowerCase() === 'svg') {
          if (titleOpen) continue;
          if (close) svgDepth = Math.max(0, svgDepth - 1);
          else if (!selfClose) svgDepth += 1;
        } else if (svgDepth === 0) {
          titleOpen = !close;
        }
      }
    }
  };
  visit(md.parse(String(markdown ?? ''), {}));
  return lost || titleOpen ? ['title'] : [];
}

// An HTML comment is a speaker note in a Lattice deck, not markup. One forward scan, so an unclosed
// `<!--` cannot make it quadratic (it runs to the end, as the browser reads it). The proof plan's
// PR-body reader shares it (tools/lib/proof-plan.js): GitHub hides a comment the same way.
function withoutComments(text) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = text.indexOf('<!--', at);
    if (open < 0) return out + text.slice(at);
    out += text.slice(at, open);
    const close = text.indexOf('-->', open + 4);
    if (close < 0) return out;
    at = close + 3;
  }
}

/** The CLI's line for `refusedHtml`, or `''` when the deck writes nothing the list refuses. */
function formatRefusedHtml({ tags, attrs, unclosed = [] }) {
  const title = unclosed.includes('title')
    ? '  the deck leaves a <title> open, so a browser reads the slides after it as text. Close it and export again.'
    : '';
  // A name is the deck's own text: no control character reaches the terminal (no escape codes).
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point.
  const shown = (k) => k.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?');
  const t = Object.entries(tags).map(([k, n]) => `<${shown(k)}>${n > 1 ? ` ×${n}` : ''}`);
  const a = Object.entries(attrs).map(([k, n]) => `${shown(k)}${n > 1 ? ` ×${n}` : ''}`);
  if (!t.length && !a.length) return title;
  return (title ? `${title}\n` : '') + `  marp-cli will show ${t.length ? `these tags as text: ${t.join(', ')}` : ''}${t.length && a.length ? '; and drop ' : a.length ? 'drop ' : ''}${a.length ? `these attributes: ${a.join(', ')}` : ''}.`
    + ' They are outside the bundle\'s HTML list (marp.config.cjs). VS Code\'s preview still shows them.';
}

module.exports = { MARP_HTML_ALLOWLIST, URL_ATTRS, bundleConfig, configSource, refusedHtml, formatRefusedHtml, withoutComments };
