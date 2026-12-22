#!/usr/bin/env node
/**
 * lattice.js — the Lattice CLI: HTML renderer + PDF exporter
 *
 * This is the package's `bin` (built to dist/lattice.js). It is not an import path: the
 * package's root import is the engine, lib/engine/index.js.
 * It renders on the OWNED engine (lib/engine/), which is canonical for every
 * first-party render path — this CLI and the browser runtime both interpret it.
 * It emits the section elements, pagination attribute, and header/footer
 * structure that lattice.css targets.
 *
 * This file began as a Marp CLI stand-in during the migration (it took its
 * current name for 1.0.0), and the HTML shape it emits stays Marpit-compatible on purpose
 * (that compatibility is what LFM specifies and what Export-to-Marp hands
 * off) — but nothing here defers to Marp, and lattice.css is written for
 * this engine, not for Marp. See engineering/marp-independence.md.
 *
 * Mermaid diagrams (```mermaid blocks) are rendered to SVG in an engine-owned
 * Puppeteer page (lib/plugins/mermaid/shared/render-worker.js), with theme variables
 * mapped to the Lattice palette and the engine's own fonts loaded before Mermaid
 * measures a label.
 *
 * Usage:
 *   node lattice.js <source.md> <output.pdf> [palette]
 *   node lattice.js <source.md> <custom-layouts.css> <output.pdf> [palette]
 *
 * The bundled `lattice.css` is auto-resolved when no `.css` arg is given;
 * pass an explicit `.css` path only to override the layout engine (rare —
 * for layout-engine development, not deck authoring).
 *
 * Want a copy someone can render with Marp instead? That is a one-way
 * EXPORT, not a render path: `npm run export:marp` (lib/export/marp-bundle.js)
 * produces a self-contained bundle the recipient renders with their own
 * marp-cli. What such a render does and does not reproduce is the ledger in
 * lib/export/marp-fidelity.js.
 */

const fs            = require('fs');
const { themeEntries } = require('./lib/theme/files.js');
const path          = require('path');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { pkgRootFrom, engineManifestPath } = require('./lib/core/pkg-root');
const { VALUE_BY_FLAG, SWITCH_BY_FLAG, PAPER_CHOICES, ORIENT_CHOICES, PLAYER_MODES } = require('./lib/cli/options.js');
// A grace trial render (lib/cli/fit-grace.js) ends when the export that started it dies.
require('./lib/cli/fit-grace.js').watchParent(process.env);

// Inline each local `logo-wall` mark as a REAL `<svg>` for the export path.
// The logo-marks transform emits `<span class="logo-mark" … style="--logo-mask:
// url('<src>')">` — a CSS `mask` that renders cleanly in a live browser but NOT
// reliably in print-to-PDF (different PDF rasterisers honor the soft-mask
// differently: poppler-splash hairlines the group, cairo drops it and shows a
// solid box). So for the PDF we swap each mask span for the mark's actual SVG
// vector, given the marks authored with `fill="currentColor"`: the inline svg
// inherits `color: var(--logo-ink)` (logo-mark-svg rule), so it's the SAME token
// color as the preview — robust across every PDF viewer. Local marks only;
// remote (http) / already-inlined (data:) srcs are left as the mask span.
// Order-independent: match an empty `<span>` carrying the `logo-mark` class
// anywhere in its attribute run, and pull `--logo-mask` / `aria-label` out of the
// captured attrs — so a future change to the span's attribute order can't silently
// drop the inline-SVG swap and leave the unreliable mask in the PDF.
const LOGO_MARK_RE = /<span\b([^>]*\sclass="[^"]*\blogo-mark\b[^"]*"[^>]*)><\/span>/g;
function inlineLogoMarkSvg(html, baseFileUrl, confine) {
  if (typeof html !== 'string' || html.indexOf('logo-mark') === -1) return html;
  return html.replace(LOGO_MARK_RE, (whole, attrs) => {
    const urlM = attrs.match(/--logo-mask:url\('([^']*)'\)/);
    if (!urlM || /^(?:data:|https?:)/i.test(urlM[1])) return whole;
    const labelM = attrs.match(/aria-label="([^"]*)"/);
    const label = labelM ? ` aria-label="${labelM[1]}"` : '';
    try {
      const markPath = fileURLToPath(new URL(urlM[1], baseFileUrl));
      if (confine && !confine.allows(markPath)) return whole; // a real path outside the deck folder is not read
      const svg = fs.readFileSync(markPath, 'utf8')
        .replace(/<\?xml[^>]*\?>/, '').trim();
      return `<span class="logo-mark logo-mark-svg" role="img"${label}>${svg}</span>`;
    } catch {
      return whole;
    }
  });
}

// Package root for sibling-asset lookups (themes/, dist/lattice.css, dist/fonts/,
// the Mermaid render worker). This file runs from two locations: as repo-root
// source (tests, `node lattice.js`) where __dirname IS the root,
// and as the bundled dist/lattice.js (the published `bin`) where
// __dirname is <root>/dist. esbuild collapses every bundled module onto the
// output file's __dirname, so a fixed `..` is wrong for the source case —
// walk up to the nearest package.json instead, which lands on the root in
// both layouts (and on the installed package dir for npm consumers).
// The walk itself is SHARED (lib/core/pkg-root.js), not repeated here:
// lib/components/index.js resolves the manifest schema through the same helper,
// and the two must agree or the contract and the manifests this file hands
// `loadAll()` come from different trees.
const PKG_ROOT = pkgRootFrom(__dirname);

// The package version, READ at runtime from PKG_ROOT — never `require`d.
// `require('./package.json')` would look correct, but esbuild treats it as a
// local relative import and inlines the WHOLE manifest into the bundle, so
// dist/lattice.js carried every dependency range. That made the
// committed bundle byte-stale on any dependency bump — reddening `build:check`
// on a diff no human wrote and no bot could repair, since Dependabot cannot
// run `npm run build`. Only `version` is ever wanted; read just that.
// In the repository the version lives in packages/lattice/package.json (the root is a private
// workspace root); installed, the package's own package.json. engineManifestPath picks.
const pkgVersion = () => {
  try { return JSON.parse(fs.readFileSync(engineManifestPath(PKG_ROOT), 'utf8')).version; }
  catch (_e) { return null; }
};

// ── KaTeX CSS ────────────────────────────────────────────────────────────────
// The engine (lib/engine, created with `mathOutput:'htmlAndMathml'`) renders `$…$` /
// `$$…$$` to KaTeX markup itself; the emulator only carries KaTeX's stylesheet so
// the glyph fonts resolve — inlined, faces as data: URIs, on a deck that renders math
// (`katexInlineSheet`, below). Resolved lazily — absent the optional dep, no sheet is
// emitted and math degrades to plain text.
// This stylesheet is also what makes the MathML free: it clips `.katex-mathml` out
// of the flow, so the accessible alternative costs no layout and no pixels.
let katexCssAbsPath = '';
// The math plugin's own copy of the sheet (lib/core/payload-path.js), its fonts beside it.
try { katexCssAbsPath = require('./lib/core/payload-path.js').vendorPath('math', 'katex-css'); } catch (_e) { /* no css link emitted */ }

// ── Plugins with a browser half (function-plot, …) ───────────────────────
// A plugin that draws in the browser (lib/plugins/<name>/<name>.hydrate.js) reaches this page as
// ONE inline script serialized from the same functions the runtime bundles
// (lib/plugins/hydrate-script.js), plus its library as a `<script src>` resolved from the npm
// dependency its manifest names. Emitted only for the plugins a deck uses.

// ── Help / version (handled before positional parsing) ─────────────────────
// The default palette, declared once (lib/core/default-palette.js); the help text below names it.
const { DEFAULT_PALETTE } = require('./lib/core/default-palette');

function listAvailablePalettes() {
  try {
    return themeEntries(path.join(PKG_ROOT, 'themes'))
      .filter(f => f.endsWith('.css'))
      .map(f => f.replace('.css', ''))
      .join(', ');
  } catch (_e) { return '(themes/ not readable)'; }
}

// The export log's "approximated" clause: what an editable export drew as the nearest thing an
// office suite has (`stacked-shadow`: two outer shadows as one; `backdrop-blur`: a frosted fill as its
// translucent color). Empty when nothing was approximated.
function approximatedNote(tally) {
  const label = { 'stacked-shadow': 'stacked shadow', 'backdrop-blur': 'frosted fill', 'chip-highlight': 'inline chip as highlight' };
  const parts = Object.entries(tally || {}).map(([kind, n]) => `${n} ${label[kind] || kind}${n === 1 ? '' : 's'}`);
  return parts.length ? `; approximated: ${parts.join(', ')}` : '';
}

/** Every option: `lattice --help all`. */
function showFullHelp() {
  console.log(`lattice — turn a Markdown deck into PDF / PPTX / ODP / PNG / HTML (every option)

USAGE
  lattice <source.md> <output.pdf|.pptx|.odp|.png|.zip|.html> [palette]
  lattice <source.md> <custom.css> <output> [palette]

ARGUMENTS
  source.md          Markdown source (required)
  output             Output path (required); the extension picks the format, and an
                     extension that is not on this list is a usage error rather than
                     a PDF under the wrong name (a path with NO extension is still
                     the PDF path — nothing is mislabeled when nothing is labeled):
                       .pdf   vector PDF, selectable text (or one image per page
                              with --raster)
                       .pptx  PowerPoint, one full-bleed slide image per slide
                       .odp   LibreOffice Impress (OpenDocument), one full-bleed
                              slide image per slide; written without soffice
                       .png   one PNG per slide, written as <output>.NNN.png
                       .zip   an IMAGE SET — a zip of one raster per slide
                              (PNG/JPEG/WebP) plus opt-in thumbnails and
                              standalone chart/diagram SVGs (see IMAGE SET below)
                       .html  the rendered HTML as the DELIVERABLE — no PDF is
                              written. Still a real browser render (auto-split and
                              the overflow/legibility passes measure laid-out DOM,
                              and this file is their post-split result); it only
                              skips the PDF encode
                     For every format EXCEPT .html, the page is captured from a
                     temporary HTML file that is deleted once the raster is
                     written — pass --keep-html (or set LATTICE_KEEP_HTML=1) to
                     keep it. With .html that file IS the output. --player /
                     --fluid / --read keep it too, as their viewer.
                     For per-slide JPEG or WebP, ask for a .zip and pass
                     --image-format jpeg|webp — there is no loose .jpg/.webp output.
  custom.css         Optional layout CSS override; if omitted, the bundled
                     lattice.css from the install dir is used
  palette            Palette name (e.g. 'indaco', 'cuoio')

OPTIONS
  -h, --help              Show this help and exit
  -v, --version           Show version and exit
  -o, --output PATH       Output path (alternative to positional output)
  -p, --palette NAME      Palette name (alternative to positional palette)
  -c, --css PATH          Layout CSS override (alternative to positional custom.css)
  -q, --quiet             Suppress non-error progress output
      --notes             Also write a plaintext speaker-notes sidecar
                          (<output>.notes.txt), one block per slide
      --captions          Also write read-along WebVTT caption sidecars — one
                          deck-level <output>.vtt (continuous timeline) plus
                          per-slide <output>.NN.vtt. Each slide narrates its own
                          CONTENT unless the author overrode it with <!-- @say{…} -->.
                          Timing is Cadenza's estimate (no audio, no key); honors
                          --strip-say
      --no-split          Do NOT auto-split a slide with many members — render it
                          whole and let it ring. INSTRUMENTATION only: a measurement rig
                          needs page N to stay slide N. A deck that means to show
                          overflow marks the slide <!-- stress-slide --> instead
      --strip-notes       Scrub speaker notes from every output copy (the player
                          DOM, the PDF annotations, AND the embedded source) — a
                          shareable file with no speaker text. Removes every
                          <!-- @note{…} --> and every plain comment; the public
                          notes survive: @alt (the slide's alt text), @handout
                          (for readers), and @say (public narration, which has
                          --strip-say)
      --no-guide          Leave the Guide out of a narrated --player (on by default:
                          the focus and gestures that follow the narration, as in
                          Present; the deck's delivery: picks only their style).
      --no-player-motion  Ship the STILL in the exported player, even when the deck
                          sets motion: on. Motion in a file you forward is a
                          separate choice from motion while you present — it costs
                          bytes and it moves for a recipient you are not there to
                          frame it for. The front-matter equivalent is
                          player-motion: off; this flag is for the scripted export
      --strip-say         Scrub the author's <!-- @say{…} --> lines from the .vtt
                          and embedded source; those slides fall back to the
                          generated narration.
                          Orthogonal to --strip-notes — a speaker note is never a
                          narration source, so neither flag can leak the other's channel
      --lens ID           Export one approved reader view and nothing else: the
                          other slides are left out of the file. Refuses an
                          unapproved or changed view, and a deck whose CSS would
                          restyle a kept slide once the others are gone. Notes and
                          say lines are removed
      --lens-notes        With --lens, keep notes and say lines (the presenter's copy)
      --lenses IDS        With --player and a .html output: one file with every approved
                          view (all) or the ids named, behind a view picker. The full
                          deck goes only when named: --lenses full,board
      --notes-icon        Show a clickable sticky-note icon on each slide with
                          a note (default: notes are embedded but hidden)
      --grid              Draw the A1-H8 grid over every picture, the cells
                          @callout{for=...} names, so a render shows which cell
                          is C3. Every output rendered with it carries the grid
                          (PDF, images, PowerPoint, the player): leave it off for
                          a deck you ship
      --fluid             Emit the .html as the opt-in fluid-box VIEWER: each
                          slide fills the viewport and reflows to portrait on a
                          phone (swipe between slides), with a toggle back to the
                          fixed deck. PDF/PPTX/PNG outputs are unchanged. Can also
                          be enabled per-deck with a 'fluid: true' front-matter key.
      --player            Emit the .html as the self-contained PLAYER: a portable,
                          offline, double-clickable file with three views (Present,
                          Read Slides, Read Article), all assets inlined, the slide
                          HTML sanitized under a strict CSP, and the deck source
                          embedded for lossless re-import. Supersedes --fluid. Can
                          also be enabled with a 'player: true' front-matter key.
      --player-mode M     Open the --player in light, dark or system mode, over the
                          deck's own 'color-mode:'.
      --size NAME         Render on another registered canvas, over the deck's own
                          'size:' (e.g. mobile-landscape, story, 4K).
      --disable-plugin N  Switch plugins off for this run, comma-separated (e.g.
                          mermaid,math; repeatable). The engine and the plugins' CLI
                          bakes both honor it, and so does every plugin that requires
                          one, so the PDF shows the deck's source instead. No deck can
                          turn it back on. An embedded plugin (meta, pills) cannot be switched
                          off, and naming one is an error.
      --default-plugins N Narrow the default plugin set for this run, comma-separated,
                          or 'none' (default: every shipped plugin). A plugin outside
                          it loads only when the deck lists it in 'plugins:' or a
                          component it uses requires it; an unloaded plugin's figures
                          export as source on every output, --fluid and --player too.
      --narrate           Voice the --player with Kokoro, the Studio's on-device
                          voice: every narrated sentence (the --captions narration)
                          becomes a clip, encoded as the Studio's export encodes it.
                          Needs the optional kokoro-js (the first run downloads the
                          ~80 MB model): npm i --no-save kokoro-js@1.2.1 @breezystack/lamejs@1.2.7
      --read              Emit the .html as the deck's READING ARTICLE — the prose,
                          INSTEAD of the slide stack: real headings, paragraphs and
                          lists, with charts and tables re-hosted as figures. This is
                          the form a reader mode or a "summarize this page" feature
                          can actually read; a slide stack is headings and short list
                          items inside <section> elements, which those tools do not
                          treat as article text at all. Instead, not beside: a page
                          carrying both would feed a summarizer the same deck twice.
                          The PDF/PPTX/PNG bytes are unchanged (this runs after the
                          raster, like --fluid). --player wins if both are set, since
                          it already carries a Read Article view and switches to it.
                          Against --fluid the rule is direction-dependent: an explicit
                          flag beats a front-matter key, so --read wins over a deck's
                          'fluid: true' and --fluid wins over a deck's 'read: true';
                          with both as flags, or both as keys, --fluid wins. Whichever
                          loses is named on stderr rather than dropped silently.
                          The article follows the deck's 'color-mode:' — 'print' reads
                          as a light canvas and 'system' defers to the reader's OS.
                          Can also be enabled with a 'read: true' front-matter key.
      --present           Mark the PDF to open directly in full-screen
                          presentation mode (Adobe Acrobat/Reader and most desktop
                          viewers honor this; browser-embedded viewers ignore it
                          harmlessly). Adds a subtle cross-fade between slides;
                          slides stay presenter-driven (no auto-advance). PDF only.
                          Can also be enabled per-deck with a 'present: true'
                          front-matter key.
      --print             Render in PRINT mode: a B&W-safe, ink-on-white band
                          (grayscale + hatch/dot textures for chart & diagram
                          series) for paper handouts, instead of the screen /
                          color palette. Every text token clears WCAG AA on
                          white. Any output format; also settable per-deck with
                          'color-mode: print'.
      --player-consent O  With --player: the web origins (comma-separated, e.g.
                          https://images.example.com) whose pictures the player
                          may load, but only after the reader presses "Load
                          pictures" in a banner. Each ships as the drawn
                          placeholder until then, and with JavaScript off it
                          stays one, listed as a plain link. The site must allow
                          cross-origin reads (CORS); if it does not, the banner
                          says so and lists the links. Off by default.
      --allow-remote      Let the render fetch remote images, media and fonts, and let the .html keep remote scripts, frames and stylesheets.
                          By default every browser this command starts is kept
                          off the network, so a web image in the deck shows
                          as a drawn placeholder in every output, and the run
                          says how many were left out. Loading one tells its
                          server you opened the deck. Local files, data: URIs
                          and the bundled fonts, Mermaid and KaTeX are
                          unaffected.
      --raster            Print the PDF as one full-bleed slide image per page
                          (2x JPEG, from the same screenshots the PPTX path
                          takes) instead of vector pages. Maximum viewer
                          compatibility; selectable text is lost. Speaker
                          notes, --present, and --embed-source still apply.
                          PDF only.
      --keep-html         Keep the temporary HTML the raster is captured from
                          (deleted by default for .pdf/.pptx/.odp/.png/.zip).
                          Also via LATTICE_KEEP_HTML=1.
      --editable          With .odp or .pptx: every paragraph becomes a real text
                          box in the deck's own font, over a picture of the
                          slide with its text removed, so the file can be
                          edited in LibreOffice or PowerPoint. Charts, diagrams
                          and equations stay part of the picture. Both
                          embed the deck's fonts.
      --paper <size>      Fit each slide onto a standard sheet — auto | letter |
                          legal | a4 — instead of the default slide-sized page,
                          so the PDF prints correctly on office paper (baked
                          paper MediaBox, 9mm safe margin, fit + centered, never
                          cropped). auto picks the least-wasteful sheet for the
                          deck's aspect (16:9 → US Legal, 4:3 → Letter). This is
                          a raster paper-fit (like the Studio Print drawer);
                          selectable text is lost. PDF only.
      --orientation <o>   auto | landscape | portrait for --paper (auto follows
                          the deck aspect). Implies --paper auto if given alone.
      --embed-source      Attach the deck's Markdown source to the PDF as an
                          embedded file (visible in any viewer's attachments
                          panel), so the deck can be re-rendered from the PDF
                          alone. Note: ships your source (including speaker
                          notes) inside the artifact.
      --reopenable        Carry the deck inside the .pdf or .pptx as a .lattice
                          project, so whoever you send it to can open it in Lattice
                          Studio (Import deck…) and edit it — the same payload as the
                          Studio's "Re-openable in Lattice" switch. Comments never
                          ride along. Hidden slides DO, and so do speaker notes
                          unless you add --strip-notes. PDF and PPTX only.
      --font-embedding <words>
                          How much of each typeface the file embeds: exact |
                          used (default for text) | full | system; add -emoji for
                          the emoji font (default exact-emoji), e.g.
                          "used exact-emoji". Wins over the deck's
                          font-embedding: line, class by class.
      --overflow-marker <author|reader|off>
                          Who a clipped slide's marker speaks to in the exported
                          artifact. A slide with more content than fits is CLIPPED
                          (not scrollable, not printed), so the export says so
                          rather than losing it quietly. 'reader' (default) draws a
                          calm "Content clipped" tag; 'author' draws the red ring,
                          the "Overflows" flag and the small-type alarm (the
                          per-cell "Fix Me" tags are preview-only — they need the
                          runtime script an export does not carry); 'off' draws
                          nothing, for a deck you have already
                          checked fits. LATTICE_OVERFLOW_MARKER sets a standing
                          default ('off' is per-render only). The overflow warning
                          on stderr is printed at every level.
      --steps             Print a stepping slide (_build, _focusSteps) once per step:
                          a build reveals one more unit a page, a focus walk lights
                          the next target. Every page keeps its slide's page number.
                          PDF, PowerPoint and images; without it, the slide prints
                          once, at rest. Present walks the steps either way.
      --chrome-pdf        Write the PDF with Chrome's own printer (page.pdf) instead
                          of Lattice's writer. By default the PDF is composed by the
                          same code as the Studio's Export to PDF: each slide's
                          background is one photo, and the words, charts and links
                          are drawn on top as real text and vector shapes. It opens
                          several times faster in iOS Preview and Acrobat. This flag
                          is the fallback and the comparison oracle.
      --keep-vector-images
                          Keep SVG images as vectors in the PDF. By default SVG
                          <img>/background images are rasterized to 2x PNG at
                          export, because some PDF viewers (iOS Quartz) mishandle
                          the vector constructs Chromium prints for clipped or
                          cropped SVG placements (#690). Inline SVG (Mermaid,
                          charts, logo marks) always stays vector.

  IMAGE SET (.zip output only)
      --image-format <f>  png (default, lossless, perfect fidelity) | jpeg | webp.
                          jpeg/webp are lossy levers for a smaller set; webp is
                          smaller than jpeg at equal quality.
      --image-size <s>    max (default, fidelity-first: 2x for HD, 1x for 4K) |
                          2x | 1x | half. Lower sizes shrink each image and the
                          overall set — the "size selection" lever.
      --image-quality N   Encoder quality 1–100 for jpeg/webp (default 92);
                          ignored for png.
      --image-mode <m>    Color mode for the whole set, and for .png output too —
                          inherit (default, the deck's own / palette-resolved) |
                          light | dark | print. light/dark render as the deck would
                          with that color-mode:; print is the B&W-safe ink-on-white
                          handout mode.
      --svg-background <b>
                          Look for each standalone chart/diagram SVG —
                          inherit (default) | light | dark | print. Controls BOTH
                          the render and the canvas, independent of --image-mode:
                          light/dark render the chart in that scheme; print renders it
                          B&W-safe (grayscale + textures) on white — so you can export
                          color slides but print-ready chart/diagram vectors.
                          inherit follows the slides' color mode, with no canvas.
      --thumb-width N     Thumbnail width in px (default 480); height follows the
                          slide aspect.
      --no-thumbnails     Omit the thumbnails/ folder (thumbnails ship by default).
      --no-svg            Omit the assets/ folder (standalone chart & diagram SVGs
                          ship by default; each opens on its own, fonts embedded).

  Value-taking options accept both --flag value and --flag=value syntax; the
  boolean switches above take no value. Positional args still work; named
  flags take precedence when both are supplied.

SPEAKER NOTES
  A non-directive HTML comment on a slide is that slide's speaker note
  (see spec/LFM-1.0.md). Each note is embedded as a per-page PDF
  text annotation and a hidden HTML presenter-notes channel. By default the PDF
  annotation is hidden — the note is embedded and tool-extractable, but no icon
  marks the slide; --notes-icon exposes a clickable sticky note instead. --notes
  additionally writes a plaintext sidecar. Tooling pragmas (markdownlint /
  prettier) are not notes.

PALETTE RESOLUTION (highest precedence first)
  1. CLI palette positional argument
  2. LATTICE_PALETTE environment variable
  3. Deck front-matter \`theme:\` directive
  4. Default '${DEFAULT_PALETTE}'

  Available palettes: ${listAvailablePalettes()}

PACKAGES
  Themes, components, finishes and motion made in the Studio are packages. Install one
  once and every deck can name it:
    lattice packages list   [--type theme|component|finish|motion]
    lattice packages add    <file.zip | folder> [--replace] [--trust]
    lattice packages check  <file.zip | folder>
    lattice packages export <type>/<name> [-o file.zip]
    lattice packages remove <type>/<name>
    lattice packages trust  component/<name> [--yes]
    lattice packages fetch  [dir] [--trust]   (the npm plugins lattice-plugins.json lists)
    lattice packages untrust component/<name>
    lattice packages new    plugin <name> [--dir <dir>]   (scaffold a plugin; see spec/LPM.md)
  The store is $LATTICE_HOME/packages (default ~/.lattice/packages); --packages <dir>
  overrides it for one run, for renders too. A deck whose theme is neither shipped nor
  installed fails with the theme's name and the command that installs it.
  A component that carries code (a transform.js) runs only after you approve its code,
  in a browser with no network; changed code asks again. A deck that uses one you have
  not approved fails with its name and the trust command.

EXIT CODES
  0  Success
  1  Usage error, missing file, a theme named by the palette argument, --palette or LATTICE_PALETTE not found, an LFM major version this Lattice does not read, an lfm: line that is not a version, or render failure

COMPLETION
  lattice completion <bash|zsh|fish|powershell>
                     Print a Tab-completion script; install it with one line, e.g.
                     eval "$(lattice completion bash)" in ~/.bashrc. See
                     lattice completion --help

LINT
  lattice lint <deck.md> [more.md …] [--fix] [--strict] [--json] [--no-review]
                     Check a deck for authoring mistakes without rendering it. --fix
                     applies every machine fix in place: a deck written against an
                     old key or class moves to the new spelling in one command.
                     Exit 1 when an error is left (a warning too, under --strict).

LAYOUTS
  lattice layouts [list] [--function <f>] [--charts | --no-charts] [--json]
                     Every layout, grouped by function: its capacity (how many items
                     fit) and what it is for. --charts lists only the chart kinds.
  lattice layouts skeleton <name>
                     The slide to paste into a deck for one layout, and nothing else.
  lattice layouts docs <name>
                     A layout's or chart kind's docs. Also plugin/<name> (plugin/mermaid,
                     plugin/math, plugin/chart-family …), base (the modifiers) and
                     registers (the front-matter keys). See lattice layouts --help

FMT
  lattice fmt <deck.md> [more.md …] [--check] [--stdout] [--quiet]
                     Pretty-print a deck's code blocks in place. --check writes
                     nothing and exits 1 when a block would change. See lattice fmt --help

MIGRATE
  lattice migrate meta <deck.md> [more.md …] [--check] [--stdout]
                     Rewrite old directive comments (<!-- _class: … -->) as
                     <!-- @meta{…} --> records, in place.
  lattice migrate notes <deck.md> [more.md …] [--check] [--stdout] [--back]
                     Rewrite old-form notes as @note, @say, @alt and @handout, in place.

VIDEO
  lattice video <deck.md | narrated-export.html> [out.mp4]
                     Render a deck, voiced with Kokoro, or a narrated HTML export
                     (the Studio's) to an MP4 (H.264, AAC, a caption track) and a
                     .vtt sidecar. See lattice video --help

MCP
  lattice mcp        Reserved for the MCP server, which is not available in this
                     version: it says so and exits 1. A deck file named mcp
                     renders as lattice ./mcp

EXAMPLES
  lattice deck.md out.pdf
  lattice deck.md out.pptx          # PowerPoint (image slides)
  lattice deck.md out.odp           # LibreOffice Impress (image slides)
  lattice deck.md out.odp --editable  # … with editable text boxes
  lattice deck.md out.png           # → out.001.png, out.002.png, …
  lattice deck.md out.zip           # image set (PNG + thumbs + SVGs)
  lattice deck.md out.zip --image-format webp --image-size 1x
  lattice deck.md out.pdf cuoio
  lattice deck.md custom-layouts.css out.pdf cuoio
  LATTICE_PALETTE=cuoio lattice deck.md out.pdf
`);
}

/**
 * The first screen: `lattice --help`. It fits one terminal window, and every line is something a
 * first-time user reaches for. The rest lives behind `lattice --help all` and the website's CLI
 * reference, so the two must stay in step: a flag listed here is documented there too.
 */
function showShortHelp() {
  console.log(`lattice — turn a Markdown deck into a finished presentation

USAGE
  lattice <deck.md> <output> [palette] [options]

  The output's extension picks the format:
    deck.pdf    vector PDF with selectable text
    deck.pptx   PowerPoint            (--editable for real text boxes)
    deck.odp    LibreOffice Impress   (--editable for real text boxes)
    deck.png    one PNG per slide     (deck.001.png, deck.002.png, …)
    deck.html   the rendered deck     (--player for a self-contained player)
    deck.lattice  a project file the Studio opens (the input can be a .lattice too)

COMMON OPTIONS
  -p, --palette NAME   Color palette, e.g. indaco, cuoio, onyx (default: the deck's theme:)
      --print          Black-and-white-safe print mode
      --notes          Also write the speaker notes as a text file
      --strip-notes    Remove speaker notes from everything you share
      --size NAME      Another canvas: story, square, 4K, …
      --paper SIZE     Fit slides on a sheet: letter, legal, a4
  -q, --quiet          Only print errors
  -v, --version        Show the version

MORE
  lattice packages …   Install and manage themes, components, finishes and motion
  lattice video …      Render a deck to an MP4 with a voice-over
  lattice lint …       Check a deck without rendering; --fix applies the fixes
  lattice layouts …    List the layouts; print one's slide skeleton or docs
  lattice completion   Tab completion for bash, zsh, fish or PowerShell
  lattice mcp          Reserved for the MCP server; not available in this version

  lattice --help all   Every option (image sets, captions, the player, plugins, …)
  Guide:  https://lattice.style/guides/cli/

EXAMPLES
  lattice deck.md deck.pdf
  lattice deck.md deck.pptx --editable
  lattice deck.md deck.pdf cuoio --print`);
}

// `lattice completion <shell>` prints a shell's completion script; `lattice __complete …` is the
// hidden protocol those scripts call (lib/cli/complete.js). Both run before the render path and
// load nothing of the engine. The installed scripts normally call lib/cli/complete.js directly,
// which skips parsing this bundle; this dispatch is their fallback.
if (process.argv[2] === 'completion') process.exit(require('./lib/cli/complete.js').completionCommand(process.argv.slice(3)));
if (process.argv[2] === '__complete') {
  process.stdout.write(require('./lib/cli/complete.js').protocolOutput(process.argv.slice(3)));
  process.exit(0);
}

// The subcommands that run their own script: each is dispatched BEFORE the render argv parsing, which would otherwise read
// the verb as a source file and its flags as unknown options. Each subcommand owns its own --help.
//
// Each runs as a CHILD process, and that is what makes the dispatch possible here: everything below is top-level code, so
// an async `main()` started in-process would race the argv parse, which exits on an unknown option. `spawnSync` blocks
// until the child is done, and we exit with its code before the render path runs. The cost is one Node startup (~40 ms).
const CHILD_COMMANDS = {
  // `lattice packages …` — the package store.
  packages: 'lib/cli/packages.js',
  // `lattice video <export.html>` — a narrated HTML export to MP4 + .vtt.
  video: 'lib/export/video-cli.mjs',
  // `lattice fmt <deck.md>` — pretty-print a deck's code blocks in place.
  fmt: 'lib/authoring/code-format/fmt-cli.mjs',
  // `lattice migrate meta <deck.md>` — directive comments rewritten as slide records
  // (engineering/decisions/2026-10-17-meta-record.md §9 step 5). `lattice migrate notes <deck.md>` — old-form notes
  // rewritten as the four notes (engineering/decisions/2026-11-20-four-notes.md).
  migrate: (args) => (args[0] === 'notes' ? 'lib/cli/migrate-notes.mjs' : 'lib/cli/migrate-meta.mjs'),
  // `lattice lint [--fix] [--strict] [--json] <deck.md…>` — the deck linter, the same one this repo runs as
  // `npm run lint:deck`, so a deck written against an old spelling migrates in one command (`lint --fix`; the 2026-11 key
  // renames, engineering/decisions/2026-11-21-plain-english-key-renames.md).
  lint: 'lib/cli/lint-deck.js',
  // `lattice layouts [list] | skeleton <name> | docs <name>` — the layout catalog for an author with no clone of this
  // repository (it shares lib/components/catalog.js with `npm run new:slide`; the portable-skills plan, #3832, slice S3).
  layouts: 'lib/cli/layouts.js',
  // `lattice facts <deck.md> [--json]` — every fact Lente knows about a deck, under its catalog version
  // (engineering/decisions/2026-12-12-lente-deck-facts.md §3 rule 7).
  facts: 'lib/cli/facts.mjs',
  // `lattice css <deck.md> [-o out.css] [--fonts]` — the exact CSS one deck uses, from the plain `.html` export's own
  // prune (the deck facts note §5).
  css: 'lib/cli/css.mjs',
};
if (Object.hasOwn(CHILD_COMMANDS, process.argv[2])) {
  const args = process.argv.slice(3);
  const script = CHILD_COMMANDS[process.argv[2]];
  const r = require('node:child_process').spawnSync(process.execPath, [path.join(PKG_ROOT, typeof script === 'function' ? script(args) : script), ...args], { stdio: 'inherit' });
  if (r.error) console.error(`error: ${r.error.message}`);
  process.exit(r.status ?? 1);
}

// `lattice mcp` — RESERVED, not built. The verb is held for the MCP server the use-case layer plans
// (engineering/decisions/2026-11-17-use-case-layer.md §10 step 6) so it is no breaking change when it
// lands: before this, `lattice mcp` read `mcp` as a deck file. It says so and exits 1, before the help
// check, so `lattice mcp --help` says the same. A deck file named `mcp` still renders as `lattice ./mcp`.
if (process.argv[2] === 'mcp') {
  console.error('lattice mcp: the MCP server is not available in this version. See https://lattice.style/reference/cli/#lattice-mcp');
  process.exit(1);
}

// `--help` / `-h` is one screen; `--help all` (`-h all`, `--help=all`, any case) is the full
// reference. A help flag anywhere asks for help, as it always has; `--help=<anything>` counts too,
// so `--help=` or a mistyped value prints the short help rather than "unknown option".
{
  const isHelp = (a) => a === '--help' || a === '-h' || a.startsWith('--help=');
  if (process.argv.some(isHelp)) {
    const full = process.argv.some((a, j) =>
      (a.startsWith('--help=') && a.slice(7).toLowerCase() === 'all') ||
      ((a === '--help' || a === '-h') && String(process.argv[j + 1]).toLowerCase() === 'all'));
    if (full) showFullHelp();
    else showShortHelp();
    process.exit(0);
  }
}
if (process.argv.includes('--version') || process.argv.includes('-v')) {
  console.log(`lattice ${pkgVersion() ?? ''}`);
  process.exit(0);
}

// Argv parsing — supports both named flags and positional args. The layout
// CSS positional is optional; the bundled `lattice.css` is auto-resolved
// when no .css positional is given.
//
//   node lattice.js source.md output.pdf [palette]                 # bundled
//   node lattice.js source.md custom.css output.pdf [palette]      # override
//   node lattice.js -o out.pdf -p cuoio source.md                  # named flags
//
// Named flags take precedence over positional args when both are given.
function parseArgs(argv) {
  const flags = { quiet: false };
  const positional = [];
  // The options live in ONE table (lib/cli/options.js) that shell completion reads too, so a
  // flag added there is accepted, offered on Tab and checked against the docs in one place.
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (SWITCH_BY_FLAG[a]) { flags[SWITCH_BY_FLAG[a].key] = true; continue; }
    // Retired 2026-09-28 with the `caption:` key (engineering/decisions/2026-09-28-say-not-caption.md).
    // Named, not left to the unknown-option error: a script still passing it asked for a privacy
    // strip, and "unknown option" does not tell them which flag gives it to them now.
    if (a === '--strip-captions') {
      console.error('error: --strip-captions is retired — use --strip-say (the author\'s spoken lines are `@say{…}` now).');
      process.exit(1);
    }
    // Renamed 2026-11-09 before any release shipped it: `--fonts` read as choosing fonts, and it only decides what an
    // export embeds. Named here for the same reason as --strip-captions above.
    if (a === '--fonts' || a.startsWith('--fonts=')) {
      console.error('error: --fonts was renamed — use --font-embedding (same words: exact, used, full or system).');
      process.exit(1);
    }
    // --flag=value form
    const eq = a.match(/^(--?[A-Za-z][\w-]*)=(.*)$/);
    if (eq && VALUE_BY_FLAG[eq[1]]) { flags[VALUE_BY_FLAG[eq[1]].key] = eq[2]; continue; }
    // --flag value form
    if (VALUE_BY_FLAG[a]) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('-')) {
        console.error(`error: ${a} requires a value`);
        process.exit(1);
      }
      flags[VALUE_BY_FLAG[a].key] = v;
      i++;
      continue;
    }
    if (a.startsWith('-')) {
      console.error(`error: unknown option: ${a}`);
      console.error('Run with --help to see available options.');
      process.exit(1);
    }
    positional.push(a);
  }
  return { flags, positional };
}

const { flags, positional } = parseArgs(process.argv.slice(2));
// `--lens <id>` sends a copy outside the room: speaker notes and say lines go with everything else private, through the
// one audited strip below (`--strip-notes`, `--strip-say`), unless `--lens-notes` asks for the presenter's copy
// (engineering/decisions/2026-12-11-lente-deck-state-machine.md §5.2).
if (flags.lens && !flags['lens-notes']) {
  flags['strip-notes'] = true;
  flags['strip-say'] = true;
}

// THE PLUGINS THIS RUN SWITCHES OFF — one list, handed to BOTH the engine and the plugins' CLI
// bakes (plugin-system phase D: the bake used to get none, so a plugin the engine switched off
// still baked its figures into the deck). A name no plugin has is an error, not a no-op: a typo
// would otherwise export the very figures the caller asked to leave out.
// Every occurrence counts (`--disable-plugin a --disable-plugin b`): parseArgs keeps only the last
// value of a flag, which would silently re-enable `a`.
const PLUGINS_DISABLED = Object.freeze([...new Set(process.argv.slice(2).flatMap((a, i, argv) => {
  if (a === '--disable-plugin') return [argv[i + 1] || ''];
  if (a.startsWith('--disable-plugin=')) return [a.slice('--disable-plugin='.length)];
  return [];
}).join(',').split(',').map((n) => n.trim()).filter(Boolean))]);
{
  const { PLUGIN_GRAMMAR } = require('./lib/plugins/grammar.generated.mjs');
  const known = PLUGIN_GRAMMAR.map((g) => g.name);
  const unknown = PLUGINS_DISABLED.filter((n) => !known.includes(n));
  if (unknown.length) {
    console.error(`error: --disable-plugin: no plugin is named ${unknown.map((n) => `"${n}"`).join(', ')} (plugins: ${known.join(', ')})`);
    process.exit(1);
  }
  // An EMBEDDED plugin loads on every render and nothing switches it off; saying so beats a flag that quietly does nothing.
  const embedded = PLUGIN_GRAMMAR.filter((g) => g.embedded && PLUGINS_DISABLED.includes(g.name)).map((g) => g.name);
  if (embedded.length) {
    console.error(`error: --disable-plugin: ${embedded.map((n) => `"${n}"`).join(', ')} ${embedded.length > 1 ? 'are embedded plugins' : 'is an embedded plugin'}, part of how Lattice reads and draws a slide, and cannot be switched off`);
    process.exit(1);
  }
}
// THE DEFAULT SET THIS RUN LOADS FROM (plugin-system §9 decision 9) — `undefined`, every shipped
// plugin, unless `--default-plugins` narrows it. Like PLUGINS_DISABLED it goes to BOTH the engine
// and `bakeDeck`, so the two admit the same plugins from the same deck. `none` is the empty set;
// a name no plugin has is an error, for the reason a mistyped --disable-plugin is.
const PLUGINS_DEFAULTS = flags['default-plugins'] === undefined ? undefined : Object.freeze((() => {
  const raw = String(flags['default-plugins']).trim();
  // An EMPTY value is refused, not read as `none`: a script passing an unset `$VAR` would otherwise
  // switch every default plugin off without a word.
  if (!raw) {
    console.error("error: --default-plugins needs plugin names or 'none'");
    process.exit(1);
  }
  const names = raw === 'none' ? [] : [...new Set(raw.split(',').map((n) => n.trim()).filter(Boolean))];
  const { PLUGIN_GRAMMAR } = require('./lib/plugins/grammar.generated.mjs');
  const known = PLUGIN_GRAMMAR.map((g) => g.name);
  const unknown = names.filter((n) => !known.includes(n));
  if (unknown.length) {
    console.error(`error: --default-plugins: no plugin is named ${unknown.map((n) => `"${n}"`).join(', ')} (plugins: ${known.join(', ')}; or none)`);
    process.exit(1);
  }
  return names;
})());
// The plugin knobs as the engine and `bakeDeck` both take them — one object, so the two can never
// be configured apart.
const PLUGIN_HOST = Object.freeze({ disabled: PLUGINS_DISABLED, ...(PLUGINS_DEFAULTS === undefined ? {} : { defaults: PLUGINS_DEFAULTS }) });

// Resolve mdFile + outFile + cssFile + paletteArg from positionals, with
// named flags overriding. Positional shape:
//   [source.md] [output.pdf | custom.css] [output.pdf | palette] [palette]
//
// A `.lattice` project file (the Studio's own format) is unpacked first, by the Studio's own reader, into a private
// folder shaped like a deck this CLI renders: `deck.md`, its photos in `assets/` as their original bytes, and a
// one-run package store (lib/export/lattice-input.js). The input is judged by its BYTES: a zip is a `.lattice`
// whatever it is called, and other binary bytes are refused here, never parsed as Markdown (they used to run into
// a 60 s navigation timeout).
const LATTICE_INPUT = (() => {
  const input = positional[0];
  if (!input || input === '-') return null;
  const { sniffInput, unpackSync } = require('./lib/export/lattice-input.js');
  const kind = sniffInput(input);
  if (kind === 'binary') {
    console.error(`error: ${input} is not a Markdown deck or a .lattice project file`);
    process.exit(1);
  }
  if (kind !== 'zip') return null;
  let out;
  try {
    out = unpackSync(input);
  } catch (e) {
    console.error(`error: ${input}: ${e.message}`);
    process.exit(1);
  }
  const home = require('./lib/packages/home.js');
  const { printableLine } = require('./lib/cli/package-gate.js');
  if (!flags.quiet) {
    if (out.photos.length) console.log(`  photos: ${out.photos.length} from the .lattice, as the Library stored them`);
    if (out.packages.length) console.log(printableLine(`  packages: ${out.packages.map((p) => `${p.type} ${p.name}`).join(', ')} (from the .lattice, used for this render only)`));
  }
  // The file's packages are searched BEFORE the user's store (PACKAGES_ROOTS below). Where one replaces an installed
  // package of the same name, that is said where it is actually used (`noteFileWins`), never here.
  for (const r of out.refused) console.error(printableLine(`warning: the .lattice photo ${r.name} is not used: ${r.why}`));
  // `--trust`: the code packages THIS file carries run for this render, at the digests they have now. Nothing is
  // written to the trust store, and an installed code package still needs `lattice packages trust`.
  if (flags.trust) {
    const { acceptedDigests } = require('./lib/packages/trust.js');
    const { grantForThisRun } = require('./lib/cli/code-door.js');
    for (const p of out.packages) {
      const found = (p.type === 'component' || p.type === 'plugin') && home.findInstalled(out.store, p.type, p.name);
      const digests = found ? acceptedDigests(found.pkg) : [];
      if (!digests.length || !(found.pkg.code || found.pkg.roles?.['render.js'])) continue;
      grantForThisRun(p.type, p.name, digests);
      if (!flags.quiet) console.log(printableLine(`  --trust: the code in the ${p.type} ${p.name} runs for this render only`));
    }
  }
  // The rest of the run reads the unpacked deck. Its packages are found through PACKAGES_ROOTS.
  positional[0] = out.deck;
  return { file: input, ...out };
})();
if (flags.trust && !LATTICE_INPUT) console.warn('note: --trust runs the code packages a .lattice input carries; this input is not a .lattice, so it is ignored');
const mdFile = positional[0];
// Where a render may read local files: the deck's folder and Lattice's own install, judged by REAL path, so a
// symlink in the deck folder and a typed `file:///etc/x` are refused (lib/core/file-confine.js; media note §4.11).
const DECK_CONFINE = require('./lib/core/file-confine.js').createFileConfiner([mdFile && mdFile !== '-' ? path.dirname(path.resolve(mdFile)) : process.cwd(), PKG_ROOT]);
let cssFile, outFile, paletteArg;
// Did the CALLER supply the layout stylesheet, or did we construct the default? On
// the default path the sheet is `dist/lattice.css` and its name is unambiguously
// `lattice`, so the name is passed rather than searched for. Only a caller-supplied
// sheet has an identity we genuinely cannot know.
let cssIsDefault = false;
if (positional[1]?.endsWith('.css')) {
  cssFile    = positional[1];
  outFile    = positional[2];
  paletteArg = positional[3];
} else {
  cssFile    = path.join(PKG_ROOT, 'dist', 'lattice.css');
  cssIsDefault = true;
  outFile    = positional[1];
  paletteArg = positional[2];
}
// Named flags override positional resolution.
if (flags.css)     { cssFile = flags.css; cssIsDefault = false; }
if (flags.output)  outFile    = flags.output;
if (flags.palette) paletteArg = flags.palette;
const QUIET = flags.quiet;
const NOTES_SIDECAR = !!flags.notes;
const CAPTIONS = !!flags.captions;
// `--narrate`: voice the --player export with Kokoro, the Studio's on-device voice (optional
// kokoro-js; lib/export/narrate-kokoro.mjs). This is how `lattice video deck.md` gets its audio.
const NARRATE = !!flags.narrate;
const PLAYER_MODE = flags['player-mode'] ?? null;
// Both act on the self-contained player only; said here rather than silently ignored. (The
// `player: true` front-matter key also enables it, so this reads the flag the CLI was given.)
if ((NARRATE || PLAYER_MODE !== null || flags['player-consent']) && !flags.player && !QUIET) {
  console.warn(`note: ${NARRATE ? '--narrate' : PLAYER_MODE !== null ? '--player-mode' : '--player-consent'} applies to the --player export; it is ignored unless the deck asks for one (--player or 'player: true')`);
}
if (PLAYER_MODE !== null && !PLAYER_MODES.includes(PLAYER_MODE)) {
  console.error('error: --player-mode is light, dark or system');
  process.exit(1);
}
// `--strip-notes`: the privacy strip for the self-contained player. Notes ride by
// default (present-from-it), but this scrubs them from EVERY baked copy — the slide
// DOM aside, the PDF text annotation, AND the envelope `source` (design doc §Notes
// on export) — so a shared file leaks no speaker text.
// Instrumentation, not authoring: hold the deck still so a rig can measure it (page N
// must stay slide N). See the AUTOSPLIT comment below.
const NO_SPLIT = !!flags['no-split'];
// --fit-pack NAME: the measured split (2026-10-28-fit-everywhere-model.md §16). A slide splits only
// when it overflows at its box and venue, and its members are packed onto body pages by measured
// height with this packer (`@laticent/fluido`'s `pack`). Unset, the split is today's structural one.
const FIT_PACK = flags['fit-pack'] || null;
// `--fit-pack` measures any deck, so the engine draws a phone chart for the page its coda leaves (lib/engine/index.js
// `activeMeasured`); without it the engine reads the deck's `fit:`, the same rule the split below uses.
const MEASURED_OPT = FIT_PACK ? { measured: true } : {};
const FIT_MEMORY = flags['fit-memory'] ? path.resolve(flags['fit-memory']) : null;
if (FIT_PACK && !['greedy', 'balanced', 'knuth-plass'].includes(FIT_PACK)) {
  console.error(`✗ --fit-pack must be greedy, balanced or knuth-plass (got "${FIT_PACK}")`);
  process.exit(2);
}
const STRIP_NOTES = !!flags['strip-notes'];
// --player-consent: the web origins the player may load pictures from after the reader allows it.
// Each must be an origin (`https://host[:port]`); anything else is an error, not a silent drop.
const PLAYER_CONSENT = (() => {
  const raw = String(flags['player-consent'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  // An origin is a scheme, a host and an optional port: `https://Images.Example.com/` is one (the
  // URL parser lowercases it); a path, a query, a fragment or a user name is not.
  const bad = raw.filter((r) => {
    try {
      const u = new URL(r);
      return !/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash || u.username || u.password;
    } catch {
      return true;
    }
  });
  if (bad.length) {
    console.error(`error: --player-consent takes web origins like https://images.example.com, not ${bad.map((b) => `"${b}"`).join(', ')}`);
    process.exit(1);
  }
  return raw.map((r) => new URL(r).origin);
})();
// `--strip-say`: the SEPARATE privacy strip for the say (read-as) channel —
// orthogonal to `--strip-notes`. Notes (private, for the presenter) and say lines (public,
// what a slide speaks) are independent channels, so each has its own strip. This scrubs the
// author's say OVERRIDES — every `<!-- @say{…} -->` — from the baked copies: the read-along `.vtt` (those slides fall back to the generated projection) and
// the envelope/attached `source`. Notes and the auto DOM projection are untouched.
const STRIP_SAY = !!flags['strip-say'];
// Compose the privacy strips for any re-embedded SOURCE copy (the player envelope, the
// PDF-attached source, the reopenable `.lattice`): under `--strip-notes` every private comment
// (each `@note{…}` and each plain comment), and/or under `--strip-say` every `@say{…}`. A note is
// named in the source, so the kernel classifies each comment where it stands; nothing is lifted
// from the render (engineering/decisions/2026-11-20-four-notes.md N5).
// Which cut `strippedSlidesOrAuthored` measured as reproducing the deck. Read here so the
// SOURCE this ships is the one that was rendered — see the note at that function. ONE cut for
// both channels, because pass 2 renders ONE combined source; a per-channel cut would be a
// measurement of a document nothing renders.
let scrubBoundary = 'preserve';
// Whether that value is a MEASUREMENT or still the initial guess. `strippedSlidesOrAuthored`
// can fall back with neither cut reproducing the deck, and then `scrubBoundary` stays at
// `'preserve'` because nothing set it — which reads identically to a deck that measured
// `'preserve'` and matched. `attachmentCut` reports its own confidence, so it must not inherit
// this one's without knowing which it is.
let scrubBoundaryMeasured = false;
// ONE PASS, NOT TWO CHAINED — `stripChannelsFromSource`, not `stripNotes…` then `stripSay…`.
// This line used to run them in sequence and call that "order-independent, the two comment
// classes are disjoint". Disjoint bodies is not the whole interaction: once both cuts became
// line-aware they meet through BLANK-LINE ACCOUNTING, and a checker measured 350 of 13,122
// (source × cut) pairs disagreeing on order — a note comment directly above a say comment
// shipping the 1-byte residue this flag pair exists to remove. The kernel judges every comment
// against the source's own neighbors, so there is no order left to get wrong.
// The composition carries no reporting — the pure half, so `strippedSlidesOrAuthored` can call
// it once per candidate cut without warning the author twice about the same deck.
function composeStrippedSource(src, boundary = scrubBoundary) {
  return notesCore.stripChannelsFromSource(src, {
    notes: STRIP_NOTES,
    say: STRIP_SAY,
    boundary,
  });
}
const survivorWarned = new Set();
function stripSharedSource(src, boundary = undefined) {
  const out = composeStrippedSource(src, boundary ?? scrubBoundary);
  if (STRIP_NOTES) {
    // FAIL-CLOSED. Check the OUTPUT rather than trusting the classifier: a comment still
    // standing that is not a directive, a record, a pragma or a public note (`@say`, `@alt`,
    // `@handout`) is suspected private text that got through. Reported, never silent — a `--strip-notes` export that quietly keeps a note is
    // the one failure the author cannot take back once the file is sent.
    const survivors = notesCore.auditStrippedSource(out);
    // Once per run: `--embed-source` and `--reopenable` scrub two sources when `--size` or
    // `--print` makes them differ, and the same survivor would otherwise be reported twice.
    const key = survivors.join('\u0000');
    if (survivors.length && !survivorWarned.has(key)) {
      survivorWarned.add(key);
      console.warn(
        `  WARNING: --strip-notes left ${survivors.length} comment(s) in the embedded source that look like speaker text.\n` +
          // Wide enough for the whole line a survivor carries. A survivor is not always just
          // a body: the audit appends WHY it is reported (a directive the engine consumed, an
          // unterminated comment), and a 70-column cut landed mid-explanation — leaving the
          // author the alarm without the half that says what to do about it.
          survivors.slice(0, 3).map((s) => `    · ${s.replace(/\s+/g, ' ').slice(0, 160)}`).join('\n') +
          (survivors.length > 3 ? `\n    · …and ${survivors.length - 3} more` : '')
      );
    }
  }
  return out;
}
const {
  OVERFLOW_MARKER_LEVELS, isKnownOverflowMarker, stripMarkerForLevel,
} = require('./lib/core/resolve-overflow-marker');
const { resolveExportOverflowMarker } = require('./lib/export/marp-bundle');
const { exportSettingsBlock } = require('./lib/core/export-settings');
const { exportDeckStyleText } = require('./lib/export/export-scaffold');
const { exportGlobalCss } = require('./lib/export/author-css');
const { splitKatexSheet } = require('./lib/export/katex-inline');
const { readClassAttr, splitSections } = require('@laticent/ordito');
// The label-drop channel's READER half — same grammar as the writer, one module
// (lib/plugins/chart-family/shared/label-drops.js), so the two cannot drift.
const { decodeLabelDrops } = require('./lib/plugins/chart-family/shared/label-drops');
const {
  ENGINE_SCRIPT_ATTR,
  INSTALL_AUTHOR_DEFERRAL_PROBE_SRC,
  READ_AUTHOR_DEFERRAL_PROBE_SRC,
  formatAuthorDeferralWarning,
} = require('./lib/core/author-deferral-probe');
// EVERY `<script>` this file emits into the rendered document opens with this, and a
// census test pins that (test/unit/export/engine-script-marker.test.js). The attribute
// is what the author-deferral probe uses to tell OUR script from the deck's: an
// unmarked emitter would make the probe blame us for the engine's own timers, i.e. a
// false-positive warning on every deck that uses that feature.
const ENGINE_SCRIPT_OPEN = `<script ${ENGINE_SCRIPT_ATTR}>`;
const NOTES_ICON = !!flags['notes-icon'];
// --grid: the A1–H8 grid `@callout{for=…}` names, drawn over every picture (picture-callouts-place.js drawGrids), so an
// author can read a cell's name off a render. An authoring aid: never on by default.
const CALLOUT_GRID = !!flags.grid;
const EMBED_SOURCE = !!flags['embed-source'];
// `--reopenable`: carry the deck's `.lattice` inside the PDF / PPTX, the payload the Studio's
// "Re-openable in Lattice" switch embeds, so the file imports through the Studio's Import deck
// (lib/core/reopenable.js; engineering/decisions/2026-10-05-reopenable-exports.md).
const REOPENABLE = !!flags.reopenable;
const KEEP_VECTOR_IMAGES = !!flags['keep-vector-images'];
const CHROME_PDF = !!flags['chrome-pdf'];
// The page-per-step export (engineering/decisions/2026-11-09-steps-as-a-behavior.md §4; the owner's D1).
const STEP_PAGES = !!flags.steps;
// JPEG quality of the shared writer's background photo (lib/core/pdf-compose).
// Chrome's fast PNG encoder for that photo: same pixels, ~3x the bytes on a flat slide, ~2.5x quicker.
// On under `node --test` (it marks every process a test starts with NODE_TEST_CONTEXT) so the
// integration tier fits its CI timeout; off for a real export. LATTICE_PDF_PHOTO_FAST=1/0 overrides.
const PDF_PHOTO_FAST = process.env.LATTICE_PDF_PHOTO_FAST
  ? process.env.LATTICE_PDF_PHOTO_FAST === '1'
  : Boolean(process.env.NODE_TEST_CONTEXT);
// Who the overflow marker in the printed artifact is addressed to. Same setting,
// same kernel and same precedence as the Marp exporter — `--overflow-marker` for
// this render, `LATTICE_OVERFLOW_MARKER` as the standing answer, else `reader`.
//
// This path used to be hard-wired to the equivalent of `off`: it stripped every
// marker and warned the author on stderr. That was defensible on its own, but it
// made the setting one that the PRIMARY export did not read — so `--overflow-marker=author`
// silently did nothing in a PDF, and a clipped slide in the most-used artifact went
// out looking finished while the same deck exported to Marp said "Content clipped".
// engineering/decisions/2026-07-30-overflow-marker-register.md
const OVERFLOW_MARKER = resolveExportOverflowMarker({
  chosen: typeof flags['overflow-marker'] === 'string' ? flags['overflow-marker'] : null,
  workspace: process.env.LATTICE_OVERFLOW_MARKER ?? null,
});
if (flags['overflow-marker'] !== undefined && !isKnownOverflowMarker(flags['overflow-marker'])) {
  console.error(`lattice: --overflow-marker must be one of ${OVERFLOW_MARKER_LEVELS.join(', ')}`);
  process.exit(1);
}
for (const bad of OVERFLOW_MARKER.ignored) {
  const where = bad.tier === 'this export' ? '--overflow-marker' : 'LATTICE_OVERFLOW_MARKER';
  console.warn(`  ⚠ ${where}='${bad.value}' ignored — ${bad.reason || 'not a known level'}.`);
}
// PRESENT is resolved below, once the deck front matter is parsed (it can be
// enabled by `--present` OR a `present: true` front-matter key, mirroring --fluid).
// FLUID_VIEW is resolved below, once the deck front matter is parsed (it can be
// enabled by `--fluid` OR a `fluid: true` front-matter key).

if (!mdFile || !outFile) {
  console.error('Usage: lattice <deck.md> <output> [palette] [options]');
  console.error('  e.g. lattice deck.md deck.pdf');
  console.error('');
  console.error('Run `lattice --help` for the common options, `lattice --help all` for every one.');
  process.exit(1);
}

// Output format is driven by the output extension: `.pptx` → image-per-slide
// PowerPoint (owned, Calco's writer), `.png` → one PNG per slide (`<base>.NNN.png`),
// `.zip` → an IMAGE SET (a zip of one raster per slide — PNG/JPEG/WebP — plus opt-in
// thumbnails and standalone chart/diagram SVGs), `.html` → the rendered HTML as the
// DELIVERABLE (no PDF at all), `.pdf` → the vector, selectable-text path. PPTX/PNG/
// the image set are rasterized from the same headless-Chromium render the PDF uses,
// so every format is byte-for-byte the same pixels.
//
// THE TABLE IS CLOSED, and that is the whole point of it being a table. It used to end
// in `: 'pdf'`, so ANY unrecognized extension rendered a PDF and wrote it under the name
// the caller asked for: `lattice deck.md out.webp` produced a file whose bytes `file(1)`
// reads as "PDF document" and whose name says WebP. `.webp`/`.jpeg` are the ones that
// actually get asked for — they ARE supported formats, via `--image-format` inside a
// `.zip` — so the refusal below names that route rather than a bare list of extensions.
// A format is added by adding a row here, never by a caller guessing an extension.
const OUT_EXT = path.extname(outFile).toLowerCase();
//
// `.html` used to fall through to 'pdf', which wrote PDF BYTES INTO A FILE NAMED
// `.html` and put the real HTML in a second `<out>.html.html` — a silently
// mislabeled file, because the sidecar name is derived by stripping the output
// extension and appending `.html`. It is a first-class format now rather than a
// rejected extension: the HTML sidecar was always a real artifact of every render,
// so the only thing missing was a way to ask for it WITHOUT paying `page.pdf`.
//
// This is NOT a browser-free path and must not be sold as one. The deck still
// renders in Chromium — the auto-split, overflow and legibility passes measure laid-out
// DOM, and the HTML written here is the post-split result of those passes, which is
// exactly what makes it worth having. What it skips is the PDF encode (plus the
// PDF-only SVG rasterize pass): 2.3% of a 1-slide render and 15% of a 58-slide one,
// so the whole-run saving is ~18% on a large deck and UNDER 1% on a one-slide
// fixture, where browser startup dominates. Do not pick this format for speed on a
// small deck — there is none
// (engineering/decisions/2026-08-16-render-format-cost-assessment.md). For markup
// without layout, call `lib/engine` directly instead — that IS browser-free, and it
// is a different coverage tier, not a faster version of this one.
const OUT_FORMATS = Object.freeze({
  '.pdf': 'pdf',
  '.pptx': 'pptx',
  '.odp': 'odp',
  '.png': 'png',
  '.zip': 'imageset',
  '.html': 'html',
  // The deck as a project file the Studio opens (lib/core/reopenable.js), written with no render.
  '.lattice': 'lattice',
});
// The lossy image formats the image-set encoder DOES speak — just not as a loose
// per-slide output. A caller who typed one meant "one image per slide in this format",
// so the error hands them the command that does exactly that.
const IMAGE_SET_EXTS = Object.freeze({ '.webp': 'webp', '.jpeg': 'jpeg', '.jpg': 'jpeg' });
// NO extension is NOT an unknown format — it is the sidecar idiom, and it stays PDF.
// `lattice deck.md .scratch/out/player-input --player` is how this repo's own player
// verifiers render (tools/verify-player-input.mjs, tools/verify-narrated-player.mjs):
// the deliverable is the `<out>.html` sidecar, the PDF is a byproduct nobody opens, so
// the output path deliberately carries no extension. Nothing is mislabeled there —
// there is no label — which is the whole difference from `out.webp`. Refusing it broke
// all three call sites, and they are the committed HARD RULE #23 evidence for the
// exported player, so a refusal here costs a verification surface and buys nothing.
const OUT_FORMAT = OUT_EXT ? OUT_FORMATS[OUT_EXT] : 'pdf';
if (!OUT_FORMAT) {
  // Report the extension AS TYPED. OUT_EXT is lowercased for the lookup, and telling
  // someone who typed `out.WEBP` that '.webp' is unsupported invites the reply "I did
  // not write that".
  const typed = path.extname(outFile);
  console.error(`error: unsupported output extension '${typed}' — lattice writes ${Object.keys(OUT_FORMATS).join(', ')}.`);
  const asImageSet = IMAGE_SET_EXTS[OUT_EXT];
  if (asImageSet) {
    // The command has to run AS PRINTED, so both paths keep the form the caller gave —
    // a basename would resolve against the cwd and quietly mean a different file.
    console.error(`  ${asImageSet.toUpperCase()} slides ship as an image set — one image per slide in a zip:`);
    console.error(`    lattice ${mdFile} ${outFile.slice(0, -typed.length)}.zip --image-format ${asImageSet}`);
  }
  process.exit(1);
}
// Image-set tuning, normalized to a complete config (defaults = perfect-fidelity PNG,
// thumbnails on, SVG extraction on). Resolved even for non-imageset outputs — it is
// inert there. Undefined flags fall through to the kernel's DEFAULTS.
const { normalizeImageSetOptions, resolveRasterScale, resolveThumbScale, svgBackgroundFill, svgLookMode, dpiFor, embedRasterDpi, KEYED_CHART_LAYOUTS } = require('./lib/export/image-set');
const IMAGE_SET_OPTS = normalizeImageSetOptions({
  format: flags['image-format'],
  size: flags['image-size'],
  quality: flags['image-quality'] !== undefined ? Number(flags['image-quality']) : undefined,
  thumbnails: flags['no-thumbnails'] ? false : undefined,
  thumbWidth: flags['thumb-width'] !== undefined ? Number(flags['thumb-width']) : undefined,
  extractSvg: flags['no-svg'] ? false : undefined,
  mode: flags['image-mode'],
  svgBackground: flags['svg-background'],
});
// THE CORNER'S EXPORT TARGET. A rounded corner is a hole the artifact has to be able to
// hold — an alpha channel, or a live document whose host paints behind it. `.zip` is the
// only output whose capability depends on a flag, because the image format IS the choice
// (png/webp carry alpha, jpeg has no such channel). Everything else is fixed by the
// container. The capability table and the per-format measurements live in
// lib/core/corner-export-capability.mjs — NOT in resolve-slide-corners.js, which answers the
// different question of what the DECK asked for.
const { cornerSurvivesExport, isFlatExportTarget } = require('./lib/core/corner-export-capability.mjs');
const CORNER_TARGET = OUT_FORMAT === 'imageset' ? IMAGE_SET_OPTS.format : OUT_FORMAT;
const CORNER_SURVIVES = cornerSurvivesExport(CORNER_TARGET);
// --raster swaps the PDF's vector page content for one full-bleed slide image
// per page (the same 2× screenshots the PPTX path uses) — a maximum-compatibility
// mode for viewers that mishandle vector constructs. Selectable text is lost, so
// it is opt-in; the vector path stays the default. PDF only: PPTX/PNG are raster
// by construction, so the flag is meaningless (and warned) there.
const RASTER_PDF = !!flags.raster && OUT_FORMAT === 'pdf';
if (flags.raster && OUT_FORMAT !== 'pdf') {
  // Two different reasons the flag is meaningless here, and the old message asserted
  // the wrong one for `.html` ("already image-per-slide" — it has no images at all).
  const why = OUT_FORMAT === 'html' ? 'a .html render has no page raster' : `a .${OUT_FORMAT} is already image-per-slide`;
  console.warn(`  ⚠ --raster applies only to .pdf output (${why}) — ignoring.`);
}
// --editable: real text boxes instead of one picture per slide, for the two office formats.
// Calco (@laticent/calco) reads each slide's text, photographs the slide with that text
// hidden, and writes the text back as boxes in the deck's own fonts (embedded in the .odp).
// Charts, diagrams and equations stay part of the picture.
// engineering/decisions/2026-10-06-calco-office-export-library.md.
const EDITABLE = !!flags.editable && (OUT_FORMAT === 'odp' || OUT_FORMAT === 'pptx');
if (flags.editable && !EDITABLE) {
  console.warn(`  ⚠ --editable applies only to .odp and .pptx output — ignoring.`);
}

// --paper / --orientation: fit the deck onto a standard sheet (US Letter / Legal / A4)
// instead of the default slide-sized MediaBox, keeping the PDF VECTOR (selectable text).
// `auto` picks the least-wasteful sheet + orientation for the deck's aspect — the same
// decision the Studio Print drawer makes, via the shared kernel (lib/core/print-sheet.mjs,
// HARD RULE #1). PDF only (the raster/PPTX/PNG paths are full-bleed image-per-slide).
const PAPER = flags.paper ? String(flags.paper).toLowerCase() : null;
const ORIENTATION = flags.orientation ? String(flags.orientation).toLowerCase() : null;
if (PAPER && !PAPER_CHOICES.includes(PAPER)) {
  console.error(`error: --paper must be one of ${PAPER_CHOICES.join(' / ')} (got "${flags.paper}")`);
  process.exit(1);
}
if (ORIENTATION && !ORIENT_CHOICES.includes(ORIENTATION)) {
  console.error(`error: --orientation must be one of ${ORIENT_CHOICES.join(' / ')} (got "${flags.orientation}")`);
  process.exit(1);
}
// Orientation without paper still fits the slide to a sheet (auto-picks the paper).
const PAPER_FIT = !!(PAPER || ORIENTATION);
if (PAPER_FIT && (OUT_FORMAT !== 'pdf' || RASTER_PDF)) {
  console.warn(`  ⚠ --paper/--orientation apply only to the vector .pdf export — ignoring for ${RASTER_PDF ? '--raster PDF' : `.${OUT_FORMAT}`}.`);
}
// --present writes PDF catalog hints. Scoped to `.html` deliberately: before this
// change `deck.md out.html --present` produced a (mislabeled) PDF that DID carry the
// hints, so going silent on that combination is a regression THIS change introduces,
// and it gets the warning. `--present` with .png/.pptx/.zip was already silently
// ignored and is left alone — off-path pre-existing behavior, not this diff's to
// widen (HARD RULE #18). The warning itself lives further down, next to PRESENT's
// definition: it must fire for the front-matter `present: true` form too, and the
// front matter is not parsed yet here.

// Friendly error wrapper for file reads. Bare ENOENT throws produce
// stack traces that look like crashes; this surfaces them as one-line
// errors with exit code 1.
/**
 * Read a text file, and NORMALIZE ITS LINE ENDINGS TO LF at this boundary.
 *
 * This is the CLI's only door for author-supplied text, so it is where the house LF
 * convention is enforced rather than in each of the ~55 readers downstream. `\r\n?` covers
 * Windows CRLF and classic-Mac lone CR in one pattern, at no extra cost over `\r\n`.
 *
 * WHY HERE AND NOT IN `render()`. A CRLF deck used to export in the DEFAULT PALETTE,
 * silently: `resolvePalette` is called on this raw string BEFORE and OUTSIDE the engine's
 * `render()`, so normalizing inside the engine would not have caught it (#1349). The
 * boundary has to be the read.
 *
 * Byte-safe for anything already LF — the replace is a no-op, so no committed deck's export
 * changes. It changes output only for a CRLF file, which is the file that was rendering
 * wrong. Palette CSS goes through here too; CSS is whitespace-insensitive, so that is inert.
 */
function readFileOrDie(p, label) {
  try {
    return fs.readFileSync(p, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  } catch (e) {
    if (e.code === 'ENOENT') console.error(`error: ${label} not found: ${p}`);
    else if (e.code === 'EACCES') console.error(`error: ${label} not readable (permission denied): ${p}`);
    else console.error(`error: failed to read ${label} (${p}): ${e.message}`);
    process.exit(1);
  }
}

if (flags.lenses) handOverExport();
/**
 * `--player --lenses <all|ids>` (#1854; the state machine note §5.1): one `.html` holding every approved reader view,
 * or the ids named, behind a view picker. Lente's `handOver` decides which lenses go (only reader-eligible ones; the
 * rest are named and left out). Each goes through this same CLI as `--lens <id> --player`, so each is its own
 * materialized document, passes the #2053 check and the page rule on its own, and drops notes as `--lens` does; a lens
 * that fails stops the whole file. lib/export/lens-handover.js wraps the players. Exits when done.
 */
function handOverExport() {
  handOverPreflight();
  const { handOver, openDoc } = require('@laticent/lente');
  const { latticeCutAdapter } = require('./lib/core/lente-cut.mjs');
  const doc = openDoc(latticeCutAdapter, readFileOrDie(mdFile, 'source markdown'));
  const ids = handOverIds(doc);
  if (!ids.length) handOverFail('the deck has no reader view of its own to hand over (name `full` to send the whole deck)');
  const plan = handOver(doc, ids);
  for (const l of plan.left) console.warn(`  left out: view "${l.id}" (${l.reason === 'unknown' ? 'no such view' : l.reason})`);
  if (!plan.lenses.length) handOverFail('no view named is approved and current');
  const lenses = exportEachLens(plan.lenses);
  const { handOverHtml } = require('./lib/export/lens-handover.js');
  const { directives } = require('./lib/engine/directives').parseFrontMatter(doc.text);
  const html = handOverHtml({ title: String(directives.title || path.basename(outFile, '.html')), lang: String(directives.lang || 'en'), lenses });
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, html);
  if (!QUIET) reportHandOver(lenses, html);
  process.exit(0);
}

/** What `--lenses` needs before it reads the deck: no `--lens`, a player written to `.html`, a Markdown deck file. */
function handOverPreflight() {
  if (flags.lens) handOverFail('it cannot be combined with --lens (one view) — pick one');
  if (!flags.player || !String(outFile || '').toLowerCase().endsWith('.html')) handOverFail('it builds a player: add --player and write a .html file');
  if (!mdFile || mdFile === '-' || LATTICE_INPUT) handOverFail('it reads a Markdown deck file');
}

function handOverFail(why) {
  console.error(`error: --lenses: nothing exported, because ${why}.`);
  process.exit(1);
}

/** The views `--lenses` names. `all` is every view an author approved; `full`, the whole deck, is never approved, so it
 *  goes only when named (`--lenses full,board`): a file meant for "the approved views" must not carry every slide. */
function handOverIds(doc) {
  if (String(flags.lenses).trim() === 'all') return doc.registry.lenses.filter((l) => l.id !== 'full').map((l) => l.id);
  return String(flags.lenses).split(',').map((x) => x.trim()).filter(Boolean);
}

/** Each view through this CLI, `--lens <id>`, into a scratch file; every other argument is passed as given. */
function exportEachLens(planLenses) {
  const os = require('node:os');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-lenses-'));
  let lenses = null;
  let failure = null;
  try {
    lenses = planLenses.map((lens) => exportOneLens(lens, path.join(scratch, `${lens.id}.html`)));
  } catch (e) {
    failure = e;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  // Exit only once the scratch folder is gone: process.exit inside the try would skip the finally.
  if (failure) handOverFail(failure.message);
  return lenses;
}

function exportOneLens(lens, out) {
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(process.execPath, [__filename, ...lensChildArgs(out), '--lens', lens.id, '--quiet'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    process.stderr.write(r.stderr || '');
    throw new Error(`view "${lens.id}" did not export (above)`);
  }
  return { id: lens.id, label: lens.label, html: fs.readFileSync(out, 'utf8') };
}

/** This run's arguments for one view's child export: `--lenses` dropped, the output pointed at `out`. */
function lensChildArgs(out) {
  const args = process.argv.slice(2);
  const childArgs = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--lenses') { i++; continue; }
    if (a.startsWith('--lenses=')) continue;
    if (a === outFile) childArgs.push(out);
    else if (a === `--output=${outFile}` || a === `-o=${outFile}`) childArgs.push(`--output=${out}`);
    else childArgs.push(a);
  }
  return childArgs;
}

function reportHandOver(lenses, html) {
  for (const l of lenses) console.log(`  view "${l.id}": ${(Buffer.byteLength(l.html) / 1024).toFixed(0)} KB`);
  console.log(`HTML: ${outFile} · ${lenses.length} view(s) · ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
  console.log('  Each view is its own document, but the file holds every view in it: anyone who has the file can read them all.');
}

// Under `--lens`: the deck as written and the lens's deck, for the #2053 check (`checkLensStyle`).
let LENS_DECKS = null;
const mdRaw = lensSource(readFileOrDie(mdFile, 'source markdown'));
/**
 * `--lens <id>`: the deck holding that one approved lens and nothing else (#1853; the state machine note §5.2). Every
 * later step reads this text, so a slide outside the lens is in no output, not merely hidden. A lens that is unknown,
 * staged, unapproved, empty or changed since approval refuses the export with its reason (fail closed).
 */
function lensSource(src) {
  if (!flags.lens) return src;
  if (OUT_FORMAT === 'lattice') {
    // A `.lattice` runs no browser, so the #2053 check cannot run, and every export runs it (owner ruling): refuse.
    console.error(`error: --lens ${flags.lens}: nothing exported, because a .lattice is the deck itself and a reader view leaves it as a PDF, PowerPoint, HTML or image export. Export the whole deck to .lattice without --lens.`);
    process.exit(1);
  }
  const { isAuthorSideLens, materialize, openDoc } = require('@laticent/lente');
  const { latticeCutAdapter } = require('./lib/core/lente-cut.mjs');
  const r = materialize(openDoc(latticeCutAdapter, src), String(flags.lens));
  if (r.ok) {
    if (!QUIET) console.log(`  lens "${flags.lens}": ${r.members.length} slide(s) kept; everything else is left out of the file`);
    LENS_DECKS = { full: src, cut: r.text };
    return r.text;
  }
  const why = isAuthorSideLens(String(flags.lens)) ? `\`${flags.lens}\` is a built-in lens for the author and the Studio chat, never a reader's, so it never leaves as its own file` : {
    unknown: 'the deck has no lens with that id (its front matter names them under `lenses:`)',
    hidden: 'the lens is staged (`hidden: true`), so it is not offered to readers',
    unapproved: 'the lens has never been approved; open it in the Studio\'s Lenses panel, preview it and approve it',
    empty: 'the lens has no slide a reader would see',
    drifted: 'the deck changed since the lens was approved; preview and approve it again',
    broken: `the lens could not be cut out cleanly${r.detail ? ` (${r.detail})` : ''}; please report the deck`,
  }[r.reason];
  console.error(`error: --lens ${flags.lens}: nothing exported, because ${why}.`);
  process.exit(1);
}
// PRINT canvas is stamped by `--print` OR by an image set's `--image-mode print`
// (one `color-mode: print` path, so the whole set renders the B&W-safe handout).
// The source transform lives in the kernel (lib/core/resolve-color-mode.js) so it
// is testable as behavior and so the permutation gate can drive this axis exactly
// as the CLI does.
const {
  withColorMode, deckColorModeToken, classTokens, readFrontMatterColorMode,
} = require('./lib/core/resolve-color-mode');
const { frontMatterValue } = require('./lib/core/front-matter-key');
const { sheetStartMark, SHEET_END_MARK } = require('./lib/core/export-shell-marks');
const { cliThemeStore, cliDeckSheet, shippedSheetText, katexFamilies, katexInlineSheet, packInlineStyles } = require('./lib/export/cli-deck-sheet');
// `--image-mode` sets the color mode of every raster image output: an image set (.zip) and loose
// PNGs (.png). It used to apply to .zip only, so `deck.md out.png --image-mode dark` rendered light
// without a word (#1895 follow-up). Any other output ignores it, and says so.
const IMAGE_MODE_APPLIES = OUT_FORMAT === 'imageset' || OUT_FORMAT === 'png';
if (flags['image-mode'] !== undefined && !IMAGE_MODE_APPLIES) {
  console.warn(`  ⚠ --image-mode applies to .png and .zip output; ignored for .${OUT_FORMAT}. Set \`color-mode:\` in the front matter instead.`);
}
const WANT_PRINT = flags.print || (IMAGE_MODE_APPLIES && IMAGE_SET_OPTS.mode === 'print');
// `--size NAME` renders the deck on another registered canvas without editing it: the same
// front-matter rewrite as the print path, so the engine, the split gate and every reader below see
// one `size:` (lib/core/sizes.js `withSize`). An unknown name fails at the size check below.
//
// The export renders on the deck's own `size:` unless `--size` names another canvas (lib/core/export-canvas.js);
// `--size deck` says "the deck's own" explicitly. A 4K deck's PDF or PowerPoint says what 4K costs and how to go down.
const FM_BLOCK = (mdRaw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
// LFM 1.0 §2.1: a reader refuses a deck of a major version it does not read, or a version line that is not a version,
// rather than render it wrong (EXTENDING §6).
// lib/core/lfm-version.js is the one reader; lint reports the same line as `lfm-version`.
{
  const { readLfmVersion, lfmVersionMessage } = require('./lib/core/lfm-version');
  const lfm = readLfmVersion(frontMatterValue(FM_BLOCK, 'lfm'));
  if (!lfm.ok) {
    console.error(`error: ${lfmVersionMessage(lfm)}`);
    process.exit(1);
  }
}
const EXPORT_CANVAS = require('./lib/core/export-canvas').exportCanvas({
  deckSize: frontMatterValue(FM_BLOCK, 'size'),
  requested: flags.size,
  format: OUT_FORMAT,
});
const mdSized = EXPORT_CANVAS.size ? require('./lib/core/sizes').withSize(mdRaw, EXPORT_CANVAS.size) : mdRaw;
if (EXPORT_CANVAS.cost4k && !flags.quiet) {
  console.log(`  Deck size is 4K; exporting at 4K (3840x2160). --size hd makes the file typically ${EXPORT_CANVAS.cost4k}x smaller.`);
}
// The flag's color mode, written into the deck as `color-mode:` (print for `--print` too), so a
// forced light or dark image renders exactly as a deck that declares that mode. Dark only when the
// palette ships a `-dark` companion: a light-only palette (the a11y-* set) stays light rather than
// being forced onto a canvas it was never tuned for, and applyImageModePalette warns.
function hasDarkCompanion(name) {
  const base = String(name).replace(/-dark$/, '');
  return fs.existsSync(path.join(PKG_ROOT, 'themes', `${base}-dark`, `${base}-dark.css`));
}
function forcedColorMode() {
  if (WANT_PRINT) return 'print';
  if (!IMAGE_MODE_APPLIES) return null;
  if (IMAGE_SET_OPTS.mode === 'light') return 'light';
  if (IMAGE_SET_OPTS.mode !== 'dark') return null;
  try {
    return hasDarkCompanion(require('./lib/core/resolve-palette').resolvePalette({ md: mdSized, cliArg: paletteArg }).name) ? 'dark' : null;
  } catch {
    return null; // a bad palette value is reported, as a usage error, where the palette resolves below
  }
}
const FORCED_COLOR_MODE = forcedColorMode();
const md = FORCED_COLOR_MODE ? withColorMode(mdSized, FORCED_COLOR_MODE) : mdSized;

// THE PLUGINS THIS DECK LOADS UNDER THIS RUN'S HOST, decided once (`admitPlugins`, the kernel the
// engine and `bakeDeck` call with the same PLUGIN_HOST knobs). Its `off` set configures the boundary
// parser, the one reader here that does not admit on its own: with math off, a `---` inside `$$`
// splits a slide in every source-side split exactly as it does in the engine (spec/LPM.md §3.2.1).
// On the default set nothing is off and this changes no rule.
const PLUGIN_ADMISSION = require('./lib/plugins/host-grammar.mjs').admitPlugins(md, PLUGIN_HOST);
require('./lib/core/boundary-parser.mjs').setBoundaryPluginsOff(PLUGIN_ADMISSION.off);

// A REFUSED deck-wide `class:` token says so HERE, not only in `lint:deck`.
//
// The register drops a component name outright, and a color token superseded by
// `color-mode:` — both silently, at the boundary, by design. That is the right
// place for the FILTER and the wrong place for the only notice: the person whose
// deck changed shape is rendering it, not linting it, and a deck that used to
// carry `class: kpi` on every slide now renders as prose with a successful exit
// code. One line on stderr is the difference between a breaking change and a
// mysterious one. The linter says the same thing with a fix (`deck-wide-component`).
const { deckClassRefusalsFromFrontMatter } = require('./lib/core/deck-class-register');
const { frontMatterBody: deckFrontMatterBody } = require('./lib/core/resolve-color-mode');
for (const { token, reason } of deckClassRefusalsFromFrontMatter(deckFrontMatterBody(md))) {
  console.error(reason === 'component'
    ? `warning: deck-wide \`class: ${token}\` names a COMPONENT — it is ignored (every slide would be a ${token} slide). Name it per slide with <!-- @meta{${token}} -->, or once for a run with <!-- @meta{${token}, carry} -->.`
    : `warning: deck-wide \`class: ${token}\` is superseded by \`color-mode:\` — it is dropped, not merged. Remove it from the class list.`);
}

// THE RETIRED FORM SHAPES THAT SUPPRESSED CHROME, for the same reason and on the
// same channel. Form stopped being configurable (2026-09-20), so a deck still
// carrying `form: off`, a deck-wide `class: no-form`, or a slide's `no-form`
// renders differently than it used to: the masthead band, the meta bay and the
// progress rail come back. That is a breaking change to somebody's deck, and it
// happens with a successful exit code and no other sign.
//
// The DETECTORS are the linter's own (HARD RULE #7 — lint rules live in
// lint-core.js and are never duplicated); this reads their `shapeChange` flag
// rather than re-deciding which values matter, so the two surfaces cannot drift.
// The inert shapes (`form: standard`, a bare `form` token) are deliberately NOT
// repeated here — they render identically, and a warning on a deck that did not
// move is what teaches people to ignore warnings.
//
// One line per finding, capped: a deck that opted out per-slide can carry dozens,
// and forty identical lines is not more informative than five plus a count.
const { findRetiredFormKey, findRetiredFormTokens } = require('./lib/authoring/lint-core');
const retiredForm = [...findRetiredFormKey(md), ...findRetiredFormTokens(md)].filter((f) => f.shapeChange);
const RETIRED_FORM_SHOWN = 5;
for (const f of retiredForm.slice(0, RETIRED_FORM_SHOWN)) {
  console.error(`warning: ${f.slide ? `slide ${f.slide}: ` : ''}${f.message}`);
}
if (retiredForm.length > RETIRED_FORM_SHOWN) {
  console.error(`warning: \u2026 and ${retiredForm.length - RETIRED_FORM_SHOWN} more retired Form opt-out(s). Run \`lattice lint\` for the full list and the fix.`);
} else if (retiredForm.length) {
  console.error(`warning: run \`lattice lint\` for the fix \u2014 Form is the composition model now and cannot be disabled.`);
}

// A RETIRED NOTE KEY (`say:`, `describe:`, `reader:`, `note:`, `caption:`, the front-matter `say:` map) or a near-miss
// note (`@Say{…}`, an unclosed brace). The render reads neither, so the line silently reaches nothing, with a
// successful exit code (engineering/decisions/2026-11-20-four-notes.md). Same channel and reason as the retired Form
// opt-outs above; the detectors are the linter's own (HARD RULE #7).
const { findRetiredNoteKeys, findMalformedNotes } = require('./lib/authoring/lint-core');
const noteFindings = [...findRetiredNoteKeys(md), ...findMalformedNotes(md)];
for (const f of noteFindings.slice(0, RETIRED_FORM_SHOWN)) {
  console.error(`warning: slide ${f.slide}: ${f.message} ${f.fix}`);
}
if (noteFindings.length > RETIRED_FORM_SHOWN) {
  console.error(`warning: \u2026 and ${noteFindings.length - RETIRED_FORM_SHOWN} more note line(s) that reach nothing. Run \`lattice lint\` for the full list, or \`lattice migrate notes\` to rewrite the deck.`);
}

// A STATE CHART STILL IN THE v1 GRAMMAR. State chart v2 moved to the flowchart grammar
// (`- -event-> Target` under a state), and a v1 `event => 2` pill now reads as part of a
// name: the machine draws with no transitions and a successful exit code. Same channel and
// reason as the two blocks above; the detector is lint-core's (HARD RULE #7).
const { findFlowchartIssues } = require('./lib/authoring/lint-core');
const v1States = findFlowchartIssues(md).filter((f) => f.shapeChange);
const v1Slides = [...new Set(v1States.map((f) => f.slide))];
for (const n of v1Slides.slice(0, RETIRED_FORM_SHOWN)) {
  const f = v1States.find((x) => x.slide === n);
  console.error(`warning: slide ${n}: this state chart is in the retired v1 grammar — ${f.message}.`);
}
if (v1Slides.length > RETIRED_FORM_SHOWN) {
  console.error(`warning: … and ${v1Slides.length - RETIRED_FORM_SHOWN} more v1 state-chart slide(s).`);
}
if (v1Slides.length) {
  console.error('warning: in a Lattice checkout, `node tools/migrate-state-chart-v1.js --write <deck>` rewrites them; `lattice lint` names each line.');
}

// Resolve palette name from the precedence chain (CLI > env > front
// matter > default). Logic lives in lib/resolve-palette.js so it can
// be unit-tested in isolation; see test/unit/palette-resolution.test.js.
const { resolvePalette, readFrontMatterTheme } = require('./lib/core/resolve-palette');
// THE theme graph, from the manifests — never re-derived from the stylesheets.
const { themeChain, flattenCssImports } = require('./lib/theme/chain.mjs');
const { THEME_EDGES } = require('./lib/theme/edges.generated.mjs');
// Whether the palette carries the texture channel — one of the export services the plugin bakes
// read (`bakeServices` below). The diagram band, look and walk themselves moved with Mermaid's
// bake into lib/plugins/mermaid/mermaid.bake.js (plugin-system phase D).
const { paletteUsesTextureChannel } = require('./lib/core/diagram-look');
// Hoisted ABOVE the plugins' bakes, which run at module-evaluation time (the font plumbing is
// declared further down; reaching it early is a TDZ throw).
const { fontFaceCss, emojiFaceCss, symbolFaceCss, iconFaceCss, emittedFamilies, dropCoveredSheetFaces } = require('./lib/fonts/face-css.js');
const { drawIconsAsSvg, drawsIconGlyphs } = require('./lib/fonts/icon-fallback.js');
const { CLIP_CELL_SELECTOR, IGNORED_CLIP_SELECTOR, IGNORED_BEARER_SELECTOR, PROBE_SRC, CONTENT_CLIPPED_SRC, LEGIBILITY_SRC, OVERPRINT_SRC, FIGURE_TEXT_FLOOR_RATIO, FRAME_TOLERANCE, NEAR_MISS_FLOOR, formatNearMissAdvisory } = require('./lib/core/overflow-probe');
const { HOLD_UNFIT_REFLOW_SRC, FORCE_OVERFLOWING_REFLOW_SRC } = require('./lib/core/table-reflow-fit');
const { ROLE_SRC: TRIM_ROLE_SRC, MEASURE_SRC: TRIM_MEASURE_SRC, APPLY_SRC: TRIM_APPLY_SRC, CLEAR_SRC: TRIM_CLEAR_SRC, FIND_SRC: TRIM_FIND_SRC, CLEAR_BOXES_SRC: TRIM_CLEAR_BOXES_SRC, VERIFY_SRC: TRIM_VERIFY_SRC, FINALIZE_SRC: TRIM_FINALIZE_SRC, FIT_EPSILON: TRIM_FIT_EPSILON, planTrim, trimRecord } = require('./lib/core/guards-trim');
// "May this slide be cut?" has ONE answer, like "may this BLOCK be cut?" two lines up.
// This was open-coded here as `/\bguards-strict\b/.test(cls) && !/\bguards-loose\b/`,
// and `-` is a non-word character, so `\b` matches at a hyphen: `no-guards-strict` and
// `guards-strict-x` enabled the trim here and not in the runtime, and
// `x-guards-loose guards-strict` disabled it here and not there. Same deck, two answers
// about whether a slide is trimmable at all (HARD RULE #1). Injected from the kernel.
const { TRIM_ENABLED_SRC } = require('./lib/core/resolve-fit');
// The verdict half of the same measurement — extent + legibility → the
// `{ ratio, canSplit, splitRatio }` the overflow RING reads. (It fed `resplitDoc` until
// 2026-09-01; the split is structural now and consults no measurement.) See lib/core/split-verdict.js.
const { SPLIT_VERDICT_SRC } = require('./lib/core/split-verdict');
const { deckSlideSections, DECK_SLIDES_SRC } = require('./lib/core/deck-slides');
const { usedHydrators, hydrateScript, settleBarrierScript, settleBudget, payloadPath, payloadScript } = require('./lib/plugins/hydrate-script');
const { bakeDeck } = require('./lib/plugins/host-bake');
const { SETTLE_FONTS_SRC } = require('./lib/core/font-settle');
const { EQUALIZE_CARD_TAGS_SRC } = require('./lib/core/card-tag-equalize');
// The layout passes an export bakes, one ordered list with the Studio's Webpage export (lib/core/export-layout-passes.js).
const { EXPORT_LAYOUT_PASSES_SRC } = require('./lib/core/export-layout-passes');
// The picture callouts the page has not placed yet, placed now: the count of lists that changed, as the passes beside it
// count (the inline script usually got there first, and then this writes nothing). A list whose leaders a worker is
// routing (`data-routing`) is placed again by its answer, so it is left to it (awaitPictureRouting waits for it).
const PLACE_PICTURE_CALLOUTS_SRC = `function (doc) {
  var P = globalThis.__latticePictureCallouts;
  if (!P) return 0;
  var q = 'ol.picture-callouts:not([data-placed]):not([data-routing])';
  var before = doc.querySelectorAll(q).length;
  if (!before) return 0;
  P.placeAll(doc);
  return before - doc.querySelectorAll(q).length;
}`;
const { ROUGH_INK_STRUCTURES, pathsForPlan } = require('./lib/core/rough-ink');
const { MEASURE_ROUGH_INK_SRC, PAINT_ROUGH_INK_SRC } = require('./lib/core/rough-ink-dom');
// HARD RULE #22, STYLESHEET channel. Every `<style>` this file writes carries CALLER CSS
// — the `--css` layout sheet and the palette file are caller-supplied by construction,
// and a deck's own front-matter `style:` block rides in the same element. A `<style>`'s
// content is HTML RAWTEXT: it ends at the first `</style`, from inside a well-formed CSS
// comment or string just the same, and everything after it is parsed as MARKUP. In the
// emitted `.html` and in `--player` that markup ships to whoever opens the file (a
// `<link rel=stylesheet>` becomes a beacon in every copy); in the render page it runs in
// the browser this process drives. The guard escapes ONLY the element terminator, is
// idempotent, and returns its input BY IDENTITY when there is nothing to escape — which
// is every real stylesheet, so exported bytes are unmoved. `require()` of an `.mjs` is
// native on this repo's pinned engines (>=22.12) and the house idiom here (leading-is.js,
// comment-directive.js, boundary-parser.js, lib/plugins' math grammar all do it).
// See engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md.
const { sanitizeStyleText } = require('./lib/core/sanitize-style-text.js');
// The remote-subresource policy for the LIVE html this run writes — shared with the docs-site
// preview frames so an author's preview and their reader's file cannot disagree (HARD RULE #1).
const { subresourceCspMeta } = require('./lib/core/subresource-csp.mjs');
const { lockedCspMeta } = require('./lib/core/export-load-lock.js');
// Pin /CreationDate + /ModDate on the way out, so re-rendering an unchanged deck
// writes byte-identical bytes and git stores nothing new (HARD RULE #1: both PDF
// write sites below call the one kernel).
const { pinPdfTimestamps, pinPdfLibDates, resolveEpoch } = require('./lib/core/pdf-timestamps');
const {
  OVERFLOW_TAB_TEXT_SRC,
  LEGIBILITY_TAB_TEXT_SRC,
  LEGIBILITY_TAB_HINT_SRC,
} = require('./lib/runtime/fluid-view-policy');
// The three RENDER-TARGET front-matter keys (`fluid:` / `player:` / `present:`), read
// through the shared kernel rather than three inline regexes here (HARD RULE #1). The
// regexes this replaces were `$`-anchored, so a trailing YAML comment made the key match
// nothing and silently do nothing; the kernel reads through `frontMatterScalar` like every
// other register in the same block. lib/authoring/lint-core.js lints against the same
// vocabulary, so a warning and a render cannot disagree about what `on` means.
const { readRenderTargetKey } = require('./lib/core/render-target-keys');
const fitBerth = require('./lib/core/fit-berth');
const { BERTH_SRC } = fitBerth;
// `--image-mode light|dark` on a .png or .zip forces the palette's light / dark variant
// (the same `<name>-dark` companion the Studio's dark export picks — HARD RULE #1),
// on top of the normal precedence chain, and FORCED_COLOR_MODE above writes the same mode
// into the deck as `color-mode:`. `inherit`/`print` leave the resolved name alone. A missing
// dark companion falls back to the base name, light, with a warning.
function applyImageModePalette(name) {
  if (!IMAGE_MODE_APPLIES) return name;
  const base = name.replace(/-dark$/, '');
  if (IMAGE_SET_OPTS.mode === 'light') return base;
  if (IMAGE_SET_OPTS.mode === 'dark') {
    const dark = `${base}-dark`;
    if (hasDarkCompanion(base)) return dark;
    console.warn(`  ⚠ --image-mode dark: no dark companion 'themes/${dark}/${dark}.css' — rendering '${base}' as-is.`);
    return base;
  }
  return name;
}
// A BAD PALETTE VALUE IS A USAGE ERROR, PRINTED LIKE ONE. `resolvePalette` throws when `--palette`
// or `LATTICE_PALETTE` carries something that is not a name — the right behavior, since a silent
// fallback to the default palette is the failure that module exists to prevent — but an uncaught
// throw here reaches the user as a Node stack trace, which is not how this CLI reports every other
// bad argument. Measured before this catch: `--palette ../../etc/passwd` printed eight frames of
// `Module._load`. The unit tests asserted the throw and were right to; nobody had looked at the
// terminal.
let paletteName;
let paletteSource;
try {
  const resolved = resolvePalette({ md, cliArg: paletteArg });
  paletteSource = resolved.source;
  paletteName = applyImageModePalette(resolved.name);
} catch (e) {
  console.error(`error: ${e?.message ?? e}`);
  process.exit(1);
}
// The a11y-* palettes are first-class themes (pick `theme: a11y-deuteranopia`
// like any theme). Their categorical fills reference texture <pattern> <defs>
// — SVG markup CSS can't hold — so the engine emits those <defs> per page.
// WHICH sets it emits is decided once the document's CSS exists, down at the
// <body> assembly; see the injection site.
const { texturePatternDefs, texturePrefixesReferencedIn } = require('./lib/core/accessibility-textures');
const THEMES_DIR   = path.join(PKG_ROOT, 'themes');
let palettePath = path.join(THEMES_DIR, paletteName, `${paletteName}.css`);
// An INSTALLED theme package (`lattice packages add`) is the second place a theme name
// resolves — after the shipped themes, never instead of them, so an installed package can
// never shadow a shipped name (the store renames a clash to <name>-custom on add anyway).
// A name found nowhere is never silent. Named by the deck (`theme:`), it renders in the default theme with a
// warning that names the install command (THEME-1.0 §2 and LFM-1.0 §4.2: a renderer MUST render an unknown theme
// with cuoio and MUST NOT refuse the deck; owner's pick on #3877). Named by the person running the command
// (`--palette`, the positional argument, LATTICE_PALETTE), it fails with the name and that command, as before.
const packagesHome = require('./lib/packages/home.js');
const PACKAGES_ROOT = packagesHome.packagesRoot({ flag: flags.packages });
// Where packages are looked up, in order: a `.lattice` input's own packages first (used for this render only, never
// installed; lib/export/lattice-input.js), then the user's store.
const PACKAGES_ROOTS = [...(LATTICE_INPUT ? [LATTICE_INPUT.store] : []), PACKAGES_ROOT];
const themeHit = fs.existsSync(palettePath) ? null : packagesHome.findInstalledIn(PACKAGES_ROOTS, 'theme', paletteName);
// A `.lattice`'s own theme that does not read is refused WITH its reason. It never falls back to an installed theme of
// the same name: the deck names the author's copy, and the user's different one would misrepresent it.
if (themeHit && !themeHit.ok && themeHit.root === LATTICE_INPUT?.store) {
  console.error(`error: the .lattice's theme ${paletteName} cannot be read: ${themeHit.errors.join('; ')}`);
  process.exit(1);
}
const installedTheme = themeHit?.ok ? themeHit : null;
const FROM_FILE = (p) => !!LATTICE_INPUT && p?.root === LATTICE_INPUT.store;
/** Say that a `.lattice`'s own package is used instead of an installed one of that name: only when it IS used. */
function noteFileWins(type, name) {
  if (!LATTICE_INPUT || !fs.existsSync(path.join(PACKAGES_ROOT, type, name))) return;
  console.error(require('./lib/cli/package-gate.js').printableLine(`note: the .lattice carries the ${type} ${name}, so its copy is used instead of the installed one`));
}
if (!fs.existsSync(palettePath) && !installedTheme && paletteSource === 'front-matter') {
  console.error(`warning: theme not found: ${paletteName}; rendering with the default theme, ${DEFAULT_PALETTE}`);
  console.error(`         (looked in ${palettePath} and in the package store ${path.join(PACKAGES_ROOT, 'theme', paletteName)})`);
  console.error(`         to install a theme made in the Studio: lattice packages add ${paletteName}.lattice-theme.zip`);
  paletteName = applyImageModePalette(DEFAULT_PALETTE);
  palettePath = path.join(THEMES_DIR, paletteName, `${paletteName}.css`);
}
if (!fs.existsSync(palettePath) && !installedTheme) {
  console.error(`error: palette not found: ${paletteName}`);
  console.error(`       (looked in ${palettePath}`);
  console.error(`        and in the package store ${path.join(PACKAGES_ROOT, 'theme', paletteName)})`);
  console.error(`available palettes: ${listAvailablePalettes()}`);
  console.error(`to install a theme made in the Studio: lattice packages add ${paletteName}.lattice-theme.zip`);
  process.exit(1);
}
// The store is a plain folder: a package unzipped into it by hand, or a `--packages` folder,
// never passed `add`. So the gate `add` runs is run again here, before the CSS is used, and a
// refused theme fails the render with the reason (lib/cli/package-gate.js; HARD RULE #22).
// A shipped name wins over an installed one, and a release that ADDS a shipped name hides a
// package the user installed under it before. That must not be silent: the deck would render
// a different theme from the one it rendered yesterday (followups.d/2336 item 1).
if (fs.existsSync(palettePath) && !flags.quiet) {
  const hidden = packagesHome.findInstalledIn(PACKAGES_ROOTS, 'theme', paletteName);
  if (hidden?.ok) {
    console.error(`warning: "${paletteName}" is a theme Lattice ships, so the installed package of that name is not used`);
    console.error(`         (${hidden.dir}). To use yours, re-add it: it installs as "${paletteName}-custom".`);
  }
}
if (installedTheme) {
  const refused = require('./lib/cli/package-gate.js').refusePackage(installedTheme.pkg);
  if (refused) {
    console.error(`error: the ${FROM_FILE(installedTheme) ? ".lattice's" : 'installed'} theme ${paletteName} is refused: ${refused}`);
    console.error(`       (${installedTheme.dir})`);
    process.exit(1);
  }
}
// THE theme chain, from the manifest. `themes/<name>/<name>.manifest.json` declares the
// parent as `extends`; the CSS also says `@import 'parent'`, but that copy is
// MARP's — Lattice reads the manifest and never parses the stylesheet for it.
//
// This replaces a hand-rolled flattener with its OWN `@import` regex, the third
// such resolver in the repo. They had already drifted: the engine's copy was
// fixed to match a minified `@import"indaco"` (no space) and this one never was,
// so a minified palette silently lost its parent here while resolving correctly
// everywhere else. Proven a byte-for-byte drop-in across all 32 palettes.
// See engineering/decisions/2026-08-16-manifest-is-the-theme-contract.md.
const themeChainFor = (name) => themeChain(name, THEME_EDGES);
// Parent-first, so a child's `:root` overrides its parent at equal specificity —
// the cascade order every palette is authored against.
// An installed theme is not in THEME_EDGES (that graph is the shipped manifests'), and the
// gate above allows it to import the base theme and nothing else, so its chain is itself.
const paletteChain = installedTheme ? [paletteName] : themeChainFor(paletteName);
// Parallel to paletteChain (the engine registers them pairwise): shipped files, then the installed leaf.
const paletteFiles = paletteChain.map((n) => (installedTheme && n === paletteName ? path.join(installedTheme.dir, `${n}.css`) : path.join(THEMES_DIR, n, `${n}.css`)));
if (installedTheme && !flags.quiet) console.log(FROM_FILE(installedTheme) ? `  theme: ${paletteName} (from the .lattice)` : `  theme: ${paletteName} (installed package, ${installedTheme.dir})`);
if (FROM_FILE(installedTheme)) noteFileWins('theme', paletteName);

const paletteCSS = paletteFiles.map((f) => readFileOrDie(f, `palette '${path.basename(f, '.css')}'`)).join('\n');
// Does this deck's palette carry its categories by PATTERN rather than hue?
// Read from the IMPORT-RESOLVED palette, so an `a11y-*` variant inherits the
// answer from `a11y-base` — a theme allowlist here would rot the first time a
// palette adopted the channel. Gates the hand-drawn diagram look: the texture
// IS the redundant encoding, and it cannot survive rough.js's stroked hachure
// (lib/core/diagram-look.js rule 1).
const PALETTE_USES_TEXTURE = paletteUsesTextureChannel(paletteCSS);
// The layout sheet is CALLER-SUPPLIED (`--css` / the positional form, both documented
// in the usage text above), so it has no manifest and its graph can only come from its
// own bytes. The default `dist/lattice.css` declares no theme-name import, but a custom
// sheet may — dropping to a plain read here silently stopped inlining it, which the
// adversarial trio caught as a real regression. One named helper, not a fourth regex.
const layoutCSSLinked = flattenCssImports(cssFile, {
  read: (f) => readFileOrDie(f, 'layout CSS'),
  resolve: (from, name) => path.join(path.dirname(from), `${name}.css`),
  exists: fs.existsSync,
});
// A STYLESHEET'S RELATIVE `url()` RESOLVES AGAINST THE STYLESHEET — and this path does
// not link the sheet, it INLINES it, which silently rebases every one of them onto the
// OUTPUT directory. `dist/lattice.css` declares its 37 self-hosted faces as
// `url('fonts/<file>.woff2')`, correct beside the `dist/fonts/` the build writes and
// wrong the moment the bytes land in a deck document somewhere else. Measured on a real
// sidecar (the math gallery, exported to `.html`): 74 declared faces, 37 `loaded` and
// 37 `error`, every error an `ERR_FILE_NOT_FOUND` on one of those relative urls — on
// every navigation, in every export this path has ever produced.
//
// It never SHOWED because each doomed face has a working twin in the same document: the
// 17 engine text faces are base64-inlined in `embeddedFonts` below, the 20 KaTeX faces
// arrived through a `<link>` to `katex.min.css` (linked, so its own relative urls DID
// resolve — on the exporting machine; they are `data:` URIs inlined with the sheet now). The doomed copies are declared LAST and would win the match, but they fail,
// and Chromium falls back within the family group to the twin. Confirmed on the real
// page rather than assumed — CDP `CSS.getPlatformFontsForNode` reports Playfair Display
// / Outfit / JetBrains Mono / KaTeX_Math / KaTeX_Main on the text nodes that use them,
// identically before and after this line. So the export was correct by accident, resting
// on within-family fallback that nothing documented and nothing gated.
//
// `dropCoveredSheetFaces` removes exactly those doomed duplicates and touches nothing
// else — an uncovered face keeps its relative url, still broken, exactly as before. An
// earlier cut of this change also REBASED those onto the sheet's own directory; that is
// withdrawn, because it could not help the case it named AND it fed
// `html-player.js`'s `inlineDocAssets` an arbitrary local-file read that got baked into
// the shipped `--player` HTML. The full argument is in the function's docblock.
//
// DROPPING is also the fast answer, measured before it was chosen: making all 37 resolve
// really fetches 37 woff2 the document already carries inline — 405 ms per navigation
// against 229 ms for the broken status quo, and 204 ms for dropping them.
// Whatever families the LINKED sheet actually declares — read from its bytes rather than a
// hardcoded KaTeX list here, which would rot the first time KaTeX added a face. GUARDED:
// `require.resolve` proves the path resolves, not that the file READS, and an unguarded
// throw at module scope kills every CLI invocation before an argument is even validated.
// `lib/export/html-player.js` wraps this exact read for this exact reason; matched here.
// Losing the list is safe — the sheet's KaTeX faces then stay in place, inert, as before.
const KATEX_FAMILIES = katexFamilies(katexCssAbsPath);
// THE FACES THE BASE64 BLOCK ACTUALLY EMITS, not the families the manifest lists.
// `fontFaceCss` skips any face whose woff2 is missing from disk, so a `covered` list built
// from `TEXT_FACES` alone could claim a family the block does not in fact supply — and this
// path would then delete the sheet's copy of it, silently losing the face. `emittedFamilies`
// applies the SAME `existsSync` test, so the two cannot disagree.
//
// It replaces `scanFontFaceRules(embeddedFaceCss)`, which was equally authoritative and cost
// 60-70 ms per render walking 845 KB of base64 to recover five names — against the ~21 ms per
// navigation this whole change saves. Measured, and it made a 1-navigation export a net LOSS.
// (Second HARD RULE #25 checker; see the PR's ## Performance section.)
// ONLY THE FACES THIS DECK CAN DRAW. The `typography:` sets' faces (Newsreader, Fraunces, Barlow
// Condensed, Inter; lib/core/resolve-typography.js) are about 0.55 MB of base64 that a deck naming no
// set never uses, so they join the block only when the deck's set (a preset's included) or a
// slide's own `typography-*` class asks for them. Every other face is inlined as before.
const DECK_FONT_FAMILIES = (() => {
  const typo = require('./lib/core/resolve-typography.js');
  const fm = (md.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  const used = typo.setFamiliesFor(require('./lib/core/front-matter-key.js').frontMatterName(fm, 'typography') || '', md);
  const all = [...new Set(require('./lib/fonts/text-faces.js').TEXT_FACES.map((f) => f.family))];
  return all.filter((f) => !typo.SET_ONLY_FAMILIES.includes(f) || used.includes(f));
})();
const embeddedFaceCss = fontFaceCss(PKG_ROOT, { families: DECK_FONT_FAMILIES });
const EMBEDDED_FAMILIES = emittedFamilies(PKG_ROOT, { families: DECK_FONT_FAMILIES });
// A family is COVERED when this document supplies it another way: the engine's own
// faces via the base64 block, KaTeX's via its inlined sheet on a math deck. On a deck
// without math nothing supplies KaTeX's faces — and nothing asks for one, since no
// element carries a KaTeX family without KaTeX markup.
// Lattice Icons too: the page carries its faces as data whenever a slide draws a glyph (`iconFaceCss` below), and under
// `font-embedding: system-emoji` it shows the <svg>, so the sheet's relative-url copy is never the one that should load.
// The type sets' faces count as covered whether or not this deck uses them: the ones it uses are in
// the base64 block, and the rest must not stay in the inlined sheet, whose relative `fonts/…` urls
// the export would try (and refuse) to read from the deck's folder on every render.
const COVERED_FAMILIES = [...EMBEDDED_FAMILIES, ...require('./lib/core/resolve-typography.js').SET_ONLY_FAMILIES, ...KATEX_FAMILIES, require('./lib/fonts/icon-faces.js').ICON_FAMILY];
const inlinedFaces = dropCoveredSheetFaces(layoutCSSLinked, {
  covered: COVERED_FAMILIES,
  // SECOND-OPINION EVERY SPAN WITH css-tree — but only for a sheet we have not already
  // pinned. The bundled `dist/lattice.css` is fixed bytes whose exact drop behavior is
  // asserted at build time by that same oracle (`inlined-sheet-faces.test.js`: 37 rules
  // out, all 3,215 style-rule selectors identical), so a runtime re-check of bytes that
  // cannot vary costs ~70 ms and proves nothing new. A caller-supplied `--css` sheet is
  // arbitrary and unseen, and is the only place the hand-rolled scanner can meet an input
  // class nobody anticipated — there the guard turns a silent mis-splice into a kept rule.
  validate: !cssIsDefault,
});
// A refusal is the guard catching the scanner, which should never happen — say so rather
// than let it pass as a quiet no-op, since it means a face stayed doomed AND the scanner
// disagreed with a real parser about where a rule ends.
if (inlinedFaces.refused && !QUIET) {
  console.warn(`  ⚠ ${inlinedFaces.refused} @font-face rule(s) in the layout sheet could not be`
    + ' verified as whole rules and were left in place. They will fail to load; the export is'
    + ' otherwise unaffected. Please report the stylesheet that triggered this.');
}
const layoutCSS = inlinedFaces.css;
// THE DECK SHEET IS THE ENGINE'S FLAT SHEET (one-style-delivery spine §8 step 4).
//
// This path used to inline `layoutCSS + paletteCSS` UNPACKED — the one host whose CSS the
// engine did not produce. The order was already right (#1527: the engine sheet first, the
// palette last, what every theme's `@import 'lattice';` declares), but the SHAPE was not:
// unpacked, a `:root` token resolves once at the document root, while every other host
// ships the engine's pack, where `:root` also lands on each slide and a derived token
// follows the slide's own overrides. `print-mode`'s page number is the slide that showed
// it — it takes `var(--text-muted)`, print re-inks that on the slide, and only the pack
// follows. Now the CLI asks the engine for the same `flat` sheet the Studio's Webpage
// player ships, through ONE builder shared with `tools/palette-sweep.js`
// (lib/export/cli-deck-sheet.js). The layout sheet goes in with its imports flattened and
// its covered faces are dropped from the composed result, as before.
// engineering/decisions/2026-09-24-one-style-delivery-spine.md §4.1, §8.2.
//
// `layoutCSS` above (unpacked, faces dropped) stays for the TOKEN READERS below — they
// parse `:root` blocks as text, which the pack would hide behind its rewritten selectors.
//
// THE SAME BYTES THE STUDIO COMPOSES FROM. For the default layout sheet and a shipped theme the
// deck sheet composes from the minified builds the docs site serves the Studio
// (`shippedSheetText`), so both hosts pack the same spelling (§11.9 of
// decisions/2026-10-16-player-as-library-audit.md). A caller's `--css`, an installed theme, or a
// missing build keeps the source. The token readers still read `layoutCSS` / `paletteCSS`.
//
// "The default layout" means the package's own `dist/lattice.css`, however it was named: the
// test helpers and scripts pass it explicitly (`lattice.js deck.md dist/lattice.css out.pdf`), and
// keying on `cssIsDefault` alone shipped the source spelling there while `tools/palette-sweep.js`
// composed from the minified build, so the sweep's identity check refused every render.
const layoutIsShipped = cssIsDefault || path.resolve(cssFile) === path.resolve(PKG_ROOT, 'dist', 'lattice.css');
const shippedLayout = layoutIsShipped ? shippedSheetText(PKG_ROOT, 'layout') : null;
// Loud, because the fallback is silent otherwise: without the minified build the deck sheet composes
// from the source spelling, and the player file stops matching the Studio's (`npm run build` makes it).
if (layoutIsShipped && !shippedLayout && !QUIET) console.warn('  ⚠ dist/lattice-min.css is missing — the deck sheet composes from dist/lattice.css, so a --player file will not match the Studio\'s. Run `npm run build`.');
const deckSheetLayout = shippedLayout || layoutCSSLinked;
const CLI_THEMES = cliThemeStore(deckSheetLayout, paletteChain.map((n, i) => ({
  name: n, css: (!(installedTheme && n === paletteName) && shippedSheetText(PKG_ROOT, 'palette', n)) || readFileOrDie(paletteFiles[i], `palette '${n}'`),
})));

// ── The TWO front-matter readers, defined once (HARD RULE #1) ─────────────
// This file used to carry four hand-written copies of "match the front matter" and three of
// "read `size:`", and they did not agree. Two divergences were real, both found by adversarial
// review on #1234, and both landed on the SPLIT GATE — which decides its answer from the deck's
// geometry, so a reader that mis-reads `size:` sends the gate to the wrong box:
//
//   · CRLF. Two copies matched `/^---\n/`, LF only, while `lib/authoring/lint-core.js` and two
//     other readers in THIS file already used `\r?\n`. A deck saved with CRLF line endings has
//     front matter that the marpit engine parses fine — so the engine stamped `data-family="tall"`
//     for `size: story` while this file saw NO front matter at all, defaulted to `hd`, and
//     rendered tall-family CSS into a 1280x720 landscape page with the content clipped. Every
//     other directive (`theme:`, `color-mode:`, `style:`, `fluid:`) was silently dropped with it.
//   · A trailing YAML comment. `size: story # phone` is legal YAML and the value is `story`, but
//     a `$`-anchored value pattern rejects the whole line and falls back to `hd`, while lint's
//     prefix-matching copy accepted it — so lint promised a split the engine would not perform.
//
// `\r?\n` on both sides, and the value pattern tolerates the comment and the `.` that lint has
// always allowed. Strictly a superset of what these matched before: no LF deck changes.
const FRONT_MATTER_RE   = /^---\r?\n[\s\S]*?\r?\n---/;
// TOP-LEVEL and LAST, as the engine reads `size:` (#2050 column 0; #3050 D1 last repeat wins; `size :` counts).
// Used through `sizeDirective`, which returns the `[whole, name]` pair the `.match` callers used to get.
const SIZE_DIRECTIVE_RE = /^size[ \t]*:[ \t]*["']?([\w:/.-]+)["']?[ \t]*(?:#.*)?$/gm;
const sizeDirective = (text) => [...String(text || '').matchAll(SIZE_DIRECTIVE_RE)].pop() || null;

// ── Fail fast on an unknown `size:` directive (#502) ──────────────────────
// A typo'd size name (`size: storyy`) otherwise resolves SILENTLY to the hd
// default: the deck renders at the wrong geometry with no signal, and a
// degenerate value can wedge the render. Validate the EXPLICIT directive against
// the engine's size registry and error at config time — before any Chrome work —
// listing the valid names. No directive → hd default, unchanged. Front-matter-
// scoped so a `size:` in prose / a code block can't trip it.
//
// Reads lib/core/sizes.js, the same table `resolveSize` resolves against, so
// the CLI cannot accept a name the renderer would not honor or reject one it
// would. This used to parse `@size` out of the loaded stylesheets — which meant
// the guard was only as good as whichever sheet happened to carry the table, and
// it silently disabled ITSELF (`knownSizes.size &&`) when none did. See
// engineering/decisions/2026-08-16-size-registry-ownership.md.
const { SIZES, isRegisteredSize } = require('./lib/core/sizes');
const _mdFmMatch  = md.match(FRONT_MATTER_RE);
const _mdFm       = _mdFmMatch ? _mdFmMatch[0] : '';
const explicitSize = (sizeDirective(_mdFm) || [])[1];
// A `.lattice` output renders nothing: it carries the deck as written, so a size this CLI does not know (a deck from
// a newer Studio, say) is the next reader's business, not a reason to refuse the copy.
if (explicitSize && !isRegisteredSize(explicitSize) && OUT_FORMAT !== 'lattice') {
  console.error(`error: unknown size: ${explicitSize}`);
  console.error(`available sizes: ${Object.keys(SIZES).sort().join(', ')}`);
  process.exit(1);
}

// Create the output's folder once the config checks above have passed (a deck that fails
// one should not leave an empty folder behind), as a batch loop writing `out/<name>.pdf` expects. Without
// this, the first write (the HTML sidecar, long after the render) died on ENOENT with a
// raw Node stack trace, and the render it had just paid for was thrown away.
try {
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
} catch (e) {
  console.error(`error: cannot create the output folder for ${outFile}: ${e.message}`);
  process.exit(1);
}

// ── Mermaid renderer ─────────────────────────────────────────────────────────
// Two surfaces wire the rendered SVG to the active palette:
//
//   1. themeVariables.  Mermaid inlines a handful of values into the SVG
//      as attributes (gradient stops, gantt grid lines, marker fills).
//      CSS can't reach those — they must come from this map. The map below
//      is structural metadata; values come from the active palette's
//      --mermaid-* aliases / --cat-* / --text-* tokens.
//
//   2. lattice.css "DIAGRAM OVERRIDES" section.  Per-diagram CSS
//      (`section .section-N rect { fill: var(--cat-3-pale) }` and so
//      on) that target classes Mermaid emits but doesn't theme. Loaded as
//      a normal page stylesheet via lattice.css; the rendered SVG is
//      embedded inline in the host HTML, so the host stylesheet cascades
//      onto it at PDF-rasterize time — same mechanism the runtime preview
//      already uses. No Mermaid `themeCSS` init parameter is used.
//
// See engineering/decisions/2026-05-12-diagram-tokens.md for the architecture.

// ── Mermaid theme variables — structural map only ───────────────────────
// THE map lives in lib/plugins/mermaid/shared/mermaid-theme-map.js, imported by this path and by
// the runtime (#1332 step 2, HARD RULE #1). It used to live HERE, with a second
// copy in lib/runtime/index.js kept in sync by comment; the two held the same 166
// slots but 38 different VALUES. They are now one object, so a key exists on both
// paths or on neither, and there is one set of values.
//
// The map names which Mermaid theme variable corresponds to which CSS custom
// property in the active palette. The CSS variables hold the actual hex values;
// the map is structural and unchanging across palettes, so adding a palette
// means declaring the same custom properties in themes/<n>.css — never editing
// the map.
//
// The `%%{init}%%` reconciliation kernel (#1311) — how the engine palette and an
// author's own directive coexist, shared with the runtime (HARD RULE #1).
// The mermaid plugin's bake hands the engine config to its worker and assembles Mermaid's theme
// variables itself; this file reads neither.


// Offline value evaluator shared with the unit tests — var()/light-dark()/
// color-mix() → literal, the offline twin of getComputedStyle. See
// lib/core/resolve-token-expr.js.
const { resolveTokenExpr } = require('./lib/core/resolve-token-expr');

// ── Resolver: parses CSS custom properties from the palette file ─────────
// Walks every :root { ... } block and extracts --variable-name: <value>,
// then resolves each value with resolveTokenExpr() (var()+fallback,
// light-dark(), color-mix()). Returns a flat map suitable for feeding
// Mermaid themeVariables (which expects literal colors, not CSS expressions).
function parsePaletteVars(paletteCSSContent, forceDark) {
  // Strip CSS comments first so doc blocks containing example strings
  // like `":root{color-scheme:dark}"` don't break the :root brace matcher.
  const stripped = paletteCSSContent.replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = {};
  const rootBlocks = stripped.match(/:root\s*\{[^}]*\}/g) || [];
  for (const block of rootBlocks) {
    const decls = block.match(/--[a-z0-9-]+\s*:\s*[^;}]+/gi) || [];
    for (const d of decls) {
      const m = d.match(/--([a-z0-9-]+)\s*:\s*(.+)$/i);
      if (m) vars[m[1]] = m[2].trim();
    }
  }
  // Determine the palette's effective color-scheme. Mermaid renders in an
  // isolated SVG context, so `light-dark()` cannot resolve dynamically per
  // viewer; we collapse it now to whichever side matches what the deck is
  // declared as. Dark variants (e.g. cuoio-dark.css) declare
  // `color-scheme: dark` at :root; everything else is treated as light.
  // `forceDark` collapses to the dark branch regardless — the palette a
  // diagram on a section.dark slide is drawn from (PALETTE_VARS_DARK).
  const isDark = forceDark || /:root\s*\{[^}]*color-scheme\s*:\s*dark\b/.test(stripped);
  // Resolve every declaration against the RAW map with the recursive
  // evaluator. Order-independent, unlike the former "collapse light-dark,
  // then chase one-level var()" passes — those could not follow a chained
  // token (var(--cat-1-pale) → light-dark() → hex, or one token pointing at
  // another) nor evaluate color-mix(). resolveTokenExpr reads from the raw map
  // so chained var()s resolve regardless of declaration order.
  const resolved = {};
  for (const k of Object.keys(vars)) resolved[k] = resolveTokenExpr(vars[k], vars, isDark);
  return resolved;
}

// ── Build the Mermaid themeVariables object from the map + CSS vars ──────
// This path's half of the port (lib/plugins/mermaid/shared/mermaid-theme-map.js): read one token
// out of the OFFLINE-resolved palette. The render worker is a separate process, so
// there is no live DOM to ask — `parsePaletteVars` has already collapsed light-dark() and
// chased every var() chain to a literal for the scheme being baked.
//
// A MISS IS `null`, and the design voice owns what happens next (lib/plugins/host-voice.js `bakeVoice`, #3666 S5):
// it warns `voice/missing-token` once per token in the build log and hands the library '' rather than a color, so
// Mermaid falls back to its own derivation for that key. Until 2026-12-05 this returned a `#000000` sentinel, and the
// sentinel SHIPPED: the element painted literally black. `mermaid-var-map.test.js` gates every token the map reads
// against every self-declaring palette, so a gap should never reach a render; this is the backstop.
function readPaletteToken(paletteVars, name) {
  const val = paletteVars[name];
  return val ? val : null;
}

/**
 * A token reader over ONE palette, in the clean or the sketch hand face: the generic bake service
 * `paletteReader` (lib/plugins/host-bake.js), and the reader `readScopeToken` delegates to, so the
 * sketch re-point is stated once. A palette handed in rather than one selected by band, because
 * the image-set look re-bake parses a DIFFERENT theme file and so has no band to name.
 */
function paletteTokenReader(paletteVars, hand = false) {
  return (name) => {
    // Fall through to the base token when a theme somehow carries no sketch value, so a
    // missing re-point degrades to the clean face rather than to a miss.
    const repoint = hand ? SKETCH_TOKEN_REPOINTS[name] : undefined;
    if (repoint && paletteVars[repoint]) return readPaletteToken(paletteVars, repoint);
    return readPaletteToken(paletteVars, name);
  };
}

// Parse the combined cascade (layoutCSS first, then paletteCSS) so the
// universal semantic palette defaults declared in lattice.css are visible
// to the Mermaid var resolver. Theme declarations parsed last override
// defaults — matches the real browser cascade where `@import 'lattice'`
// at the top of every theme loads lattice.css first.
const PALETTE_VARS = parsePaletteVars(layoutCSS + '\n' + paletteCSS);
// The dark set: the SAME palette resolved to its DARK branch. Mermaid bakes
// themeVariables to literal hex, so a diagram on a `section.dark` slide is drawn
// ONCE, from these dark-resolved vars, in its own slide's band (no SVG pair and
// no CSS toggle: that design is gone, and no output recolors a diagram at view
// time; engineering/decisions/2026-11-06-plugin-patterns.md §10). This keeps
// Mermaid's own color-math derivations right on dark slides.
// LATTICE_MERMAID_SINGLE=1 draws dark slides from the light vars instead.
const DUAL_RENDER = process.env.LATTICE_MERMAID_SINGLE !== '1';
const PALETTE_VARS_DARK = parsePaletteVars(layoutCSS + '\n' + paletteCSS, true);
// Print-resolved set — the print analog of the dark bake. A Mermaid SVG bakes
// its themeVariables to literal hex offline, so a `section.print` CSS remap can't
// recolor its NODE TEXT / EDGE LINES (the categorical node FILLS get textured by
// base.print-textures.css, which CSS !important CAN override). We overlay the flat
// `--print-*` band onto its base tokens (cat-*-pale/edge, mermaid-line/stroke,
// on-cat-pale, …) and bake once; a print slide selects this set. The --print-*
// values are single-scheme literals, so no light-dark() branch is needed.
function overlayPrintVars(vars) {
  const out = { ...vars };
  for (const k of Object.keys(vars)) {
    if (Object.hasOwn(vars, `print-${k}`)) out[k] = vars[`print-${k}`];
  }
  return out;
}
const PALETTE_VARS_PRINT = overlayPrintVars(PALETTE_VARS);

// ── THIS PATH'S HALF OF THE PORT (#1332 step 4) ──────────────────────────────
// The band a slide renders in IS this path's `scope`: hand the kernel a band and a
// token name, get the value that band resolves. `resolveDiagramBand` decides the
// band (lib/core/diagram-band.js); the kernel decides when to build a palette from
// it (lib/plugins/mermaid/shared/render-diagrams.js). Nothing here assembles `themeVariables`.
//
// The three eager `MERMAID_THEME_VARS*` constants that used to live here are gone.
// They resolved all 166 variables for all three bands at module load, printing a
// palette-gap warning per band whether or not the deck had a diagram in it; the
// kernel builds one palette per band the deck ACTUALLY uses, on first use.
function paletteVarsForBand(band) {
  if (band === 'print') return PALETTE_VARS_PRINT;
  // LATTICE_MERMAID_SINGLE=1 collapses the dark band onto the light palette. It has to live in the
  // READER, not at the call site, or the two ways of asking for a dark palette
  // (this preprocess pass and the image-set look re-bake) could answer differently.
  if (band === 'dark' && DUAL_RENDER) return PALETTE_VARS_DARK;
  return PALETTE_VARS;
}
/**
 * THE SKETCH RE-POINT THIS READER CANNOT SEE (#1674).
 *
 * `base.sketch.css` re-points `--font-body` to `--sketch-font-body` inside a CLASS
 * scope (`section.sketch`). The preview's reader is `getComputedStyle(section)`, so
 * that re-point is already applied by the time it looks. This reader resolves tokens
 * OFFLINE against the palette text — there is no element, no cascade and no class —
 * so it would hand back the clean body stack for a sketch slide and the export's
 * diagram labels would be the only thing on the slide still speaking in the machine
 * face. That is #1674 in one sentence.
 *
 * So the re-point is applied HERE, in the reader, which is where a path difference
 * belongs (`lib/plugins/mermaid/shared/render-diagrams.js` § THE PORT): the map stays declarative
 * (`fontFamily: { var: 'font-body' }`) and both paths answer the same question.
 *
 * Only the tokens the diagram map actually reads need an entry. `base.sketch.css`
 * re-points `--font-label` and `--pill-font` too, and neither reaches Mermaid.
 * `test/unit/mermaid/sketch-font-repoint.test.js` reads the real CSS and fails if a
 * mapped token's re-point is renamed or dropped, so this table cannot silently rot.
 */
const SKETCH_TOKEN_REPOINTS = Object.freeze({ 'font-body': 'sketch-font-body' });

/**
 * Read one palette token as a SCOPE resolves it. The scope is `{ band, hand }` —
 * the band decides the palette, `hand` says whether the slide wears the sketch
 * finish's type. It is an object rather than the bare band string it used to be
 * because a slide's diagram now needs BOTH answers, and passing them separately is
 * how the two drift.
 */
function readScopeToken(scope, name) {
  const { band, hand } = normalizeScope(scope);
  return paletteTokenReader(paletteVarsForBand(band), hand)(name);
}

/** Accept a bare band string as well as a scope object — the look re-bake passes one. */
function normalizeScope(scope) {
  const s = typeof scope === 'string' ? { band: scope, hand: false } : (scope || { band: 'light', hand: false });
  return { ...s, family: s.family || 'wide', venue: s.venue || 'laptop', scale: s.scale || '' };
}

/** Names the palette a scope resolves, for the kernel's per-palette memoization. */
function diagramScopeKey(scope) {
  const { band, hand, family, venue, scale } = normalizeScope(scope);
  // Where the type sits joined the key with the design voice (#3666 S5): two slides in one band at different shapes,
  // venues or `scale-*` size their diagram labels differently, so they are two themes.
  return `${band}|${hand ? 'hand' : 'clean'}|${family}.${venue}.${scale || '1'}`;
}
// The browser every Chromium launch in the CLI uses — the render, the diagram worker, and the code
// sandbox, which must be the SAME browser `lattice packages trust` measured the OS sandbox on
// (lib/core/chrome-exec.js has the resolution order and why).
const { detectChromeExecutable } = require('./lib/core/chrome-exec.js');
const CHROME_EXEC = detectChromeExecutable();
// Every browser this run starts is kept off the network unless the author passed
// --allow-remote (lib/core/offline-chromium.js; 2026-09-01 export posture, revised 2026-09-24).
const OFFLINE_ARGS = require('./lib/core/offline-chromium.js').offlineChromiumArgs(!!flags['allow-remote']);
// A `.lattice` output starts no browser, so it needs none and says nothing about one.
if (!CHROME_EXEC && OUT_FORMAT !== 'lattice') {
  console.warn('  ⚠ No Chrome binary detected. Set PUPPETEER_EXECUTABLE_PATH or CHROME_PATH, or install puppeteer to download one.');
}

// ── Pre-process markdown: the plugins' bakes ───────────────────────────────────
// Mermaid's CLI half — every fence drawn to a static SVG for the band of its own slide — is the
// mermaid plugin's `bake` now (lib/plugins/mermaid/mermaid.bake.js), run by the plugin host
// (lib/plugins/host-bake.js) for a deck that uses it. This path supplies the export's services
// (`bakeServices`, where the bake runs) and no policy.
// (geometry/orientation helpers — used for the bake's orientation AND the page-geometry block
// below; required up here because the bake runs before that block.)
const { resolveSize, orientationFor } = require('./lib/engine/css');
const { widenForPanes, paneClasses, paneComponents } = require('./lib/core/pane-css');


// Auto-glossary (#920): when the deck opts in with front-matter `glossary: auto`, append a
// reference-appendix slide built from the acronym registry's `definition` fields (reusing the
// `glossary` component). A source transform, so the generated slide flows through render / notes /
// captions / the manifest source like any authored slide; it's idempotent (strips its own trigger),
// so a `.html` round-trip renders it once and never regenerates. No-op unless `glossary: auto` +
// ≥1 defined term. Shared with the docs render path (render-engine.ts) — HARD RULE #1.
const { appendAutoGlossary, autoGlossarySections, glossaryEntries, resolveGlossaryMode } = require('./lib/core/glossary-auto.mjs');
// INSTALLED COMPONENT PACKAGES the deck names ride in as embedded `<style>` blocks — the
// SAME bridge the Studio's Markdown and Marp exports use (lib/layout/bridge.js), so a deck
// renders a user component identically whether its CSS came from the store or from an
// export (HARD RULE #1). A name the engine ships is never taken from the store.
// Every installed code package (a component with a transform.js) the gate accepts; filled by
// withInstalledComponents. All of them take part in routing, approved or not, so a slide an
// unapproved package claims is refused rather than handed to the next package in line.
let DECK_CODE_PACKAGES = [];
// The installed zip plugins this deck LISTS under `plugins:` (plugin-system §9 decision 11), each with its code
// as the bytes the user approved: the door runs these on their fences. An installed plugin the deck does not list
// is only offered, and its fence stays the code block it is. Filled by withInstalledComponents.
let DECK_PLUGINS = [];
// The stylesheets of the installed plugins that DREW something in this render, scoped to each plugin's own root (code-door-fence.mjs
// `scopePluginCss`). Filled where the door runs; written into the export's one deck `<style>` through `sanitizeStyleText` (HARD RULE #22).
let DECK_PLUGIN_CSS = '';
/** Exit, naming each package, if any of these code packages lacks the user's approval. */
function refuseUnapprovedCode(pkgs) {
  if (!pkgs.length) return;
  const { untrustedCodePackages } = require('./lib/cli/code-door.js');
  const { printableLine } = require('./lib/cli/package-gate.js');
  const untrusted = untrustedCodePackages(pkgs);
  if (!untrusted.length) return;
  for (const u of untrusted) {
    console.error(printableLine(`error: the deck uses the code package ${u.name}, and you have not approved its code (sha256 ${u.sha256})`));
    console.error(printableLine(`       to read what it runs and approve it: lattice packages trust component/${u.name}`));
  }
  process.exit(1);
}
/**
 * The installed zip plugins a deck lists (lib/packages/code-door-fence.mjs `activePluginNames`, the rule both doors
 * share). Each is gated again here (the store is a plain folder): a refused or shadowed plugin is named and left out.
 * The door asks for consent at the digest of exactly these bytes, and prints `lattice packages trust plugin/<name>`
 * when the user has not given it. A plugin the deck does not list, whose fence the deck writes, is named once.
 */
function withInstalledPlugins(source) {
  const { refusePackage, printableLine } = require('./lib/cli/package-gate.js');
  const { activePluginNames } = require('./lib/packages/code-door-fence.mjs');
  const { acceptedDigests, readTrust, trustOf } = require('./lib/packages/trust.js');
  const PLUGIN_NAMES = require('./lib/plugins/registry.generated.js').PLUGINS.map((g) => g.name);
  const installed = [];
  for (const p of packagesHome.listInstalledIn(PACKAGES_ROOTS).filter((x) => x.type === 'plugin')) {
    // A `.lattice`'s own plugin that does not read hides an installed one of its name (the deck named the author's
    // copy), so it is refused with its reason rather than skipped in silence.
    if (!p.ok) {
      if (FROM_FILE(p)) console.error(printableLine(`warning: the .lattice's plugin ${p.name} cannot be read and is not used: ${p.errors.join('; ')}`));
      continue;
    }
    const why = (PLUGIN_NAMES.includes(p.name) && `"${p.name}" is a plugin Lattice ships, so the installed one of that name is not used`) || refusePackage(p.pkg, { forRender: true });
    if (why) console.error(printableLine(`warning: the ${FROM_FILE(p) ? ".lattice's" : 'installed'} plugin ${p.name} is refused and not used: ${why}`));
    else installed.push(p);
  }
  const approvals = readTrust();
  // The npm plugins the project's `lattice-plugins.json` lists, read from the fetch cache only: a render
  // never reaches a registry (lib/packages/npm-plugin-loader.js; `lattice packages fetch` downloads them).
  const npm = withNpmPlugins(source, installed, approvals, PLUGIN_NAMES);
  if (!installed.length) return npm;
  const active = activePluginNames(source, installed.map((p) => p.name));
  const { inlineKindsOf } = require('./lib/packages/code-door-fence.mjs');
  const fenceOf = (p) => Object.keys(p.pkg.manifest.contributes.fences ?? {})[0] ?? '';
  for (const p of installed.filter((x) => !active.has(x.name))) {
    if (flags.quiet) continue;
    const fence = fenceOf(p);
    if (fence && new RegExp(`^[ \\t>]*(?:\`{3,}|~{3,})[ \\t]*${fence}(?![\\w-])`, 'm').test(source)) {
      console.error(`warning: the installed plugin ${p.name} draws \`\`\`${fence} blocks, and this deck does not list it, so they stay code. To draw them, add it to the deck's front matter: plugins: [${p.name}]`);
    }
    // Its inline kinds (2026-10-14-plugin-inline-door.md): the same line, for an `@kind{…}` span the deck writes.
    const written = inlineKindsOf(p.pkg.manifest).filter((k) => source.includes(`\`@${k.name}{`));
    if (written.length) console.error(`warning: the installed plugin ${p.name} draws ${written.map((k) => `\`@${k.name}{…}\``).join(', ')} spans, and this deck does not list it, so they stay code. To draw them, add it to the deck's front matter: plugins: [${p.name}]`);
  }
  const { pluginReturnFields } = require('./lib/core/code-shape.mjs');
  return [...installed.filter((p) => active.has(p.name)).map((p) => ({ name: p.name, fence: fenceOf(p), kinds: inlineKindsOf(p.pkg.manifest), returns: pluginReturnFields(p.pkg.manifest), code: p.pkg.files[p.pkg.roles['render.js']], css: p.pkg.roles['styles.css'] ? String(p.pkg.files[p.pkg.roles['styles.css']]) : '', layer: trustOf(approvals, 'plugin', p.name, acceptedDigests(p.pkg))?.layer ?? null })), ...npm];
}

/**
 * The deck's npm plugins (threat-model note 2026-10-16 §5.1 G2): each one the deck's front matter lists
 * and `lattice-plugins.json` names, from the cache `lattice packages fetch` fills, gated as a zip plugin
 * is. The door admits the bytes against the pin again and refuses them where the OS layer reads OFF.
 */
function withNpmPlugins(source, installed, approvals, shippedNames) {
  const { deckPluginList } = require('./lib/core/deck-plugins.mjs');
  const asked = deckPluginList(source);
  // A deck that lists no plugin never reads a list: a file someone planted in a parent folder costs it nothing.
  if (!asked.length) return [];
  const { findPluginList, readPluginList, npmPluginEntries, npmPluginPkg } = require('./lib/packages/npm-plugin-loader.js');
  const { refusePackage, printableLine } = require('./lib/cli/package-gate.js');
  // The list sits beside the deck the author has: for a `.lattice` input that is the file's own folder, never the
  // private folder it was unpacked into (a lookup from there would walk the system's temp directory).
  const deckDir = path.dirname(path.resolve(LATTICE_INPUT ? LATTICE_INPUT.file : mdFile));
  const file = findPluginList(deckDir);
  if (!file) return [];
  const list = readPluginList(file);
  const known = new Set([...installed.map((p) => p.name), ...shippedNames]);
  // A broken list is said out loud when the deck asks for a plugin it would have supplied, not dropped (the checker).
  if (list.problems.length && asked.some((n) => !known.has(n))) for (const p of list.problems) console.error(printableLine(`warning: ${p}`));
  const listed = new Set(list.entries.map((e) => e.name).filter((n) => asked.includes(n)));
  if (!listed.size) return [];
  const { entries, warnings } = npmPluginEntries(deckDir, listed, { approvals, taken: known });
  for (const w of warnings) console.error(printableLine(w));
  return entries.filter((e) => {
    const why = refusePackage(npmPluginPkg({ name: e.name, fence: e.fence }, e.code), { forRender: true });
    if (why) console.error(printableLine(`warning: the npm plugin ${e.name} is refused and not used: ${why}`));
    return !why;
  });
}
// The installed component packages this render USES — `--reopenable` carries them in the
// `.lattice`, so the deck opens styled for a recipient who never installed them. Filled by
// `withInstalledComponents`, which is where "used" is decided.
let REOPENABLE_COMPONENTS = [];
function withInstalledComponents(source) {
  const { embedInstalledComponents, classTokens } = require('./lib/cli/package-render.js');
  const { refusePackage } = require('./lib/cli/package-gate.js');
  const { embeddedComponentNames } = require('./lib/layout/bridge.js');
  const { COMPONENT_NAMES } = require('./lib/core/resolve-component.js');
  // The store is a plain folder, so every package is gated again here (lib/cli/package-gate.js):
  // a refused component is left out and named, never embedded.
  const installed = [];
  const { printableLine } = require('./lib/cli/package-gate.js');
  for (const p of packagesHome.listInstalledIn(PACKAGES_ROOTS).filter((x) => x.type === 'component')) {
    // A `.lattice`'s own component that does not read hides an installed one of its name (the deck named the
    // author's copy, and the user's different one would misrepresent it), so it is refused with its reason.
    if (!p.ok) {
      if (FROM_FILE(p)) console.error(printableLine(`warning: the .lattice's component ${p.name} cannot be read and is not used: ${p.errors.join('; ')}`));
      continue;
    }
    const why = refusePackage(p.pkg, { forRender: true });
    if (why) console.error(printableLine(`warning: the ${FROM_FILE(p) ? ".lattice's" : 'installed'} component ${p.name} is refused and not used: ${why}`));
    else installed.push(p);
  }
  const r = installed.length ? embedInstalledComponents(source, installed.map((p) => ({ name: p.name, css: p.pkg.files[p.pkg.roles['styles.css']] })), COMPONENT_NAMES) : { source, used: [] };
  // The component half of the shipped-name warning above: an installed component the deck
  // names that a release has since started shipping is not the one that renders.
  const shippedComponents = new Set(COMPONENT_NAMES);
  const named = new Set(classTokens(source));
  for (const p of flags.quiet ? [] : installed.filter((x) => shippedComponents.has(x.name) && named.has(x.name))) {
    console.error(`warning: "${p.name}" is a component Lattice ships, so the installed package of that name is not used`);
    console.error(`         (${p.dir}). To use yours, re-add it: it installs as "${p.name}-custom".`);
  }
  if (r.used.length && !flags.quiet) {
    // Say where each came from: a `.lattice` input's own package is not installed anywhere.
    const fromFile = new Set(installed.filter((p) => p.root === LATTICE_INPUT?.store).map((p) => p.name));
    const own = r.used.filter((n) => fromFile.has(n));
    const inst = r.used.filter((n) => !fromFile.has(n));
    if (inst.length) console.log(`  components: ${inst.join(', ')} (installed packages)`);
    if (own.length) console.log(`  components: ${own.join(', ')} (from the .lattice)`);
  }
  for (const p of installed.filter((x) => FROM_FILE(x) && (r.used.includes(x.name) || (x.pkg.code && classTokens(source).includes(x.name))))) noteFileWins('component', p.name);

  // CODE PACKAGES (contract note §9): an installed component with a `transform.js` runs only
  // with the user's consent at exactly these bytes (lib/packages/trust.js). One the deck names
  // without that consent fails the render with its name, before anything renders — never a silent
  // render without its transform (portable-packages §3.5 point 1). The door checks again against
  // the slides a package actually claims, which a class this source scan cannot see (a pane)
  // could reach. A code package under a name Lattice reserves (a slide class such as `invert`)
  // would claim every slide carrying that class, so it is not used (the inversion lens: a folder
  // placed in the store by hand never went through `add`, which refuses one).
  const { codeDigest, readTrust, trustOf } = require('./lib/packages/trust.js');
  const reservedNames = require('./lib/packages/index.js').createRegistry(require('./lib/packages/packages.generated.json'));
  const approvals = readTrust();
  const { codeNameRefusal } = require('./lib/core/code-door-core.mjs');
  const knownClasses = [...require('./lib/packages/reserved-classes.generated.js').names, ...COMPONENT_NAMES];
  const installedCode = installed.filter((p) => p.pkg.code && !shippedComponents.has(p.name)).filter((p) => {
    if (reservedNames.unreservedName('component', p.name) === p.name && !codeNameRefusal(p.name, knownClasses)) return true;
    console.error(`warning: the installed code package ${p.name} has a name Lattice reserves, so it is not used`);
    return false;
  });
  DECK_CODE_PACKAGES = installedCode.map((p) => ({ name: p.name, sha256: codeDigest(p.pkg), layer: trustOf(approvals, 'component', p.name, codeDigest(p.pkg))?.layer ?? null, code: String(p.pkg.files[p.pkg.roles['transform.js']]), facts: p.pkg.manifest?.facts }));
  refuseUnapprovedCode(DECK_CODE_PACKAGES.filter((p) => named.has(p.name)));
  DECK_PLUGINS = withInstalledPlugins(source);
  // `--reopenable` carries what this render used: the components the CSS pass embedded, and the
  // code packages the deck names that passed the name gate above (never one the render refused).
  const usedNames = new Set(r.used);
  REOPENABLE_COMPONENTS = [...installed.filter((p) => usedNames.has(p.name)), ...installedCode.filter((p) => named.has(p.name) && !usedNames.has(p.name))];
  // A class the deck names that is not shipped, embedded or installed renders its slides
  // UNSTYLED — silently, unlike a missing theme. Say so, with the command that fixes it
  // (portable-packages §6). The deck linter decides what counts as known; it is loaded only
  // when some class is not a shipped component or an engine class, which is most decks never.
  const reserved = require('./lib/packages/reserved-classes.generated.js');
  // A RETIRED switch spelling (`motion-off`, `finish-none`, `no-rule`, …; the 2026-11-04 hard rename) does
  // nothing now. Say so first, by name, with its replacement: four of them sit under a reserved prefix and
  // were silent, and the rest drew the "no component … install a package" text below, which is wrong for a
  // switch (found by the inversion pass).
  const { retiredSwitch } = require('./lib/authoring/switches-retired.mjs');
  const retiredCandidates = [...new Set(classTokens(r.source).filter((t) => retiredSwitch(t)))];
  // Only what lint itself reports (a fenced example is not a class), so "lint names each one" holds.
  const lintFlagged = retiredCandidates.length
    ? new Set(require('./lib/authoring/lint.js').lintText(r.source).filter((f) => f.rule === 'unknown-class').map((f) => f.classToken))
    : new Set();
  const retired = retiredCandidates.filter((t) => lintFlagged.has(t));
  for (const t of retired) {
    console.error(`warning: "${t}" was renamed to "${retiredSwitch(t)}", and the old name now does nothing. \`lattice lint\` names each one and fixes it.`);
  }
  const cheapKnown = new Set([...COMPONENT_NAMES, ...reserved.names, ...embeddedComponentNames(r.source), ...r.used, ...retiredCandidates]);
  const doubtful = classTokens(r.source).filter((t) => !cheapKnown.has(t) && !reserved.prefixes.some((pre) => t === pre || t.startsWith(pre.endsWith('-') ? pre : `${pre}-`)));
  if (doubtful.length) {
    const findings = require('./lib/authoring/lint.js').lintText(r.source).filter((f) => f.rule === 'unknown-class');
    const unknown = new Set(findings.map((f) => f.classToken));
    // A RENAMED class (lint-core `RENAMED_CLASSES`: `marks-tone` is `chart-finish-tone`) carries its new name as a
    // fix with no fuzzy guess behind it; say that, not "install a package" (the inversion pass on #3510).
    const renamed = new Map(findings.filter((f) => f.replace?.to && !f.didYouMean).map((f) => [f.classToken, f.replace.to]));
    for (const t of doubtful.filter((x) => renamed.has(x))) {
      console.error(`warning: "${t}" was renamed to "${renamed.get(t)}", and the old name now does nothing. \`lattice lint\` names each one and fixes it.`);
    }
    for (const t of doubtful.filter((x) => unknown.has(x) && !renamed.has(x))) {
      console.error(`warning: no component "${t}" — it is not shipped, embedded in the deck, or installed, so its slides render unstyled.`);
      console.error(`         to install one made in the Studio: lattice packages add ${t}.lattice-component.zip`);
    }
  }
  return r.source;
}
// The export's services every plugin bake reads — the GENERIC list in lib/plugins/host-bake.js
// (`BAKE_SERVICES`), which `bakeDeck` holds this object to. The palette readers and the scope key
// stay HERE, where the palette is parsed; what a plugin builds from a palette (Mermaid's theme
// variables) is the plugin's, in its bake.
const notesCore = require('./lib/authoring/notes-core');
// The engine render below reaches it (a media figure's box), so it is required before that can run.
const imageDimensions    = require('./lib/core/image-dimensions');
/**
 * A `.lattice` output's deck under `--strip-notes` / `--strip-say`: the functions `--reopenable` scrubs its embedded
 * copy with, and the cut an engine render of this deck shows reproduces it.
 * @param {string} src
 */
function latticeStrippedSource(src) {
  // The engine as `engineSlides` builds it (same options, same theme chain), with no package code and none of the
  // export's per-slide picture passes: the scrub reads notes and slide shapes, not pictures.
  const latticeEngine = require('./lib/engine');
  const { isHiddenSection } = require('./lib/core/hidden-slides.js');
  const engine = latticeEngine.createEngine({ mathOutput: 'htmlAndMathml', plugins: { disabled: [...PLUGIN_HOST.disabled], ...(PLUGIN_HOST.defaults ? { defaults: [...PLUGIN_HOST.defaults] } : {}) } });
  registerCliThemes(engine);
  const sectionsOf = (deck) => {
    const html = engine.render(deck, paletteName, { samplesUrl: pathToFileURL(path.join(PKG_ROOT, 'lib', 'samples') + path.sep).href, assetUrls: {} }).html;
    const all = splitSections(html).filter((p) => p.type === 'section').map((p) => `${p.openTag}${p.inner}</section>`);
    return Object.assign(all.filter((sec) => !isHiddenSection(sec)), { hiddenSections: all.filter(isHiddenSection) });
  };
  const cut = notesCore.measureScrubBoundary({
    attached: src,
    rendered: src,
    inherited: 'preserve',
    inheritedMeasured: false,
    scrub: (s, boundary) => composeStrippedSource(s, boundary),
    render: sectionsOf,
    onRenderError: (e) => console.warn(`  ⚠ Could not measure the .lattice deck's cut (${e.message}); keeping a blank line where a note stood.`),
  });
  return stripSharedSource(src, cut.boundary);
}

// ── `.lattice` OUTPUT: the deck as a project file, written HERE and nowhere later ──────────────────────────────────
// A `.lattice` is the deck, not a render of it, so nothing below runs for one: no export HTML, no browser, and no
// package code (a code package rides in the file as its files, never executed, so it needs no approval to be
// carried). The one render it may run is the engine's, for the note scrub (`latticeStrippedSource`). The writer is the Studio's (lib/core/reopenable.js), run in a child (lib/export/lattice-input.js
// `writeSync`). It carries the deck as written (scrubbed under `--strip-notes` / `--strip-say`), the installed theme and
// components the deck names (each through the render-time gate), every package a `.lattice` input held, the photos
// `photosToCarry` allows, and, from a `.lattice` input, its title and (unless stripping) its review comments. It runs
// here, before the code packages are filled and before any HTML or browser, so the only render it may need, the
// engine's for the note scrub, runs no package code.
if (OUT_FORMAT === 'lattice') {
  const { refusePackage } = require('./lib/cli/package-gate.js');
  const { classTokens } = require('./lib/cli/package-render.js');
  const { assetNamesIn } = require('./lib/export/deck-assets.js');
  const { photosToCarry, writeSync } = require('./lib/export/lattice-input.js');
  const limits = require('./lib/packages/limits.js');
  const named = new Set(classTokens(mdRaw));
  // A copy keeps every package: from a `.lattice`, EVERY package the input held goes back out as its exact files
  // (finishes, plugins, scenes, a component the deck does not name), whether or not this deck uses it. Then, as for a
  // `.md`, the installed theme and components the deck uses that the file did not already carry. (Photos are carried
  // only when the deck names them, as the Studio's own export does: `photosToCarry`.)
  const packages = (LATTICE_INPUT?.packages ?? []).map((p) => ({ type: p.type, name: p.name, dir: path.join(LATTICE_INPUT.store, p.type, p.name) }));
  const carried = new Set(packages.map((p) => `${p.type}/${p.name}`));
  const add = (type, name, dir) => {
    if (carried.has(`${type}/${name}`)) return;
    carried.add(`${type}/${name}`);
    packages.push({ type, name, dir });
  };
  if (installedTheme) add('theme', paletteName, installedTheme.dir);
  for (const p of packagesHome.listInstalledIn(PACKAGES_ROOTS).filter((x) => x.type === 'component' && x.ok && named.has(x.name))) {
    if (carried.has(`component/${p.name}`)) continue;
    const why = refusePackage(p.pkg, { forRender: true });
    if (why) console.error(`warning: the component ${p.name} is refused and not carried: ${why}`);
    else add('component', p.name, p.dir);
  }
  // The installed finishes the deck uses (LATTICE-FILE-1.0 §4), gated like a component.
  const finishes = require('./lib/cli/package-render.js').usedFinishNames(mdRaw);
  for (const p of packagesHome.listInstalledIn(PACKAGES_ROOTS).filter((x) => x.type === 'finish' && x.ok && finishes.has(x.name))) {
    if (carried.has(`finish/${p.name}`)) continue;
    const why = refusePackage(p.pkg, { forRender: true });
    if (why) console.error(`warning: the finish ${p.name} is refused and not carried: ${why}`);
    else add('finish', p.name, p.dir);
  }
  const carry = photosToCarry({ fromLattice: LATTICE_INPUT, assetsDir: path.join(path.dirname(path.resolve(mdFile)), 'assets'), names: new Set(assetNamesIn(mdRaw)), maxBytes: limits.MAX_LATTICE_MEDIA_BYTES, now: resolveEpoch() * 1000, confine: DECK_CONFINE });
  const plural = (k) => `${k} photo${k === 1 ? '' : 's'}`;
  reportPhotosLeftOut(carry, limits.MAX_LATTICE_MEDIA_BYTES, 'the .lattice');
  const { directives: fm } = require('./lib/engine/directives').parseFrontMatter(mdRaw);
  const heading = firstShownHeading(require('./lib/engine/directives').parseFrontMatter(mdRaw).body);
  const title = LATTICE_INPUT?.title || String(fm.title || heading || path.basename(outFile).replace(/\.[^.]+$/, '') || 'Lattice deck').replace(/\s+/g, ' ').trim().slice(0, 120);
  warnThemeDoesNotTravel('.lattice');
  // From a `.lattice`, the deck exactly as the file held it; otherwise as the CLI read it. Under `--strip-notes` /
  // `--strip-say` it is scrubbed by the SAME functions `--reopenable` scrubs its copy with (`stripSharedSource`, the
  // cut measured by `notesCore.measureScrubBoundary` on a render). That render is the engine's, run here with no
  // package code (the code packages are not filled yet), so nothing a package ships runs to write a zip.
  const STRIPPING = STRIP_NOTES || STRIP_SAY;
  const asWritten = LATTICE_INPUT ? fs.readFileSync(LATTICE_INPUT.deck, 'utf8') : mdRaw;
  const source = STRIPPING ? latticeStrippedSource(asWritten) : asWritten;
  try {
    // Create the output's folder, as the render path does further down (a batch loop writes `out/<name>.lattice`).
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    const { bytes } = writeSync({
      out: path.resolve(outFile),
      source,
      title,
      // Review comments are review data, not the deck: under a privacy strip they stay out, as `--reopenable` leaves
      // them out of the copy it embeds. Otherwise a `.lattice` input's comments go back out with it.
      // `--lens` carries no review comments either: a comment may sit on a slide the lens leaves out.
      comments: STRIPPING || flags.lens ? [] : (LATTICE_INPUT?.comments ?? []),
      now: resolveEpoch() * 1000,
      packages,
      ...(carry.rows.length ? { media: { index: JSON.stringify(carry.rows, null, 2), files: carry.paths } } : {}),
    });
    if (!QUIET) console.log(`Lattice project: ${outFile} (${plural(carry.included.length)}) · ${(bytes / 1_048_576).toFixed(1)} MB`);
  } catch (e) {
    console.error(`error: could not write ${outFile}: ${e.message}`);
    process.exit(1);
  }
  process.exit(0);
}

const mdForBake = withInstalledComponents(md);
const bakeServices = {
  pkgRoot: PKG_ROOT,
  quiet: QUIET,
  print: WANT_PRINT,
  paletteUsesTexture: PALETTE_USES_TEXTURE,
  orientation: orientationFor(resolveSize((sizeDirective((mdForBake.match(FRONT_MATTER_RE) || [''])[0]) || [])[1] || 'hd')).name,
  paneOrientations: (src) => require('./lib/engine/doors.js').paneOrientations(require('./lib/engine'), src),
  browser: { path: CHROME_EXEC, args: OFFLINE_ARGS },
  readToken: readScopeToken,
  scopeKey: diagramScopeKey,
  paletteReader: paletteTokenReader,
  fileConfine: DECK_CONFINE,
};
const { source: preGlossaryMd, contexts: BAKE_CONTEXTS } = bakeDeck(mdForBake, bakeServices, { strict: true, authorSource: mdRaw, ...PLUGIN_HOST });
// Every bake's RE-BAKE HOOK (`ctx.state.rebake`, lib/plugins/host-bake.js) — what the image-set
// cross-scheme look re-renders from, read without naming a plugin. Empty when no bake that
// publishes one ran, and then the page carries none of their figures either.
const REBAKES = [...BAKE_CONTEXTS.values()].map((c) => c.state.rebake).filter(Boolean);
const rawMd = appendAutoGlossary(preGlossaryMd);
// The manifest term→definition projection is part of the SAME `glossary: auto` opt-in as the
// slide (design §18) — gate it so a deck with acronym definitions but no `glossary: auto` stays
// byte-identical. Read the mode off the pre-append source: `rawMd` has had the trigger stripped
// (the idempotency mechanism), so its mode always resolves to 'off'.
const autoGlossaryEntries = resolveGlossaryMode(preGlossaryMd) === 'auto' ? glossaryEntries(preGlossaryMd) : [];
// CRLF-aware, and it captures the front-matter BODY (see FRONT_MATTER_RE above for why the
// LF-only form was a real defect). Every consumer below reads it with an `/m`-anchored pattern,
// so the exact newlines at the capture's edges do not matter.
const fmMatch = rawMd.match(/^---\r?\n([\s\S]*?)\r?\n---/);
const fm      = fmMatch ? fmMatch[1] : '';
// What the exports do to pictures (lib/core/image-policy.js): the flag wins over the deck's `images:` line
// (`original`, `90`, `optimized 90`); both hosts read the same key, so Studio and CLI make the same choice.
let imageEncoderBrowser = null; // the player's short-lived encoder browser, closed on every path
// The finished file's size, so the author sees what a choice (HD or 4K, optimized or original) cost: " · 5.9 MB".
function sizeNote(file) {
  try {
    const n = fs.statSync(file).size;
    return ` · ${n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`}`;
  } catch {
    return '';
  }
}
const IMAGE_SETTING = require('./lib/core/image-policy.js').mergeImagesSettings(frontMatterValue(fm, 'images'), flags.images);
// The PDF's slide-photo layer takes the same JPEG quality as every other picture; the env var still overrides it.
// What the exports carry of each typeface (lib/core/font-policy.js): the flag wins over the deck's `font-embedding:` line,
// class by class (`used exact-emoji`). Both hosts read the same key.
const FONT_SETTING = require('./lib/core/font-policy.js').mergeFontsSettings(frontMatterValue(fm, 'font-embedding'), flags['font-embedding']);
const FONT_POLICY = require('./lib/core/font-policy.js').resolveFontPolicy(FONT_SETTING);
const PDF_PHOTO_QUALITY = Math.min(100, Math.max(50, Number(process.env.LATTICE_PDF_PHOTO_QUALITY) || require('./lib/core/image-policy.js').resolveImagePolicy(IMAGE_SETTING).quality));
require('./lib/export/slide-picture').setPictureSetting(IMAGE_SETTING);
// Fluid-box viewer: emit the .html as the opt-in responsive viewer (keeps +
// inlines the runtime, flags the page fluid-capable). Enabled by the `--fluid`
// flag OR a `fluid: true` front-matter key. The PDF/PPTX/PNG outputs are
// UNCHANGED either way — fluid only affects the written .html, after raster.
// Design: engineering/decisions/2026-06-21-fluid-box-viewer-design.md.
const FLUID_VIEW = !!flags.fluid || readRenderTargetKey(fm, 'fluid');
// Presentation mode: mark the exported PDF to open in full-screen presentation
// view (see applyPresentMode). Enabled by the `--present` flag OR a
// `present: true` front-matter key, mirroring --fluid. PDF only.
const PRESENT = !!flags.present || readRenderTargetKey(fm, 'present');
// PDF-only options that have nothing to attach to under `.html`, warned HERE rather
// than beside the other output-format warnings because both must see the FRONT MATTER
// form, not just the CLI flag: a deck opting in with `present: true` renders to .html
// and would otherwise get no warning at all — the exact silent regression the guard
// exists to prevent, missed on half its input space (red-team, this PR). Scoped to
// `.html` on purpose; the same silence on .png/.pptx/.zip is pre-existing (#18).
if (OUT_FORMAT === 'html') {
  if (PRESENT) console.warn('  ⚠ --present / `present: true` sets PDF viewer hints — ignoring for .html (no PDF is written).');
  if (EMBED_SOURCE) console.warn('  ⚠ --embed-source embeds the deck in the PDF — ignoring for .html. Use --player, which embeds the source for lossless re-import.');
}
// `--reopenable` has a home in exactly two formats. Named for every other one rather than
// dropped silently: an author who asked for an editable file and got a plain one would only
// find out from the person they sent it to.
if (REOPENABLE && OUT_FORMAT !== 'pdf' && OUT_FORMAT !== 'pptx' && OUT_FORMAT !== 'lattice') {
  console.warn(`  ⚠ --reopenable embeds the deck in a .pdf or .pptx — ignoring for this output.${OUT_FORMAT === 'html' ? ' Use --player, which embeds the source for lossless re-import.' : ''}`);
}
// `-p` (or LATTICE_PALETTE) themes THIS render without editing the deck, and the `.lattice`
// carries the deck as written — so the file re-opens in the deck's own theme, not the one the
// PDF shows (reopenable-exports §8). Said once, naming both themes and the fix. Silent when
// the deck re-opens in the theme it was rendered in (named, or the default), since then
// nothing is lost.
if (REOPENABLE && (OUT_FORMAT === 'pdf' || OUT_FORMAT === 'pptx')) warnThemeDoesNotTravel('--reopenable');
/**
 * A deck carried as a project file (`--reopenable`'s copy, or a `.lattice` output) re-opens in the theme ITS OWN front
 * matter names, so a theme given by `-p` or LATTICE_PALETTE does not travel with it, even when that theme's package
 * rides along. Said once, for each writer that carries the deck.
 * @param {string} what  the writer, as the author asked for it
 */
function warnThemeDoesNotTravel(what) {
  if (paletteSource !== 'cli' && paletteSource !== 'env') return;
  const declared = readFrontMatterTheme(md);
  if ((declared ?? DEFAULT_PALETTE) === paletteName) return;
  const how = paletteSource === 'cli' ? `-p ${paletteName}` : `LATTICE_PALETTE=${paletteName}`;
  const reopensIn = declared ? `its own theme, ${declared}` : `the default theme, ${DEFAULT_PALETTE}, because the deck names none`;
  // A `.lattice` output is not themed at all (it renders nothing), and a shipped theme is never carried in one, so the
  // warning says only what is true either way: the flag does not change the deck the file carries.
  const themed = what === '.lattice' ? `${how} does not change the deck this .lattice carries, which` : `this export is themed ${paletteName} by ${how}, but the embedded deck`;
  console.warn(`  ⚠ ${what}: ${themed} re-opens in ${reopensIn}. To make ${paletteName} travel, put \`theme: ${paletteName}\` in the deck's front matter.`);
}
// Self-contained HTML PLAYER (2026-07-07-html-lattice-player.md): rewrite the .html
// sidecar into a portable, offline, three-view player (Present · Read·Slides ·
// Read·Article). Like --fluid, it only affects the written .html, after raster.
// Enabled by `--player` OR a `player: true` front-matter key. Takes precedence over
// --fluid (the player is the richer viewer). Frozen player-runtime version stamp.
const PLAYER = !!flags.player || readRenderTargetKey(fm, 'player');
// READING ARTICLE (--read): rewrite the .html as the deck's PROSE — the shared
// `projectDeckToProse` projection — INSTEAD of the slide stack, not beside it.
//
// "Instead" is the whole design, and it is forced rather than stylistic. Reader-mode
// text extractors (Readability, which Firefox Reader View and its shake-to-summarize
// run on, and the reading modes Safari and Chrome ship) read a document and keep what
// they find. A page carrying BOTH a visible slide stack and a visible article feeds them
// the deck twice — measured 2123 extracted words for a 1080-word deck — which is the
// same defect the player's view-hide fixes and half the deck that fits under Firefox's
// 3000-word cap. Hiding one copy from the reader while leaving it for the extractor is
// cloaking and is not on the table. So a document gets ONE copy of the deck, and this
// flag is the one that makes it the prose copy.
//
// Like --fluid and --player it only affects the written .html, after raster: the PDF /
// PPTX / PNG bytes are identical either way. --player wins if both are set — it already
// carries a Read · Article view, and it switches rather than duplicating.
const READ_VIEW_FLAG = !!flags.read;
const READ_VIEW = READ_VIEW_FLAG || readRenderTargetKey(fm, 'read');
if (PLAYER && READ_VIEW) {
  console.warn('  ⚠ --player and --read both set — using the player, which already carries a Read · Article view and switches to it rather than shipping a second copy of the deck.');
}
// `--fluid` and `--read` ask for opposite documents — a viewer for the SLIDES, and the
// slides REPLACED by prose — so one has to win. Until now the loser was silent: the write
// is an `else if` chain (player → fluid → read) and only the player arm warned, so
// `--read --fluid` produced a fluid viewer with no article in it and said nothing. The
// READ arm even carries a "Never silent: the operator asked for an article" comment,
// unreachable in that composition.
//
// AN EXPLICIT FLAG BEATS A DECK KEY, in both directions. The sharper half of the defect was
// that `fluid: true` in a deck's front matter silently beat `--read` typed on the command
// line — a file default overriding what the operator just asked for. When both come from
// the same kind of source, `--fluid` keeps winning, which is the order the chain below
// already had; either way it is now said out loud.
const FLUID_BEATS_READ = !(READ_VIEW_FLAG && !flags.fluid);
if (FLUID_VIEW && READ_VIEW && !PLAYER) {
  // NAME WHAT THE OPERATOR ACTUALLY TYPED. A deck can set both `fluid:` and `read:` in front
  // matter and be rendered with no flags at all; saying "--fluid and --read both set" then
  // sends the author grepping an invocation that carries neither, with no pointer to the two
  // keys that really caused it.
  const bothFromDeck = !flags.fluid && !READ_VIEW_FLAG;
  console.warn(
    !FLUID_BEATS_READ
      ? '  ⚠ --read was asked for explicitly and this deck sets `fluid: true` — using the reading article, and the fluid viewer is NOT in this file.'
      : bothFromDeck
        ? '  ⚠ this deck sets both `fluid: true` and `read: true` — using the fluid viewer, which shows the slides; the reading article is NOT in this file.'
        : '  ⚠ --fluid and --read both set — using the fluid viewer, which shows the slides; the reading article is NOT in this file.',
  );
}
const { PLAYER_VERSION } = require('./lib/export/player-version');
const ENGINE_BUILD = pkgVersion() ?? '';
// Auto-split — the Fit Ladder's SPLIT move. ONE trigger: a real render MEASURED the slide
// overflowing its box, and the slide has a seam (lib/core/auto-split.js `splitDoc`, driven
// by the `measureOverflow` evaluate below). The capacity map is hoisted to module scope so
// the measured loop can read each layout's split AXIS + pacing from the top-level `capacity`
// OR the per-family `adapt.capacity`, so a layout whose budget lives only in adapt is still
// splittable. See engineering/decisions/2026-06-22-the-fit-spine.md §3.
//
// SPLIT FIRES ON FIT, NEVER ON COUNT (2026-07-29). There used to be a second trigger: a cheap
// pre-render pass counted the collection against `capacity.hard` and fed every over-budget
// slide into the measured loop as a candidate, so a slide that was authored past its budget
// AND fit its box comfortably was cut anyway — twelve one-line checklist items at
// `size: portrait`, occupying about a third of the canvas, became three pages, two of them
// mostly white. That is the engine second-guessing an author who
// stayed inside the geometry. `capacity` is an AUTHORING advisory and `lint:deck` is where it
// speaks; the engine's only question is "does it fit". See
// engineering/decisions/2026-07-29-autosplit-is-not-a-toggle.md §"Fit, not count".
//
// Splitting is INTRINSIC. A deck is authored once and presented at many sizes, so its page
// COUNT is a function of the content and the box, not an authoring fact — which is why the
// retired `autosplit:` directive was never the right shape.
//
// `--no-split` is INSTRUMENTATION, not authoring: the measurement rigs need page N to
// stay slide N so they can measure (tools/check-family-tiers.js's sweep records the
// un-split terminal on purpose; tools/lib/calibrate-core.js grades one step per page).
// A specimen slide that means to DEMONSTRATE overflow marks itself per-slide with
// `<!-- stress-slide -->` instead — the marker lint-core already reads as "this slide
// EXISTS to show the upper limit".
const AUTOSPLIT = !NO_SPLIT;
const SPLIT_CAP = (() => {
  if (!AUTOSPLIT) return {};
  // Resolve the manifest tree from PKG_ROOT, not the module's __dirname: in
  // the esbuild bundle __dirname is <pkg>/dist/ (no manifests there), which
  // made autosplit a SILENT NO-OP for every npx/npm consumer of the packaged
  // CLI while working in the repo. lib/ ships in the tarball, so the
  // package-root walk lands on the real manifests in both worlds.
  // The projection itself is shared with the browser bundle (lib/engine/structural-split.js
  // `splitCapacityFrom`), so the CLI and the live preview read the same map.
  const map = require('./lib/engine/structural-split').splitCapacityFrom(require('./lib/components').loadAll(path.join(PKG_ROOT, 'lib', 'components')));
  // An empty registry with autosplit requested means the manifests were not
  // found — the exact silent failure this resolver fix closes. Never quiet.
  if (!Object.keys(map).length) {
    console.warn('autosplit: on — but no component manifests were found under ' + path.join(PKG_ROOT, 'lib', 'components') + '; autosplit will not run.');
  }
  return map;
})();
// The layout class tokens that carouselize owns (read-across re-authored as a
// sequence) — handed to the browser overflow measure so it marks them splittable.
const CAROUSEL_NAMES = Object.keys(SPLIT_CAP).filter((n) => SPLIT_CAP[n].split);
// A carousel split either REDUCES HORIZONTAL extent — re-authoring a side-by-side layout to
// one panel per page (cover-code, cover-sides) — or PAGINATES A VERTICAL COLLECTION
// (cover-paginate & friends: rows/items divided, the read-across columns repeating on every
// page). Only the former can fix HORIZONTAL overflow; row/item pagination never narrows a
// wide table. So a vertical paginator is marked splittable on VERTICAL overflow ONLY — a
// too-wide table (table, obligation-matrix) falls to the ring instead of being
// row-split futilely, which would balloon the deck pass after pass (#499/#500). The
// width-reducing strategies keep the any-overflow behavior they need. See the-fit-spine.md §3.
const WIDTH_REDUCING_STRATEGIES = new Set(['cover-code', 'cover-sides', 'cover-cards']);
const STRUCTURAL_CAROUSEL_NAMES = CAROUSEL_NAMES.filter((n) => WIDTH_REDUCING_STRATEGIES.has(SPLIT_CAP[n].split.strategy));
const PAGINATOR_CAROUSEL_NAMES  = CAROUSEL_NAMES.filter((n) => !WIDTH_REDUCING_STRATEGIES.has(SPLIT_CAP[n].split.strategy));
// Slide geometry — ONE registry (HARD RULE #1). The page template needs pixel
// dimensions for the puppeteer PDF; rather than duplicate a size table (which
// drifted — it used to omit 16:9 and silently rendered it as hd), resolve the
// `size:` directive through the engine's own `resolveSize`, the same lookup the
// scaffold bakes into `@page`. It reads the engine's size REGISTRY
// (lib/core/sizes.js) — the stylesheets are not consulted, so no sheet is passed.
// (resolveSize required above, before the plugins' bakes.)
const deckSizeName   = (sizeDirective(fm) || [])[1] || 'hd';
const _geom          = resolveSize(deckSizeName);
const slideW         = parseFloat(_geom.width);
const slideH         = parseFloat(_geom.height);
// THE SIZE GATE — split runs at `square`, `tall` and `strip`, never at `wide`.
//
// A deck is AUTHORED at 16:9. `hd` and `4K` are the same box (cqi is width-relative, so a
// 3840×2160 render is a 1920×1080 render at 2× — identical layout, identical fit), and that
// box is the one the author had in front of them: a slide that fits there is a slide they
// composed. Pagination at wide would be the engine re-cutting a deck to solve a problem the
// author does not have. The sizes that DO need it are the ones the deck was never authored
// for — `square`, `portrait`, `story`, `mobile` — where the same content meets a box it was
// never fitted to and the choice is paginate or clip.
//
// One classifier, the same one the components read off `data-family` (lib/adaptive/families.js):
// square → square, portrait|story → tall, mobile → strip, hd|4K|16:9|standard → wide. Naming the
// FAMILY rather than listing @size names means a geometry registered by a custom `@size` in theme
// or layout CSS is classified by its shape rather than by whether someone remembered to add its
// NAME to a list. (An earlier draft of this comment offered `size: 1000x1000` as the example. That
// cannot happen — inline dimensions are not a size value, and the #502 fail-fast rejects an
// unregistered name before this line runs.)
//
// The gate is `splitApplies` (lib/engine/structural-split.js), shared with the browser preview so
// the two can never disagree about which box splits. It calls the ONE family classifier
// (lib/adaptive/families.js `familyFor`), the same call the engine's `data-family` stamp makes,
// and keeps the `Number.isFinite` guard both sibling call sites carry (lib/engine/index.js,
// lib/engine/css.js orientationFor): `familyFor(NaN)` falls through every band and returns
// 'strip', the opposite verdict from the 'wide' those two produce for the same degenerate box.
const AUTOSPLIT_APPLIES = AUTOSPLIT && require('./lib/engine/structural-split').splitApplies(slideW, slideH);
// Orientation scaling/fill and the slide's own 1% (`--_sec-1cqi`) used to be emitted HERE,
// beside the deck sheet. The engine's flat sheet now carries both for `deckSizeName`
// (composeCss appends `geometryVarsCss` + `orientationCss` from the same `resolveSize`), so
// the export takes them from the ONE owner instead of emitting a second copy.
// Deck-wide `style:` directive — Marp injects this CSS verbatim into the
// rendered output. Authors use it for ad-hoc overrides like
// `style: ":root{color-scheme:dark}"` without needing a custom theme.
// Two forms are supported: an inline string (`style: "..."`) and a YAML
// block scalar (`style: |` followed by indented lines).
// `readGlobalStyle` lives in lib/export/export-scaffold.js and the packing in lib/export/author-css.js
// (`exportGlobalCss`), both shared with the Studio's Webpage export. The deck's own CSS gets its
// `:root` arms written onto the slides too, where the flat deck sheet declares the palette's tokens;
// otherwise a `style: ":root{--accent:…}"` override lands on <html> alone and every slide shadows it.

// The `image` layout's panel structure — the engine draws a placed photo as the `.lattice-bg` panel (the image record and its
// Markdown shortcut; Marp's `![bg]` is not read since 2026-11-13) + wrapImageText (HTML post-pass) to fold the prose into
// `.image-text` beside it. See engineSlides().
const bgImage            = require('./lib/core/bg-image');
const pictureCallouts    = require('./lib/core/picture-callouts');
const collageStamp       = require('./lib/transformers/collage-stamp');
const logoWallPack       = require('./lib/core/logo-wall-pack');

// ── P2: the markdown→slide engine (lib/engine) is the emulator's parser ─────
// Lattice converges on ONE markdown implementation: the owned lib/engine, the
// same engine every first-party path renders on. parseSlide — the bespoke regex parser
// the emulator shipped with — is retired (P2 step d). The corpus flip-A/B
// (tools/emulator-flip-ab.mjs) gated this swap to zero regressions; see
// engineering/decisions/2026-06-11-emulator-on-engine-p2.md.
//
// The engine runs the SAME plugins + registry + highlight.js + KaTeX + deck-logo
// + island injectors, so the emulator only has to:
//   - feed the mermaid-preprocessed source WITH front matter (rawMd), so the
//     engine's directive layer resolves paginate/header/footer/class/size;
//   - re-tag each section with `data-lattice-slide` (the engine omits it; the
//     page template's sizing / overflow watcher / PDF pagination key off it).

// One `<section>` string per top-level slide, from the engine's assembled
// <article class="lattice"> document — the shape the emulator's downstream
// (highlight, deck-logo, page template) expects. The walk is the shared kernel
// (docs/src/lib/ordito/sections.ts, HARD RULE #1), which reads a comment, a
// <style>/<script> body and a quoted attribute as TEXT. The private regex copy
// this replaced did not: a `<section` quoted inside a comment or a <style> moved
// its depth counter, the walk found zero slides, and the export shipped a
// one-page PDF with exit code 0.
const { isHiddenSection } = require('./lib/core/hidden-slides.js');

function topLevelSectionStrings(latticeHtml) {
  return splitSections(latticeHtml)
    .filter((p) => p.type === 'section')
    .map((p) => `${p.openTag}${p.inner}</section>`);
}

// `deckSource` defaults to the deck's own source. `--strip-notes` re-enters with the
// SCRUBBED source (see the call below), which is what makes the exported bytes the bytes of
// a deck that never carried a note. Named for the parameter it is, not `md` — the module
// already has an `md` (the print-mode source) and shadowing it here reads as a bug.
// Said once per run: the export re-renders the deck, and the warning is about the deck.
let webImagesReported = false;
// Every web reference the render swapped for a placeholder, for --player-consent's report.
const webBlockedAtRender = [];
/**
 * The layout sheet and the palette chain, registered on an engine the way every CLI render does (the comment above
 * `engineSlides`' call says why the whole chain and both names). One place, so the export's render and the
 * `.lattice` note scrub register the same themes.
 */
function registerCliThemes(engine) {
  const layoutCss = readFileOrDie(cssFile, 'layout CSS');
  engine.addThemes([
    cssIsDefault ? { name: 'lattice', css: layoutCss } : layoutCss,
    ...paletteChain.map((n, i) => ({ name: n, css: readFileOrDie(paletteFiles[i], `palette '${n}'`) })),
  ]);
}

function engineSlides(deckSource = rawMd) {
  const latticeEngine = require('./lib/engine');
  // `htmlAndMathml` — KaTeX's default, and the ONLY setting under which math is
  // readable by a screen reader.
  //
  // This used to be `mathOutput:'html'`, on the reasoning that the MathML "can't be
  // read in a PDF and its unclipped layout trips the slide overflow watcher (a stale
  // ring)". BOTH halves were re-tested on a real render and neither reproduces:
  // katex.min.css (inlined into this very shell on a math deck, and vendored into lattice.css) clips `.katex-mathml` out of the flow,
  // so a dense four-formula slide flags ZERO overflow either way and the rasterized PDF
  // pages are pixel-identical. The PDF half is true but harmless — MathML costs nothing
  // there.
  //
  // What the old setting DID cost: KaTeX marks `.katex-html` `aria-hidden="true"`
  // because the MathML is meant to be the accessible alternative. Dropping the MathML
  // left the visual half hidden and NOTHING in its place, so every formula — display
  // and inline — was invisible to assistive technology. And it was invisible in exactly
  // the wrong artifact: the engine/preview path never overrode the default, so the
  // EXPORT (the file people actually ship, and the ADR's designated accessible route)
  // was the only path that lost it. See the semantic-html ADR §17.11.
  const engine = latticeEngine.createEngine({ mathOutput: 'htmlAndMathml', plugins: { disabled: [...PLUGIN_HOST.disabled], ...(PLUGIN_HOST.defaults ? { defaults: [...PLUGIN_HOST.defaults] } : {}) } });
  // Both names are passed wherever they are known. The PALETTE's always is
  // (`palettePath` is `themes/<paletteName>.css`). The LAYOUT CSS's is known on the
  // DEFAULT path — it is `dist/lattice.css`, which is `lattice`, the name every
  // palette's `@import 'lattice'` resolves against — and only genuinely unknown when
  // `--css` / a positional `.css` substitutes a caller's own engine stylesheet. The
  // original sanction here claimed the layout slot could never know its name; that was
  // wrong for the default path, which is 100% of real usage, so it left the searched
  // form on the one path that did not need it.
  // See engineering/decisions/2026-08-16-theme-identity-ownership.md.
  // Register the WHOLE CHAIN, parent-first, not just the leaf. Registering only the
  // leaf left `@import 'indaco'` unresolvable inside the store, so `render().css` for
  // any `-dark` theme composed to ~2.3 KB of scaffold instead of ~768 KB. That went
  // unnoticed because this file discards `rendered.css` and inlines its own
  // `paletteCSS` — but any caller using the engine's composed output from a
  // CLI-shaped setup got an unstyled deck. The chain comes from the manifests
  // (lib/theme/chain.mjs); no stylesheet is parsed to find it.
  registerCliThemes(engine);
  // The engine draws a slide's placed photo as the lattice-bg panel (CSS background) and resolves deck-relative URLs
  // against `baseUrl` below.
  // The deck's directory (as a file:// URL with a trailing slash) resolves
  // deck-relative asset URLs to absolute file:// URLs so they render regardless of
  // the output directory (the path-bug fix —
  // engineering/decisions/2026-06-17-image-rearchitecture.md).
  const deckBaseUrl = pathToFileURL(path.dirname(path.resolve(mdFile)) + path.sep).href;
  // `sample:<name>` images resolve into the package's one sample-art folder, wherever the
  // deck sits (lib/core/bg-image.js resolveAssetUrl; lib/samples/README.md).
  const samplesUrl = pathToFileURL(path.join(PKG_ROOT, 'lib', 'samples') + path.sep).href;
  // A media figure's box before its picture loads: the header's size, for a local file (lib/core/image-dimensions.js).
  const imageSize = (url) => {
    const file = imageDimensions.urlToLocalPath(String(url));
    return file ? imageDimensions.readDimensions(file) : null;
  };
  // `asset:<name>` names a picture in `assets/` beside the deck (lib/export/deck-assets.js). The CLI owns every
  // `asset:` reference, so a name the folder lacks draws the missing-picture stand-in, not a dead address.
  // A `.lattice` input's photos sit once each in its private assets/; the names it still writes for them (aliases) answer through the map.
  const deckAssets = require('./lib/export/deck-assets.js').buildAssetUrls(path.dirname(path.resolve(mdFile)), DECK_CONFINE, LATTICE_INPUT?.aliases);
  for (const dup of deckAssets.duplicates) console.error(`  ⚠ assets/${dup} shares a name with an earlier file in assets/, so asset:${dup.replace(/\.[^.]+$/, '').toLowerCase()} uses the other one`);
  const assetUrls = deckAssets.urls;
  const deckMd = deckSource;
  // CODE PACKAGES run INSIDE the engine render, in the registry's code-packages slot
  // (lib/transformers/code-packages.js): a first render captures the slides they claim, the
  // sandbox runs them, a second render puts their sanitized output in (lib/cli/code-door.js).
  // A deck no installed code package claims renders once, as before.
  let rendered;
  if (DECK_CODE_PACKAGES.length || DECK_PLUGINS.length) {
    const { renderWithCodePackages } = require('./lib/cli/code-door.js');
    const r = renderWithCodePackages((hook, more) => engine.render(deckMd, paletteName, { codePackages: hook, ...more, samplesUrl, assetUrls, baseUrl: deckBaseUrl, imageSize, ...MEASURED_OPT }), {
      packages: DECK_CODE_PACKAGES,
      plugins: DECK_PLUGINS,
      executablePath: CHROME_EXEC,
      warn: (l) => console.error(l),
      info: (l) => { if (!QUIET) console.log(l); },
    });
    if (r.refusal) {
      for (const line of r.refusal) console.error(line);
      process.exit(1);
    }
    rendered = r.rendered;
    const { scopePluginCss } = require('./lib/packages/code-door-fence.mjs');
    const drew = new Set((r.claimed || []).filter((n) => n.startsWith('plugin/')).map((n) => n.slice('plugin/'.length)));
    DECK_PLUGIN_CSS = DECK_PLUGINS.filter((p) => drew.has(p.name) && p.css).map((p) => scopePluginCss(p.name, p.css)).join('\n');
  } else {
    rendered = engine.render(deckMd, paletteName, { samplesUrl, assetUrls, baseUrl: deckBaseUrl, imageSize, ...MEASURED_OPT });
  }
  // logo-wall marks ride as CSS `mask` in the preview; for the PDF we swap each
  // mask span for the mark's real `<svg>` vector (CSS mask isn't reliable in
  // print-to-PDF). Read against the deck dir, the same base `![bg]` uses. It reads a file a mask
  // names, so a code package's output must never name one: the door keeps only the addresses a
  // package was handed (lib/core/door-attr.mjs doorFilterAttr; the red team read a local file into
  // the export through here before that rule).
  const renderedHtml = inlineLogoMarkSvg(rendered.html, deckBaseUrl, DECK_CONFINE);
  // No pre-render split pass. There used to be one — it counted each collection against
  // `capacity.hard` and handed every over-budget slide to the measured loop as a candidate —
  // and it was the second of two triggers. Splitting now has exactly ONE trigger, measured
  // overflow (the loop in the export IIFE, which reads the really-rendered DOM), because a
  // slide that fits its box is a slide the author composed and the engine has no business
  // re-cutting it. `capacity` speaks to the author through `lint:deck`, not to the splitter.
  // WEB IMAGES stay blocked unless the author passed --allow-remote (trio follow-up 11): the
  // render's browser is offline anyway (lib/core/offline-chromium.js), so without this each one
  // showed as a broken-image mark in the PDF. Swap each for the drawn placeholder the Studio
  // shows, and say once what was left out and how to load it.
  let html = renderedHtml;
  if (!flags['allow-remote']) {
    const { blockWebImages, webOrigins } = require('./lib/core/remote-ref.js');
    const web = blockWebImages(renderedHtml);
    html = web.html;
    webBlockedAtRender.push(...web.blocked);
    if (web.blocked.length && !webImagesReported && !QUIET) {
      webImagesReported = true;
      const sites = webOrigins(web.blocked);
      const n = new Set(web.blocked.map((b) => b.url)).size;
      console.warn(`  ⚠ ${n} web image${n === 1 ? '' : 's'} from ${sites.length === 1 ? sites[0] : `${sites.length} sites (${sites.slice(0, 3).join(', ')}${sites.length > 3 ? ', …' : ''})`} ${n === 1 ? 'was' : 'were'} left out, and a drawn placeholder stands in. Loading one tells its server you opened the deck; pass --allow-remote to load them.`);
    }
  }
  const imageScrim = require('./lib/transformers/image-scrim');
  // HIDDEN SLIDES leave every export here, at the one list every format reads (engineering/decisions/
  // 2026-11-06-hidden-slides.md). Notes, alt text and the slide index are all read off THIS list, so they stay
  // with their own slides; the engine has already numbered the shown slides 1..N without the hidden ones.
  const all = topLevelSectionStrings(html);
  const shown = all.filter((sec) => !isHiddenSection(sec));
  const out = shown.map((sec, i) => {
    // Re-tag the slide index, then apply the per-section image fixups the
    // engine's basic-mode render doesn't: wrap half-canvas prose in
    // `.image-text`, and inject the contrast scrim for full/contain image
    // layouts (after the lattice-bg so it darkens the image, not the text).
    // A picture's callouts lift first (lib/core/picture-callouts.js), the same kernel the engine's applyImageStructure
    // calls; it is idempotent, so a section the engine already lifted is left alone.
    let s = bgImage.wrapImageText(pictureCallouts.applyPictureCallouts(sec.replace(/^<section\b/i, `<section data-lattice-slide="${i + 1}"`)));
    // Adaptive image: stamp the photo's intrinsic aspect bucket, then resolve the
    // composition (bucket × data-orientation, or an explicit author class) so CSS
    // keys the whole layout off a single `[data-img-composition]` attribute.
    s = imageDimensions.stampImageBucket(s);
    s = imageDimensions.stampImageComposition(s);
    // Collage: pack the photo grid from each photo's header size (the structure step already
    // ran in the engine render; only the CLI can read files).
    s = collageStamp.stampCollage(s, deckBaseUrl, parseFloat(_geom.width) / parseFloat(_geom.height));
    // Logo wall: size every mark to the same area from its inlined `<svg>` (the swap above runs
    // before this loop), the same plan the live preview makes from the fetched marks.
    s = logoWallPack.stampWall(s, parseFloat(_geom.width) / parseFloat(_geom.height));
    // The `statement` composition (text on a scrim over a full-bleed photo) is the
    // only one that needs a contrast scrim node; every other composition carries
    // its own contrast (solid card / matte / panel). statement is opt-in, so it's
    // always the author's `statement` class — needsScrim keys off that.
    // Resolved `class`, never the `data-class` directive payload that precedes it —
    // see docs/src/lib/ordito/section-walk.ts readClassAttr (#1358).
    const cls = readClassAttr((s.match(/^<section\b[^>]*>/i) || [''])[0]);
    if (imageScrim.needsScrim(cls) && s.indexOf('class="image-scrim') === -1) {
      s = s.replace(/(<div class="lattice-bg[\s\S]*?<\/div>)/, `$1${imageScrim.SCRIM_HTML}`);
    }
    return s;
  });
  // The hidden sections, kept beside the list rather than in it: `--strip-notes` must find THEIR notes too, or a
  // hidden slide's note rides into the shipped source (the checker's finding). Never exported.
  out.hiddenSections = all.filter((sec) => isHiddenSection(sec));
  // The authored position of each shown section among ALL sections, for anything keyed by authored slide number,
  // which counts hidden slides (the chart-narration blocks below).
  out.sectionIndex = all.map((sec, i) => (isHiddenSection(sec) ? -1 : i)).filter((i) => i >= 0);
  return out;
}

// PASS 1 — the deck as the author wrote it. Under a privacy strip this render is the shape
// pass 2 must reproduce; the file ships pass 2.
const slidesAsAuthored = engineSlides();
// A deck with PANES inlines the pane-widened sheet: every rule arm that reaches one of its
// panes' bodies gains a `section lat-pane…` twin (lib/core/pane-css.js), scoped to the
// components its panes actually hold. Every other deck inlines exactly the stylesheet it
// always did, so its bytes do not move.
const DECK_PANE_CLASSES = paneClasses(slidesAsAuthored.join('\n'));
// Each pane's component, so a front-matter `style:` rule keyed to a component the engine does
// not ship (an installed package) reaches its pane too.
const DECK_PANE_COMPONENTS = paneComponents(slidesAsAuthored.join('\n'));
const DECK_HAS_PANES = DECK_PANE_CLASSES.length > 0;
const widenDeckCss = (css) => (DECK_HAS_PANES ? widenForPanes(css, DECK_PANE_CLASSES, DECK_PANE_COMPONENTS) : css);

// ── Speaker notes ──────────────────────────────────────────────────────────
// A non-directive HTML comment on a slide is that slide's speaker note
// (Marp-faithful; LFM §3.5). notes-core is the single source shared with the
// marp-cli path (HARD RULE #1); extracting from the already-rendered `slides`
// keeps the note index aligned with the slide split (incl. `split: headings`).
// Each note is lifted into a hidden presenter-notes channel and the raw comment
// nodes are stripped — exactly what Marp does, so the rendered HTML/PDF carry
// the note once, structurally, rather than as an invisible comment.
const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// For a double-quoted ATTRIBUTE value, where a `"` would end the attribute. escapeHtml is
// for text, and adding `"` to it would change the bytes of every exported <title> that
// quotes something.
const escapeAttr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
// PASS 2 — A PRIVACY STRIP SHIPS THE RENDER OF THE SCRUBBED SOURCE, not a scrubbed render
// of the authored source. Blanking the note copies after the fact left the comment's own
// whitespace behind, and one byte per noted slide named WHICH slides had notes — computable
// from the shipped file alone, since the player envelope carries the same scrubbed source to
// re-render (#1985). Removing the comment BEFORE markdown-it is how `directives.js` has
// always kept a consumed directive from leaving a trace, and it makes the exported bytes
// byte-identical to the same deck written without notes.
//
// BOTH STRIPS, ONE PASS, and that is the #2003 fix. `--strip-say` had the fingerprint
// `--strip-notes` had just lost: its scrub was span-only and nothing re-rendered from it, so
// `stripCommentNodes` removed the say comment's node from the authored render and left its
// whitespace — measured at one byte per captioned slide, on `--strip-say` alone as well as
// alongside `--strip-notes`. The channels are disjoint but the DOCUMENT is one, so pass 2
// renders the composed source (`composeStrippedSource`) — the same bytes `stripSharedSource`
// ships — under one measured cut. Two separately-measured cuts would each describe a document
// nothing renders.
//
// Costs one extra engine render, on these flags' path and only when the deck HAS something
// either of them removes.
// Measured on the real CLI with the engine instrumented, across two runs: 54-85 ms for the
// second pass on a 6-slide deck, 157-286 ms on the 117-slide gallery — against an export
// that spawns Chromium for several seconds. (An earlier note here said "~5 ms / ~94 ms";
// that was `engine.render` alone in a warm loop, not what the CLI actually pays.) The alternative — consuming the residue in
// `stripCommentNodes` — sits on the render path for EVERY deck and cannot tell a block
// comment from an inline one in already-rendered HTML, so it would join two words in
// `a<!-- n -->\nb`. See engineering/gotchas/export.md.
//
// FAIL-CLOSED ON FIDELITY, because pass 2 renders a DIFFERENT markdown document and a
// privacy flag must not restructure a deck. Both scrubs preserve the block boundary a comment
// line was providing, so on every deck this repo ships the two passes agree exactly — but that
// is a property of markdown-it, not something this file can prove. So compare them, and on any
// disagreement keep the deck the author wrote and say what was given up. Same shape as the bake
// gate in the Studio and the chart-narration guard below: stand down, loudly, rather than ship a
// silently different artifact. The guard covers the COMBINED source, because a say comment
// is an HTML block exactly as a note comment is and can re-cut a deck the same way — and because
// the composed cut is what actually ships.
function strippedSlidesOrAuthored() {
  // WHITESPACE-BLIND, necessarily, and the argument for it is on `notesCore.sameSlideShape` —
  // which is where this comparison now lives, because THREE call sites had written it out by
  // hand (here, `attachmentCut`, and the Studio's `stripNotesCut`) and a hand-written copy of
  // this measurement in the browser runtime is exactly how the CLI and the Studio came to
  // disagree (#2003).
  const matches = (rendered) => notesCore.sameSlideShape(rendered, slidesAsAuthored);
  // TRY BOTH CUTS AND MEASURE, rather than pick one and hope. The `text / text` case is
  // genuinely ambiguous and review found both answers being right on different decks: a note
  // above a `---` needs an empty line left in its place (delete the line and the `---` becomes
  // a setext underline, so the export gains a slide), while a note indented inside a LIST item
  // needs the line simply gone (an empty line turns a tight list loose, which is a visible
  // change to a deck that did nothing unusual). Same neighbors, opposite right answers — so
  // this renders each and keeps the one that reproduces the deck the author wrote. The CANDIDATE
  // LIST is the kernel's (#1): the Studio's `stripNotesCut` reads the same one, so neither path
  // can quietly gain a cut or reorder them without the other.
  for (const boundary of notesCore.SCRUB_BOUNDARIES) {
    const source = composeStrippedSource(rawMd, boundary);
    // Nothing either flag removes from this deck — no private comment, no `@say`. Every cut
    // would render the same document, so pass 2 is pure cost.
    // SETTLED, not unmeasured — and the difference is a warning the author should never see.
    // Every cut renders the same document here, so the boundary question has an answer even
    // though no render was needed to get it. Leaving the flag false made `attachmentCut` inherit
    // "nothing measured" and made `--embed-source` warn about a block-boundary comment on a deck
    // with no comments at all.
    if (source === rawMd) { scrubBoundaryMeasured = true; return slidesAsAuthored; }
    const rendered = engineSlides(source);
    if (matches(rendered)) {
      // The cut that was measured is the cut every shipped source uses. It used to be recomputed
      // independently for the envelope, so a fallback shipped authored slides beside a
      // restructured source and the "verbatim source for lossless re-import" re-imported as a
      // different deck. The player envelope and `--embed-source` both ship `md`, not this
      // document, and so go through `attachableSource`, which checks the cut on `md` itself.
      scrubBoundary = boundary;
      scrubBoundaryMeasured = true;
      return rendered;
    }
  }
  // Neither cut reproduces the deck. Fidelity wins for the SLIDES — a privacy flag must not
  // restructure a deck, which is the whole point — and the note and caption TEXT still goes from
  // every copy. What cannot also be had is a source that matches: any removal at all restructures
  // this deck, so the embedded source re-imports slightly differently. Say so, rather than let
  // the envelope's "verbatim" claim stand unqualified.
  //
  // NAMES THE FLAGS THAT ARE ON, not `--strip-notes` unconditionally. An author who ran only
  // `--strip-say` and was told a NOTE comment could not be removed would go looking for a
  // note the deck does not have.
  const flagList = [STRIP_NOTES && '--strip-notes', STRIP_SAY && '--strip-say'].filter(Boolean).join(' + ');
  const kind = STRIP_NOTES && STRIP_SAY ? 'a note or say comment' : (STRIP_NOTES ? 'a note comment' : 'a say comment');
  console.warn(
    `  WARNING: ${flagList} could not remove ${kind} without changing this deck, `
    + 'either by leaving a blank line in its place or by taking the line. That comment is '
    + 'acting as a block boundary. The usual cause is a comment at column 0 BETWEEN two list '
    + 'items, where it is what splits them into two lists and no removal can keep '
    + 'that — move it inside an item, or out of the list. (Adding blank lines around it '
    + 'does NOT help here, whatever a comment above a `---` may need.) '
    + 'Exporting the deck AS WRITTEN: the text is still removed '
    + 'from every copy, but this export no longer hides which slides carried one, and the '
    + 'embedded source will re-import with that block boundary changed.'
  );
  return slidesAsAuthored;
}
// THE PDF ATTACHMENT IS A DIFFERENT DOCUMENT FROM THE ONE THAT WAS MEASURED, and until this
// guard nothing said so. `strippedSlidesOrAuthored` measures the cut against `rawMd` — after the
// Mermaid pre-render and the auto-glossary append — because that is what pass 2 renders.
// `--embed-source`, `--reopenable` and the player envelope ship `md`: the deck as the author wrote it, so
// the artifact round-trips to an editable deck rather than to machine-expanded output. That is
// the right thing to attach and it is why the two differ. Applying `scrubBoundary` to `md`
// applied a measurement taken on one document to another one, which the fidelity guard never saw.
//
// Three steps, cheapest first, because the expensive one is reached by no deck in this tree.
//   1. `md === rawMd` — no pre-render, no glossary. The measurement is OF this document.
//   2. The two cuts produce the same bytes on `md`. Then the choice cannot change what ships,
//      whatever it was measured on. Two string scrubs, no render. This is the case that covers
//      every pre-processed file in the tree: 45 markdown files carry a comment AND get
//      pre-processed (42 of them decks, the rest prose docs that are never exported), and on none
//      of them does the cut choice change the bytes. The only file that reaches step 3 is
//      `test/fixtures/strip-notes-deck-preprocessed.md`, added to exercise it.
//      Count the fence the way CommonMark does — `/^ {0,3}`{3,} *mermaid/m`. A bare
//      `includes('```mermaid')` says 51, because it also counts files that merely DOCUMENT the
//      fence inside a code sample and never trigger the pre-render at all.
//   3. Otherwise the choice genuinely matters on an unmeasured document, so measure it: render
//      `md` and each cut of it, and keep the one that reproduces it. Fail-closed — if neither
//      does, keep scrubbing (the text still goes from every copy) and say what was given up.
// Memoized because `embedSourceInPdf` has two call sites — the vector path and the raster one —
// and step 3 renders. One export reaches only one of them today; the memo is what keeps that an
// implementation detail rather than a thing to re-check before adding a third.
let attachmentCutMemo = null;
function attachmentCut() {
  if (attachmentCutMemo) return attachmentCutMemo;
  // The decision itself is `notesCore.measureScrubBoundary`, with the scrub and the render
  // injected, so all four of its branches are asserted against synthetic documents in the unit
  // suite. It used to be written out here, where step 3 was reachable only through a real deck
  // fixture. Be exact about what that cost, because the first version of this comment was not:
  // the step-3 ANSWER *was* asserted — the integration arm pins the attachment's tight list, and
  // a wrong boundary fails it. What nothing could see was the guard's PRESENCE: degenerate this
  // to "always inherit" and both strip-notes integration files still pass 28/28, because that
  // fixture's two documents happen to want the same cut.
  return (attachmentCutMemo = notesCore.measureScrubBoundary({
    attached: md,
    rendered: rawMd,
    inherited: scrubBoundary,
    // Pass 2's answer AND its confidence. `scrubBoundary` alone cannot say whether it was
    // measured or is still the initial `'preserve'` left behind by a fidelity fallback.
    inheritedMeasured: scrubBoundaryMeasured,
    scrub: (src, boundary) => composeStrippedSource(src, boundary),
    render: engineSlides,
    onRenderError: (e) => console.warn(
      `  ⚠ Could not measure the attached source's cut (${e.message}); using the rendered deck's.`
    ),
  }));
}
const slides = STRIP_NOTES || STRIP_SAY ? strippedSlidesOrAuthored() : slidesAsAuthored;
// EVERY SLIDE HIDDEN: there is nothing to export, and the writers below would ship an empty file with exit 0.
if (!slides.length && slidesAsAuthored.hiddenSections?.length) {
  console.error(`error: every slide in this deck is hidden (\`@meta{hide}\`), so there is nothing to export. Show at least one slide.`);
  process.exit(1);
}
const slideNotes = notesCore.extractSlideNotes(slides);
// Belt and braces: pass 2 already renders a note-free deck, so this is a second, independent
// guarantee that no materialized copy carries note text even if a note ever survived the scrub.
const materializedNotes = STRIP_NOTES ? slideNotes.map(() => null) : slideNotes;
// Every export that keeps speaker notes SAYS so, and names the switch (#1833, the owner's
// option B, 2026-11-08). Notes stay in by default — you present your own file from any
// machine — but the copy you send someone carries them too: the player's notes panel, the
// PDF's annotations, PowerPoint's notes pane. The default is right; silence was wrong.
// Counts the MATERIALIZED array, so under --strip-notes there is nothing to say. Gated by
// --quiet like the format's own summary line it follows.
//
// A PLAIN comment is no note (engineering/decisions/2026-11-20-four-notes.md): it reaches no rendered surface. But a
// file that carries the deck's SOURCE (the player, `--embed-source`, `--reopenable`) carries it too, so that file says
// so as well. Before the four notes, the same comment was a speaker note and this warning covered it; keeping the
// warning is what keeps "a plain comment goes nowhere" from becoming a silent leak.
let plainCommentCount = null;
function plainComments() {
  if (plainCommentCount === null) {
    plainCommentCount = 0;
    notesCore.rewriteComments(md, (body) => {
      if (notesCore.isPrivateComment(body) && !notesCore.noteOf(body)) plainCommentCount++;
      return false;
    });
  }
  return plainCommentCount;
}
// A deck written before the four notes kept its speaker notes as plain comments, which are no notes now: its PDF,
// PowerPoint or player would ship with none and no word why (the inversion on PR 3351). Asked once per run, from every
// export with a notes channel, by the linter's own rule (HARD RULE #7), so the CLI and lint never disagree on the shape.
let oldNotesHinted = false;
function hintOldNotes() {
  if (QUIET || STRIP_NOTES || oldNotesHinted) return;
  oldNotesHinted = true;
  const { findPlainCommentNotes } = require('./lib/authoring/lint-core');
  const [f] = findPlainCommentNotes(md);
  if (f) console.warn(`  note: ${f.message} Run \`lattice migrate notes ${mdFile || 'deck.md'}\` to turn them into @note.`);
}
function warnShippedNotes(what, { carriesSource = false } = {}) {
  hintOldNotes();
  if (QUIET) return;
  const n = materializedNotes.filter(Boolean).length;
  if (n) console.warn(`  ⚠ ${n} ${n === 1 ? 'slide ships' : 'slides ship'} speaker notes in this ${what} — anyone who opens the file can read them. Export with --strip-notes to remove them.`);
  const c = carriesSource && !STRIP_NOTES ? plainComments() : 0;
  if (c) console.warn(`  ⚠ ${c} plain comment${c === 1 ? '' : 's'} ride${c === 1 ? 's' : ''} in the deck source this ${what} carries — anyone who opens the file can read ${c === 1 ? 'it' : 'them'}. Export with --strip-notes to remove ${c === 1 ? 'it' : 'them'}.`);
}
const slideDescriptions = notesCore.extractSlideDescriptions(slides);
// Per-slide `<!-- @say{…} -->` read-as text (Layer 1, §16) — the highest-precedence
// narration source. Extracted from the rendered slides (index-aligned) exactly as notes are. A
// say line is public-facing narration (it reaches the caption track), not a private note, so it is NOT blanked
// by `--strip-notes` (which removes the note channel) — the two flags compose.
//
// Under `--strip-say` this is empty BY CONSTRUCTION, not by a second rule: pass 2 rendered a
// source with the say comments already gone, so there is nothing here to extract and every
// slide falls back to the generated projection. The explicit `inlineForMerge`
// clearing further down stays as belt and braces, the same way `materializedNotes` does.
const slideSayLines = notesCore.extractSlideSayLines(slides);
// Per-slide HANDOUT notes (`<!-- @handout{…} -->`, engineering/decisions/2026-11-20-four-notes.md): text for whoever
// reads the deck alone, later, not for the presenter. PPTX and PDF carry it in the notes channel as a labeled
// `Handout:` paragraph after the speaker note (`exportedNotes`); the player keeps it a separate channel. A handout is
// meant to ship, so `--strip-notes` (the PRESENTER's channel) keeps it: that flag removes what is private.
const slideHandouts = notesCore.extractSlideHandouts(slides);
const exportedNotes = notesCore.withHandoutNotes(materializedNotes, slideHandouts);
const slidesWithNotes = slides.map((sec, i) => {
  const stripped = notesCore.stripCommentNodes(sec);
  const note = materializedNotes[i];
  const description = slideDescriptions[i];
  const handout = slideHandouts[i];
  if (!note && !description && !handout) return stripped;
  let inject = '';
  let sectionAttr = '';
  // Speaker note: a `hidden` aside — out of layout/print AND out of the a11y tree
  // (it is spoken by the presenter, not read by a screen reader). `--strip-notes`
  // omits it so the shared player's DOM carries no speaker text.
  if (note) inject += `<aside class="lattice-notes" hidden data-slide="${i + 1}">${escapeHtml(note)}</aside>`;
  // Handout note: its own `hidden` aside, never folded into the speaker note, so the player can show it to a reader
  // and keep it off the presenter's view.
  if (handout) inject += `<aside class="lattice-handout" hidden data-slide="${i + 1}">${escapeHtml(handout)}</aside>`;
  // Accessible description: a visually-hidden but AT-EXPOSED element (sr-only, NOT
  // `hidden`), referenced by `aria-describedby` on the section. It is the slide's
  // text alternative for a screen-reader user; sr-only keeps it off the rasterized
  // PNG (so it never prints on the slide) while a screen reader still reads it.
  if (description) {
    const id = `lat-desc-${i + 1}`;
    inject += `<p class="lattice-description" id="${id}">${escapeHtml(description)}</p>`;
    sectionAttr = ` aria-describedby="${id}"`;
  }
  // Inject just inside the opening <section>, adding aria-describedby to the tag.
  // A REPLACER FUNCTION, not a replacement string: `inject` carries author prose,
  // and in a replacement string `$1`-`$9` / `$&` / `` $` `` / `$'` are backreferences.
  // A note reading "$100" therefore expanded to the first capture group ("<section")
  // plus "00" — unbalancing the HTML, so the depth-aware section walker under-counted
  // slides and every note annotation was dropped from the PDF. A replacer's return
  // value is taken literally, so author prose stays author prose.
  return stripped.replace(
    /^(\s*<section\b)([^>]*>)/i,
    (_m, open, rest) => `${open}${sectionAttr}${rest}${inject}`,
  );
});

// ── Marp-equivalent CSS for pagination and header/footer ────────────────────
// Marp injects these styles itself; we reproduce them since we're not running through marp-core.
// The rules live in lib/export/export-scaffold.js (`MARP_SYSTEM_CSS`), shared with the Studio.

// ── Self-hosted fonts (offline PDF embedding) ────────────────────────────────
// The engine CSS now carries a self-hosted `@font-face` block (url('fonts/…'))
// instead of a Google `@import`, but the emulator can't rely on a relative
// `fonts/` URL resolving against the right base during PDF rasterization, so it
// base64-inlines the SAME woff2 (assets/fonts/) into an inline @font-face block.
// These local faces embed the real type into the printed PDF with zero network —
// the whole point of the library carrying its own fonts. The face list is the
// canonical manifest (lib/fonts/text-faces.js), shared with the build emitter
// and the parity gate. Absent (assets/ isn't in the tarball) it returns '' and the
// stylesheet's own `fonts/` URLs are left in place — which this comment used to describe
// as a working FALLBACK. It is not one, and never was: inlined, those urls resolve
// against the OUTPUT directory and 404 there (see `dropCoveredSheetFaces`). Nor can it be
// fixed by rebasing them onto the sheet's own directory, because `fontDir()` returns null
// — the condition that empties this block — only when `dist/fonts/` does not exist, which
// is exactly where such a rebase would point. A tarball with no font bytes anywhere has
// no fonts; the honest reading is that the faces are DECLARED and unresolvable, and the
// deck renders in fallback type. Recorded rather than papered over. Covers the full engine
// type stack: display serif (Playfair, incl. italics), body sans (Outfit), mono
// (JetBrains), and the `sketch` hand pair (Caveat, Shantell). See
// assets/fonts/README.md.
// Both suppliers below come from ONE builder (lib/fonts/face-css.js) over the canonical
// manifest. They used to be two near-identical loops here, and #1674 needed a third for
// the Mermaid render worker's page — three copies of "walk the manifest, find the woff2,
// base64 it, emit a rule" is how the `font-display` value or the directory fallback drift
// apart with nothing watching (HARD RULE #15).

// The PDF page's embedded block: every face, wrapped in a <style>. Covers the full engine
// type stack — display serif (Playfair, incl. italics), body sans (Outfit), mono
// (JetBrains), and the `sketch` hand pair (Caveat, Shantell). See assets/fonts/README.md.
function embeddedFontsStyle() {
  // `embeddedFaceCss` — built once beside the `covered` list the inlined sheet is
  // filtered against, so the two can never disagree about which faces exist.
  return embeddedFaceCss ? `<style id="lattice-embedded-fonts">${embeddedFaceCss}</style>` : '';
}
const embeddedFonts = embeddedFontsStyle();

// Raw `@font-face{…}` rules (no <style> wrapper) for a standalone SVG asset, SUBSET to the
// families it actually uses (from collectFontFamilies) so a diagram/chart lifted into the
// image set opens with the right type instead of a serif fallback, without embedding all
// ~17 faces in every file.
function standaloneFontFaceCss(families, markup = '') {
  // Plus the Lattice Symbols slices the asset's own text draws (lib/fonts/symbol-faces.js).
  return fontFaceCss(PKG_ROOT, { families }) + symbolFaceCss(PKG_ROOT, markup);
}

// ── Build-time syntax highlighter ─────────────────────────────────────────────
// Tokenizes code at build time into <span class="token X"> elements.
// Covers: javascript, typescript, python, bash, css, yaml, json.
// Token classes match what our Lattice CSS already targets.

const TOKEN_PATTERNS = {
  comment:    { js:  /\/\/.*$/m,                           py: /#.*$/m,            sh: /#.*$/m,   css: /\/\*[\s\S]*?\*\//,       yaml: /#.*$/m  },
  string:     { js:  /(['"`])(?:\\.|(?!\1)[^\\])*\1/,      py: /(['"`]{3})[\s\S]*?\1|(['"`])(?:\\.|(?!\2)[^\\])*\2/, sh: /(['"])(?:\\.|(?!\1)[^\\])*\1/, css: /(['"])(?:\\.|(?!\1)[^\\])*\1/, yaml: /(['"])(?:\\.|(?!\1)[^\\])*\1/ },
  keyword:    { js:  /\b(const|let|var|function|return|import|export|from|default|class|extends|new|this|if|else|for|while|async|await|try|catch|throw|typeof|instanceof|of|in)\b/, py: /\b(def|class|return|import|from|as|if|elif|else|for|while|with|try|except|finally|raise|pass|in|not|and|or|is|lambda|yield|global|nonlocal|async|await)\b/, sh: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|function|return|export|local|echo|cd|ls|grep|awk|sed|cat|mkdir|cp|mv|rm)\b/, css: /\b(import|media|keyframes|root|from|to)\b/, yaml: /\b(true|false|null|yes|no)\b/ },
  builtin:    { js:  /\b(console|process|require|module|exports|Promise|Array|Object|String|Number|Boolean|JSON|Math|Error|Map|Set|Symbol|undefined|null|true|false)\b/, py: /\b(print|len|range|type|str|int|float|list|dict|set|tuple|bool|None|True|False|open|super|self|cls)\b/, sh: '', css: '', yaml: '' },
  classname:  { js:  /\b([A-Z][A-Za-z0-9_]*)\b(?=\s*[({])/, py: /\b([A-Z][A-Za-z0-9_]*)\b/, sh: '', css: /\b([a-z-]+)(?=\s*:)/, yaml: '' },
  number:     { js:  /\b\d+(\.\d+)?\b/, py: /\b\d+(\.\d+)?\b/, sh: /\b\d+\b/, css: /-?\d+(\.\d+)?(%|px|em|rem|vh|vw|s|ms|deg)?/, yaml: /\b\d+(\.\d+)?\b/ },
  punctuation:{ js:  /[{}[\]();,.]/, py: /[{}[\]():,.]/, sh: /[|;&]/, css: /[{}();:,]/, yaml: /[-:{}[\],|>]/ },
  operator:   { js:  /[+\-*/%=!<>&|^~?]+/, py: /[+\-*/%=!<>&|^~@]+/, sh: /[=+\-*/%]/, css: /[:,]/, yaml: '' },
};

function highlightCode(raw, lang) {
  const l = (lang || '').toLowerCase();
  const map = { javascript: 'js', typescript: 'js', js: 'js', ts: 'js',
                python: 'py', py: 'py',
                bash: 'sh', sh: 'sh', shell: 'sh',
                css: 'css', scss: 'css',
                yaml: 'yaml', yml: 'yaml',
                json: 'json' };
  const k = map[l];
  if (!k && l !== 'json') return raw; // no pattern set — return as-is

  // For JSON, reuse js patterns with a json-specific override
  const langKey = k || 'js';

  // Build ordered list of (tokenClass, regex) for this language
  const patterns = [];
  for (const [cls, langs] of Object.entries(TOKEN_PATTERNS)) {
    const rx = langs[langKey];
    if (rx) patterns.push([cls, rx]);
  }

  // Walk through the code character by character, finding earliest match
  let out = '';
  let remaining = raw;
  while (remaining.length > 0) {
    let earliest = null, earliestIdx = Infinity, earliestCls = '';
    for (const [cls, rx] of patterns) {
      const m = remaining.match(rx);
      if (m && m.index < earliestIdx) {
        earliestIdx = m.index;
        earliest = m;
        earliestCls = cls;
      }
    }
    if (!earliest) {
      out += remaining;
      break;
    }
    // Emit everything before the match as plain text
    if (earliestIdx > 0) out += remaining.slice(0, earliestIdx);
    // Emit the matched token wrapped in a span
    out += `<span class="token ${earliestCls}">${earliest[0]}</span>`;
    remaining = remaining.slice(earliestIdx + earliest[0].length);
  }
  return out;
}

// Apply highlighting to all <pre><code class="language-X"> blocks in slides
function applyHighlighting(html) {
  return html.replace(
    /<pre class="language-(\w+)"><code[^>]*>([\s\S]*?)<\/code><\/pre>/g,
    (_, lang, code) => {
      const highlighted = highlightCode(code, lang);
      return `<pre class="language-${lang}"><code class="language-${lang}">${highlighted}</code></pre>`;
    }
  );
}

const highlightedSlides = slidesWithNotes.map(s => applyHighlighting(s));

// Deck-logo (`logo:`) USED TO BE RE-RUN HERE, and deleting that call is the fix for
// #1652's own regression rather than a tidy-up.
//
// The claim it stood on: "deck-logo is the ONE injector that keys off
// `data-lattice-slide` — which engineSlides() stamps AFTER engine.render — so the
// engine's own logo pass no-ops and the emulator runs it here, post-stamp." The first
// half was true and was the bug: keying on an attribute `lib/engine` never writes made
// the injector dead on the canonical render path, so `logo:` produced nothing in the
// Studio, the playground and every live preview. The engine's pass selects slides with
// the shared section walker now, so it does the work inside engine.render — and this
// second pass became a DUPLICATE. It was not a harmless one: `applyBackdropToHtml` puts
// the finish wrapper ahead of the mark, so the re-run's first-child guard missed and
// stacked a second logo on every finish slide of a logo deck.
//
// One injector, one call site. Nothing to re-run post-stamp, because nothing in the
// logo path reads `data-lattice-slide` any more.
// Top-level `<style>` blocks in the deck body get the same `:root` treatment as `style:`
// above; a `<style>` inside an `<svg>` (Mermaid's) is left as written (`packInlineStyles`).
const slidesWithMeta2 = packInlineStyles(highlightedSlides.join('\n'));
// `data-lattice-slide-bake` USED TO BE STAMPED HERE, and its removal is the
// acceptance test #1332 set for the inversion above: "a correct fix should let us
// DELETE the reconciliation devices, not accumulate more."
//
// What it did: the texture polarity pins in themes/{onyx,concrete,a11y-base}.css are
// valid exactly where a diagram's ink is baked PER SLIDE, and this attribute was what
// said so. It had to exist because the two render paths disagreed about granularity —
// this one baked per slide, the runtime baked ONCE from the first section — so the
// pins were right here and wrong there. Pinned live on a runtime path, a
// `_class: dark` slide got a dark chip under slide-1's dark ink: 1.55:1 in a real
// marp-cli render, where before it was 17.14:1.
//
// #1332 step 3 ended the disagreement: the runtime now resolves its palette from the
// section it is rendering. Both paths bake per slide, the pins are unconditionally
// correct, and an attribute that announces "this render baked per slide" announces
// nothing. Deleted, along with `SLIDE_BAKE_ATTR`/`stampSlideBake` in
// lib/core/resolve-color-mode.js and the `[data-lattice-slide-bake]` qualifier on all
// nine pinned selectors.
//
// ONE case still needs the pins to stand down, and `:not(.print)` on every pin is now
// sufficient for it: `--print` bakes one B&W band deck-wide, and `print` reaches EVERY
// section — including one that pins its own `_class: dark`, which used to evict it
// (lib/core/color-mode.js `slidePinEvictsDeckToken`). That eviction was the seam the
// marker actually stood on; closing it is what let the marker go.

// ── KaTeX's stylesheet, inlined ───────────────────────────────────────────
// KaTeX's CSS references its fonts by relative `url(fonts/…woff2)` paths. This used to be a
// `<link>` to the sheet by its absolute `file://` path in node_modules, so those urls resolved
// against the package — on the exporting machine. The PDF is captured there and was right, but
// `--html`, `--fluid` and `--read` hand this page to a reader, and a copy opened anywhere else
// refused the link: all 20 KaTeX faces gone, the math in Times (measured). So a deck that
// renders math carries the sheet inline with its fonts as `data:` URIs (`katexInlineSheet`),
// and a deck without math carries no KaTeX at all. Through `sanitizeStyleText` like every
// `<style>` this document writes (HARD RULE #22).
//
// SPLIT IN TWO, and the split is for the `--player`: its faces join the page's one font block
// (`#lattice-embedded-fonts`), which the player's font prune and glyph subsetter already work on
// (lib/export/html-player.js), and its rules ride in `#lattice-katex`, small enough that the
// player's selector prune — which targets the LARGEST non-font block — still picks the deck sheet.
// Left as one 368 KB block it became that target (measured).
const usesMath = highlightedSlides.some((s) => s.includes('class="katex'));
const katexInline = usesMath ? katexInlineSheet(katexCssAbsPath) : '';
const { faces: katexFaces, rules: katexRules } = splitKatexSheet(katexInline);
const katexCssTag = katexRules.trim() ? `<style id="lattice-katex">${sanitizeStyleText(katexRules)}</style>` : '';
const katexFacesCss = katexFaces ? sanitizeStyleText(katexFaces) : '';
// Noto Color Emoji: only the slices this deck's emoji need (lib/fonts/emoji-faces.js), so a deck
// without emoji carries none of the font. The slides AND the title count: the player's bar shows the title. `slicesFor` reads numeric
// character references as the emoji they spell. The author's own CSS counts too, because a pseudo-element can draw an emoji
// (`h1::before{content:"🎉"}`, or the escape `"\1F389"`, which `slicesFor` also reads): the front matter's `style:` and a
// stylesheet the command line names. The shipped sheet stays out: its own escapes would pull slices into every deck.
const deckText = `${highlightedSlides.join('\n')}\n${frontMatterValue(fm, 'title') || ''}\n${exportGlobalCss(fm, '')}${layoutIsShipped ? '' : `\n${layoutCSSLinked}`}`;
// `font-embedding: system-emoji` leaves the emoji font out of every format: a `.html` then lets the viewer's own emoji draw, and a PDF, PowerPoint or
// image set draws its pictures with this computer's emoji font (the Studio's camera does the same, lib/core/slide-camera.mjs).
// `font-embedding: system` for TEXT means the FILE carries none of the engine's text faces: a `.html` leaves them out, while a picture format still
// draws its words in them (the layout was measured in those faces) and embeds no font file (the PDF writer skips them, lib/core/pdf-compose/compose.mjs).
const FILE_IS_HTML = OUT_FORMAT === 'html';
const emojiCss = FONT_POLICY.emoji === 'system' ? '' : emojiFaceCss(PKG_ROOT, deckText, { all: FONT_POLICY.emoji === 'full' });
// Lattice Icons: an icon draws as a glyph of our font beside its <svg>, and CSS shows the glyph (`icon: font`, the default).
// The Emoji font setting decides whether the file carries the font: under `system` it does not, and since no machine has our
// icons the page is marked to show the <svg> instead (engineering/decisions/2026-11-01-icon-font.md).
// Under `system` every slide takes `icon-svg`, the class `icon: svg` stamps, so the player and every format built from this
// page keep the switch (lib/fonts/icon-fallback.js). A deck that draws no glyph (`icon: svg`) carries no icon font.
// An editable PowerPoint or LibreOffice file always draws its icons as native outline shapes (lib/core/office-icons.js):
// apps that ignore embedded fonts (Google Slides, iPhone Preview) cannot draw our glyphs. The <svg> each slide then
// shows is what Calco lifts as a shape.
const iconsAsSvg = FONT_POLICY.emoji === 'system';
// Shapes are switched on in the LIVE page just before Calco reads it (the office capture below), so the HTML this run
// writes, and a player built from it, keep the font.
const OFFICE_ICON_SHAPES = require('./lib/core/office-icons.js').iconsAsShapes({ format: OUT_FORMAT, editable: EDITABLE });
const deckSlidesHtml = iconsAsSvg ? drawIconsAsSvg(slidesWithMeta2) : slidesWithMeta2;
const iconCss = drawsIconGlyphs(deckSlidesHtml) ? iconFaceCss(PKG_ROOT) : '';
const extraFontCss = katexFacesCss + emojiCss + iconCss;
// `font-embedding: system` in a `.html`: the engine's text faces stay out of the file and the viewer's own fonts draw the text.
// Lattice Symbols is a text face: only the slices this deck draws (lib/fonts/symbol-faces.js), out under `system` like the rest.
// The shipped sheet draws a few symbols itself (✓ ✗ ◆ before a status chip under an a11y theme or a print slide): only the
// rules whose classes this deck's slides carry count (sheetGlyphText), so a deck without them pays nothing.
// The theme's sheet counts as well (an a11y theme draws the chip's ✓): the same flat sheet the deck sheet below is cut from.
const deckThemeCss = CLI_THEMES.cssFor(paletteName, deckSizeName, { flat: true, panes: DECK_PANE_CLASSES, paneComponents: DECK_PANE_COMPONENTS });
// The deck's own words and CSS, then the linked sheet through the same filter whether it is ours or the author's (`-c`): a
// sheet's comments and unused rules never pull a slice, so `-c <copy of the shipped sheet>` renders byte for byte the same.
// One function for both hosts: the Studio's Webpage export builds the same text (lib/fonts/symbol-faces.js `exportSymbolText`).
const symbolText = require('./lib/fonts/symbol-faces.js').exportSymbolText({
  slidesHtml: highlightedSlides.join('\n'),
  title: frontMatterValue(fm, 'title') || '',
  globalCss: exportGlobalCss(fm, ''),
  sheetCss: `${layoutCSSLinked}\n${require('./lib/export/unwrap-flat-sheet.mjs').unwrapFlatSheet(deckThemeCss)}`,
  classHtml: deckSlidesHtml,
});
const symbolCss = FONT_POLICY.text === 'system' && FILE_IS_HTML ? '' : symbolFaceCss(PKG_ROOT, symbolText, { all: FONT_POLICY.text === 'full' });
const textFonts = FONT_POLICY.text === 'system' && FILE_IS_HTML ? '' : embeddedFonts.replace(/<\/style>$/, () => `${symbolCss}</style>`);
const docFonts = !extraFontCss
  ? textFonts
  : textFonts
    ? textFonts.replace(/<\/style>$/, () => `${extraFontCss}</style>`)
    : `<style id="lattice-embedded-fonts">${extraFontCss}</style>`;

// ── plugin hydrate: library + host ────────────────────────────────────────
// Only for the plugins a slide actually uses (the engine's `data-lattice-hydrate` marker), so a
// deck without a plot pays nothing. Each library tag is parser-blocking, so its global exists by
// DOMContentLoaded, when the host runs. A hydrate need not be synchronous any more: every capture
// below waits on the settle barrier (`awaitPluginFigures`) — no `[data-lattice-settle="pending"]`
// left — rather than trusting that the draw finished before `load`.
const pagePlugins = usedHydrators(highlightedSlides);
const hasHydratedPlugins = pagePlugins.length > 0;
// A used plugin whose library is missing draws NOTHING: the host settles every placeholder
// `unavailable` with its config shown, and nothing is left pending for the barrier to warn about.
// So say it here, once per plugin, rather than ship a page of JSON silently. Every first-party
// plugin owns its copy (lib/core/payload-path.js), so this fires only for a damaged install.
for (const h of pagePlugins) {
  if (h.payload && !payloadPath(h) && !QUIET) {
    console.warn(`  ⚠ ${h.name}: its library (${h.payload.file}) is missing from the package — its figures export showing their source. Reinstall Lattice to restore it.`);
  }
}
const pluginHydrateScript = hasHydratedPlugins
  ? [
      ...pagePlugins.map((h) => payloadScript(h, ENGINE_SCRIPT_OPEN)).filter(Boolean),
      `${ENGINE_SCRIPT_OPEN}\n${hydrateScript(pagePlugins)}\n</script>`,
    ].join('\n')
  : '';
// THE CAPTURE PAGE DRAWS NO PLUGIN LIBRARY THE LOCKED PAGE CAN DRAW FOR IT (owner decisions 14 and 16; threat-model
// note 2026-10-16 §6 rows 3 and 4). The `.html` file keeps function-plot's library and its zoom (decision 16). The page
// every capture reads (PDF, PNG, PPTX, `--player`, `--read`) is served a copy without it: its placeholders wait, and
// the CLI's draw host draws them in a locked page, through the path a preview uses (lib/export/locked-figures.js).
// The plugins the CLI's draw host draws (lib/export/locked-figures.js): those whose manifest declares a draw frame with an
// inlined library. From the registry, never by name (engineering/decisions/2026-11-06-plugin-patterns.md §4).
const HOST_DRAWN = require('./lib/export/locked-figures.js').hostDrawnKinds(pagePlugins);
// HOW LONG A HOST-DRAWN FIGURE MAY TAKE: as long as the render watchdog allows, as before D2, when the CLI drew these in
// Node bounded only by the watchdog. A plugin's own budget is a preview's, per figure, and the figures here queue on one
// locked page (the HARD RULE #25 red team: a slow plot exported as source). The settle barrier waits HOST_DRAW_SETTLE_MS
// and warns for what it closes. Each figure's own timer starts at hydrate, which can be seconds before the barrier
// starts (load, fonts, deferred media), so it is set past the whole WATCHDOG and can never close a figure first, in
// silence (the checker on the trio's fixes). A figure that never draws costs one barrier, up to the watchdog less 10 s.
// Read from the environment here, because RENDER_WATCHDOG_MS (below) is not yet defined when this runs.
const HOST_DRAW_SETTLE_MS = Math.max(settleBudget(pagePlugins), (Number(process.env.LATTICE_RENDER_WATCHDOG_MS) || 90000) - 10000);
const capturePageHydrateScript = HOST_DRAWN.length
  ? [
      ...pagePlugins.filter((h) => !HOST_DRAWN.includes(h.name)).map((h) => payloadScript(h, ENGINE_SCRIPT_OPEN)).filter(Boolean),
      `${ENGINE_SCRIPT_OPEN}\n${hydrateScript(pagePlugins, { hostDrawn: HOST_DRAWN, hostDrawnBudgetMs: (Number(process.env.LATTICE_RENDER_WATCHDOG_MS) || 90000) + 5000 })}\n</script>`,
    ].join('\n')
  : '';
/** The capture page's copy of a document written to `outHtml`: the same, with the host-drawn plugins' libraries out. */
function capturePageOf(html) {
  const at = HOST_DRAWN.length ? html.indexOf(pluginHydrateScript) : -1;
  // By index, not String.replace: a library's source holds `$&` and `$'`, which replace would expand.
  return at < 0 ? html : html.slice(0, at) + capturePageHydrateScript + html.slice(at + pluginHydrateScript.length);
}

// ── state-chart browser-measured layout bootstrap ─────────────────────────
// The state chart takes the flowchart's delivery (state-chart.layout.js, a Trama
// adapter): an HTML measuring harness the page sizes in its own fonts, then a pass that
// lays the machine out with Trama's kernel and paints the SVG. Emitted only when a slide
// holds a state-chart figure. Its first draw is synchronous at parse time; the
// DOMContentLoaded and `fonts.ready` handlers are re-draws, and what keeps the
// `fonts.ready` one correct is the invariant written beside the Node-side force-load below.
const hasStateChart = highlightedSlides.some(s => s.includes('state-chart-figure'));
// Whether any machine needs dagre. Kept separate from `hasStateChart`, which still gates
// the player's SVG bake below: a chain is drawn by the pass and baked exactly like a
// machine that branches.
let needsDagre = false;
if (hasStateChart) {
  try {
    const { htmlNeedsDagre } = require('./lib/plugins/chart-family/kinds/state-chart/state-chart.adoption.js');
    needsDagre = htmlNeedsDagre(highlightedSlides);
  } catch (_e) { needsDagre = true; }   // unreadable gate → ship the engine
}
// The callout placer (tools/build-callout-browser.js) as an IIFE string, for a flowchart or state chart whose notes
// the page's pass places. A clone that never built it exports the chart without notes and says so.
let calloutIife = null;
function calloutBrowserIife() {
  if (calloutIife !== null) return calloutIife;
  try {
    calloutIife = require('./lib/core/callout-browser-bundle.generated.js').CALLOUT_BROWSER_IIFE;
  } catch (_e) {
    console.warn('  ⚠ the callout placer is not built (run npm run build) — flowchart and state-chart callouts export without their notes.');
    calloutIife = '';
  }
  return calloutIife;
}
let calloutsEmbedded = false;   // the placer rides in the first script that needs it; the second reads the same global
let stateChartScript = '';
if (hasStateChart) {
  try {
    const { browserJs: stateChartBrowserJs, htmlHasCallouts: stateChartHasCallouts } = require('./lib/plugins/chart-family/kinds/state-chart/state-chart.layout.js');
    // GATED ON THE MACHINE, NOT ON THE COMPONENT. Trama's kernel lays a CHAIN out on its
    // reading-order grid with no dagre at all, and most shipped machines are chains, so
    // the engine ships only when `htmlNeedsDagre` finds a machine that is not one. It asks
    // Trama's own `isChain` of each figure's model, as the adapter builds it, and answers
    // TRUE for anything it cannot read: a false positive ships an unused engine, a false
    // negative lays a branching machine out on the grid. Missing bundle (a clone that never
    // ran `npm install`) → '' → a branching machine falls back to the grid.
    let dagreIife = '';
    if (needsDagre) {
      try { ({ DAGRE_IIFE: dagreIife } = require('./lib/core/dagre-bundle.generated.js')); } catch (_e) { /* grid fallback */ }
    }
    // WITHHELD ON PURPOSE, and the document says so. `lib/runtime/index.js` warns when a
    // state chart that needs the engine is present and the engine is not, because
    // everywhere else that means a host forgot the tag. Here the gate looked at the deck's
    // own machines and found nothing that needs it.
    const noDagreMark = !dagreIife ? 'globalThis.__latticeDagreNotNeeded=1;\n' : '';
    // The callout placer ships only for a deck whose state chart carries callouts, so every other export is the size it was.
    const calloutsOn = highlightedSlides.some(stateChartHasCallouts);
    const calloutsIife = calloutsOn ? calloutBrowserIife() : '';
    calloutsEmbedded = !!calloutsIife;
    stateChartScript = `${ENGINE_SCRIPT_OPEN}\n${dagreIife ? `${dagreIife}\n` : noDagreMark}${calloutsIife ? `${calloutsIife}\n` : ''}${stateChartBrowserJs({ callouts: !!calloutsIife })}\n</script>`;
  } catch (e) {
    // The harness tiles show. Say so, as the flowchart does below.
    console.warn(`  ⚠ state chart layout unavailable (${e?.message ? e.message.split('\n')[0] : e}) — state charts export as their fallback tiles.`);
  }
}

// ── flowchart browser-measured layout bootstrap ──────────────────────────────
// The flowchart takes the state chart's delivery (flowchart.layout.js): an HTML
// measuring harness the page sizes in its own fonts, then a pass that lays the chart
// out with the shared router and paints the SVG. Unlike a state chart, EVERY
// flowchart is laid out by dagre, so the engine ships whenever one is present; it is
// left out only when the state-chart script above already installed it.
const hasFlowchart = highlightedSlides.some(s => s.includes('flowchart-figure'));
let flowchartScript = '';
if (hasFlowchart) {
  try {
    const { browserJs: flowchartBrowserJs, htmlHasCallouts: flowchartHasCallouts } = require('./lib/plugins/chart-family/kinds/flowchart/flowchart.layout.js');
    let dagreIife = '';
    if (!(hasStateChart && needsDagre)) {
      try { ({ DAGRE_IIFE: dagreIife } = require('./lib/core/dagre-bundle.generated.js')); } catch (_e) { /* the harness stays up */ }
    }
    const calloutsNeeded = highlightedSlides.some(flowchartHasCallouts);
    const calloutsIife = calloutsNeeded && !calloutsEmbedded ? calloutBrowserIife() : '';
    flowchartScript = `${ENGINE_SCRIPT_OPEN}\n${dagreIife}\n${calloutsIife ? `${calloutsIife}\n` : ''}${flowchartBrowserJs({ callouts: calloutsNeeded && (calloutsEmbedded || !!calloutsIife) })}\n</script>`;
  } catch (e) {
    // The harness tiles show. Say so: a missing Trama once exported every flowchart
    // as tiles with no word to the author.
    console.warn(`  ⚠ flowchart layout unavailable (${e?.message ? e.message.split('\n')[0] : e}) — flowcharts export as their fallback tiles.`);
  }
}

// A picture's callouts (lib/core/picture-callouts.js): the page's placer, embedded only when a slide has some, so every
// other export stays the size it was. It places once fonts are ready, and again on `resize`: a reader's resize (a trusted
// event) places once, from an animation frame callback in the same rendering update, after the frame's other resize
// listeners have moved things; a resize this file
// dispatches (equalizeCardTagsInPage) places at once, so the PDF capture never races it. The size, ink and snapped rings
// were stamped into each model from the file before the page loaded (stampPictureCalloutsForExport).
let pictureCalloutsScript = '';
const HAS_PICTURE_CALLOUTS = highlightedSlides.some((s) => s.includes('class="picture-callouts"'));
if (CALLOUT_GRID || HAS_PICTURE_CALLOUTS) {
  try {
    const { PICTURE_CALLOUTS_IIFE } = require('./lib/export/picture-callouts-page.generated.js');
    pictureCalloutsScript = `${ENGINE_SCRIPT_OPEN}\n${PICTURE_CALLOUTS_IIFE}\n(function(){var P=globalThis.__latticePictureCallouts;if(!P)return;var f=0;function go(){P.placeAll(document)${CALLOUT_GRID ? ';P.drawGrids(document)' : ''}}function onResize(e){if(!e.isTrusted)return go();if(!f)f=requestAnimationFrame(function(){f=0;go()})}if(document.fonts&&document.fonts.ready)document.fonts.ready.then(go);else go();addEventListener('resize',onResize)})();\n</script>`;
  } catch (_e) {
    console.warn('  ⚠ the picture-callout placer is not built (run npm run build) — callouts on pictures export as a list a reader hears but cannot see.');
  }
}

// ── Document accessibility metadata (WCAG 2.4.2 title, 3.1.1 language) ─────────
// An exported HTML/PDF shell with no <title> and no lang is a tracked a11y gap
// (semantic-html-accessibility.md G1/G2): a screen reader can't announce the deck's
// name or language, and Chrome's print-to-PDF carries neither into the file. Derive
// both from the deck — front-matter `title:`/`lang:`, else the first heading / a safe
// default — and stamp them on the shell. Reuse the ENGINE's front-matter parser
// (HARD RULE #1) so title/lang read exactly like theme/size (quote- + CRLF-tolerant),
// and strip fenced code so a `# comment` inside a leading code block isn't the title.
const { parseFrontMatter: parseFm } = require('./lib/engine/directives');
const { directives: deckFm, body: deckBody } = parseFm(rawMd);
const cleanTitle = (t) => String(t == null ? '' : t).replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const deckLang = (String(deckFm.lang || '').match(/^[A-Za-z][\w-]*/) || ['en'])[0];
const firstHeading = firstShownHeading(deckBody);
const deckTitle =
  cleanTitle(deckFm.title) ||
  cleanTitle(firstHeading) ||
  path.basename(outFile).replace(/\.[^.]+$/, '') ||
  'Lattice deck';
// Who wrote the deck, from front-matter `author:` (the Studio offers the signed-in Google name). It is
// metadata only: the HTML author meta, the PDF's /Author and the office files' creator, never a slide.
// Empty when the deck names nobody, and then no export carries the field at all.
const deckAuthor = require('./lib/core/deck-author').normalizeAuthor(deckFm.author);

// ── HTML document ─────────────────────────────────────────────────────────────
// The page's single deck `<style>`, assembled as ONE string so the whole element body
// goes through `sanitizeStyleText` at the point it is embedded, rather than each
// caller-influenced piece being remembered separately. Three of the pieces below are
// caller-supplied — the deck sheet (composed from the palette chain + the `--css` layout
// sheet) and `globalStyle` (the deck's own front-matter `style:` block) — and a `</style>`
// in any of them ends the element for the parser, comment or no comment (HARD RULE #22).
//
// The deck sheet already carries the slide geometry tokens and the orientation CSS for
// `deckSizeName` (composeCss appends both), so this string does not emit them a second
// time. The sentinels around it bracket the region `tools/palette-sweep.js` overwrites to
// re-theme the export in place (lib/core/export-shell-marks.js).
// A panes deck's sheet carries pane twins for the components its panes hold. The engine
// composes them before it packs the sheet, so they take the same flat shape as every other
// rule; widening the packed sheet afterwards would find no `section.<component>` to twin.
const deckSheet = cliDeckSheet(CLI_THEMES, { theme: paletteName, sizeName: deckSizeName, covered: COVERED_FAMILIES, panes: DECK_PANE_CLASSES, paneComponents: DECK_PANE_COMPONENTS });
if (deckSheet.refused && !QUIET) {
  console.warn(`  ⚠ ${deckSheet.refused} @font-face rule(s) in the deck sheet could not be`
    + ' verified as whole rules and were left in place. They will fail to load; the export is'
    + ' otherwise unaffected. Please report the stylesheet that triggered this.');
}
const deckStyleText = exportDeckStyleText({ w: slideW, h: slideH, startMark: sheetStartMark(deckSizeName, paletteName), deckCss: deckSheet.css, endMark: SHEET_END_MARK, globalCss: `${exportGlobalCss(fm, slidesAsAuthored.join('\n'))}${DECK_PLUGIN_CSS ? `\n${DECK_PLUGIN_CSS}` : ''}` });

// The one place the deck's stylesheet exists as a finished string. Compute it
// once: the <style> body below embeds it, and the texture <defs> are chosen from
// it. Scanning the SANITIZED text is the honest read — it is what the browser
// parses, so a reference `sanitizeStyleText` strips is a reference that is not
// there.
const deckStyle = sanitizeStyleText(deckStyleText);
// Emit ONLY the texture pattern sets this page references. An unreferenced
// <pattern> paints nothing, so dropping it is provably zero visual change — and
// it was 28,490 B on every page, whatever the theme (#1863).
//
// The scan covers BOTH channels a reference can arrive through: the stylesheet
// (where `--cat-N-texture` and `lib/base/base.print-textures.css`'s
// `section.print` overrides live) and the slide MARKUP (a deck may write inline
// SVG with `fill="url(#latt-a11y-tex-3)"` of its own). Missing a reference
// renders a blank fill, so the scan errs wide rather than narrow.
//
// This is why `section.print` keeps working on every theme without a special
// case: base.print-textures.css re-points all 12 slots at `latt-a11y-tex-*` and
// ships in the layout sheet, so the reference is in `deckStyle` for every deck.
const a11yTextureDefs = texturePatternDefs(
  texturePrefixesReferencedIn(`${deckStyle}\n${slidesWithMeta2}`),
);
const htmlDoc = `<!DOCTYPE html>
<html lang="${escapeAttr(deckLang)}"><head><meta charset="utf-8">
<title>${escapeHtml(deckTitle)}</title>
${deckAuthor ? `<meta name="author" content="${escapeAttr(deckAuthor)}">\n` : ''}${docFonts}
${katexCssTag}
<style>
${deckStyle}
</style></head><body>
<a class="lat-skip-link" href="#deck">Skip to the slides</a>
${a11yTextureDefs}
<main id="deck" tabindex="-1">
${deckSlidesHtml}
</main>
${pluginHydrateScript}
${stateChartScript}
${flowchartScript}
${pictureCalloutsScript}
${ENGINE_SCRIPT_OPEN}
/* Overflow watcher — tags any section whose content exceeds the slide
   frame with class "overflow" so lattice.css can draw the red warning ring.
   Mirrors the watcher in lattice-runtime.js (used by the VS Code preview). */
(function(){
  var TOL = ${FRAME_TOLERANCE};
  var CLIP_CELL_SELECTOR = ${JSON.stringify(CLIP_CELL_SELECTOR)};
  // Clip boxes that are never evidence of lost content — decorative bleeds, invisible
  // a11y mirrors, our own marker chrome. Both probes take it; see overflow-probe.js.
  var IGNORED_CLIP_SELECTOR = ${JSON.stringify(IGNORED_CLIP_SELECTOR)};
  var IGNORED_BEARER_SELECTOR = ${JSON.stringify(IGNORED_BEARER_SELECTOR)};
  // The resolved overflow-marker level, stamped on every slide so base.modifiers.css
  // can pick the TONE (author = red ring + "Overflows"; reader = no ring + a calm
  // "Content clipped" pill). Same attribute the browser runtime stamps.
  // (No backticks in this string -- it is injected into a template literal.)
  var MARKER_LEVEL = ${JSON.stringify(OVERFLOW_MARKER.marker)};
  var overflowTabText = ${OVERFLOW_TAB_TEXT_SRC};
  var probeSectionOverflow = ${PROBE_SRC};
  var probeContentClipped = ${CONTENT_CLIPPED_SRC};
  var probeFigureLegibility = ${LEGIBILITY_SRC};
  // The legibility tab's LABEL and its add/update/remove decision are injected from the
  // same policy module the live runtime imports (lib/runtime/fluid-view-policy.js), not
  // re-typed here — the two watchers stamp the same class and must not drift in what they
  // call the same measurement (HARD RULE #15).
  var legibilityTabText = ${LEGIBILITY_TAB_TEXT_SRC};
  var legibilityTabHint = ${LEGIBILITY_TAB_HINT_SRC};
  // The marker's chrome is emitted WITH the slide, so this watcher only ever fills
  // it -- same element the browser runtime fills, injected from the same kernel so
  // the two cannot drift (HARD RULE #1). It mints on a miss rather than returning
  // nothing, so a document that predates the berth still gets its marker.
  // (No backticks in this comment -- it is injected into a template literal.)
  var berth = ${BERTH_SRC};
  var settleFonts = ${SETTLE_FONTS_SRC};
  function check(){
    var sections = Array.prototype.slice.call(document.querySelectorAll('section[data-lattice-slide]'));
    sections.forEach(function(s){
      // Cell-aware probe — a clipping content cell hides its overflow from the
      // section, so probe the cells too (lib/core/overflow-probe.js).
      var probed = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR);
      var over = probed.over;
      s.classList.toggle('overflow', over);
      if (s.getAttribute('data-lattice-overflow-marker') !== MARKER_LEVEL) {
        s.setAttribute('data-lattice-overflow-marker', MARKER_LEVEL);
      }
      // WHAT THE READER IS TOLD is a narrower question than what the author is shown.
      // "author" keeps pure geometry: an over-subscribed box is a defect to fix whether
      // or not today's copy happens to fit inside the spill. "reader" asks whether the
      // clip actually CUT something readable or visible, because the pill makes a claim
      // to a recipient and a recipient can only check it by looking. On the shipped
      // corpus 18 bare-kpi slides overflow by 282-416px of pure padding with every
      // glyph inside the frame -- a "Content clipped" tag there is not true.
      // (lib/core/overflow-probe.js probeContentClipped.)
      // OVERPRINT counts as lost content even though it crosses no box edge: a
      // flex-shrunk child paints over its next sibling, so a reader gets text on top
      // of text. probeContentClipped cannot see it (no rect leaves a clip box), so
      // ask the geometry probe, which already measures it, for the number.
      // ...and the content probe is no longer GATED BEHIND the geometry probe, which is
      // the #1299 design question answered. It used to read "over AND (... OR cut)", so a
      // geometry blind spot was load-bearing for all three registers at once: the content
      // probe could never rescue a slide geometry missed, and #1299 shipped 24 cut text
      // rects at over:false because of it. clipSuspect is the cheap, over-eager
      // "is any clip box hiding anything at all" from the same probe, so the expensive
      // walk still stays off the slides where nothing clips -- it just no longer needs
      // the GEOMETRY to have been right first.
      // (No backticks in this comment -- it is injected into a template literal.)
      var isAuthor = MARKER_LEVEL === 'author';
      var clip = (over || probed.clipSuspect)
        ? probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR)
        : { cut: false, first: null, chromeOnly: false };
      // DETECTION is general; TREATMENT is not. Every cut counts for the author -- the
      // running footer's included, which is why there is no exemption in the probe. A cut
      // ENTIRELY inside the footer band is not shown to a READER: the reader pill lives in
      // that band, so it painted an opaque capsule over the confidentiality line it was
      // reporting, on every page of any deck with an ordinary footer. See the climb in
      // lib/core/overflow-probe.js. Must match lib/runtime/index.js exactly (HARD RULE #1)
      // or a --fluid export disagrees with the PDF beside it.
      // (No backticks in this comment -- it is injected into a template literal.)
      var tell = isAuthor
        ? (over || clip.cut)
        : ((over && probed.squeezed > TOL) || (clip.cut && !clip.chromeOnly));
      // The overflow tab. The ring is color-only (WCAG 1.4.1), so the condition is
      // named in text -- and the text differs by level AND by condition. "Overflows" is
      // the geometry word and was wrong on the population this change added: an ellipsed
      // label has over:false, so the author got a red OVERFLOWS flag with no ring beside
      // it and went hunting for a spill that was correctly absent.
      // The "off" level draws none; the strip pass below clears the class too.
      // FILLS a berth the markup already carries (lib/core/fit-berth.js); it does
      // not create or remove one. That is what makes this watcher and the browser
      // runtime's produce the same DOM for the same level -- a --fluid export runs
      // BOTH, and while they each minted their own tab the two could disagree about
      // wording, about whether one existed at "off", and about which of them won.
      // Empty text is the "no marker" state; the CSS already hides an unmarked tab.
      // (No backticks in this comment -- it is injected into a template literal.)
      var oTab = berth(s, 'overflow-tab');
      var tabWord = (MARKER_LEVEL !== 'off' && tell) ? overflowTabText(isAuthor, isAuthor && !over) : '';
      if (oTab && oTab.textContent !== tabWord) oTab.textContent = tabWord;
      // ONE class, orthogonal to the geometric .overflow: clip-marked IS tell. It
      // replaced two conjunction classes that between them left a slide which BOTH
      // overflows and cuts carrying neither, and let CSS un-hide a population by one
      // class while styling it by the other. Never stamped under the off level, which
      // promises to leave nothing -- the sweep clears once at boot and this watcher
      // re-stamps on every settle, so an unguarded toggle loses that race.
      // (No backticks in this comment -- it is injected into a template literal.)
      s.classList.toggle('clip-marked', MARKER_LEVEL !== 'off' && tell);
      // §8 rule 8 — a viewBox figure NEVER overflows its box; it shrinks its own text instead,
      // so the probe above is blind to it by construction. Ring it separately when the figure's
      // rendered type falls below the deck's own smallest size.
      // AUTHOR-ONLY, matching the overflow branch above and the runtime's own gate
      // (lib/runtime/index.js). A reader cannot resize a figure, so "Text too
      // small · 3pt" is a QA diagnostic in front of an audience. Ungated, it rode
      // into the exported .html -- which is written BEFORE the level-aware strip
      // runs, so nothing cleaned it up there.
      var leg = MARKER_LEVEL === 'author' ? probeFigureLegibility(s, ${FIGURE_TEXT_FLOOR_RATIO}) : null;
      var under = !!(leg && leg.under);
      s.classList.toggle('illegible', under);
      // The labeled tab — the ring is color-only (WCAG 1.4.1), so name the condition in text,
      // and name it with the NUMBERS, since "too small" is only actionable next to the floor it
      // missed. Presence-guarded; position:absolute, so it never changes the measured height.
      var tab = berth(s, 'illegible-tab');
      var legWord = under ? legibilityTabText(leg) : '';
      if (tab && tab.textContent !== legWord) tab.textContent = legWord;
      // The hint the label has no room for, in the title attribute -- same carrier the
      // runtime uses, filled from the same kernel. Cleared when the slide stops being
      // illegible, so a re-measure never leaves a passing slide holding stale advice.
      // (No backticks in here: this comment lives INSIDE the injected template literal,
      // so one would close the string and take the rest of the watcher with it.)
      if (tab) {
        var legHint = under ? legibilityTabHint(leg) : '';
        if (legHint) {
          if (tab.getAttribute('title') !== legHint) tab.setAttribute('title', legHint);
        } else if (tab.hasAttribute('title')) {
          tab.removeAttribute('title');
        }
      }
    });
  }
  // Force every declared @font-face to load before the FIRST measurement —
  // Marp's template lazy-loads fonts per active slide, so a bare
  // document.fonts.ready can resolve "loaded" before a font a not-yet-
  // rendered slide's text actually needs has been fetched, leaving that
  // slide measured against FALLBACK metrics (wider/taller than the real
  // font). A borderline slide can cross the 12px tolerance on fallback
  // metrics alone and get a FALSE "Overflows" ring that never clears —
  // this script only re-checks on 'resize', so nothing else would ever
  // correct it on a static file a human just opens and reads (found via a
  // Puppeteer/Playwright cross-check, #894). measureOverflow() (the pass
  // that generates the PDF export's console warning) was never affected —
  // its call sites force-load fonts first. 2s bound: a hung font fetch must
  // not suppress the ring FOREVER on a static file nothing else re-checks.
  function settleFontsThenCheck(){
    try { settleFonts(document.fonts, 2000).then(check, check); }
    catch (e) { check(); }
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', settleFontsThenCheck);
  else settleFontsThenCheck();
  if (typeof window !== 'undefined') window.addEventListener('resize', check);
})();
</script>
</body></html>`;

// For an `.html` OUTPUT the sidecar IS the deliverable, so it resolves to `outFile`
// ITSELF rather than to `<out>.html.html`. Taken as an identity rather than by
// round-tripping the extension through the strip-and-append below, because that
// rebuilds the extension in LOWERCASE: `deck.HTML` resolved to `deck.html`, so the
// path the caller asked for was never written and the run still exited 0
// (red-team, this PR). Case-insensitive filesystems hide it; CI does not.
const KEEP_HTML = !!flags['keep-html'] || process.env.LATTICE_KEEP_HTML === '1';
// A byproduct sidecar (the cases `removeSidecarHtml` below deletes) gets a name no author file and
// no parallel export can share. `<out>.html` was an author's `deck.html` to overwrite and then
// delete, and two formats of one output name (`d.pdf` and `d.pptx` both wrote `d.html`) raced on it. The run owns
// this file, so deleting it is safe.
const SIDECAR_IS_BYPRODUCT = OUT_FORMAT !== 'html' && !!OUT_EXT && !(PLAYER || (FLUID_VIEW && FLUID_BEATS_READ) || READ_VIEW) && !KEEP_HTML;
const outHtml = OUT_FORMAT === 'html'
  ? outFile
  : outFile.replace(/\.(pdf|pptx|odp|png|zip|html)$/i, '') + (SIDECAR_IS_BYPRODUCT ? `.lattice-${process.pid}-${Math.random().toString(36).slice(2, 8)}` : '') + '.html';

// THE HTML SIDECAR IS A BYPRODUCT, deleted after a successful raster unless asked for.
// The `.html` beside a .pdf/.pptx/.odp/.png/.zip is the page the raster was captured from
// (Chrome prints the PDF from `file://outHtml`). Nothing the caller asked for needs it once
// the raster is written, and because it keeps the deck's raw HTML it can run the deck's own
// script when opened (theme-css note § 10). So it is removed on success — EXCEPT when:
//   · the output IS the `.html` (outHtml === outFile, the deliverable);
//   · the output path carries NO extension — that is the sidecar idiom (lines ~841–849), where
//     the PDF is the byproduct and `<out>.html` is the deliverable the player verifiers read;
//   · `--player` / `--fluid` / `--read` rewrote it into a deliverable viewer after the raster;
//   · `--keep-html` or `LATTICE_KEEP_HTML=1` asks to keep it (the opt-in our own tools use).
// A reader that needs the sidecar opts in rather than every export leaving a live file behind.
// engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 14.
function removeSidecarHtml() {
  // `FLUID_BEATS_READ` decides which viewer `--fluid`+`--read` resolves to; the sidecar is a
  // deliverable whenever any viewer rewrote it (the same arms as the post-raster rewrite).
  const isViewer = PLAYER || (FLUID_VIEW && FLUID_BEATS_READ) || READ_VIEW;
  if (OUT_FORMAT === 'html' || !OUT_EXT || isViewer || KEEP_HTML) return;
  try {
    if (fs.existsSync(outHtml) && path.resolve(outHtml) !== path.resolve(outFile)) fs.unlinkSync(outHtml);
  } catch { /* best-effort: a failing unlink must not fail an otherwise good export */ }
}
// A run that fails or exits early leaves no sidecar behind: its name is unique, so nothing would ever sweep it.
process.on('exit', removeSidecarHtml);
// Strip the live-preview runtime (lattice-runtime.js) from the export HTML.
// A deck may embed `<script src="…/lattice-runtime.js">` for the VS Code / web
// preview; that runtime runs the overflow watcher, which CREATES the red
// ".overflow-tab" and re-marks sections on a MutationObserver/ResizeObserver/rAF
// loop — re-painting the authoring badge during print and defeating the
// export-stays-clean contract. Mermaid is pre-rendered to SVG at build time and
// styling is the embedded lattice.css, so the runtime is a documented no-op for
// the deliverable. We drop the tag rather than intercept the request per render:
// request interception adds latency to every page load (it slows the 53-component
// invariants suite enough to time out in CI). The class-strip below still clears
// the emulator's own inline-watcher ring.
const RUNTIME_SCRIPT = /[ \t]*<script\b[^>]*\blattice-runtime(?:[.-]min)?\.js[^>]*><\/script>\s*/gi;
// The CLEAN export HTML: drop any deck-embedded <script src=…runtime…> tag (the
// relative/file:// path won't resolve in a shared HTML, and the runtime is a
// no-op on already-rendered export DOM). This is what the PDF/PPTX/PNG raster
// loads below — so those outputs are byte-identical whether or not --fluid is
// set. The fluid VIEWER is derived from this clean HTML and written over outHtml
// ONLY after rasterization (see toFluidViewer / the post-raster rewrite).
// Repeat until nothing changes: one pass can splice a new `<script` together from
// the text around a removed tag (CodeQL js/incomplete-multi-character-sanitization).
let cleanDocHtml = htmlDoc;
for (let prev; prev !== cleanDocHtml;) {
  prev = cleanDocHtml;
  cleanDocHtml = cleanDocHtml.replace(RUNTIME_SCRIPT, '');
}

// Build the opt-in fluid viewer from the clean export HTML: flag the page
// fluid-capable and inline the runtime (the controller re-derives orientation
// and wires the toggle). Self-contained so the .html stays a single file — one that
// still runs the deck's own raw HTML (theme-css note § 10; `--player` is the sanitized
// one). Returns the clean HTML unchanged if the runtime bundle is missing.
function toFluidViewer(cleanHtml) {
  const runtimePath = path.join(PKG_ROOT, 'dist', 'lattice-runtime-min.js');
  if (!fs.existsSync(runtimePath)) {
    if (!QUIET) console.warn(`warning: --fluid set but ${path.relative(PKG_ROOT, runtimePath)} is missing — run \`npm run runtime:build\`; the viewer will not reflow.`);
    return cleanHtml;
  }
  // The bundle builds HTML strings containing `</script>`, `<script`, and `<!--`;
  // inlined raw they prematurely close this <script> element and the whole
  // runtime fails to parse. Escape the `<` of just those sequences with \x3C —
  // valid only inside the string/regex literals where they occur, so the executed
  // JS is unchanged. (See HTML spec, script-data states.)
  const runtimeJs = fs.readFileSync(runtimePath, 'utf8')
    .replace(/<(?=!--|\/?script)/gi, '\\x3C');
  // NO FLASH OF THE EXPORTED CHART (base.fluid-view.css § the charts-pending mark): on a box that is not
  // landscape the runtime will redraw the charts, so hold them hidden until its first pass. The runtime is
  // inlined at the end of the body and the browser paints before it runs; only the head acts early enough.
  // No script, no mark: the charts show as exported.
  const pendingCharts = `${ENGINE_SCRIPT_OPEN}(function(){var r=document.documentElement;`
    + `if(innerWidth/innerHeight<1.5){r.setAttribute('data-lattice-charts-pending','');`
    + `setTimeout(function(){r.removeAttribute('data-lattice-charts-pending')},3000);}})();</script>`;
  return cleanHtml
    .replace(/<html\b/i, '<html data-lattice-fluid-capable')
    .replace(/<\/head>/i, () => `${pendingCharts}</head>`)
    // Function replacement (not a string) so `$&`/`$1`/`$$` inside the minified
    // runtime are inserted literally, not interpreted as replace patterns.
    .replace(/<\/body>/i, () => `${ENGINE_SCRIPT_OPEN}\n${runtimeJs}\n</script>\n</body>`);
}

// Write the clean export HTML now; the raster path below loads it. If --fluid,
// the post-raster rewrite replaces it with the viewer once raster is done.
fs.writeFileSync(outHtml, cleanDocHtml);
// Skipped when the HTML *is* the deliverable: this fires BEFORE the auto-split pass
// rewrites the file, so its count is the pre-split one. The `.html` branch logs the
// final rendered-page count instead, and one line beats two disagreeing ones.
if (!QUIET && OUT_FORMAT !== 'html' && OUT_FORMAT !== 'lattice') console.log(`HTML: ${slides.length} slides → ${outHtml}`);

// ── PDF via Puppeteer ─────────────────────────────────────────────────────────
// Locate puppeteer in either: a local node_modules (preferred), the project
// node_modules, or the mermaid-cli installation (which bundles its own copy).
function loadPuppeteer() {
  const tryPaths = [];
  // Standard resolution (project deps, current user node_modules)
  tryPaths.push('puppeteer');
  tryPaths.push('puppeteer-core');
  // mermaid-cli's bundled puppeteer — try both global install locations
  // and any local install. Use `npm root -g` to find the actual global path.
  try {
    const globalRoot = require('child_process')
      .execSync('npm root -g', { stdio: ['pipe', 'pipe', 'ignore'] })
      .toString().trim();
    if (globalRoot) {
      tryPaths.push(path.join(globalRoot, '@mermaid-js', 'mermaid-cli', 'node_modules', 'puppeteer'));
    }
  } catch (_e) { /* npm not on path; try other fallbacks */ }
  // Local mmdc install (npm install @mermaid-js/mermaid-cli)
  tryPaths.push(path.join('node_modules', '@mermaid-js', 'mermaid-cli', 'node_modules', 'puppeteer'));
  for (const p of tryPaths) {
    try { return require(p); } catch (_e) { /* try next */ }
  }
  console.error('Puppeteer not found. Install with: npm install puppeteer');
  console.error('Or use the bundled copy: npm install -g @mermaid-js/mermaid-cli');
  process.exit(1);
}
const puppeteer = loadPuppeteer();
const { guard, isTargetGone } = require('./lib/engine/render-guard');
// Every Chrome this run starts closes in at most 15 s, then its process group is killed (lib/core/close-chrome.js).
const { closeChrome } = require('./lib/core/close-chrome.js');
// Per-call watchdog: shorter than any sane outer CI timeout, longer than any
// legit single render op (goto/evaluate/pdf). A true crash is caught by the
// `disconnected` race in ms; this only backstops a SILENT wedge. Override with
// LATTICE_RENDER_WATCHDOG_MS for very large decks on slow hardware. See #502.
const RENDER_WATCHDOG_MS = Number(process.env.LATTICE_RENDER_WATCHDOG_MS) || 90000;
// Puppeteer's `timeout` for starting Chrome: the watchdog's, not Puppeteer's own 30 s default. That default undercut the
// watchdog, so a box busy enough to start Chrome slowly failed the launch at 30 s ("Timed out after 30000 ms while waiting
// for the WS endpoint URL") although the CLI meant to allow 90. On CI runners running tests in parallel that was 7 of
// unit (node 22)'s 29 failures and 2 of unit (node 24)'s 16 in 999 PR runs, 2026-10-18..28.
// The price: the launch `guard` now fires first, its timeout counts as a wedge, and renderExport is retried once with the
// hardening flags (which is what starts Chrome in a small container). So a Chrome that never starts fails after about
// twice the watchdog, 180 s by default, where it used to fail at 30 s.
const LAUNCH_TIMEOUT_MS = RENDER_WATCHDOG_MS;
// Puppeteer's `protocolTimeout` (see renderExport): one hour, or the watchdog plus a minute
// when LATTICE_RENDER_WATCHDOG_MS is set higher. `composePdfInPage` caps its own watchdog
// below this (COMPOSE_MAX_MS), so no guard deadline can outlast the ceiling.
const PROTOCOL_TIMEOUT_MS = Math.max(3600000, RENDER_WATCHDOG_MS + 60000);
const COMPOSE_MAX_MS = PROTOCOL_TIMEOUT_MS - 60000;
// Snapshot the pre-split deck HTML so a hardened RETRY starts from a clean slate
// (the autosplit loop below mutates cleanDocHtml + rewrites outHtml in place).
const initialDocHtml = cleanDocHtml;

// One render+export attempt. `hardened` adds the flags that fix the classic
// swiftshader "Target closed" GPU-process crash (--disable-gpu) and the
// /dev/shm exhaustion crash in small containers (--disable-dev-shm-usage).
async function renderExport({ hardened }) {
  const launchOpts = {
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      ...(hardened ? ['--disable-dev-shm-usage', '--disable-gpu'] : []),
      // Off the network unless --allow-remote (lib/core/offline-chromium.js).
      ...OFFLINE_ARGS,
    ],
    headless: 'new',
    timeout: LAUNCH_TIMEOUT_MS,
    // Puppeteer's own per-call limit is 180 s, and it fires BEFORE `composePdfInPage`'s
    // watchdog (slides x 4 s). A 151-slide deck that composes in 4 minutes then fails with
    // "Runtime.callFunctionOn timed out" and prints with Chrome instead: Type 3 fonts, a
    // different PDF, so a golden flipped by runner speed. The calls that can run long go
    // through `guard`, which stays the real bound; this ceiling only has to sit above the
    // longest guard (COMPOSE_MAX_MS keeps the compose watchdog under it). The few CDP calls
    // outside `guard` (short DOM reads, scratch-page closes) are bounded by it alone.
    protocolTimeout: PROTOCOL_TIMEOUT_MS,
  };
  if (CHROME_EXEC) launchOpts.executablePath = CHROME_EXEC;
  // Reset to the pre-split baseline so each attempt renders from clean HTML.
  cleanDocHtml = initialDocHtml;
  fs.writeFileSync(outHtml, cleanDocHtml);

  // Guard launch itself with the watchdog (no browser to listen on yet). If
  // launch ITSELF wedges, the watchdog rejects but `browser` is never bound, so a
  // half-spawned Chrome can be orphaned — unavoidable without a PID hook into
  // puppeteer's launch, and the process exits non-zero right after anyway.
  const browser = await guard(null, () => puppeteer.launch(launchOpts), 'browser launch', RENDER_WATCHDOG_MS);
  // Every CDP call below goes through `g`: it races the call against the
  // browser's `disconnected` event (crash → reject in ms) AND the watchdog
  // (silent wedge → reject in seconds), so a wedged Chrome NEVER hangs to the
  // outer timeout. A guarded, idempotent close (with a SIGKILL fallback) tears
  // the browser down even when it is itself wedged.
  const g = (op, label) => guard(browser, op, label, RENDER_WATCHDOG_MS);
  let closed = false;
  const closeBrowser = async () => {
    if (closed) return;
    closed = true;
    await closeChrome(browser);
  };

  try {
    if (LENS_DECKS && !(await checkLensStyle(browser))) {
      await closeBrowser();
      // The export HTML is already on disk (the deliverable for `.html`, the raster page otherwise): a refused lens
      // leaves no file behind.
      fs.rmSync(outHtml, { force: true });
      process.exit(1);
    }
    return await renderBody(browser, g, closeBrowser);
  } finally {
    await closeBrowser();
  }
}

/**
 * THE #2053 CHECK (the state machine note §12): render the deck as written and the lens's deck in the export's browser
 * and compare what a reader sees of every kept slide. CSS that selects a slide by position lands on another slide once
 * slides are dropped; the export refuses rather than ship a slide that looks different from the one approved. Run once,
 * whatever retries the export makes. True when the export may go on.
 */
let lensStyleVerdict = null;
async function checkLensStyle(browser) {
  if (lensStyleVerdict !== null) return lensStyleVerdict;
  const { lensStyleDrift } = require('./lib/export/lens-guard.js');
  const t0 = Date.now();
  const decks = { css: deckStyle, full: engineSlides(LENS_DECKS.full), cut: engineSlides(LENS_DECKS.cut) };
  const t1 = Date.now();
  const r = await lensStyleDrift(browser, decks);
  if (!QUIET) logLensCheck(r, t0, t1);
  if (!lensPagesHold(decks.cut)) return (lensStyleVerdict = false);
  // A check that paired no slide compared nothing, so it cannot vouch for the file (fail closed).
  if (r.compared === 0 && decks.cut.length > 0) {
    console.error(`error: --lens ${flags.lens}: nothing exported, because no slide of the lens deck could be compared with the full deck. Please report the deck.`);
    return (lensStyleVerdict = false);
  }
  // Differences the author approved with them shown (§12): the lens's `styles:` digest, which its approval binds (the
  // eligibility `lensSource` checked). Exactly those differences export; any other set refuses.
  const approvedStyles = r.drift.length ? lensApprovedStyles() : null;
  lensStyleVerdict = r.drift.length === 0 || (approvedStyles !== null && approvedStyles === r.digest);
  if (lensStyleVerdict && r.drift.length && !QUIET) {
    console.log(`  lens check: ${r.drift.length} slide(s) look different once the other slides are dropped, as approved with them shown`);
    printLensDrift(console.log, r.drift);
  }
  if (!lensStyleVerdict) refuseLensStyle(r, approvedStyles);
  return lensStyleVerdict;
}

/** What the lens check compared and how long it took, and the pages it could not pair. */
function logLensCheck(r, t0, t1) {
  console.log(`  lens check: ${r.compared} slide(s) compared with the full deck in ${Date.now() - t0} ms (render ${t1 - t0} ms, compare ${Date.now() - t1} ms)`);
  if (r.unpaired.length) console.log(`  ⓘ lens check: page(s) ${r.unpaired.join(', ')} differ from the full deck by what the engine fills in by position (an agenda, a contents list), so they were not compared`);
}

/** THE PAGE RULE (the state machine note §9.5): the lens deck renders exactly the pages its slides make, panes split as
 *  the engine splits them at this size. The render's own split pages (`N.k`) are the render's, so one stamp counts once. */
function lensPagesHold(cutSections) {
  const { openDoc, pages } = require('@laticent/lente');
  const { latticeCutAdapter } = require('./lib/core/lente-cut.mjs');
  const { paneSplitLine } = require('./lib/authoring/lint-core.js');
  const want = pages(openDoc(latticeCutAdapter, LENS_DECKS.cut), { pieces: (u) => (paneSplitLine(u, LENS_DECKS.cut) >= 0 ? 2 : 1) }).length;
  const got = new Set(cutSections.map((sec) => (/data-lattice-slide="(\d+)/.exec(sec) || [])[1]).filter(Boolean)).size;
  if (got === want) return true;
  console.error(`error: --lens ${flags.lens}: nothing exported, because the lens deck renders ${got} page(s) where its slides make ${want}. Please report the deck.`);
  return false;
}

/** The first five drifted pages, three differences each, through `write` (console.log or console.error). */
function printLensDrift(write, drift, indent = '    ') {
  for (const d of drift.slice(0, 5)) write(`${indent}page ${d.page}: ${d.differences.slice(0, 3).join('; ')}${d.differences.length > 3 ? `; and ${d.differences.length - 3} more` : ''}`);
}

/** Why a lens with style differences did not export, the differences, and the digest an approval with them would bind. */
function refuseLensStyle(r, approvedStyles) {
  const why = approvedStyles ? 'they are not the differences the lens was approved with (check its styles again in the Studio\'s Lenses panel and re-approve)' : 'the lens was not approved with them shown';
  console.error(`error: --lens ${flags.lens}: nothing exported, because ${r.drift.length} slide(s) look different once the other slides are dropped and ${why}. Either the deck's CSS selects slides by position (\`section:nth-of-type(3)\`), so select by a class on the slide instead (\`<!-- @meta{class=hushed} -->\`, then \`section.hushed\`), or a style written on a slide the lens leaves out reaches the slides it keeps, so move that style to a kept slide or the front matter's \`style:\`.`);
  printLensDrift(console.error, r.drift, '  ');
  // The digest an approval with these differences shown would bind, so a mismatch can be read against the lens's own.
  console.error(`  these differences: ${r.digest}${approvedStyles ? `; the lens was approved with ${approvedStyles}` : ''}`);
}

/** The `styles:` digest the exported lens was approved with (§12), or null when it carries none. */
function lensApprovedStyles() {
  const { openDoc } = require('@laticent/lente');
  const { latticeCutAdapter } = require('./lib/core/lente-cut.mjs');
  const lens = openDoc(latticeCutAdapter, LENS_DECKS.full).registry.lenses.find((l) => l.id === String(flags.lens));
  // Only a v2 approval binds `styles:` (approve.ts); on any other, the field is unbound text and counts for nothing.
  return lens?.approved?.startsWith('sha256v2:') && lens.styles ? lens.styles : null;
}

/** The deck text this export wrote. Under `--lens`, the lens's deck, so advice names the slides and the overflow of the
 *  file that was written. */
function exportedDeckText() {
  return LENS_DECKS ? LENS_DECKS.cut : fs.readFileSync(mdFile, 'utf8');
}

/** Content types for a deck file the capture page reads from the deck folder (see `deckRelativeFile` in `renderBody`). */
const CAPTURE_TYPES = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

/**
 * A `bleed` slide's ink, from its photo (lib/export/bleed-ink-stamp.js, deciding by lib/core/bleed-ink.mjs). Run before the
 * capture page loads, because the export page carries no runtime: the photo is read through the deck's confiner and drawn as a
 * `data:` image in a scratch page, so its pixels are readable, and the winning ink's class is written into the document.
 */
/** A photo the deck may read, through the deck's confiner, for a pass that samples its pixels; null for a web address or a refused path. */
function readConfinedPhoto(url) {
  const local = imageDimensions.urlToLocalPath(String(url));
  if (!local) return null; // a web address: the export is offline
  let real;
  try { real = fs.realpathSync(path.resolve(local)); } catch { return null; }
  if (!DECK_CONFINE.allows(real)) return null;
  const mime = CAPTURE_TYPES[path.extname(real).toLowerCase()];
  const dims = mime?.startsWith('image/') ? imageDimensions.readDimensions(real) : null;
  return dims ? { bytes: fs.readFileSync(real), mime, width: dims.w, height: dims.h } : null;
}

/**
 * A pixel sampler over one scratch page, opened on first use: draws `rect` of a `data:` image at `w` × `h` and returns its
 * RGBA. `close()` releases the page. Shared by the bleed ink and the picture callouts, so a deck with both opens one page.
 */
function scratchSampler(browser, g) {
  let scratch = null;
  return {
    sample: async (dataUri, rect, w, h) => {
      scratch ??= await g(() => browser.newPage(), 'pixel scratch page');
      return g(() => scratch.evaluate(async (src, r, cw, ch) => {
        const img = new Image();
        img.src = src;
        try { await img.decode(); } catch { return null; }
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
        return Array.from(ctx.getImageData(0, 0, cw, ch).data);
      }, dataUri, rect, w, h), 'sample a photo');
    },
    close: async () => { if (scratch) await scratch.close().catch(() => {}); },
  };
}

async function stampBleedInkForExport(sampler, html) {
  if (!/\bbleed\b/.test(html)) return html;
  const { stampBleedInk } = require('./lib/export/bleed-ink-stamp.js');
  try {
    return await stampBleedInk(html, {
      slideW: parseFloat(_geom.width),
      slideH: parseFloat(_geom.height),
      readPhoto: readConfinedPhoto,
      samplePixels: sampler.sample,
    });
  } catch {
    return html; // the slide keeps the ink its author gave it
  }
}

/**
 * A picture's callouts, from its pixels (lib/export/picture-callouts-stamp.js): the picture's size, each callout's ink and
 * each snapped ring go into the model before the page loads, so the page's placer runs without waiting on a decode.
 */
async function stampPictureCalloutsForExport(sampler, html) {
  if (html.indexOf('class="picture-callouts"') === -1) return html;
  const { stampPictureCallouts } = require('./lib/export/picture-callouts-stamp.js');
  try {
    return await stampPictureCallouts(html, { readPhoto: readConfinedPhoto, samplePixels: sampler.sample, warn: (m) => { if (!QUIET) console.warn(`  ⚠ ${m}`); } });
  } catch {
    return html; // the placer draws with light ink, or leaves the list unplaced without a size
  }
}

// A build-made bundle (lib/export/*.generated.mjs) is missing on a checkout that skipped `npm install` or lost it on a
// pull or branch switch: the --player warning says how to get it back. Kept out of renderBody, whose complexity is gated.
function unbuiltPlayerHint(err) {
  return /\.generated\.m?js/.test(String(err?.message)) ? ' Run `npm run build` to rebuild the player bundles.' : '';
}

async function renderBody(browser, g, closeBrowser) {
  // A `bleed` slide's ink, decided from its photo before the page loads (stampBleedInkForExport, above).
  const sampler = scratchSampler(browser, g);
  try {
    cleanDocHtml = await stampBleedInkForExport(sampler, cleanDocHtml);
    cleanDocHtml = await stampPictureCalloutsForExport(sampler, cleanDocHtml);
  } finally {
    await sampler.close();
  }
  fs.writeFileSync(outHtml, cleanDocHtml);
  // THE CLI'S DRAW HOST: one locked page per host-drawn plugin, opened WHILE the capture page loads, so a figure's draw
  // pays almost nothing for its setup (lib/export/locked-figures.js `openExportDrawHost`). A page that cannot open is
  // reported once, and its figures export showing their source.
  const lockedFigures = HOST_DRAWN.length ? require('./lib/export/locked-figures.js') : null;
  const exportDrawHost = lockedFigures
    ? lockedFigures.openExportDrawHost(browser, HOST_DRAWN, { warn: QUIET ? undefined : (m) => console.warn(`  ⚠ ${m}`) })
    : null;
  const page = await g(() => browser.newPage(), 'new page');
  // LOCAL FILES stay inside the deck. The page loads the deck's pictures as `file://` addresses, and Chromium
  // follows a symlink or a typed `file:///etc/x` wherever it points. Each `file:` request is checked by REAL
  // path against the deck folder, Lattice's install and the folders of the stylesheet and palettes the command line names (the output page itself aside); one that lands outside is answered
  // with the drawn missing-picture stand-in (an image) or refused (anything else) and named once on stderr.
  // The decks in the galleries never trip it, so their bytes do not move.
  {
    const { WEB_IMAGE_PLACEHOLDER } = require('./lib/core/remote-ref.js');
    // The command line names two more places the caller trusts by construction: the layout stylesheet and the
    // palette files (their `url()` assets sit beside them). They join the deck folder and the install.
    const { createFileConfiner, localPathOfFileUrl } = require('./lib/core/file-confine.js');
    const confine = createFileConfiner([...DECK_CONFINE.roots, path.dirname(path.resolve(cssFile)), ...paletteFiles.map((f) => path.dirname(path.resolve(f)))]);
    const outHtmlReal = fs.realpathSync(path.resolve(outHtml));
    // The output page itself, compared by REAL path (the output folder may be reached through a symlink, as
    // /tmp is on macOS), and never throwing: a `file://host/share` address has no local path.
    const isOutputPage = (url) => { try { const local = localPathOfFileUrl(url); return local !== null && fs.realpathSync(local) === outHtmlReal; } catch { return false; } };
    const standIn = decodeURIComponent(WEB_IMAGE_PLACEHOLDER.slice(WEB_IMAGE_PLACEHOLDER.indexOf(',') + 1));
    const refused = new Set();
    // `url`, read as the deck folder would read it: the path from the output page's folder, taken from the deck's
    // folder instead. A file the confiner allows and that exists, or null.
    const outDir = path.dirname(path.resolve(outHtml));
    // A deck read from stdin (`-`) has the current folder as its folder, as DECK_CONFINE has it.
    const deckDir = mdFile && mdFile !== '-' ? path.dirname(path.resolve(mdFile)) : process.cwd();
    // The REAL path is resolved once, checked, and is what gets read, so a symlink swapped in after
    // the check cannot change which file is served (the checker's race on the first cut).
    // The same address taken from the deck folder: the path the author wrote. Null when the output sits in the deck folder.
    const deckPathOf = (url) => {
      try {
        const local = localPathOfFileUrl(url);
        return local === null || deckDir === outDir ? null : path.resolve(deckDir, path.relative(outDir, local));
      } catch { return null; }
    };
    const deckRelativeFile = (url) => {
      try {
        const mapped = deckPathOf(url);
        if (mapped === null) return null;
        const real = fs.realpathSync(mapped);
        return confine.allows(real) && fs.statSync(real).isFile() ? real : null;
      } catch { return null; }
    };
    await g(() => page.setRequestInterception(true), 'confine local files');
    page.on('request', (req) => {
      if (req.isInterceptResolutionHandled()) return;
      const url = req.url();
      // The output page itself, as the capture page sees it (`capturePageOf`): the file on disk is the deliverable.
      if (HOST_DRAWN.length && req.isNavigationRequest() && /^file:/i.test(url) && isOutputPage(url)) {
        req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: capturePageOf(fs.readFileSync(outHtml, 'utf8')) });
        return;
      }
      if (!/^file:/i.test(url) || confine.allows(url) || (req.isNavigationRequest() && isOutputPage(url))) { req.continue(); return; }
      // THE DECK'S OWN RELATIVE ADDRESSES, read where the deck reads them. The capture page is the output HTML, written
      // into the OUTPUT folder, so a deck's `<script src="../vendor/x.js">` resolved against that folder: with `-o`
      // elsewhere it named a file that does not exist and was refused here, with a warning that named it
      // (followups.d/3051-p8). The same address read from the deck folder is the file the author meant, so a refused
      // subresource is mapped from "relative to the output page" to "relative to the deck" and served when the confiner
      // allows THAT path. Nothing new is reachable: the mapped path passes the same check. The deliverable is untouched
      // (its addresses stay as the author wrote them); only the capture page reads the deck's file.
      const fromDeck = req.isNavigationRequest() ? null : deckRelativeFile(url);
      if (fromDeck) {
        req.respond({ status: 200, contentType: CAPTURE_TYPES[path.extname(fromDeck).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(fromDeck) });
        return;
      }
      // One warning per file: puppeteer 25 reports the URL with its #fragment, so `x.svg#a` and `x.svg#b` are one.
      const refusedKey = url.split('#')[0];
      if (!refused.has(refusedKey)) {
        refused.add(refusedKey);
        // With `-o` elsewhere the page asked for the address from the OUTPUT folder, a path the author never wrote, so
        // the warning also names the deck-folder path it was checked as (refused or missing there too).
        const asWritten = req.isNavigationRequest() ? null : deckPathOf(url);
        console.error(`  ⚠ refused ${url.slice(0, 200)}: it resolves outside the deck folder${asWritten ? ` (from the deck folder: ${asWritten.slice(0, 200)})` : ''}`);
      }
      if (req.resourceType() === 'image') req.respond({ status: 200, contentType: 'image/svg+xml', body: standIn });
      else req.abort('blockedbyclient');
    });
  }
  // AUTHOR-DEFERRAL PROBE — installed here, before the first navigation, because
  // `evaluateOnNewDocument` is the only hook that runs ahead of the document's own
  // scripts, and it re-runs on every re-navigation (auto-split, rails) for free.
  // It patches the scheduling APIs to COUNT what deck-authored script still owes;
  // it never waits. The export's contract is capture at `load` + an explicit media
  // settle, and the warning below is how a deck author learns their timer lost the
  // race instead of finding a hole in the PDF. See lib/core/author-deferral-probe.js
  // and engineering/decisions/2026-08-16-render-format-cost-assessment.md §2a-ter.
  await g(() => page.evaluateOnNewDocument(INSTALL_AUTHOR_DEFERRAL_PROBE_SRC), 'install author-deferral probe');
  // The capture page's draw host, ahead of the page's own scripts and on every re-navigation: the sanitizer the draws are
  // written through, then `window.__latticeExportDrawHost`, whose draws reach the locked pages through one exposed function.
  if (exportDrawHost) {
    await g(() => page.exposeFunction(lockedFigures.DRAW_FN, (job, ratio) => exportDrawHost.call(job, ratio)), 'expose the draw host');
    await g(() => page.evaluateOnNewDocument(lockedFigures.SANITIZER()), 'install the drawing sanitizer');
    await g(() => page.evaluateOnNewDocument(lockedFigures.exportDrawHostScript(HOST_DRAWN)), 'install the draw host');
  }
  // Set viewport to slide dimensions so section's own cqi properties (padding,
  // border-top) resolve against the correct ICB in screen mode.  Without this,
  // Puppeteer's default 800×600 viewport causes section's cqi fallback to
  // resolve to 6.875% × 800 = 55 px instead of the intended 88 px (HD) or
  // 264 px (4K), which makes the overflow-detection pass see a different
  // content area than the printed PDF.
  // PDF prints at 1× (the vector page is resolution-independent). PNG/PPTX
  // rasterize, so scale up for crisp images while keeping the long edge near
  // 3840px — a 4K (3840×2160) @size at 2× would paint a 7680px canvas and risk
  // an OOM (same trade-off the browser exporter makes). The largest integer
  // factor whose long edge stays ≤ 3840: HD (1280) → 2×, 4K (3840) → 1×, and any
  // custom @size is capped rather than left to blow up.
  const RASTER = OUT_FORMAT === 'pptx' || OUT_FORMAT === 'odp' || OUT_FORMAT === 'png' || OUT_FORMAT === 'imageset' || RASTER_PDF;
  // The image set honors its `--image-size` preset (shared with the Studio via the
  // kernel's resolveRasterScale); every other raster path keeps the historical
  // long-edge-capped 2× (HD → 2×, 4K → 1×).
  const rasterScale = OUT_FORMAT === 'imageset'
    ? resolveRasterScale(IMAGE_SET_OPTS.size, slideW, slideH)
    : (RASTER ? Math.max(1, Math.min(2, Math.floor(3840 / Math.max(slideW, slideH)))) : 1);
  await g(() => page.setViewport({ width: slideW, height: slideH, deviceScaleFactor: rasterScale }), 'set viewport');
  // DEFERRED MEDIA — the one class `load` genuinely does not wait for, and the reason
  // this step exists rather than riding on the navigation wait.
  //
  // The engine emits no lazy media, but the engine is not the only author of the
  // document: `lib/engine/index.js` sets markdown-it `html: true`, so a deck can carry
  // raw `<img loading="lazy">`. Chromium defers a below-viewport lazy image until AFTER
  // the load event — measured against a 1,500 ms delayed server, `load` returned in 15 ms
  // where `networkidle0` waited 2,014 ms — and every slide after the first is below a
  // 1280x720 viewport. So under `load` alone the fetch never starts and the export ships
  // WITHOUT the image, silently, exit 0: `pdfimages -list` showed the image object present
  // under `networkidle0` and NO image objects at all under `load`.
  //
  // `networkidle0` only ever covered this by accident of timing. Lazy loading is
  // meaningless in a one-shot static export, so this makes it explicit instead: promote
  // every deferred image and frame to eager, then wait for the pixels. Runs after each
  // navigation, and under `g()`'s watchdog, so a resource that never answers fails the
  // render loudly rather than hanging it.
  const settleDeferredMedia = async (label) => {
    const timedOut = await g(() => page.evaluate(async () => {
      // EVERY wait here is bounded, and that is not defensive noise — an unbounded one
      // wedged the render. A first cut awaited `load` on every <iframe> that did not
      // report `contentDocument.readyState === 'complete'`. For an opaque-origin frame
      // (file://, http://, data: — i.e. all the ordinary ones) `contentDocument` is
      // **null rather than a throw**, so the check said "not done" for a frame whose
      // load event had ALREADY fired during the navigation; the listener could never
      // fire and the render hung until the watchdog killed it, ~190 s, then failed.
      // The mirror-image bug sat in the same line: a same-origin LAZY frame reports its
      // initial about:blank as 'complete', so it was skipped and never awaited at all.
      const BOUND_MS = 10000;
      let expired = 0;
      const bounded = (p) => Promise.race([
        Promise.resolve(p).then(() => false, () => false),
        new Promise((r) => setTimeout(() => { expired++; r(true); }, BOUND_MS)),
      ]);

      const waits = [];
      // FRAMES. Only the ones we promote need awaiting: an already-eager frame was
      // covered by the load event we navigated on. `readyState` cannot tell us whether a
      // promoted frame has arrived (see above), so the listener is the only signal, and
      // it is bounded because it may be attached after the event it waits for.
      const frames = [...document.querySelectorAll('iframe[loading="lazy"]')];
      for (const frame of frames) {
        frame.loading = 'eager';
        waits.push(bounded(new Promise((resolve) => {
          frame.addEventListener('load', resolve, { once: true });
          frame.addEventListener('error', resolve, { once: true });
        })));
      }
      // IMAGES need no promotion: `decode()` on a deferred lazy image starts and
      // completes the fetch by itself (measured). Not touching `loading` also keeps the
      // attribute out of the DOM the --player bake captures, so the export still carries
      // what the author wrote.
      for (const img of document.images) {
        if (typeof img.decode === 'function') waits.push(bounded(img.decode()));
      }
      await Promise.all(waits);
      return expired;
    }), `settle deferred media${label}`);
    // A resource that never answers is a defect in the DECK, not in the render, so it
    // must not fail the export — but it must not pass silently either, which is the
    // whole complaint against the wait this change removed.
    if (timedOut && !QUIET) {
      console.warn(`  ⚠ ${timedOut} deferred resource(s) did not settle within 10s — exported without them.`);
    }
    await equalizeCardTagsInPage(label);
    await awaitPictureRouting(label);
    await drawCalloutGridInPage(label);
  };
  // Every boxed card tag on a slide takes one size (lib/core/card-tag-equalize.js — the
  // runtime runs the same kernel, but this export strips the runtime). Run after every
  // navigation, once fonts and media have settled, and once more after the trim, so the
  // overflow measurement below sees the equalized reserve. The kernel writes only on a real
  // change, so a repeat is a no-op.
  // ONLY WHERE IT REACHES THE DELIVERABLE, by the same test as the trim below: a plain `.html`
  // is a string built in Node before this page rendered, with no script to equalize it, so
  // equalizing here would make the overflow warning describe a layout the file does not have.
  // The fluid view and the player carry it (the runtime, or the baked DOM).
  const TAGS_REACH_DELIVERABLE = !(OUT_FORMAT === 'html' && !(FLUID_VIEW && FLUID_BEATS_READ) && !PLAYER);
  // A split cover that runs into its footer moves its subtitle and lede to the first body page
  // (lib/core/cover-lift.js), and a split run's pages share one placement (lib/core/run-placement.js),
  // by the same test: a plain `.html` has no script, so its covers and pages keep their own layout.
  // The in-page overflow watcher stamped its clip tags on the layout BEFORE these passes, and it
  // re-checks only on `resize`: a cover whose lede moved off it still wore "Content clipped" in the
  // PDF (examples/team-profile.md at square, fit-everywhere-model.md §25). So when any pass wrote,
  // the watcher is asked to look again, as after the reflow hold below. The passes write only on a
  // real change, so a settled page dispatches nothing.
  // --grid: the author grid over every picture, drawn after the placement passes so it reads the steered crop, and
  // awaited, so the capture holds it (it reads each picture's size from the browser, asynchronously).
  const drawCalloutGridInPage = (label) => (CALLOUT_GRID
    ? g(() => page.evaluate('(globalThis.__latticePictureCallouts ? globalThis.__latticePictureCallouts.drawGrids(document) : 0)'), `draw the callout grid${label}`)
    : Promise.resolve(0));
  const equalizeCardTagsInPage = (label) => (TAGS_REACH_DELIVERABLE
    ? g(() => page.evaluate(`(() => { const n = ${EXPORT_LAYOUT_PASSES_SRC} + (${PLACE_PICTURE_CALLOUTS_SRC})(document); if (n) window.dispatchEvent(new Event('resize')); return n; })()`), `equalize card tags and place split runs${label}`)
    : Promise.resolve(0));

  // A picture whose callout leaders tangle is routed in a worker (lib/transformers/picture-callouts-place.js): its list
  // reads `data-routing`, without `data-placed`, until the answer is placed. No capture may take the stand-in lines, so
  // wait for every answer. The worker's own deadline (3 s) turns a missing answer into pins, so this bound is a backstop.
  const awaitPictureRouting = (label) => (HAS_PICTURE_CALLOUTS
    ? g(() => page.waitForFunction(() => !document.querySelector('ol.picture-callouts[data-routing]'), { timeout: 8000, polling: 50 }).then(() => true, () => false), `route picture callout leaders${label}`)
        .then((ok) => { if (ok === false && !QUIET) console.warn(`  ⚠ picture callout leaders were still routing after 8s${label} — exported with the drafted lines.`); })
    : Promise.resolve());

  // THE SETTLE BARRIER (lib/plugins/hydrate-script.js). A plugin figure drawn in the browser is
  // captured only once no placeholder reads `data-lattice-settle="pending"`. This used to hold by
  // TIMING: function-plot's inflater was synchronous and ran before `load`, so the navigation wait
  // covered it — true of that one library, and of nothing the plugin contract promises. A plugin
  // that stays pending past the budget is closed with its source shown, and said so.
  const awaitPluginFigures = async (label) => {
    if (!hasHydratedPlugins) return;
    // A host-drawn figure is drawing already, through the page's draw host (installed above); the barrier waits for it.
    const budget = HOST_DRAWN.length ? HOST_DRAW_SETTLE_MS : settleBudget(pagePlugins);
    const closed = await g(() => page.evaluate(settleBarrierScript(budget)), `settle plugin figures${label}`);
    if (closed && !QUIET) {
      console.warn(`  ⚠ ${closed} plugin figure(s) did not draw within ${budget}ms — exported showing their source.`);
    }
  };

  // `load`, not `networkidle0`. The two are not a correctness/speed trade here: `load`
  // already waits for every resource kind this document actually contains, and the
  // document issues nothing after it. Both halves are measured, not inferred — the
  // inferred answers in this area have a poor record (see the correction log in
  // engineering/decisions/2026-08-16-render-format-cost-assessment.md §9).
  //   • Serving each resource kind behind a deliberate delay, `load` WAITS for
  //     <img>, CSS `background-image: url()`, <link rel=stylesheet> and the webfont
  //     fetch. Those are exactly what the deck emits: author images are absolute
  //     file:// URLs rather than inlined (`liftImageBgImages` and the engine's `baseUrl`, deckBaseUrl above), plus the
  //     KaTeX <link> and the function-plot <script src> (both inlined since).
  //   • Instrumenting five real sidecars (state-chart, function-plot, images, the
  //     58-slide jargon gallery, portrait-roadmap): ZERO requests start after the load
  //     event, watched a further 2s past networkidle0. Mermaid is pre-rendered in Node
  //     and inlined, deck fonts are data: URIs, and nothing fetches at runtime.
  // So networkidle0 only ever bought its own idle floor. Sized END TO END through the
  // real CLI rather than from a sidecar probe (the probe read high — it opened a fresh
  // page against a warm browser, a context that pins networkidle0 at 2,002 ms): the
  // saving is 0.66-0.80 s per navigation, 31-59% of a deck's total render depending on
  // how many auto-split passes it drives.
  // Font correctness does NOT rest on this wait; it rests on the explicit unbounded
  // force-load immediately below, which is unchanged.
  await g(() => page.goto(pathToFileURL(path.resolve(outHtml)).href, {
    waitUntil: 'load',
    timeout: 60000
  }), 'navigate');
  // Force every declared @font-face to load (incl. the base64 self-hosted
  // faces) and settle before measuring/printing. Marp's template lazy-loads
  // fonts per active slide, so document.fonts.ready alone resolves without
  // faces used only on later slides; explicitly load() them all. Without this
  // the overflow pass and the PDF can be laid out in the fallback metrics.
  // Already correct (spread, not Array.prototype.map.call — see
  // lib/core/font-settle.js's SETTLE_FONTS_SRC, the shared/tested version of
  // this exact recipe used by the embedded export watcher below and the live
  // runtime); left as its own inline `page.evaluate` call rather than
  // refactored onto the shared helper here, since this Node-side async/await
  // call shape differs from the browser-injected Promise-chain one and this
  // is the hot measure/auto-split path — not touched by the bug this file's
  // OTHER two copies had.
  //
  // WHERE THIS LIVES MATTERS, and a comment in the injected watcher below used to
  // get it wrong: `measureOverflow` references `document.fonts` NOWHERE. The
  // force-load is here, in the caller, once per navigation. A new call site added
  // without this preamble would silently measure fallback metrics.
  //
  // AND ONE ORDERING INVARIANT, because the obvious reason for it is false.
  // `STATE_CHART_BROWSER_JS` registers an in-page `document.fonts.ready.then(drawAll)`
  // whose redraw feeds the geometry measured below. It is NOT safe merely because that
  // `.then` was registered before this await: calling `f.load()` on a face that is still
  // `unloaded` switches the FontFaceSet back to loading and REPLACES `document.fonts.ready`
  // with a new promise — measured — at which point the two awaits are on different objects
  // and registration order buys nothing. What actually holds it today is that no face is left
  // `unloaded` when the navigation returns — and the REASON for that changed with the
  // `@font-face` fix at `layoutCSSLinked` above, so the old note here is worth correcting
  // rather than deleting.
  //
  // It used to hold by FAILURE. The document declared 74 faces and settled at 37 `loaded`
  // + 37 `error`: the engine sheet was inlined with its relative `url('fonts/…')` intact,
  // so every one of its faces 404ed off the output directory, PROMPTLY, which is what kept
  // them out of `unloaded`. The note recording that got the composition wrong — it called
  // all 37 errors "KaTeX's relative fonts/…woff2", when only 20 were KaTeX and the other
  // 17 were the engine's own text faces, duplicating the base64 block verbatim.
  //
  // It now holds by RESOLUTION. The doomed duplicates are gone; the document declares 37
  // faces and all 37 load, every one of them local — 17 base64 `data:` in `embeddedFonts`,
  // 20 KaTeX faces (then from the `<link>` to katex.min.css in node_modules; inlined as `data:`
  // URIs in the same font block since, for a deck that renders math, read from the math plugin's
  // own copy, lib/plugins/math/vendor/katex/). Measured on the same sidecar.
  // That is a stronger footing than prompt failure was, but it is the SAME invariant and it
  // has the SAME hole: a theme or `--css` override adding a genuinely remote face — one that
  // resolves SLOWLY rather than failing or resolving locally — still leaves a face `unloaded`
  // here, still replaces `document.fonts.ready`, and still orphans the redraw. Tracked in the
  // cost assessment's §8 rather than guarded here.
  //
  // THE GRAPH CHARTS DRAW HERE TOO. Trama's pass (`installGraphPass`, the flowchart today)
  // lays nothing out while `document.fonts.status` is `loading`: it waits for `ready`, or a
  // 2 s deadline, so a chart is measured once, in its own fonts. Its first draw is therefore
  // a promise continuation, and `document.__latticeGraphFlush` is how this capture stops
  // depending on continuation order: each entry draws its charts NOW, fonts or not (a no-op
  // for a chart already drawn with these inputs). Called after every font settle below.
  await g(() => page.evaluate(async () => {
    try {
      await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
      await document.fonts.ready;
    } catch (_e) { /* fonts API unavailable — proceed with whatever loaded */ }
    for (const draw of Object.values(document.__latticeGraphFlush || {})) { try { draw(); } catch (_e) { /* that chart's harness tiles stay up */ } }
  }), 'load fonts');
  await settleDeferredMedia('');
  await awaitPluginFigures('');
  // The self-contained player's DOM is captured further down, immediately after the
  // overflow-marker level is applied — see "Bake the player's DOM" below. Declared
  // here only because the autosplit loop between here and there may re-render the
  // page, and a capture taken before that would be stale.
  let inflatedDocHtml = null;
  // Did the assembled player actually land at outHtml? Only true after a SUCCESSFUL write
  // below; a player-assembly failure leaves the clean render there, which does want the
  // subresource policy.
  let playerOwnsOutHtml = false;
  // Detect sections whose content exceeds the 1280×720 frame, to WARN the
  // author (with exact pages) — but keep the EXPORT itself clean: the red ring
  // + "OVERFLOWS" tab are NOT burned into the deliverable PDF. A loud red box in
  // front of a board is worse than the subtle clipping the section's
  // overflow:hidden already does, so the export clips and the author is warned
  // below to fix it. The loud ring+tab signal lives in the live preview
  // (lib/runtime), where the author is actively authoring and can act on it.
  // Measure which sections overflow the frame, and BY HOW MUCH (scrollHeight /
  // clientHeight) — the signal both the author warning and the measured auto-split
  // pass below read. Scope to real slide sections only — `<section>` literals inside
  // code blocks parse as nested DOM and would pollute the indices.
  const measureOverflow = () => g(() => page.evaluate(({ structuralCarousel, paginatorCarousel, clipSel, ignoreSel, probeSrc, legibilitySrc, verdictSrc, slidesSrc, floorRatio, tol }) => {
    const TOL = tol; // the shared noise budget; lib/core/overflow-probe.js § FRAME_TOLERANCE
    // Three functions, injected verbatim, all owned by lib/core (HARD RULE #1):
    //   · probeSectionOverflow — cell-aware EXTENT. A bounded content cell that
    //     clips hides its overflow from section.scrollHeight, so the cell's
    //     internal overflow is folded back into the section's effective extent;
    //     otherwise autosplit never sees an over-stuffed cell and content is lost.
    //   · probeFigureLegibility — the §8 rule 8 type floor.
    //   · buildSplitVerdict — extent + legibility → the VERDICT the overflow ring reads.
    //     It used to be 150 lines inline right here, which is why the runtime
    //     could not become a second measurer without re-deriving them
    //     (2026-06-25-runtime-autosplit-eventual-consistency.md Amendment 1 § Cost A).
    const probeSectionOverflow = new Function('return (' + probeSrc + ')')();
    const probeFigureLegibility = new Function('return (' + legibilitySrc + ')')();
    const buildSplitVerdict = new Function('return (' + verdictSrc + ')')();
    const deps = { probeSectionOverflow, probeFigureLegibility };
    const opts = { clipSel, ignoreSel, tol: TOL, floorRatio, structuralCarousel, paginatorCarousel };
    // The deck's OWN slides, not every `section[data-lattice-slide]`: an author's pasted
    // example section would be measured as a slide and shift every later page number
    // (lib/core/deck-slides.js).
    const deckSlideSections = new Function('return (' + slidesSrc + ')')();
    const out = [];
    deckSlideSections(document).forEach((s, i) => {
      const v = buildSplitVerdict(s, deps, opts);
      if (v) out.push({ slide: i + 1, ...v });
    });
    return out;
  }, { structuralCarousel: STRUCTURAL_CAROUSEL_NAMES, paginatorCarousel: PAGINATOR_CAROUSEL_NAMES, clipSel: CLIP_CELL_SELECTOR, ignoreSel: IGNORED_CLIP_SELECTOR, probeSrc: PROBE_SRC, legibilitySrc: LEGIBILITY_SRC, verdictSrc: SPLIT_VERDICT_SRC, slidesSrc: DECK_SLIDES_SRC, floorRatio: FIGURE_TEXT_FLOOR_RATIO, tol: FRAME_TOLERANCE }), 'measure overflow');
  /**
   * Measure in the page, DECIDE in Node, apply in the page.
   *
   * Only sections carrying `fit-trim` are touched, and a section that fits is
   * never modified — so a deck without the register produces byte-identical output
   * and `golden-diff` stays green.
   */
  const applyGuardsTrim = () => g(async () => {
    const models = await page.evaluate(({ roleSrc, measureSrc, clearSrc, clipSel, enabledSrc, slidesSrc, tol }) => {
      // `measureTrim` calls `trimRoleOf` by name. Under `require` that is module
      // scope; injected through `new Function` it is not, so the role classifier is
      // bound globally FIRST. Inlining it into the measurer instead would put the
      // role table in two places, and "may this be cut?" must have one answer
      // (HARD RULE #1).
      globalThis.trimRoleOf = new Function('return (' + roleSrc + ')')();
      const measureTrim = new Function('return (' + measureSrc + ')')();
      const clearTrim = new Function('return (' + clearSrc + ')')();
      const trimEnabled = new Function('return (' + enabledSrc + ')')();
      // The deck's own slides (lib/core/deck-slides.js), so the page numbers the trim
      // reports agree with the OVERFLOW line's on a deck that pastes slide markup.
      const deckSlideSections = new Function('return (' + slidesSrc + ')')();
      const out = [];
      deckSlideSections(document).forEach((s, i) => {
        if (!trimEnabled(s.className)) return;
        clearTrim(s);
        // A PER-SLIDE id namespace, matching the runtime. The export bakes one
        // document too, and an id only has to be unique where it is resolved.
        const model = measureTrim(s, clipSel, tol, 's' + i + 'tb');
        if (model.boxes.length) out.push({ index: i, model });
      });
      return out;
    }, { roleSrc: TRIM_ROLE_SRC, measureSrc: TRIM_MEASURE_SRC, clearSrc: TRIM_CLEAR_SRC, clipSel: CLIP_CELL_SELECTOR, enabledSrc: TRIM_ENABLED_SRC, slidesSrc: DECK_SLIDES_SRC, tol: FRAME_TOLERANCE });

    const pages = [];
    const reverted = [];
    const detail = [];
    for (const { index, model } of models) {
      const plan = planTrim(model);
      if (!plan.actions.length) continue;
      // APPLY, THEN VERIFY, THEN REVERT IF IT DID NOT WORK.
      //
      // `planTrim` guarantees fit-or-nothing over its MODEL; that is a prediction
      // about the DOM, not a measurement of it, and the two can disagree — a
      // clamp on a nested block need not shrink the box that contains it. Trusting
      // the prediction shipped exactly the defect rule 5 exists to prevent:
      // `examples/overflow-guards.md` page 4 was trimmed AND still overflowed.
      // So the outcome is re-measured, and a trim that did not buy the fit is
      // undone rather than left as content destroyed for nothing.
      const fitted = await page.evaluate(({ i, p, eps, applySrc, measureSrc, clearSrc, roleSrc, findSrc, clearBoxesSrc, verifySrc, clipSel, ignoreSel, probeSrc, slidesSrc, tol }) => {
        globalThis.trimRoleOf = new Function('return (' + roleSrc + ')')();
        globalThis.trimBlockEl = new Function('return (' + findSrc + ')')();
        globalThis.clearTrim = new Function('return (' + clearSrc + ')')();
        globalThis.measureTrim = new Function('return (' + measureSrc + ')')();
        globalThis.clearTrimBoxes = new Function('return (' + clearBoxesSrc + ')')();
        const applyTrim = new Function('return (' + applySrc + ')')();
        const verifyTrim = new Function('return (' + verifySrc + ')')();
        const probeSectionOverflow = new Function('return (' + probeSrc + ')')();
        // The same scope the measure used, or index i names a different section.
        const sec = new Function('return (' + slidesSrc + ')')()(document)[i];
        applyTrim(sec, p);
        // THE VERDICT IS THE KERNEL'S, not this file's. Both arms, their scoping and
        // the all-or-nothing consequence live in `verifyTrim` (lib/core/guards-trim.js)
        // because the runtime ran a DIFFERENT policy from the one open-coded here and
        // two independent reviews reproduced a `--fluid` artifact shipping a clamp this
        // path had refused. The kernel was single-sourced and the policy was not.
        const v = verifyTrim(sec, p, {
          clipSel, ignoreSel, ns: 's' + i + 'tb', eps, tol, probe: probeSectionOverflow,
        });
        return { kept: sec.querySelectorAll('[data-lattice-trimmed]').length > 0, fits: v.clean };
      }, { i: index, p: plan, eps: TRIM_FIT_EPSILON, applySrc: TRIM_APPLY_SRC, measureSrc: TRIM_MEASURE_SRC,
           clearSrc: TRIM_CLEAR_SRC, roleSrc: TRIM_ROLE_SRC, findSrc: TRIM_FIND_SRC,
           clearBoxesSrc: TRIM_CLEAR_BOXES_SRC, verifySrc: TRIM_VERIFY_SRC, clipSel: CLIP_CELL_SELECTOR,
           ignoreSel: IGNORED_CLIP_SELECTOR, probeSrc: PROBE_SRC, slidesSrc: DECK_SLIDES_SRC, tol: FRAME_TOLERANCE });
      const ok = fitted.fits && fitted.kept;
      (ok ? pages : reverted).push(index + 1);
      // The RECORD, actually used rather than imported and voided to silence lint.
      const rec = trimRecord(plan);
      if (ok) detail.push(`p${index + 1}: ${rec.detail.map((d) => d.role + ' ' + d.was + '->' + d.lines).join(', ')}`);
    }
    return { slides: pages.length, pages, reverted, detail };
  }, 'apply guards trim');

  // MEASURED LOGO-WALL COLUMNS (owner, 2026-11-15; fit-everywhere-model.md §25). The wall was stamped from
  // the string, with estimates (lib/core/logo-wall-pack.js `stampWall`). Here the page measures every
  // captioned wall it drew (`measureWall`); a wall whose caption runs past its cell, or whose rows run
  // below the stage, is re-planned from the measurement with the same `planWall` and stamped again, in the
  // deliverable string and the page alike. A wall that fits is not touched, and a deck with none costs
  // one evaluate and no reload.
  {
    const measured = await g(() => page.evaluate(`(() => { const measure = ${logoWallPack.measureWall.toString()}; return [...document.querySelectorAll('section.logo-wall')].map((s) => { const ul = s.querySelector(':scope > .cell-stage > ul[data-logo-wall]'); const m = ul ? measure(ul) : null; return m && m.over ? m : null; }); })()`), 'measure logo walls') || [];
    if (measured.some(Boolean)) {
      const aspect = slideW / slideH;
      let k = -1;
      const at = cleanDocHtml.search(/<section\b/);
      const head = at < 0 ? cleanDocHtml : cleanDocHtml.slice(0, at);
      const body = at < 0 ? '' : splitSections(cleanDocHtml.slice(at)).map((p) => {
        if (p.type !== 'section') return p.text;
        const html = `${p.openTag}${p.inner}</section>`;
        if (!` ${readClassAttr(p.openTag) || ''} `.includes(' logo-wall ')) return html;
        k += 1;
        return measured[k] ? logoWallPack.restampWall(html, aspect, measured[k]) : html;
      }).join('');
      const next = head + body;
      if (next !== cleanDocHtml) {
        cleanDocHtml = next;
        fs.writeFileSync(outHtml, cleanDocHtml);
        await g(() => page.goto(pathToFileURL(path.resolve(outHtml)).href, { waitUntil: 'load', timeout: 60000 }), 'navigate (logo walls)');
        await g(() => page.evaluate(async () => {
          try { await Promise.all([...document.fonts].map((f) => f.load().catch(() => {}))); await document.fonts.ready; } catch (_e) { /* fonts API unavailable */ }
          for (const draw of Object.values(document.__latticeGraphFlush || {})) { try { draw(); } catch (_e) { /* that chart's harness tiles stay up */ } }
        }), 'load fonts (logo walls)');
        await settleDeferredMedia(' (logo walls)');
        await awaitPluginFigures(' (logo walls)');
      }
    }
  }

  // MEASURED TABLE SWITCH (owner, 2026-11-15; fit-everywhere-model.md §25). A table whose grid runs past its
  // width takes its narrow layout (lib/core/table-reflow-fit.js `forceOverflowingReflow`, which marks its stage
  // `--lat-reflow-force: 1`). BEFORE the split, so the split measures the layout the reader gets, and written
  // into the deliverable string too, so the split's reload and a plain `.html` keep it. A table that fits is
  // not touched, and a deck with none costs one evaluate and no reload.
  {
    const forced = await g(() => page.evaluate(`(${FORCE_OVERFLOWING_REFLOW_SRC})(document)`), 'force overflowing tables') || [];
    if (forced.some(Boolean)) {
      let k = -1;
      const at = cleanDocHtml.search(/<section\b/);
      const head = at < 0 ? cleanDocHtml : cleanDocHtml.slice(0, at);
      const body = at < 0 ? '' : splitSections(cleanDocHtml.slice(at)).map((p) => {
        if (p.type !== 'section') return p.text;
        k += 1;
        const inner = forced[k] ? p.inner.replace('<div class="cell-stage">', '<div class="cell-stage" style="--lat-reflow-force:1">') : p.inner;
        return `${p.openTag}${inner}</section>`;
      }).join('');
      // ALWAYS reload once anything was forced, even when no mark reached the string: the page then shows
      // exactly what the file holds, so the split never measures a layout the deliverable does not have.
      cleanDocHtml = head + body;
      fs.writeFileSync(outHtml, cleanDocHtml);
        await g(() => page.goto(pathToFileURL(path.resolve(outHtml)).href, { waitUntil: 'load', timeout: 60000 }), 'navigate (tables)');
        await g(() => page.evaluate(async () => {
          try { await Promise.all([...document.fonts].map((f) => f.load().catch(() => {}))); await document.fonts.ready; } catch (_e) { /* fonts API unavailable */ }
          for (const draw of Object.values(document.__latticeGraphFlush || {})) { try { draw(); } catch (_e) { /* that chart's harness tiles stay up */ } }
        }), 'load fonts (tables)');
        await settleDeferredMedia(' (tables)');
        await awaitPluginFigures(' (tables)');
    }
  }

  // STRUCTURAL auto-split — ONE pass, before anything is measured.
  //
  // Every enrolled slide whose collection holds more than one member becomes
  // COVER → BODY(one element each) → CLOSING. The trigger is the slide's STRUCTURE, which is
  // in the markup, so this needs no render to decide and no loop to converge: there is exactly
  // one cut to make and it is made once.
  //
  // This replaces the measure→split→re-measure loop that ran here from 2026-07-29 (owner
  // ruling, 2026-09-01). That loop asked "does it fit" and cut by however much it did not,
  // which made the page count a property of the RENDERER — the same deck cut differently on a
  // machine with different fonts, and a slide could be re-cut on a later pass, so a run's own
  // membership was not known until it converged. Structure is knowable without rendering, so
  // the linter, the authoring surface and the export now agree on what a deck becomes.
  //
  // Fit is still MEASURED, immediately below — it just no longer decides anything. A page that
  // does not fit even at one element per page rings, which is the honest terminal: there is no
  // smaller cut left to make.
  if (AUTOSPLIT_APPLIES) {
    // ONE preprocessor (HARD RULE #1): `structuralSplit` is what every browser surface calls —
    // stamp, size gate, `splitDoc`, then the RUN-LEVEL adornments (`railRun`): the deck's own
    // chrome stripped from emitted pages, the carousel signal every body page carries
    // ("→ next: …" / "↻ back to …" / "governs ↓ …" / "Option N of M"), the k-of-N rail and the
    // re-berth. The CLI used to compose `splitDoc` and `railRun` inline and re-navigate after
    // each; the two passes read no render, so one string pass and one navigation give the same
    // bytes (checked on the exported HTML of seven decks; Fluid P0,
    // 2026-10-27-fluid-layout-library.md §12).
    // The deck chrome comes from the front matter (`md`), not from a section's
    // `data-header`/`data-footer`, which a per-slide `_footer:` also fills (railRun's header).
    const ss = require('./lib/engine/structural-split');
    const unsplit = cleanDocHtml;
    // One split + navigation. `plan` is the measured plan (--fit-pack) or null (structural).
    const splitOnce = async (plan) => {
      const r = ss.structuralSplit(unsplit, { deckSource: md, width: slideW, height: slideH, capacity: SPLIT_CAP, plan });
      // With no manifests found (SPLIT_CAP empty, already warned above) `structuralSplit` returns
      // before the adornments. The old inline path still ran `railRun`, whose re-berth touches every
      // slide, so keep that here rather than change a degraded install's output.
      const splitHtml = r.applies ? r.html : ss.railRun(r.html, md, SPLIT_CAP);
      if (splitHtml !== cleanDocHtml) {
        cleanDocHtml = splitHtml;
        fs.writeFileSync(outHtml, cleanDocHtml);
        // `load` for the same measured reason as the initial navigation above.
        await g(() => page.goto(pathToFileURL(path.resolve(outHtml)).href, { waitUntil: 'load', timeout: 60000 }), 'navigate (split)');
        await g(() => page.evaluate(async () => {
          try { await Promise.all([...document.fonts].map((f) => f.load().catch(() => {}))); await document.fonts.ready; } catch (_e) { /* fonts API unavailable */ }
          for (const draw of Object.values(document.__latticeGraphFlush || {})) { try { draw(); } catch (_e) { /* that chart's harness tiles stay up */ } }
        }), 'load fonts (split)');
        await settleDeferredMedia(' (split)');
        await awaitPluginFigures(' (split)');
      }
      return r;
    };
    let r;
    // The measured split is the default on every surface (`fit:` absent or `pack`; the Studio, the
    // Playground and the webpage export read the same key through resolve-fit.js `fitPacks`); another
    // `fit:` name declines it. `--fit-pack` picks the packer and turns it on for any deck.
    const fmBody = (md.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
    const packer = FIT_PACK || (require('./lib/core/resolve-fit').fitPacks(fmBody) ? 'knuth-plass' : null);
    if (packer) {
      // MEASURE on the whole render (already in the page), PLAN in Node with the pure packer,
      // SPLIT, then VERIFY: a body page that still overflows tightens its slide's room by the
      // overflow and plans again, at most three rounds. A slide still overflowing after that
      // falls back to today's split, unless today's split fails there too and the first measured
      // plan failed no worse (fewer pages for no loss; fit-measure.js `measuredSplit`).
      const fm = require('./lib/core/fit-measure');
      const { pack } = require('@laticent/fluido');
      // The verdict is the harness's own (lib/core/fit-measure.js): overflow, a clip outside
      // chrome, or crammed prose. A slide the overflow probe alone passed could still clip or cram.
      const verdictCfg = { clipSel: CLIP_CELL_SELECTOR, ignoreSel: IGNORED_CLIP_SELECTOR, bearerSel: IGNORED_BEARER_SELECTOR, tol: FRAME_TOLERANCE };
      // The verdict takes its two probes as functions, written into the evaluated text as literals.
      const probeArgs = `(${require('./lib/core/fit-measure').FIT_VERDICT_SRC}), Object.assign(${JSON.stringify(verdictCfg)}, { probe: (${PROBE_SRC}), cc: (${CONTENT_CLIPPED_SRC}) }), (${require('./lib/core/deck-slides').DECK_SLIDES_SRC})`;
      // MEMORY (--fit-memory FILE): what the last render of this deck decided, so an edit keeps
      // its split and its members a page while they still fit (§11). A missing or unreadable file
      // is no memory; the file is rewritten with this render's decisions.
      let memory = null;
      if (FIT_MEMORY && fs.existsSync(FIT_MEMORY)) {
        try { memory = JSON.parse(fs.readFileSync(FIT_MEMORY, 'utf8')); } catch (_e) { memory = null; }
      }
      const remembered = memory ? Object.keys(memory).filter((n) => memory[n]?.split) : [];
      const t0 = performance.now();
      const facts = await g(() => page.evaluate(`(${fm.MEASURE_FIT_SRC})(${probeArgs}, ${JSON.stringify(remembered)})`), 'measure fit') || [];
      const tMeasure = performance.now() - t0;
      const run = await fm.measuredSplit({
        facts, pack, packer, memory,
        split: (plan) => splitOnce(plan),
        verify: () => g(() => page.evaluate(`(${fm.OVERFLOW_BY_SLIDE_SRC})(${probeArgs})`), 'verify fit'),
        foldable: () => g(() => page.evaluate(`(${fm.FOLDABLE_SRC})((${require('./lib/core/deck-slides').DECK_SLIDES_SRC}))`), 'fold beats'),
        // Members measured on a body page of their own, not in the unsplit slide's layout (§17).
        remeasure: () => g(() => page.evaluate(`(${fm.MEASURE_FIT_SRC})(${probeArgs}, [], true)`), 'measure on a body page'),
      });
      r = run.result;
      if (FIT_MEMORY) fs.writeFileSync(FIT_MEMORY, `${JSON.stringify(fm.nextMemory(facts, run.plan))}\n`);
      const tPlan = run.planMs;
      const rounds = run.rounds;
      const fellBack = run.fellBack;
      if (!QUIET) {
        console.log(`  auto-split (measured, ${packer}): ${r.changed} slide(s) split, ${Object.values(run.plan).filter((v) => v === 'whole').length} kept whole`);
        console.log(`    measure ${tMeasure.toFixed(0)} ms, plan ${tPlan.toFixed(0)} ms, ${rounds} split round(s), ${fellBack} slide(s) back on today's split`);
      }
    } else {
      r = await splitOnce(null);
      if (r.changed && !QUIET) console.log(`  auto-split (structural): ${r.changed} slide(s) split to one element per page`);
    }
  }
  // MEASURE FIT — after the split, and for the RING only. Nothing downstream of here changes
  // the page count; this verdict feeds the author warnings and the overflow marker, which is
  // the honest terminal for a page that still does not fit at one element per page.
  // TRIM (`fit: trim`) — BEFORE the measure, so every channel below reports
  // what the printed page will actually carry. A trim that ran after this would
  // leave the ring, the warnings and the exported marker describing a slide that
  // no longer exists.
  //
  // The DECISION is made here in Node by the pure kernel, not in the page: the
  // browser measures, `planTrim` decides, the page applies. That split is why the
  // policy has metamorphic relations at unit speed instead of a browser harness
  // nobody can check (lib/core/guards-trim.js).
  //
  // WHICH DELIVERABLES CAN CARRY A TRIM — and the one that cannot.
  //
  // Every artifact this run writes comes FROM THE LIVE DOM: the PDF and the PNGs are
  // rasterized from it, the PPTX from those rasters, the player from a capture of it
  // (`inflatedDocHtml`), and the fluid viewer inlines the runtime, which re-measures
  // and re-trims at the reader's own size. The plain `.html` is the sole exception — it
  // is `cleanDocHtml`, a Node-side string written BEFORE the page was ever loaded, and
  // nothing rewrites it from the DOM afterwards.
  //
  // Beside a raster that is a sidecar's divergence, reported below. When the `.html` IS
  // the deliverable (`-o deck.html`, no `--fluid`, no `--player`) it is the whole run:
  // trimming the live DOM then changes NO file this render writes, and it changed every
  // channel that reports on one. Measured on `examples/overflow-guards.md`: the console
  // printed "TRIMMED … pages 2" naming a cut that exists in no artifact, and the OVERFLOW
  // line measured the trimmed DOM and so left page 2 off a list the written file belongs
  // on. The tool asserted the opposite of what it had done, about the only file it made.
  //
  // So the guard does not run there, and says so. This is rule 5 ("fit or change
  // nothing") at the ARTIFACT level: a cut that reaches no deliverable is not worth its
  // cost, and every channel below then describes the file that was actually written.
  //
  // Baking the clamp into the `.html` instead is a DIFFERENT decision, not a bug fix.
  // `-webkit-line-clamp` computed at 1280x720 is a fixed line count in a document the
  // reader can open at any size; re-computing it there is what the design note's open
  // problem 6 argues against for export-to-Marp — a trim running in the recipient's
  // browser, at their window size, with no author present. `--fluid` is that opt-in,
  // deliberately (2026-09-07-overflow-guards-trim.md, open problem 10).
  // `FLUID_VIEW && FLUID_BEATS_READ`, not `FLUID_VIEW` — the question is which arm of the
  // write chain actually WINS, and an explicit `--read` now beats a deck's `fluid: true`.
  // Keying on `FLUID_VIEW` alone made a `fluid: true` + `--read` deck claim its trim reached
  // the deliverable: the deliverable is the reading article, projected from a Node-side
  // string built before the page rendered, so the trim reaches nothing. Measured on a
  // `fit: trim` deck — the console printed "✂ TRIMMED … pages 1" naming a cut present in
  // no artifact (the extracted prose is character-identical either way) AND suppressed the
  // honest "NOT APPLIED" line. That is the exact failure this constant was introduced to end.
  const FLUID_WINS = FLUID_VIEW && FLUID_BEATS_READ;
  const TRIM_REACHES_DELIVERABLE = !(OUT_FORMAT === 'html' && !FLUID_WINS && !PLAYER);
  const trimmed = TRIM_REACHES_DELIVERABLE
    ? await applyGuardsTrim()
    : { slides: 0, pages: [], reverted: [], detail: [] };
  // A trim clamps body text, not tags, so this is normally a no-op; it keeps the reserve true
  // for the overflow measurement if a trim ever does reach a tag.
  await equalizeCardTagsInPage(' (after trim)');
  await awaitPictureRouting(' (after trim)');
  await drawCalloutGridInPage(' (after trim)');
  // Where the equalize pass does NOT reach the file (a plain `.html`: no script), a card tag that
  // wraps keeps its own height against a one-line reserve and covers the top of its card body.
  // Measure it here, write nothing, and name the slides — a PDF of the same deck is fine, so the
  // author needs to hear it from this export (followups.d/2433-p3-plain-html-export-reserves-one-tag-line.md).
  if (!TAGS_REACH_DELIVERABLE && !QUIET) {
    const covered = await g(() => page.evaluate(`(${EQUALIZE_CARD_TAGS_SRC})(document, 'report')`), 'measure card tags') || [];
    for (const { slide, over } of covered) {
      console.warn(`  ⚠ slide ${slide}: a card tag is ${over}px taller than the room its card keeps, so in this .html (no script to equalize it) it covers the top of the card body. Shorten the label (lint:deck names it as tag-budget), or export --fluid or PDF.`);
    }
  }
  if (!TRIM_REACHES_DELIVERABLE) {
    // Only worth saying on a deck that asked for it. Counted off the live DOM rather
    // than the front matter, because a per-slide `<!-- _class: fit-trim -->` is
    // just as much an ask and never reaches `fm`.
    // Through the shared TRIM gate, not a selector: `fit: trim` stamps `fit-trim`, and a
    // slide's own `fit-*` token can switch it on or off. Only `trimEnabled` knows all of
    // that (lib/core/resolve-fit.js).
    const strictSlides = await g(() => page.evaluate((enabledSrc) => {
      const trimEnabled = new Function('return (' + enabledSrc + ')')();
      return [...document.querySelectorAll('section[data-lattice-slide]')].filter((s) => trimEnabled(s.className)).length;
    }, TRIM_ENABLED_SRC), 'count trimmable slides');
    if (strictSlides) {
      console.warn('  \u2702 fit: trim NOT APPLIED \u2014 an .html deliverable is written before the page renders, so it cannot carry a trim.');
      console.warn(`    Any slide that would have been trimmed clips in ${path.basename(outFile)} exactly as it would at \`fit: heal\`, and the warnings below report that file rather than a trimmed DOM.`);
      console.warn('    Use --fluid (the viewer re-measures and trims at the reader\'s own size) or --player, or export a PDF.');
    }
  }
  if (trimmed.slides) {
    const pages = trimmed.pages.join(', ');
    console.warn(`  ✂ TRIMMED — fit: trim cut text on ${trimmed.slides} slide(s): pages ${pages}.`);
    console.warn('    Those slides FIT because text was removed, so the frame check below reports them clean.');
    if (trimmed.detail.length) console.warn(`    Cut: ${trimmed.detail.join(' · ')}.`);
    console.warn('    Shorten the copy, or set `fit: heal` to see them clip instead.');
    // THE SIDECAR DISAGREES, and it used to do so silently. `outHtml` is written from a
    // Node-side string before the page loads (see TRIM_REACHES_DELIVERABLE above), so the
    // `.html` beside the raster still clips the pages the raster fits. Two deliverables of
    // one export contradicting each other is the defect class engineering/gotchas/overflow.md
    // already catalogs for the marker; it is named here rather than fixed, because
    // re-serializing the export HTML from the live DOM is an owner call under the Quality Bar.
    if (OUT_FORMAT !== 'html' && !FLUID_WINS && !PLAYER) {
      console.warn(`    The .html sidecar does NOT carry the trim \u2014 it is written before the page renders, so page${trimmed.slides > 1 ? 's' : ''} ${pages} clip${trimmed.slides > 1 ? '' : 's'} there. --fluid or --player make it agree.`);
    }
  }
  // Strip the measure/apply scaffolding once the trim pass is final. `data-trim-id`,
  // `data-trim-box` and `data-trim-prior` are this pass's own working state; the
  // last of them is a JSON blob of prior inline styles that was shipping inside
  // every delivered `--player` artifact. The RECORD stays.
  await g(() => page.evaluate((finalizeSrc) => {
    const finalizeTrim = new Function('return (' + finalizeSrc + ')')();
    return finalizeTrim(document.body);
  }, TRIM_FINALIZE_SRC), 'finalize guards trim');
  if (trimmed.reverted?.length) {
    // Not a warning about the deck — a warning about the guard. It planned a cut
    // whose reflow the DOM did not deliver, so the cut was undone and the slide
    // clips honestly. Reported rather than swallowed: a silent revert would make
    // `fit: trim` look like it simply did not apply.
    console.warn(`  ✂ TRIM REVERTED — the planned cut did not make pages ${trimmed.reverted.join(', ')} fit; they clip unchanged.`);
  }
  // A table or a row of cards whose narrow layout makes its slide overflow is held in its
  // authored form, so a slide never comes out worse than it did before reflow existed
  // (lib/core/table-reflow-fit.js). BEFORE the measurement, so the warnings report the held DOM.
  // The in-page overflow watcher stamped its clip tags on the layout BEFORE the hold, so a held
  // slide still wore a "Content clipped" tag for a narrow form it no longer shows: after a hold
  // the watcher is asked to look again (it re-checks on `resize`).
  const heldReflow = await g(() => page.evaluate(({ holdSrc, probeSrc, clipSel, ignoreSel, tol }) => {
    const probe = new Function('return (' + probeSrc + ')')();
    const hold = new Function('return (' + holdSrc + ')')();
    const held = hold(document, probe, clipSel, ignoreSel, tol);
    if (held.length) window.dispatchEvent(new Event('resize'));
    return held;
  }, { holdSrc: HOLD_UNFIT_REFLOW_SRC, probeSrc: PROBE_SRC, clipSel: CLIP_CELL_SELECTOR, ignoreSel: IGNORED_CLIP_SELECTOR, tol: FRAME_TOLERANCE }), 'hold unfit table reflow') || [];
  if (heldReflow.length && !QUIET) {
    console.warn(`  ⓘ A narrow layout did not fit, so the table or row of cards keeps its authored form: page${heldReflow.length > 1 ? 's' : ''} ${heldReflow.join(', ')}.`);
  }
  const overflow = await measureOverflow();
  // §8 rule 8's figures are reported on their OWN line: "clipped" would be a lie (the box fits)
  // and so would "trim content" (the fix is a simpler figure, or a bigger box).
  const illegible = overflow.filter((o) => o.illegible);
  if (illegible.length) {
    const n = illegible.length;
    // "scaled figure", not "viewBox figure": the probe judges a CSS-letterboxed box
    // (`data-fit-k`) on the same axis now, and that box may carry no `<svg>` at all.
    // POINTS lead and px follows, matching the tab (lib/runtime/fluid-view-policy.js
    // `legibilityTabText`) — the pt is preset-invariant and comparable to the deck's own
    // type roles, the px is what this particular render measured. Both, because this is
    // the channel an author debugs from and dropping the px would cost the tie back to
    // the ratio on the same line.
    console.warn(`  ⚠ TYPE FLOOR — ${n} scaled figure${n > 1 ? 's' : ''} render${n > 1 ? '' : 's'} text below the ` +
      `legibility floor (${illegible[0].illegible.floorPt}pt = ${(FIGURE_TEXT_FLOOR_RATIO * 100).toFixed(2)}% of slide height, ${illegible[0].illegible.floorPx}px here): ` +
      illegible.map((o) => `page ${o.slide} at ${o.illegible.minPt}pt (${o.illegible.minPx}px, ${o.illegible.pct}%)`).join(', ') + '.');
    console.warn('    A container-responsive figure never overflows — it scales its own labels instead, so the');
    console.warn('    overflow check cannot see this. Simplify the figure (fewer labels, shorter text), give it a');
    // Level-aware, like the OVERFLOW line below. `author` keeps the amber ring in
    // the artifact, so claiming a clean export there was the tool stating the
    // opposite of what it had just done, on the same run.
    console.warn(`    bigger box, or split it across slides. ${OVERFLOW_MARKER.marker === 'author'
      ? 'The export carries the amber ring and its tag.'
      : 'The export stays clean — no ring is printed, so this warning is the only channel.'}`);
  }
  // …and the figures the floor could not judge AT ALL: a `<foreignObject>` label with no
  // laid-out box, or MathML (no offsetHeight). Mermaid's ordinary HTML labels ARE sized now
  // (probeFigureLegibility's foreignObject arm), so this is the residue. Said out loud rather
  // than implied: "not measured" is an honest answer, a quiet pass is not (HARD RULE #23).
  // It reaches this line only for a slide that also overflows: split-verdict returns null for
  // a slide that fits and is legible, `unmeasured` with it (a pre-existing hole, logged in
  // followups.d/2376-p2-size-chart-viewbox-to-the-pane.md).
  const unjudged = overflow.filter((o) => o.unmeasured);
  if (unjudged.length) {
    const n = unjudged.length;
    console.warn(`  ⓘ TYPE FLOOR NOT MEASURED — ${n} slide${n > 1 ? 's' : ''} carr${n > 1 ? 'y' : 'ies'} a viewBox figure whose ` +
      `labels could not be sized (an HTML label with no laid-out box, or MathML): page${n > 1 ? 's' : ''} ${unjudged.map((o) => o.slide).join(', ')}.`);
    console.warn('    The legibility floor could not judge these. Check them by eye.');
  }
  // A slide can be on BOTH lists — its box clips AND its figure is illegible. Only the ones that
  // are illegible while their box FITS are off this one; for them "CLIPPED" would be a lie.
  const overflowing = overflow.filter((o) => !o.illegible || o.ratio > 1).map((o) => o.slide);
  if (overflowing.length) {
    const n = overflowing.length;
    console.warn(`  ⚠ OVERFLOW — ${n} slide${n > 1 ? 's' : ''} exceed the frame and ${n > 1 ? 'are' : 'is'} CLIPPED in this export: page${n > 1 ? 's' : ''} ${overflowing.join(', ')}.`);
    // What the ARTIFACT does about it depends on the level — this line used to say
    // "The export stays clean — no overflow marker is printed", which was true only
    // while this path was hard-wired to strip everything. It reads the setting now,
    // so it has to report what it actually did.
    const marked = {
      // Deliberately hedged: at `reader` the export tags only the slides where the clip
      // actually CUT something readable or visible, so on a slide that overflows by
      // padding alone there is no tag and this warning is the whole signal. Saying "the
      // export marks the clipped slides" flatly would be the same overclaim in the
      // console that the pill itself was making on the page.
      reader: 'The export tags the ones that actually lose content with a "Content clipped" tag; a slide that overflows by padding alone is not tagged, so this warning is its only channel.',
      author: 'The export draws the full authoring signal (red ring, "Overflows" flag) on them.',
      off: 'The export stays clean — no overflow marker is printed, so this warning is the only channel.',
    }[OVERFLOW_MARKER.marker];
    console.warn(`    Fix ${n > 1 ? 'them' : 'it'} before delivering (trim content, or use a layout/fill that fits). ${marked}`);
  }
  // …and the slides that LOSE CONTENT WITHOUT overflowing the frame. Their own line,
  // because "exceeds the frame" is false for them and the fix is different.
  //
  // The two probes ask different questions (2026-07-30-overflow-marker-register.md §"The
  // two registers ask different questions"), and geometry is the one that can be blind:
  // `text-overflow: ellipsis` and `-webkit-line-clamp` truncate real copy with ZERO
  // spill past any box. Live instance: `premise.gallery.md` p3 ellipses 65px — 34% —
  // off the label "Advanced beginner", and every channel read it as fitting. The export
  // tags these for the reader; it was not TELLING the author, so the only person who
  // could fix it was the only person not informed. `overflow:check` reads this line
  // too, so the corpus ratchet counts them (HARD RULE #23 — a channel nothing reads is
  // not a channel).
  const { cuts: contentOnly, nearMiss } = await g(() => page.evaluate(({ ignoreSel, bearerSel, ccSrc, probeSrc, slidesSrc, clipSel, tol, floor }) => {
    const TOL = tol;
    const probeContentClipped = new Function('return (' + ccSrc + ')')();
    const probeSectionOverflow = new Function('return (' + probeSrc + ')')();
    const deckSlideSections = new Function('return (' + slidesSrc + ')')();
    const out = [];
    const near = [];
    deckSlideSections(document).forEach((s, i) => {
      const p = probeSectionOverflow(s, clipSel, TOL, ignoreSel);
      // HOW FAR past the frame, read off the SAME call rather than a second one at zero
      // tolerance. `scrollH` and `clientH` are not gated by TOL — the probe folds a
      // clipped cell's own overflow and the discovered boxes' spill into `scrollH`
      // whenever they are positive, and TOL only decides `over`, `overCells` and
      // `clipSuspect`. So the raw vertical excess is already in hand, and probing twice
      // per section on every export bought nothing.
      //
      // VERTICAL ONLY, and that is the honest scope: the width pair is not returned, so
      // a slide that spills sideways inside the budget is not named here. The axis that
      // cuts a chart off its stage is the one measured.
      const excess = p.scrollH - p.clientH;
      if (excess > floor && excess <= TOL) near.push({ slide: i + 1, px: Math.round(excess * 10) / 10 });
      if (p.over) return;                       // already on the frame line above
      if (!p.clipSuspect) return;               // nothing clips anything — skip the walk
      const c = probeContentClipped(s, ignoreSel, TOL, bearerSel);
      if (c.cut) out.push({ slide: i + 1, first: c.first, chromeOnly: !!c.chromeOnly });
    });
    return { cuts: out, nearMiss: near };
  }, { ignoreSel: IGNORED_CLIP_SELECTOR, bearerSel: IGNORED_BEARER_SELECTOR, ccSrc: CONTENT_CLIPPED_SRC, probeSrc: PROBE_SRC, slidesSrc: DECK_SLIDES_SRC, clipSel: CLIP_CELL_SELECTOR, tol: FRAME_TOLERANCE, floor: NEAR_MISS_FLOOR }), 'measure content cuts');
  if (contentOnly.length) {
    const n = contentOnly.length;
    console.warn(`  ⚠ CONTENT CLIPPED — ${n} slide${n > 1 ? 's' : ''} lose${n > 1 ? '' : 's'} content inside a box that clips, without exceeding the frame: page${n > 1 ? 's' : ''} ${contentOnly.map((o) => o.slide).join(', ')}.`);
    console.warn(`    First cut on each: ${contentOnly.map((o) => `p${o.slide} "${o.first}"`).join(', ')}.`);
    console.warn('    An ellipsis, a line-clamp or a sheared panel head loses text with no box overflow to see,');
    console.warn('    so the frame check above cannot report it. Shorten the copy or give that box more room.');
  }
  // THE FIT VERDICT, machine-readable, for the one reader that has to agree with the lines above exactly:
  // tools/fit-grace.js, which re-renders a clipped slide under `claim-quiet` and `claim-hero` and suggests the smallest
  // claim that fits (engineering/decisions/2026-11-20-coda-and-marp-parity.md §9). It reads THIS verdict rather than
  // probing again; where the engine split a slide, it re-checks each candidate at the deck's own `fit:` level so it
  // answers only a warning the export gave (fit-grace.js `plan`). A cut that is entirely inside the
  // running footer is listed apart: a claim that drops the footer would "fix" it without fitting anything.
  if (process.env.LATTICE_FIT_REPORT) {
    fs.writeFileSync(process.env.LATTICE_FIT_REPORT, JSON.stringify({
      pages: await g(() => page.evaluate((src) => new Function('return (' + src + ')')()(document).length, DECK_SLIDES_SRC), 'count pages'),
      overflow: overflowing,
      clipped: contentOnly.filter((o) => !o.chromeOnly).map((o) => o.slide),
      footerOnly: contentOnly.filter((o) => o.chromeOnly).map((o) => o.slide),
    }));
  }
  // GRACE: for the slides above that clip, the smallest `claim` that makes them fit, checked by rendering them again
  // (lib/cli/fit-grace.js). Only when a slide's BODY clips (a footer-only cut is not a claim's to fix), only for a
  // Markdown deck on disk, and never inside the check's own renders (`LATTICE_FIT_GRACE=off` turns it off).
  // Not under CI (owner, D3 on #3362): a CI render of a deck that clips on purpose paid ~1.75x for advice nobody reads.
  if ((overflowing.length || contentOnly.some((o) => !o.chromeOnly)) && process.env.LATTICE_FIT_GRACE !== 'off' && !flags['no-grace'] && !require('./lib/cli/fit-grace.js').inCI(process.env)
    && !process.env.LATTICE_FIT_REPORT && mdFile && mdFile !== '-' && !LATTICE_INPUT) {
    try {
      const grace = require('./lib/cli/fit-grace.js');
      // Rendered next to the deck so its local images and stylesheets resolve as they did here, with the same sheet.
      // Every option that changes layout is forwarded (`layoutArgs`: --size, --packages, the plugin switches, --no-split,
      // --css), and the verdict printed above is handed over, so the advice answers that warning on that render.
      const graceArgs = grace.layoutArgs(process.argv.slice(2));
      if (positional[1]?.endsWith('.css') && !graceArgs.includes('--css')) graceArgs.push('--css', path.resolve(cssFile));
      const exportVerdict = {
        pages: await g(() => page.evaluate((src) => new Function('return (' + src + ')')()(document).length, DECK_SLIDES_SRC), 'count pages'),
        overflow: overflowing,
        clipped: contentOnly.filter((o) => !o.chromeOnly).map((o) => o.slide),
        footerOnly: contentOnly.filter((o) => o.chromeOnly).map((o) => o.slide),
      };
      const p = grace.plan(exportedDeckText(), { palette: paletteArg || null, dir: path.dirname(path.resolve(mdFile)), args: graceArgs, exportVerdict });
      for (const line of grace.describe(p)) console.warn(line);
    } catch (e) {
      console.warn(`  ↳ grace: not checked (${e.message.split('\n')[0]}).`);
    }
  }
  // …and the band the two lines above CANNOT see, said out loud rather than left
  // silent (#2252, HARD RULE #23 — "not measured" is an honest answer, a quiet pass
  // is not; the same argument as the TYPE FLOOR line further up).
  //
  // Both verdicts are read against a noise budget of FRAME_TOLERANCE layout px, so a
  // slide that paints up to that far outside a box passes every channel while the box
  // — `.cell-stage` is `overflow: clip` — genuinely cuts it. Measured on a probe deck:
  // a gantt forced 12px past its stage prints nothing, 13px prints the frame warning.
  // #2252 found a real one at 10.2px, and a sweep of all 335 shipped decks found 18
  // slides across 12 decks losing BODY content IN THIS BAND with nothing said. (The
  // corpus-wide figure is larger and is a different claim: 27 silent cuts across 20
  // decks, 26 of them body. 18 of those 27 sit at or above this advisory's floor, so
  // it names them; the other nine sit below it and stay silent. Do not merge the two
  // numbers — and note the first draft of this very sentence said "most of those sit
  // below the floor", which inverts the ratio it is standing next to.)
  //
  // This is an ADVISORY, not a verdict: no class is stamped, no marker is drawn, the
  // exit code does not move, and `overflow:check`'s ratchet is untouched. The gate
  // that DOES adjudicate this band is `check:chart-fit`, which compares painted boxes
  // against the stage with 1.5px of slack instead of asking the export.
  //
  // WORDING IS LOAD-BEARING: `tools/check-overflow-corpus.js` harvests pages with
  // /OVERFLOW[^\n]*?pages? ([\d,\s]+)/ and the CONTENT CLIPPED twin, matching the
  // FIRST hit anywhere in the buffer. Neither literal may appear on the page line
  // below or this advisory would hijack the ratchet's page list.
  // `test/unit/export/near-miss-advisory.test.js` pins that.
  if (nearMiss.length) {
    const reported = new Set([...overflowing, ...contentOnly.map((o) => o.slide)]);
    const quiet = nearMiss.filter((o) => !reported.has(o.slide));
    if (quiet.length) {
      // The TEXT lives in the kernel (`formatNearMissAdvisory`), not here. A guard on
      // an inline template literal cannot see what the literal renders to — proved by
      // mutation, see that function's docblock — so the wording that three harvesters
      // key on has to be something a test can call and read.
      for (const line of formatNearMissAdvisory(quiet)) console.warn(line);
    }
  }
  // …and the CHART LABELS the family declined to paint. A third question again: the
  // box fits, nothing is clipped, and the name was never emitted — so neither probe
  // above can see it. The family drops a name on purpose in two places
  // (`placeLabels`' hide-overlap, the category gap-cull) and both calls are right:
  // two overprinted names are not one readable name plus one lost, they are two lost.
  // What was wrong is that they were SILENT, so an author could publish a chart
  // missing a row and never learn it (#2171). Nothing is lost from the ARTIFACT — the
  // name still rides `data-label` on the mark, the mark-detail popover and the
  // speaker note — which is exactly why the picture can lose it unnoticed.
  //
  // The transform stamps `data-label-drops` on the `.chart-body` it builds, so this
  // reads a fact the render already recorded rather than re-deriving it here. That
  // matters more than the convenience: a probe that re-measured "how many names SHOULD
  // be painted" would be a second implementation of the layout's own decision, and it
  // would disagree with the producer the first time either moved.
  const labelDrops = await g(() => page.evaluate((slidesSrc) => {
    const deckSlideSections = new Function('return (' + slidesSrc + ')')();
    const out = [];
    deckSlideSections(document).forEach((sec, i) => {
      for (const body of sec.querySelectorAll('[data-label-drops]')) {
        out.push({
          slide: i + 1,
          component: body.getAttribute('data-label-drops-component') || 'chart',
          raw: body.getAttribute('data-label-drops') || '',
        });
      }
    });
    return out;
  }, DECK_SLIDES_SRC), 'measure chart label drops');
  if (labelDrops.length) {
    const decoded = labelDrops.map((d) => ({ ...d, drops: decodeLabelDrops(d.raw) }));
    const total = decoded.reduce((t, d) => t + d.drops.length, 0);
    const n = decoded.length;
    console.warn(`  ⚠ CHART LABELS DROPPED — ${total} name${total > 1 ? 's' : ''} ${total > 1 ? 'are' : 'is'} not painted in full on ${n} chart${n > 1 ? 's' : ''}: ` +
      decoded.map((d) => `page ${d.slide} (${d.component})`).join(', ') + '.');
    // NAME THEM. "3 labels dropped on page 7" sends the author back to count; the
    // names are the whole point of the channel, and they are what the reader of the
    // slide will never see. Capped per chart so a twenty-row cull does not bury the
    // rest of the run — the count above stays exact.
    for (const d of decoded) {
      const shown = d.drops.slice(0, 6);
      const more = d.drops.length - shown.length;
      console.warn(`    page ${d.slide}: ${shown.map((x) => `"${x.label}" (${x.reason})`).join(', ')}${more > 0 ? `, and ${more} more` : ''}.`);
    }
    console.warn('    `overlap` — no position clears the neighbors, so the name was dropped rather than printed');
    console.warn('    through one; `pitch` — the rows sit closer together than one line of type; `density` — the');
    console.warn('    chart carries more items than it labels at all, so EVERY name is off; `pack` — the word');
    console.warn('    cloud could not seat the word anywhere on its spiral; `truncate` — the name is painted cut');
    console.warn('    short (`F…`, or a word split across two lines), so the reader cannot match it to its mark.');
    console.warn('    Fewer items, shorter names, or split the chart across two slides.');
    // The recoverability line is PER REASON, because it is not true of all of them.
    // A `pack` word is gone from the artifact outright — `packCloud` returns only the
    // placed words and the SVG <desc> is built from that return — so telling its
    // author the name is still in the mark detail and the notes is simply false, and
    // false in the direction that stops them acting on the warning.
    const packed = decoded.some((d) => d.drops.some((x) => x.reason === 'pack'));
    const other = decoded.some((d) => d.drops.some((x) => x.reason !== 'pack'));
    if (other) {
      console.warn('    For every reason but `pack` the name is still in the artifact (mark detail, speaker notes,');
      console.warn('    the SVG description) — only the picture loses it.');
    }
    if (packed) {
      console.warn('    A `pack` word is GONE FROM THE ARTIFACT, not just the picture: it reaches no mark detail,');
      console.warn('    no speaker note and no SVG description, so a screen reader loses it too. Fix those first.');
    }
  }
  // …and the chart LABELS that print across a mark. A fourth question: the box fits, the type
  // clears the floor, every name is painted — and one prints straight through the bar of the row
  // above (a 20-row bullet pane). `probeLabelOverprint` (lib/core/overflow-probe.js) counts a label
  // whose glyphs cross a data mark's edge (a bar, point or wedge) or another label; one wholly
  // inside a mark is an in-mark label, and fine.
  // Stderr only, like the drops line above: it changes no exported byte at any marker level.
  const overprint = await g(() => page.evaluate(({ slidesSrc, overprintSrc }) => {
    const deckSlideSections = new Function('return (' + slidesSrc + ')')();
    const probeLabelOverprint = new Function('return (' + overprintSrc + ')')();
    const out = [];
    deckSlideSections(document).forEach((sec, i) => {
      const r = probeLabelOverprint(sec, 1);
      if (r && r.count) out.push({ slide: i + 1, ...r });
    });
    return out;
  }, { slidesSrc: DECK_SLIDES_SRC, overprintSrc: OVERPRINT_SRC }), 'measure chart label overprint');
  if (overprint.length) {
    const total = overprint.reduce((t, o) => t + o.count, 0);
    const n = overprint.length;
    console.warn(`  ⚠ CHART LABELS OVERPRINT — ${total} label${total > 1 ? 's' : ''} print${total > 1 ? '' : 's'} across a mark or another label on ${n} slide${n > 1 ? 's' : ''}: ` +
      overprint.map((o) => `page ${o.slide} (${o.count})`).join(', ') + '.');
    // The first label on its own line, so an author's label text ("page 7 revenue") never sits on
    // the headline line the calibration rig reads pages from.
    for (const o of overprint) console.warn(`    page ${o.slide}: first "${o.first}".`);
    console.warn('    A label crosses the edge of a bar, point or wedge it does not sit inside, or prints over another');
    console.warn('    label — usually rows squeezed until names print over their neighbors. Fewer items, a larger box,');
    console.warn('    or split the chart.');
  }
  // Strip the authoring-only overflow signal before exporting. The injected
  // watcher (and base.modifiers.css) draw a loud red ring + "OVERFLOWS" tab on
  // any `.overflow` section — invaluable while authoring in the live preview,
  // but a red box in front of a board is worse than the silent clip that
  // overflow:hidden already applies. The author is warned on stderr at EVERY level;
  // what the artifact shows is the `overflow-marker` setting's job, resolved above.
  // (Tab visibility keys on `.clip-marked`, not on `.overflow` — a slide can cut content
  // without overflowing — so `off` has to clear THAT class or the pill survives the strip.)
  // `off` clears the ring so the deliverable carries no marker at all — the stderr warning
  // above is then the author's only channel, which is why `off` is never a standing default.
  // Below `author` the type-floor alarm goes too. One function for this host and the
  // Studio's Webpage export (lib/core/resolve-overflow-marker.js `stripMarkerForLevel`).
  const level = OVERFLOW_MARKER.marker;
  await g(() => page.evaluate(stripMarkerForLevel, level), 'apply overflow marker level');

  // ── Rough ink — the sketch finish's drawn lines ──────────────────────────
  // Measure in the page → generate in Node → paint back in the page. Rough.js
  // never enters the browser context on this path: `pathsForPlan` is a plain
  // `require` here, so there is no 28KB script to inject per render and no
  // second copy of the library to keep in step with the runtime's.
  //
  // POSITION IS LOAD-BEARING, and it is pinned between two things:
  //   · AFTER every overflow/clip probe above. The overlay is an absolutely
  //     positioned child of `<section>` whose frame paths deliberately
  //     overshoot the slide box; a probe that ran after it would read that
  //     overshoot as content spilling the frame and flag a red ring on a
  //     perfectly fine slide.
  //   · BEFORE the player bake below. The player ships no runtime (it strips
  //     every inline script), so whatever the DOM holds at this instant is
  //     what a shared `--player` file shows forever. Painting after the bake
  //     would give the PDF its ink and the player none — the same class of
  //     split-path bug the overflow marker had before it moved here.
  const inkPlans = await g(() => page.evaluate(({ structures, measureSrc }) => {
    const measure = new Function('return (' + measureSrc + ')')();
    return measure(structures);
  }, { structures: ROUGH_INK_STRUCTURES, measureSrc: MEASURE_ROUGH_INK_SRC }), 'measure rough ink');
  if (inkPlans.length) {
    // Wrapped, and deliberately: the ink is DECORATION. A finish that cannot
    // draw a wobbly line must never take a whole export down with it — the
    // deck still renders, the CSS fallback still draws rules, and the author
    // gets a warning instead of a stack trace where a PDF should have been.
    // `shiftPath` in particular throws by design on a path command it cannot
    // translate, which is the right call for a bug report and the wrong one
    // for someone's board pack.
    try {
      const bySection = new Map();
      for (const plan of inkPlans) {
        const paths = pathsForPlan(plan);
        if (!paths.length) continue;
        const prev = bySection.get(plan.sectionIndex);
        if (prev) prev.push(...paths);
        else bySection.set(plan.sectionIndex, paths.slice());
      }
      const paints = [...bySection].map(([sectionIndex, paths]) => ({ sectionIndex, paths }));
      await g(() => page.evaluate(({ p, paintSrc }) => {
        const paint = new Function('return (' + paintSrc + ')')();
        paint(p);
      }, { p: paints, paintSrc: PAINT_ROUGH_INK_SRC }), 'paint rough ink');
    } catch (e) {
      console.warn(`  ⚠ sketch ink skipped — ${e?.message ? e.message : e}`);
      console.warn('    The slides render with the CSS fallback rules instead of drawn strokes.');
    }
  }

  // WHAT DECK SCRIPT STILL OWES, read at the last moment the page is still the page —
  // after every navigation, auto-split pass and in-page paint, before the player bake
  // and the raster freeze it. Anything still outstanding here does not make it into the
  // artifact, and the export says so rather than shipping a hole at exit 0 (#1792).
  //
  // SKIPPED for a plain `.html` deliverable, and that is not laziness: the sidecar is
  // written from the rendered HTML with the deck's `<script>` intact, so the recipient's
  // browser runs the timer and nothing is lost. `--player` is the exception inside the
  // exception — it strips every inline script from the doc it ships — so it warns.
  if (OUT_FORMAT !== 'html' || PLAYER) {
    const deferral = await g(() => page.evaluate(`(${READ_AUTHOR_DEFERRAL_PROBE_SRC})()`), 'read author-deferral probe');
    if (!QUIET) {
      for (const line of formatAuthorDeferralWarning(deferral?.pending)) console.warn(line);
    }
  }
  // Bake the player's DOM NOW — after the level above is applied, before the raster's
  // SVG-image swap mutates the page. One capture carries two things:
  //
  //   · THE OVERFLOW MARKER. The player ships no runtime (player-core.mjs drops every
  //     inline script from this doc — "authoring watcher etc."), so whatever the marker
  //     looks like at this instant is what the shared file shows forever. The old base
  //     was the PRE-BROWSER static render, which no watcher had ever touched — so
  //     `--player` was silently equal to `off` at every level, a second export path
  //     that ignored the setting. That is precisely the failure the settings block
  //     exists to prevent (lib/core/export-settings.js).
  //   · DYNAMIC COMPONENTS. `state-chart` and `function-plot` (inline scripts) draw their SVGs in the BROWSER at load, so the player ships
  //     baked static SVG (§A2b) rather than a dead script it would strip, leaving the
  //     diagram blank. This used to be its own earlier capture; taking it here instead
  //     also makes it survive an autosplit re-render.
  //
  // Never fail-hard: a failed capture falls back to the clean static render, which is
  // exactly the behavior that shipped before.
  //
  // `--read` TAKES THE SAME CAPTURE, and for the same reason one level along: its article is
  // projected from the slide DOM, and an un-baked Mermaid diagram reaches that projection as
  // a `<foreignObject>` the sanitizer then strips — so the article showed empty boxes with
  // arrows and no words at all, where `--player` showed the drawing. Measured on a
  // three-slide deck with one `graph LR`: 0 occurrences of a node's label text in the
  // `--read` article against 2 in the player. The bake is the whole difference, and it was
  // gated on `PLAYER` alone.
  if (PLAYER || READ_VIEW) {
    try {
      if (hasStateChart || hasHydratedPlugins || hasFlowchart) {
        // Through the render guard like every other page call in this file: a CDP
        // response that never arrives would otherwise hang to the outer CI timeout
        // instead of failing fast into the hardened retry (lib/engine/render-guard.js).
        // The old capture was unguarded too, but it ran only for dynamic-component
        // decks; this one runs for EVERY --player render, on the largest DOMs the
        // tool serializes, so the unguarded window is no longer narrow.
        await g(() => page.evaluate(() => new Promise((r) => setTimeout(r, 200))), 'player capture: settle inflaters');
        await awaitPluginFigures(' (player capture)');
      }
      // Bake every Mermaid diagram into a SELF-STYLED svg with native <text> labels
      // before the clone. The player sanitizes its slide DOM, and that sanitizer bars
      // two things a Mermaid svg leans on: its own injected `<style>` (all of mermaid's
      // type + paint) and `<foreignObject>` (EVERY node/edge/cluster label — HTML
      // smuggled into the SVG namespace, the mXSS shape we keep shut). So an unbaked
      // diagram reached the shared file as shapes and arrows with no words at all.
      // `flattenSvgStyles` resolves the computed paint/type inline and rewrites the
      // labels as <text>, leaving nothing for the sanitizer to take.
      //
      // CHARTS are deliberately NOT flattened: they are token-driven, the player ships
      // the deck CSS that drives them, and freezing their computed colors here would
      // pin them to the export-time scheme — killing the player's own dark/light toggle
      // and the Read·Article re-host's `figure.chart-frame` recolor. Mermaid has no
      // such dependency (it bakes its colors at render time either way).
      const { flattenSvgStyles: flattenPlayerSvg } = require('./lib/plugins/chart-family/shared/standalone-svg.js');
      await g(() => page.evaluate(`window.__flattenSvgStyles = ${flattenPlayerSvg.toString()};`), 'player capture: inject svg flattener');
      // The motion roles the live runtime writes on every drawn diagram. The CLI's diagrams come
      // from a plugin's bake, not the runtime, so they arrive untagged; tagging the baked copy here
      // is what lets a `motion: on` deck animate its diagrams in the player too. Each bake that
      // draws figures publishes its own tagger (`ctx.state.motionTagger`, lib/plugins/host-bake.js),
      // so this names no plugin. Closure-free for the same reason the flattener is.
      // Only plain functions: each is injected as its own source text, and a value that is not one would
      // run as arbitrary code in the capture page or break the injected array.
      const motionTaggers = [...BAKE_CONTEXTS.values()].map((c) => c.state.motionTagger).filter((f) => typeof f === 'function');
      await g(() => page.evaluate(`window.__motionTaggers = [${motionTaggers.map((f) => f.toString()).join(', ')}];`), 'player capture: inject diagram motion taggers');
      const baked = await g(() => page.evaluate(() => {
        // Clone — never mutate the live page; the raster below still needs it.
        const root = document.documentElement.cloneNode(true);
        const SEL = '[data-lattice-figure] > svg'; // the host's drawn-figure marker (bake and pass alike)
        const live = document.querySelectorAll(SEL);
        const copies = root.querySelectorAll(SEL);
        let unbaked = 0;
        for (let i = 0; i < live.length && i < copies.length; i++) {
          // Per-diagram try: one un-flattenable svg keeps its (unbaked) self rather
          // than costing the whole capture. COUNTED, not swallowed — an unbaked svg
          // keeps its <foreignObject>, the player's sanitizer strips it, and the
          // diagram ships as shapes with no words: precisely the defect this bake
          // exists to prevent. Silence there is indistinguishable from success.
          try {
            const flat = window.__flattenSvgStyles(live[i], window, { foreignObjectLabels: 'text' });
            // Its own try: a tagging failure costs only the motion, never the bake it rides on.
            for (const tag of window.__motionTaggers) {
              try { tag(flat); } catch (_t) { /* ships as a still */ }
            }
            copies[i].replaceWith(flat);
          } catch (_e) { unbaked++; }
        }
        return { html: `<!DOCTYPE html>\n${root.outerHTML}`, unbaked, total: live.length };
      }), 'player capture: serialize baked DOM');
      inflatedDocHtml = baked.html;
      if (baked.unbaked) {
        console.warn(
          `  WARNING: ${baked.unbaked}/${baked.total} diagram(s) could not be baked for ${PLAYER ? 'the player' : 'the reading article'}; ` +
            'they will ship without their labels.'
        );
      }
    } catch (_e) { inflatedDocHtml = null; /* fall back to the static render */ }
  }
  // SQUARE THE CORNER for a target that cannot hold it — BEFORE any capture, so the
  // clip is never applied rather than applied and then undone. Undoing it downstream
  // (resetting border-radius on a clone, say) is what left the two exporters disagreeing:
  // `clip-path` does the real rounding here, `border-radius` only rides along for
  // consumers to read back, so a reset that names one and not the other flattens nothing.
  // Evicting the token is the whole fix, and it covers a per-slide `_class: slide-corners-rounded`
  // opt-in for free — that is the same token, on the same element.
  //
  // This runs IN THE PAGE, not on the emitted HTML, and that is deliberate: the `.html`
  // sidecar written alongside every non-html output is a LIVE document, which CAN hold the
  // corner. Stripping the markup would wrongly square it. Squaring the DOM squares only
  // the pixels we are about to flatten. See lib/core/corner-export-capability.mjs.
  // `squareNow` also tells us whether this deck is rounded AT ALL, which decides
  // `omitBackground` below. A square deck must stay BYTE-IDENTICAL: it stamps no token
  // today, and asking for an alpha channel it has no hole to put in would rewrite every
  // existing PNG export for nothing.
  // THE PAGE-PER-STEP EXPORT (--steps). Here, on the SETTLED page: every mark (page number, rail, divider k/N,
  // agenda references) is already drawn, so the copies carry their slide's marks and no count sees them (S3). The
  // painter (lib/core/step-state.mjs, every Present surface's) and the expansion (lib/core/step-pages.mjs), inlined. The
  // HTML string is expanded by the same rule into `pagedDocHtml`, for the PDF note annotations only (see below).
  // A .html export walks the steps live in Present, so it is left whole.
  let STEP_COUNTS = null;
  // The expanded document, for the readers that count PRINTED pages (the PDF's note annotations). Every other reader
  // keeps `cleanDocHtml`, one section per slide: the --fluid sidecar, captions and narration describe the deck a person
  // presents, where a stepping slide is one slide that Present walks (the inversion, 2026-11-10: reassigning
  // `cleanDocHtml` shipped the copies in the sidecar and bound say: lines to step pages).
  let pagedDocHtml = null;
  if (STEP_PAGES && OUT_FORMAT === 'html' && !QUIET) console.log('  Steps: --steps adds nothing to a .html export; Present walks the steps live');
  if (STEP_PAGES && OUT_FORMAT !== 'html') {
    const { expandStepPages } = await import('./lib/core/step-pages.mjs');
    const { applyStepAt } = await import('./lib/core/step-state.mjs');
    STEP_COUNTS = await g(() => page.evaluate(`(${expandStepPages.toString()})(document, ${applyStepAt.toString()})`), 'expand step pages');
    const extra = (STEP_COUNTS || []).reduce((a, n) => a + n - 1, 0);
    if (extra) pagedDocHtml = require('./lib/core/step-rescope').expandStepPagesHtml(cleanDocHtml);
    if (!QUIET) console.log(extra ? `  Steps: ${extra} step page${extra === 1 ? '' : 's'} added (--steps)` : '  Steps: no slide in this deck walks in steps; --steps adds nothing');
  }
  // A list keyed by top-level slide (descriptions) follows the expansion: each step page carries its slide's entry. Only
  // when the list is one entry per slide; otherwise it is left as it was. Notes go per PRINTED page from the expanded
  // document instead (`notesPerRenderedPage(pagedDocHtml)`, as the PDF does), which also holds on a split deck, where
  // the per-slide list and the pages differ in length (the inversion, 2026-11-10).
  const byStepPages = (list) => (STEP_COUNTS && Array.isArray(list) && list.length === STEP_COUNTS.length ? list.flatMap((v, i) => Array(STEP_COUNTS[i]).fill(v)) : list);
  const roundedSlides = await g(() => page.evaluate((squareNow) => {
    const hit = document.querySelectorAll('section.slide-corners-rounded');
    if (squareNow) for (const s of hit) s.classList.remove('slide-corners-rounded');
    return hit.length;
  }, !CORNER_SURVIVES), 'resolve corners for the export target');
  if (roundedSlides && !CORNER_SURVIVES && !QUIET) {
    // Say which of the two reasons applies. `isFlatExportTarget` is the kernel's whole
    // point of having two lists rather than one: a MEASURED flat format and a target
    // nobody ever classified both square, but only the first is a fact about the format.
    // Claiming "a .avif cannot carry a transparent corner" would be asserting a
    // measurement that was never taken — the corner squared because the target is
    // unknown and unknown fails safe, which is a different sentence and a fixable state.
    const why = isFlatExportTarget(CORNER_TARGET)
      ? `a .${CORNER_TARGET} cannot carry a transparent corner`
      : `.${CORNER_TARGET} is not a classified export target, so the corner squares to be safe (lib/core/corner-export-capability.mjs)`;
    console.log(`  Corners: squared on ${roundedSlides} slide${roundedSlides === 1 ? '' : 's'} — ${why}.`);
  }
  // A rounded deck into an alpha-capable raster: let the corner be a real hole. Puppeteer
  // paints an opaque white default canvas unless told otherwise, which is exactly the
  // pale-notch artifact — the corner LOOKS clipped but ships white. Scoped to rounded
  // decks so a square deck's bytes do not move.
  const OMIT_BG = CORNER_SURVIVES && roundedSlides > 0 && OUT_FORMAT !== 'html';
  // CAPTION PROJECTION — here, and the position is the whole point. It needs a live
  // Chromium (see projectDeckSpeechFromHtml), and every branch below closes the browser
  // the moment it has its pixels: the vector PDF closes right after `page.pdf()`, the
  // raster PDF after its screenshots, image-set after reading the slide titles, .html
  // after the page count, PNG/PPTX after their loop. `writeCaptionsSidecar`, at the tail
  // of this function, runs after ALL of them — which is why the projection is hoisted to
  // the last point where all five branches still have a browser rather than left at its
  // consumer. It is also ahead of the SVG rasterization below, so the scratch page it
  // opens is not competing with the 2x raster twins for /dev/shm.
  // `cleanDocHtml` is final here: the Fit-Spine split and the rails pass both rewrite it,
  // and both have run by this line.
  const captionScript = CAPTIONS || (NARRATE && PLAYER) ? await projectDeckSpeechFromHtml(cleanDocHtml, browser, g) : [];

  // Rasterize SVG <img>/background images before printing the VECTOR pdf: the
  // clipped/cropped placements Chromium prints for them emit shading-pattern /
  // transparency-group constructs that iOS Quartz viewers partially render or
  // drop outright (#690). A 2x raster twin (a plain image XObject — the
  // universally supported construct) is what fixed the gallery in #681; this
  // applies the same remedy at export time, for any deck. Inline <svg>
  // (Mermaid, charts, logo marks) is untouched — it prints through the page's
  // normal paint path and stays vector. Opt out with --keep-vector-images.
  // The raster paths (PPTX/PNG/--raster) screenshot pixels anyway, so skip.
  // THE SHARED WRITER (lib/core/pdf-compose) composes the PDF in this page, with the same
  // code as the Studio's Export to PDF; Chrome's printer is the fallback (--chrome-pdf, or
  // the writer could not run). The SVG-image twins below serve both: the shared writer
  // embeds a raster image at its own resolution, and an SVG image is not one until twinned.
  let composed = null;
  if (OUT_FORMAT === 'pdf' && !RASTER_PDF && !KEEP_VECTOR_IMAGES) {
    const swapped = await rasterizeSvgImagesInPage(browser, g, page);
    if (swapped && !QUIET) {
      console.log(`  SVG images: ${swapped} reference${swapped > 1 ? 's' : ''} rasterized at 2x for PDF portability (--keep-vector-images keeps vectors)`);
    }
  }
  if (OUT_FORMAT === 'pdf' && !RASTER_PDF && !PAPER_FIT && !CHROME_PDF) {
    composed = await composePdfInPage(g, page);
  }

  if (OUT_FORMAT === 'pdf' && !RASTER_PDF && !PAPER_FIT) {
    // Render to a buffer (no `path`) so we can post-process before writing: the
    // speaker notes are attached as per-page PDF text annotations.
    const pdfBytes = composed || await g(() => page.pdf({
      width: `${slideW}px`, height: `${slideH}px`,
      printBackground: true,
      preferCSSPageSize: true
    }), 'print pdf');
    await closeBrowser();
    // Bind notes to the RENDERED pages, not the authored slides — a split run has more
    // of the former than the latter, and the length guard inside would otherwise drop
    // every annotation in the deck (see notesPerRenderedPage).
    const pageNotes = notesPerRenderedPage(pagedDocHtml || cleanDocHtml, exportedNotes, { handout: true });
    let finalBytes = await setPdfAuthor(await embedNotesInPdf(pdfBytes, pageNotes));
    finalBytes = await applyPresentMode(finalBytes);
    finalBytes = await embedSourceInPdf(finalBytes);
    finalBytes = await embedLatticeInPdf(finalBytes);
    fs.writeFileSync(outFile, pinPdfTimestamps(finalBytes).bytes);
    const noteCount = materializedNotes.filter(Boolean).length;
    if (!QUIET) {
      const tags = [];
      if (noteCount) tags.push(`${noteCount} slide${noteCount > 1 ? 's' : ''} with speaker notes`);
      if (PRESENT) tags.push('presentation mode');
      if (EMBED_SOURCE) tags.push('source embedded');
      if (REOPENABLE) tags.push('re-openable in Lattice');
      console.log(`PDF: ${outFile}${tags.length ? ` (${tags.join(', ')})` : ''}${sizeNote(outFile)}`);
    }
    warnShippedNotes('PDF', { carriesSource: EMBED_SOURCE || REOPENABLE });
    if (NOTES_SIDECAR) writeNotesSidecar(outFile, exportedNotes);
  } else if (OUT_FORMAT === 'pdf') {
    // Image-per-page PDF. Two triggers land here:
    //   · --raster: one FULL-BLEED slide image per slide-sized page (max-compat sharing).
    //   · --paper/--orientation: each slide fit + centered on a standard SHEET (Letter/Legal/
    //     A4) via the shared print kernel — the reliable paper-fit path. (The vector page.pdf
    //     path can't reliably paginate a scaled deck onto a larger sheet: Chromium drops the
    //     per-slide page break once a slide no longer fills the page, packing 2-up in portrait.
    //     Rasterize + place, exactly like the Studio Print drawer, so every sheet is correct.)
    // The pdf-lib post-passes (notes / present / source) run on the assembled document.
    let paperSheet = null;
    if (PAPER_FIT) {
      const { resolvePrintSheet } = require('./lib/core/print-sheet.mjs');
      paperSheet = resolvePrintSheet(slideW, slideH, { paper: PAPER, orientation: ORIENTATION });
    }
    const handles = await g(() => page.$$('section[data-lattice-slide]'), 'collect slide handles');
    const jpegBuffers = [];
    const rasterCam = await slideCameraFor(page);
    for (const [i, h] of handles.entries()) {
      jpegBuffers.push(await g(() => (rasterCam ? rasterCam.shoot(i, { type: 'jpeg', quality: 95, opaque: true }) : h.screenshot({ type: 'jpeg', quality: 95 })), 'screenshot slide'));
    }
    await closeBrowser();
    let finalBytes = await setPdfAuthor(await assembleRasterPdf(jpegBuffers, paperSheet));
    finalBytes = await embedNotesInPdf(finalBytes, notesPerRenderedPage(pagedDocHtml || cleanDocHtml, exportedNotes, { handout: true }));
    finalBytes = await applyPresentMode(finalBytes);
    finalBytes = await embedSourceInPdf(finalBytes);
    finalBytes = await embedLatticeInPdf(finalBytes);
    fs.writeFileSync(outFile, pinPdfTimestamps(finalBytes).bytes);
    // materializedNotes, NOT slideNotes — see the sidecar write below. Counting the
    // unstripped array made this line claim "3 slides with speaker notes" on a run that
    // had just stripped all three, which reads as reassurance that the flag did nothing.
    const noteCount = materializedNotes.filter(Boolean).length;
    if (!QUIET) {
      const tags = [];
      if (paperSheet) {
        const label = { letter: 'US Letter', legal: 'US Legal', a4: 'A4' }[paperSheet.paper];
        tags.push(`${label} ${paperSheet.orientation}, ${jpegBuffers.length} page${jpegBuffers.length > 1 ? 's' : ''}, slide fit to page`);
      } else {
        tags.push(`raster, ${jpegBuffers.length} page${jpegBuffers.length > 1 ? 's' : ''}`);
      }
      if (noteCount) tags.push(`${noteCount} slide${noteCount > 1 ? 's' : ''} with speaker notes`);
      if (PRESENT) tags.push('presentation mode');
      if (EMBED_SOURCE) tags.push('source embedded');
      if (REOPENABLE) tags.push('re-openable in Lattice');
      console.log(`PDF: ${outFile} (${tags.join(', ')})${sizeNote(outFile)}`);
    }
    warnShippedNotes('PDF', { carriesSource: EMBED_SOURCE || REOPENABLE });
    // materializedNotes, NOT slideNotes — the same rule the vector-PDF path above and the
    // HTML path below already follow. `--raster` / `--paper` land here instead, so handing
    // this sidecar the unstripped array shipped the notes the flag exists to remove.
    if (NOTES_SIDECAR) writeNotesSidecar(outFile, exportedNotes);
  } else if (OUT_FORMAT === 'imageset') {
    // IMAGE SET (.zip): one raster per slide in the chosen format, opt-in thumbnails,
    // and opt-in standalone chart/diagram SVGs — packed via the SHARED image-set kernel
    // (lib/export/image-set.js), the same contract the Studio's "Images" export uses.
    const fmt = IMAGE_SET_OPTS.format;
    const shot = fmt === 'png' ? { type: 'png' } : { type: fmt, quality: IMAGE_SET_OPTS.quality };
    // png/webp carry the rounded corner as real transparency; jpeg has no alpha channel
    // and was squared before this point, so it never reaches here wanting one.
    if (OMIT_BG) shot.omitBackground = true;

    // (1) Full-fidelity raster, one per slide, at the resolved `--image-size` scale. Taken
    // FIRST, before any SVG-look re-styling below, so the slides keep the export color mode.
    const handles = await g(() => page.$$('section[data-lattice-slide]'), 'collect slide handles');
    if (handles.length === 0) {
      await closeBrowser();
      console.error(`error: the deck rendered no slides — nothing to write to ${outFile}.`);
      process.exit(1);
    }
    // The scheme the slides are ACTUALLY in (so the manifest self-describes, and a matching SVG
    // look needs no re-style). A forced mode wins: `--print`, `--image-mode print` and
    // `--image-mode light|dark` write `color-mode:` into the deck (FORCED_COLOR_MODE). Dark is
    // forced only with a `-dark` companion, so a light-only palette under `--image-mode dark`
    // falls through to its palette name and correctly reads 'light'.
    const resolvedScheme = FORCED_COLOR_MODE
      || (/-dark$/.test(paletteName) ? 'dark' : 'light');
    let effectiveSvgBackground = IMAGE_SET_OPTS.svgBackground;
    const images = [];
    const setCam = await slideCameraFor(page);
    const setShot = (i, h) => (setCam ? setCam.shoot(i, { type: fmt, quality: IMAGE_SET_OPTS.quality, opaque: !OMIT_BG }) : h.screenshot(shot));
    for (const [i, h] of handles.entries()) {
      images.push(await g(() => setShot(i, h), 'screenshot slide'));
    }

    // (2) Thumbnails — re-raster the same sections at a small device scale (thumbWidth
    // ÷ slideW). deviceScaleFactor changes only the pixel density, never the layout, so
    // the thumbnail is a faithful shrink of the full image.
    const thumbs = [];
    if (IMAGE_SET_OPTS.thumbnails) {
      const thumbScale = resolveThumbScale(IMAGE_SET_OPTS.thumbWidth, slideW, rasterScale);
      await g(() => page.setViewport({ width: slideW, height: slideH, deviceScaleFactor: thumbScale }), 'set thumb viewport');
      const thumbHandles = await g(() => page.$$('section[data-lattice-slide]'), 'collect thumb handles');
      for (const [i, h] of thumbHandles.entries()) {
        thumbs.push(await g(() => setShot(i, h), 'screenshot thumb'));
      }
    }

    // (3) Standalone vector assets — LAST, because the SVG "look" may re-style the page (a
    // print class, or a light/dark palette) so a chart/diagram exports in its own look even
    // when the slides are a different color mode. The slide + thumbnail rasters above are
    // already captured, so mutating the page now is safe. Reuses the chart-SVG kernel:
    // flatten computed styles inline (theme-free file) + embed fonts; covers Mermaid diagrams
    // and the keyed chart SVGs.
    let svgAssets = [];
    if (IMAGE_SET_OPTS.extractSvg) {
      const lookMode = svgLookMode(IMAGE_SET_OPTS.svgBackground); // null | light | dark | print
      // An SVG look re-treats the extracted vectors two ways. Token-driven CHARTS reflow from an
      // in-place palette/print restyle of the LIVE page — they read the look's tokens directly, so
      // they're restyled only when the look differs from the slide/palette scheme. Mermaid DIAGRAMS
      // bake their colors at render time (mmdc), so a CSS restyle can't recolor them; instead each
      // diagram whose OWN bake scheme differs from the look is RE-RENDERED in the look and flattened
      // in an ISOLATED scratch page that is natively in the look scheme (a clean document holding only
      // the look palette + the diagrams — a page already rendered dark/color can't be faithfully
      // retrofit in place, its rendered-scheme CSS leaks into the flatten). This is the CLI's
      // equivalent of the Studio's full second render, scoped to the diagrams, and makes ANY look
      // export correctly. `lookDiagramMarkup` maps each re-rendered diagram's stamp index → its
      // look-flattened markup, applied to the extraction below. See pipeline.md §5.
      let lookDiagramMarkup = null;
      if (lookMode) {
        // Resolve the look's palette + Mermaid theme vars once (used by the diagram re-render, and —
        // for light/dark — the live chart restyle). A missing `-dark` companion coerces to `inherit`.
        let lookApplied = true;
        let lookPaletteCss = paletteCSS;
        let sectionLookClass = lookMode === 'print' ? 'form print' : 'form';
        // The palette a re-bake renders the look from: print's own band (scheme-independent), or
        // the LOOK theme file parsed below. A bake's hook builds what it needs from it — Mermaid
        // its theme variables, per hand face, memoized (lib/plugins/mermaid/mermaid.bake.js).
        let lookPalette = lookMode === 'print' ? paletteVarsForBand('print') : null;
        if (lookMode !== 'print') {
          const base = paletteName.replace(/-dark$/, '');
          const targetName = lookMode === 'dark' ? `${base}-dark` : base;
          const targetPath = path.join(PKG_ROOT, 'themes', targetName, `${targetName}.css`);
          if (fs.existsSync(targetPath)) {
            lookPaletteCss = themeChainFor(targetName)
              .map((n) => readFileOrDie(path.join(THEMES_DIR, n, `${n}.css`), 'svg-look palette'))
              .join('\n');
            sectionLookClass = lookMode === 'dark' ? 'dark form' : 'form';
            // Re-bake from the LOOK palette (not the deck's) — the deck's resolved palette for
            // `--image-mode dark` is the DARK theme, so re-rendering `light` with it would still
            // read dark. Parse the look palette fresh so a light look bakes light figure colors and
            // a dark look dark.
            lookPalette = parsePaletteVars(layoutCSS + '\n' + lookPaletteCss, lookMode === 'dark');
          } else {
            // Can't honor the look (no companion theme) — coerce to `inherit` so the baked canvas
            // + manifest describe what actually renders (the slide look), not a lie. Warn even
            // under --quiet: the artifact differs from what was asked for. (Mirrors the Studio.)
            console.warn(`  ⚠ --svg-background ${lookMode}: no 'themes/${targetName}/${targetName}.css' — exporting SVGs in the slide look ('inherit').`);
            effectiveSvgBackground = 'inherit';
            lookApplied = false;
          }
        }

        if (lookApplied) {
          // CHARTS: recolor in place ONLY when the look differs from the slide/palette scheme (else
          // they already read the look). print → a `.print` canvas class; light/dark → the look palette.
          if (lookMode !== resolvedScheme) {
            if (lookMode === 'print') {
              await g(() => page.evaluate(() => {
                for (const s of document.querySelectorAll('section[data-lattice-slide]')) s.classList.add('print');
              }), 'apply print look (charts)');
            } else {
              await g(() => page.evaluate(({ css, scheme }) => {
                const s = document.createElement('style');
                s.id = 'lattice-svg-look';
                s.textContent = css;
                document.head.appendChild(s);
                document.documentElement.style.colorScheme = scheme;
              }, { css: widenDeckCss(lookPaletteCss), scheme: lookMode }), 'apply svg-look palette (charts)');
            }
            await g(() => page.evaluate(() => new Promise((r) => setTimeout(r, 120))), 'settle svg look');
          }

          // DIAGRAMS: re-render each whose BAKE scheme differs from the look. Keying on the diagram's
          // real bake mode (from the deck's `color-mode:`), NOT the palette-derived resolvedScheme,
          // catches a `color-mode: dark` deck exported to a light look with no `--image-mode` —
          // resolvedScheme reads 'light' (from the palette name) but the diagram was baked dark and
          // DOES need a re-render.
          // A diagram already in the look scheme keeps its live markup (its live context matches the
          // look — natively, or via the chart restyle above — so it flattens correctly).
          // De-duped: a diagram can be stamped on >1 section (autosplit clones a shared block).
          // Every bake that published a RE-BAKE HOOK (`REBAKES`), each on its own: its figures, its
          // bands, its render — the export names none of them.
          for (const [h, rb] of REBAKES.entries()) {
            const allIdxs = await g(() => page.evaluate(({ figure, indexAttr }) =>
              [...new Set([...document.querySelectorAll(`${figure}[${indexAttr}]`)].map((d) => Number(d.getAttribute(indexAttr))))],
            { figure: rb.figure, indexAttr: rb.indexAttr }), 'collect diagram indices');
            const idxs = allIdxs.filter((idx) => rb.bakedBand(idx) !== lookMode);
            if (idxs.length) {
              if (!QUIET) process.stdout.write(`  re-rendering ${idxs.length} ${rb.noun}(s) → ${lookMode}...`);
              const { flattenSvgStyles: flatten } = require('./lib/plugins/chart-family/shared/standalone-svg.js');
              const parts = [];
              const authorKept = new Set();   // sets its own colors — the look can't override (intended, benign)
              const renderFailed = new Set(); // mmdc fell back — no look render; keeps the slide-scheme bake (may be WRONG)
              for (const idx of idxs) {
                // The hook decides, per figure, and says why one was not recolored (its contract in
                // lib/plugins/host-bake.js; Mermaid's reasons in mermaid.bake.js): `kept` — the
                // author fixed its colors, so the look cannot fully override them (intended,
                // benign); `failed` — the render fell back and the figure keeps its slide-scheme
                // bake (may read WRONG on the look canvas). A figure with markup AND `kept`
                // recolored its theme-driven parts and is reported as kept as well.
                const r = rb.render(idx, { band: lookMode, palette: lookPalette });
                if (!r) continue;
                if (!r.markup) { (r.failed ? renderFailed : authorKept).add(idx); continue; }
                parts.push(r.markup);
                if (r.kept) authorKept.add(idx);
              }
              lookDiagramMarkup = lookDiagramMarkup || new Map();
              if (parts.length) {
                // Clean look-scheme doc: engine layout CSS + the look palette + a section in the look scheme,
                // holding just the re-rendered diagrams. No slide content, no rendered-scheme CSS. NOTE: the
                // scratch page is trusted for COLOR only — it carries no usable `@font-face` (the engine
                // sheet's are dropped as covered upstream, and the base64 block is not inlined here), so
                // text renders in a fallback font. That costs nothing: glyph geometry is baked by mmdc and
                // font bytes are embedded post-hoc (standaloneFontFaceCss), so only the flattened COLORS
                // are ever read here. It is also why this page can navigate on `load` — it asks the
                // network for nothing at all.
                // Same `<style>` RAWTEXT rule as the deliverable document (HARD RULE #22), and
                // `layoutCSS` is the caller's `--css` sheet: a `</style>` here would end the
                // element and hand the remainder to the parser as markup in a live page THIS
                // process drives. Nothing in the scratch page ships, but a script node in it
                // reads and writes the render browser all the same — and the guard is free.
                const scratchDoc = `<!DOCTYPE html><html style="color-scheme:${lookMode === 'dark' ? 'dark' : 'light'}"><head><meta charset="utf-8"><style>${sanitizeStyleText(`${layoutCSS}\n${lookPaletteCss}`)}</style></head><body><section class="${sectionLookClass}" data-lattice-slide="1">${parts.join('')}</section></body></html>`;
                const scratch = await g(() => page.browser().newPage(), 'look-diagram scratch page');
                try {
                  // `load`, not `networkidle0` — the fourth and last navigation wait on this
                  // path to be sized rather than inherited (#1795 did the other three).
                  // This page issues NO subresource request AT ALL, and the reason is the
                  // one the comment above already gives: `setContent` leaves the document
                  // at `about:blank`, against which a relative url cannot resolve, so it is
                  // never even requested. Instrumented on the real navigation, both revisions:
                  // BEFORE the `@font-face` fix the page declared 37 faces (36 `unloaded` +
                  // 1 `error`) and started 0 requests; AFTER it declares 0 faces and starts 0.
                  // Zero either way — which is the point. A first draft quoted the 36+1 as
                  // though it described THIS build; it is the pre-fix census, and the comment
                  // 20 lines up already says this page carries no usable face at all.
                  // `load` therefore fires with nothing outstanding and
                  // `networkidle0` can only add its own idle floor on top — 1,986 ms against
                  // 154 ms, measured through the real CLI on an image-set export.
                  //
                  // A first draft of this comment credited the `@font-face` fix above with
                  // making the page request-free. That is FALSE and it overwrote a comment
                  // that was already right: the page never fetched anything, before the fix
                  // or after. The fix changes what this document DECLARES, not what it asks
                  // for. Caught by the HARD RULE #25 checker; the wait change stands on its
                  // own measurement, which is unaffected.
                  //
                  // The 120 ms settle below is unchanged: it is a LAYOUT wait for the SVG,
                  // not a network one, and it is what the flatten pass actually depends on.
                  await g(() => scratch.setContent(scratchDoc, { waitUntil: 'load', timeout: 60000 }), 'load look scratch');
                  await g(() => scratch.evaluate(`window.__flattenSvgStyles = ${flatten.toString()};`), 'inject flattener (scratch)');
                  await g(() => scratch.evaluate(() => new Promise((r) => setTimeout(r, 120))), 'settle scratch');
                  const flat = await g(() => scratch.evaluate((figure) => {
                    const ser = new XMLSerializer();
                    const acc = {};
                    for (const wrap of document.querySelectorAll(`${figure}[data-look-idx]`)) {
                      const svg = wrap.querySelector('svg');
                      if (!svg) continue;
                      try { acc[wrap.getAttribute('data-look-idx')] = ser.serializeToString(window.__flattenSvgStyles(svg, window, { collectTokens: true })); } catch (_e) { /* skip one un-flattenable svg */ }
                    }
                    return acc;
                  }, rb.figure), 'flatten look diagrams');
                  // Keyed by hook AND index: two plugins' figures may share an index.
                  for (const [k, v] of Object.entries(flat)) lookDiagramMarkup.set(`${h}:${Number(k)}`, v);
                } finally {
                  await scratch.close().catch(() => {});
                }
              }
              const recolored = idxs.length - authorKept.size - renderFailed.size;
              if (!QUIET) console.log(` ${recolored}/${idxs.length} recolored`);
              // Distinguish the two non-recolor causes — one is intended, one is a real wrong export.
              // Both are ungated by --quiet so an automated pipeline sees them.
              if (authorKept.size) {
                console.warn(`  ⚠ ${authorKept.size} of ${idxs.length} ${rb.noun}(s) kept their own colors — ${rb.keptWhy} override the ${lookMode} look. ${rb.keptFix}, or re-color in the Studio.`);
              }
              if (renderFailed.size) {
                console.warn(`  ⚠ ${renderFailed.size} of ${idxs.length} ${rb.noun}(s) could NOT be re-rendered (${rb.failedWhy}) and remain in the SLIDE scheme — they may read wrong on the ${lookMode} canvas. Re-run the export, or use the Studio.`);
              }
            }
          }
        }
      }

      const { flattenSvgStyles, collectFontFamilies, finalizeStandaloneSvg } =
        require('./lib/plugins/chart-family/shared/standalone-svg.js');
      await g(() => page.evaluate(`window.__flattenSvgStyles = ${flattenSvgStyles.toString()};`), 'inject svg flattener');
      const raw = await g(() => page.evaluate(({ KEYED, FIGURES }) => {
        const ser = new XMLSerializer();
        const out = [];
        document.querySelectorAll('section[data-lattice-slide]').forEach((sec, si) => {
          const push = (svg, kind, chartType, figureKey) => {
            try {
              const flat = window.__flattenSvgStyles(svg, window, { collectTokens: true });
              out.push({ slide: si + 1, kind, chartType: chartType || null, figureKey: figureKey ?? null, markup: ser.serializeToString(flat) });
            } catch (_e) { /* skip one un-flattenable svg rather than fail the export */ }
          };
          // A baked figure (a Mermaid diagram) renders to an inline <svg> inside the figure element
          // its bake's re-bake hook names; carry hook + stamp index, so a cross-scheme look can swap
          // in the isolated look-rendered markup below.
          FIGURES.forEach(({ figure, indexAttr }, h) => {
            sec.querySelectorAll(figure).forEach((wrap) => {
              const svg = wrap.querySelector('svg');
              const idx = wrap.getAttribute(indexAttr);
              if (svg) push(svg, 'diagram', null, idx == null ? null : `${h}:${Number(idx)}`);
            });
          });
          // The four keyed chart layouts emit the diagram+key as one self-contained svg;
          // the section class (piechart/radar/…) is the manifest's `chartType`.
          if (sec.classList.contains('chart-frame') && KEYED.some((c) => sec.classList.contains(c))) {
            const ct = KEYED.find((c) => sec.classList.contains(c)) || null;
            sec.querySelectorAll('svg[viewBox]').forEach((svg) => { push(svg, 'chart', ct, null); });
          }
        });
        return out;
      }, { KEYED: KEYED_CHART_LAYOUTS, FIGURES: REBAKES.map(({ figure, indexAttr }) => ({ figure, indexAttr })) }), 'extract standalone svgs');
      // For a cross-scheme look, replace each diagram's LIVE markup (flattened against the slide doc)
      // with the look-rendered one from the isolated scratch page. Diagrams that couldn't be recolored
      // (author-themed / mmdc fallback) aren't in the map and keep their live markup.
      if (lookDiagramMarkup) {
        for (const t of raw) {
          if (t.kind === 'diagram' && t.figureKey != null && lookDiagramMarkup.has(t.figureKey)) t.markup = lookDiagramMarkup.get(t.figureKey);
        }
      }
      const svgBg = svgBackgroundFill(effectiveSvgBackground);
      svgAssets = raw.map((t) => {
        const fontFaceCss = standaloneFontFaceCss(collectFontFamilies(t.markup), t.markup);
        return { slide: t.slide, kind: t.kind, chartType: t.chartType, svg: finalizeStandaloneSvg(t.markup, { fontFaceCss, background: svgBg }) };
      });
    }

    // Per-slide titles for the manifest — the slide's first heading (unaffected by the look).
    const slideTitles = await g(() => page.evaluate(() =>
      Array.from(document.querySelectorAll('section[data-lattice-slide]')).map((sec) => {
        const h = sec.querySelector('h1, h2, h3');
        return (h?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
      })), 'extract slide titles');
    await closeBrowser();

    // (4) Pack via the shared kernel → a single .zip.
    const { assembleImageSetPlan, addPlanToZip } = require('./lib/export/image-set');
    const JSZip = require('jszip');
    // Effective print resolution of the full rasters — recorded in the manifest AND baked into
    // the PNG/JPEG bytes (pHYs / JFIF) so they drop into a print/office document at the right
    // physical size instead of the tool's 96dpi guess.
    const dpi = dpiFor(Math.round(slideW * rasterScale), Math.round(slideH * rasterScale));
    const plan = assembleImageSetPlan({
      name: path.basename(outFile).replace(/\.zip$/i, ''),
      // Record the RESOLVED scheme + honored look so the manifest self-describes what the
      // pixels actually are (not the raw `inherit` / an unhonored look).
      options: { ...IMAGE_SET_OPTS, mode: resolvedScheme, svgBackground: effectiveSvgBackground },
      geom: { w: slideW, h: slideH },
      scale: rasterScale,
      images: images.map((b) => embedRasterDpi(Buffer.from(b), fmt, dpi)),
      thumbs: thumbs.map((b) => Buffer.from(b)),
      svgs: svgAssets,
      title: deckTitle,
      palette: paletteName,
      engineVersion: pkgVersion(),
      createdAt: new Date().toISOString(),
      slideTitles,
      generator: 'cli',
    });
    const zip = new JSZip();
    addPlanToZip(zip, plan);
    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    fs.writeFileSync(outFile, zipBuf);
    if (!QUIET) {
      const c = plan.manifest.counts;
      const tags = [`${c.slides} ${fmt.toUpperCase()}`, resolvedScheme];
      if (c.thumbnails) tags.push(`${c.thumbnails} thumbnails`);
      if (c.assets) tags.push(`${c.assets} SVG${effectiveSvgBackground !== 'inherit' ? ` (${effectiveSvgBackground})` : ''}`);
      console.log(`Image set: ${outFile} (${tags.join(', ')}, ${(zipBuf.length / 1024).toFixed(0)} KB)`);
    }
  } else if (OUT_FORMAT === 'html') {
    // HTML deliverable: there is nothing left to export. `outHtml === outFile` here, and
    // the file on disk is already the finished render — written pre-navigation and
    // REWRITTEN by the auto-split / rails passes, so what is on disk is the measured,
    // split-baked document rather than the pre-layout guess.
    //
    // Close the browser and stop. No `page.pdf`, no screenshots. `--player` / `--fluid`
    // still apply below and overwrite this same path with the viewer build, which is
    // coherent: in this mode the sidecar IS the deliverable, so the viewer replaces it
    // exactly as it replaces the sidecar of a PDF render.
    // Count the RENDERED pages off the live document, not `slides.length` — a deck that
    // auto-splits has more of the former than the latter, and reporting the authored
    // count here would disagree with the page count the same deck's PDF would carry.
    // Read it before closing the browser; fall back to the authored count if the query
    // fails, since a log line must never sink a completed render.
    // Scope the count to the document's OWN slide sections. `section[data-lattice-slide]`
    // unscoped also matches a `<section data-lattice-slide>` an author wrote in their
    // markdown, which parses as nested DOM — the same hazard measureOverflow scopes around
    // — and an inflated count here would contradict the "pages identically to the .pdf"
    // claim this format is documented on.
    let pageCount = slides.length;
    try {
      // Through the shared kernel, not a `#deck > …` selector string: an id selector also
      // matches a `main#deck` an author pasted, and counted its section as a page.
      const n = await page.evaluate((src) => new Function('return (' + src + ')')()(document).length, DECK_SLIDES_SRC);
      if (n > 0) pageCount = n;
    } catch { /* keep the authored count */ }
    await closeBrowser();
    // materializedNotes, NOT slideNotes — under --strip-notes the former is all-null. The
    // sidecar is a SHAREABLE file, so handing it the unstripped array leaks exactly the
    // text the flag exists to remove, and it did (red-team, this PR): the same deck+flags
    // stripped on the .pdf path and leaked here. The log tag counts the same array so it
    // cannot claim notes the sidecar does not contain.
    const noteCount = materializedNotes.filter(Boolean).length;
    if (!QUIET) {
      const tags = [`${pageCount} slide${pageCount === 1 ? '' : 's'}`];
      if (noteCount) tags.push(`${noteCount} slide${noteCount === 1 ? '' : 's'} with speaker notes`);
      console.log(`HTML: ${outFile} (${tags.join(', ')})`);
    }
    if (NOTES_SIDECAR) writeNotesSidecar(outFile, exportedNotes);
  } else {
    // PNG / PPTX / ODP: rasterize one image per slide from the SAME rendered page.
    // Each `section[data-lattice-slide]` is exactly slideW×slideH (fixed-page),
    // so an element screenshot yields a clean full-bleed slide image.
    const handles = await g(() => page.$$('section[data-lattice-slide]'), 'collect slide handles');
    // `.png` keeps a rounded corner as transparency; `.pptx` shares this loop but was
    // squared above, so OMIT_BG is false for it and its images stay opaque.
    const pngShot = OMIT_BG ? { type: 'png', omitBackground: true } : { type: 'png' };
    // The office formats Calco writes: every .odp, and the --editable .pptx. Calco reads,
    // hides and restores each slide's text around the screenshot (lib/export/office-export.js).
    if (OUT_FORMAT === 'odp' || EDITABLE) {
      const office = require('./lib/export/office-export');
      // Icons as native shapes (lib/core/office-icons.js): each slide shows its icons' <svg>, which Calco lifts as one
      // outline shape. Set here, on the live page, so nothing written to disk changes.
      if (OFFICE_ICON_SHAPES) await g(() => page.$$eval('section[data-lattice-slide]', (els) => { for (const el of els) el.classList.add('icon-svg'); }), 'icons as shapes');
      const captured = await office.captureSlides(handles, pngShot, EDITABLE, g, { camera: await slideCameraFor(page) });
      await closeBrowser();
      const res = await office.writeOffice(outFile, OUT_FORMAT, captured, {
        title: deckTitle,
        ...(deckAuthor ? { author: deckAuthor } : {}),
        lang: deckLang,
        company: `Lattice · ${paletteName}`,
        width: slideW,
        height: slideH,
        // materializedNotes, NOT slideNotes — under `--strip-notes` the former is all-null, and
        // both suites show the notes to anyone who opens the file (#1837).
      }, (pagedDocHtml ? notesPerRenderedPage(pagedDocHtml, exportedNotes, { handout: true }) : byStepPages(exportedNotes)), byStepPages(slideDescriptions), PKG_ROOT,
      // `--reopenable` rides in the editable .pptx exactly as in the picture one.
      REOPENABLE && OUT_FORMAT === 'pptx' ? { lattice: await reopenableLattice(), date: reopenableDate(), fonts: FONT_POLICY } : { fonts: FONT_POLICY });
      if (!QUIET) {
        const kind = OUT_FORMAT === 'odp' ? 'ODP' : 'PPTX';
        const detail = EDITABLE ? ` (editable: ${res.frames} text boxes${res.shapes ? `, ${res.shapes} shapes` : ''}${res.pictures ? `, ${res.pictures} picture${res.pictures === 1 ? '' : 's'}` : ''}${res.wholePictures ? `, ${res.wholePictures} slide${res.wholePictures === 1 ? '' : 's'} as one whole-slide picture` : ''}${res.backgrounds ? `, ${res.backgrounds} shared background${res.backgrounds === 1 ? '' : 's'}${res.unshared ? ` (${res.unshared} slide${res.unshared === 1 ? '' : 's'} keep${res.unshared === 1 ? 's' : ''} its own picture)` : ''}` : ''}${res.fonts ? `, ${res.fonts} fonts embedded` : ''}${approximatedNote(res.approximated)})` : '';
        const reopen = REOPENABLE && OUT_FORMAT === 'pptx' ? ' (re-openable in Lattice)' : '';
        console.log(`${kind}: ${res.slides} slides → ${outFile}${detail}${reopen}${sizeNote(outFile)}`);
        warnShippedNotes(kind === 'ODP' ? 'presentation' : 'PowerPoint file', { carriesSource: REOPENABLE && OUT_FORMAT === 'pptx' });
      }
    } else {
      const pngBuffers = [];
      const picCam = await slideCameraFor(page);
      for (const [i, h] of handles.entries()) {
        const cam = picCam ? { png: () => picCam.shoot(i, { type: 'png', opaque: !OMIT_BG }), jpeg: (q) => picCam.shoot(i, { type: 'jpeg', quality: q }) } : null;
        // A `.pptx` slide picture is opaque, so a photographic one is stored as a JPEG (lib/export/slide-picture.js).
        pngBuffers.push(await g(() => (OUT_FORMAT === 'pptx' ? require('./lib/export/slide-picture').shootPicture(h, pngShot, cam) : cam ? cam.png() : h.screenshot(pngShot)), 'screenshot slide'));
      }
      await closeBrowser();

      if (OUT_FORMAT === 'png') {
        // `deck.png` → `deck.001.png`, `deck.002.png`, … (a per-slide set, the
        // same convention marp's `--images png` used).
        const base = outFile.replace(/\.png$/i, '');
        const pad = Math.max(3, String(pngBuffers.length).length);
        pngBuffers.forEach((buf, i) => {
          fs.writeFileSync(`${base}.${String(i + 1).padStart(pad, '0')}.png`, buf);
        });
        if (!QUIET) console.log(`PNG: ${pngBuffers.length} slides → ${base}.NNN.png`);
      } else {
        // PPTX — image-per-slide via the shared writer (lib/export/pptx-export.js).
        const { writePptx } = require('./lib/export/pptx-export');
        const count = await writePptx(outFile, pngBuffers, {
          title: deckTitle,
          ...(deckAuthor ? { author: deckAuthor } : {}),
          lang: deckLang,
          company: `Lattice · ${paletteName}`,
          width: slideW,
          height: slideH,
          // materializedNotes, NOT slideNotes — under `--strip-notes` the former is all-null.
          // PowerPoint shows `ppt/notesSlides/*.xml` to anyone who opens the file, so this is
          // the one format whose native viewer puts the author's private text in front of the
          // recipient by default. This call site was the last one still reading the unstripped
          // array (#1837).
        }, (pagedDocHtml ? notesPerRenderedPage(pagedDocHtml, exportedNotes, { handout: true }) : byStepPages(exportedNotes)), byStepPages(slideDescriptions), REOPENABLE ? { lattice: await reopenableLattice(), date: reopenableDate() } : {});
        if (!QUIET) console.log(`PPTX: ${count} slides → ${outFile}${REOPENABLE ? ' (re-openable in Lattice)' : ''}${sizeNote(outFile)}`);
        warnShippedNotes('PowerPoint file', { carriesSource: REOPENABLE });
      }
    }
  }
  // Fluid viewer: now that the raster (which loaded the CLEAN outHtml) is done,
  // overwrite outHtml with the responsive viewer. The exported PDF/PPTX/PNG bytes
  // above are unaffected — they never saw the marker or the inlined runtime.
  // `--narrate`: voice the player BEFORE its assembly, and outside the assembly's forgiving
  // try/catch below. A player that fails to assemble keeps the clean sidecar and warns; a deck
  // the author asked to hear that cannot be voiced must fail the run, or `lattice video deck.md`
  // would capture a silent file and call it done.
  let playerNarration;
  if (PLAYER && NARRATE) {
    try {
      const pages = notesPerRenderedPage(cleanDocHtml, exportedNotes, { handout: true }).length;
      const { readAlong, slideTexts, emphasis, refs, inputs } = await resolveReadAlong(pages, slideSayLines, captionScript);
      if (!readAlong.slides.length) throw new Error('the deck has nothing to narrate (no say lines and no slide prose to project)');
      const { KOKORO, loadKokoro, voiceDeck } = await import('./lib/export/narrate-kokoro.mjs');
      const tts = await loadKokoro(QUIET ? null : (m) => console.log(`Narrate: ${m}`));
      let shown = -1;
      const slides = await voiceDeck(readAlong, slideTexts, {
        emphasis,
        refs,
        tts,
        onClip: (done, total) => {
          const pct = Math.floor((100 * done) / total);
          if (!QUIET && pct !== shown && pct % 10 === 0) {
            shown = pct;
            console.log(`Narrate: ${done}/${total} sentences voiced`);
          }
        },
      });
      // `captions: false` — the player's caption crawl stays off, as in the Studio's default
      // export; the words still ride as the video's caption track and the .vtt beside it.
      playerNarration = { voice: { model: KOKORO.model, voice: KOKORO.voice, speed: KOKORO.speed }, captions: false, inputs, slides };
      // Say whether the Guide rides along and in which style: it is an export option, on unless
      // `--no-guide`, and the deck's `delivery:` picks the style (restrained when it names none).
      if (!QUIET) {
        const { frontMatterDelivery } = await import('./lib/core/resolve-delivery.mjs');
        const named = frontMatterDelivery(rawMd);
        console.log(flags['no-guide'] ? 'Narrate: the Guide is off (--no-guide)' : `Narrate: the Guide is on (delivery: ${named ?? 'restrained, the default'})`);
      }
    } catch (e) {
      console.error(`error: --narrate: ${e?.message || e}`);
      process.exit(1);
    }
  }
  if (PLAYER) {
    // The self-contained player supersedes the fluid viewer when both are set. A
    // player-assembly failure must NOT fail-hard the render — the deliverable
    // PDF/PPTX/PNG already succeeded above, and outHtml already holds the clean
    // render (written pre-raster), so we warn and keep that clean sidecar.
    try {
      const { buildPlayerHtml } = require('./lib/export/html-player.js');
      // The mode the deck is AUTHORED for — baked as the player's default so the shared
      // file opens the way the sender chose, not re-themed by the receiver's OS.
      // The first-class `color-mode:` key WINS when present:
      //   · light / dark → PIN that mode.  · system → defer to the receiver's OS.
      //   · inherited → no host in a standalone player, so BAKE AS SYSTEM (follow the OS).
      // `color-mode:` DECIDES when it is set — it supersedes the legacy `class:` color
      // alias, so a deck carrying both must not seed the player from the token the render
      // just dropped. Read through the shared `deckColorModeToken` rather than a local
      // regex: this was the FOURTH spelling of that key, and the three before it disagreed
      // on a value with a trailing YAML comment (lib/core/resolve-color-mode.js).
      // `print` is a paper canvas, not a scheme, so the player opens light — the same
      // coercion the Studio's image-set export makes.
      //
      // Only when the key is ABSENT does the effective `color-scheme` decide (theme palette
      // or a deck `style:`). The pre-1.0 `class: dark` deck color no longer counts: lint moves it to `color-mode:`.
      //   · `light dark` (both) → SYSTEM.  · `dark` only → DARK.
      //   · anything else → LIGHT.
      // Strip CSS comments from the palette first — a theme's DOC comment mentioning
      // `color-scheme:light dark` (indaco's does) must NOT read as an actual declaration.
      const cmToken = deckColorModeToken(fm);
      const paletteDecls = paletteCSS.replace(/\/\*[\s\S]*?\*\//g, '');
      const csDeclares = (re) => re.test(paletteDecls) || re.test(fm);
      const deckScheme =
        cmToken === 'dark' ? 'dark'
          : cmToken === 'color-light' || cmToken === 'print' ? 'light'
            : cmToken === 'color-system' || cmToken === 'color-inherited' ? 'system'
              : csDeclares(/color-scheme\s*:\s*(light\s+dark|dark\s+light)\b/) ? 'system'
                : csDeclares(/color-scheme\s*:\s*dark\b/) ? 'dark'
                  : 'light';
      // Under --allow-remote the render loaded the deck's web pictures, but the player's policy loads
      // nothing remote, so a web `<img>` shipped as a broken image. The author asked for those
      // pictures, so they are EMBEDDED, as the Studio's "Embed pictures from other sites" does
      // (lib/export/inline-url-media.mjs); one that cannot be fetched ships as the drawn placeholder,
      // its address kept for --player-consent, and the run says so.
      let playerDocHtml = inflatedDocHtml || cleanDocHtml;
      let webEmbed = null;
      if (flags['allow-remote']) {
        const { inlineUrlMedia, browserFetchDataUri } = await import('./lib/export/inline-url-media.mjs');
        webEmbed = await inlineUrlMedia(playerDocHtml, { baseUrl: pathToFileURL(path.dirname(path.resolve(mdFile)) + path.sep).href, origins: [], anyWebOrigin: true, fetchDataUri: browserFetchDataUri(fetch, { followRedirects: true }) });
        const placeheld = require('./lib/core/remote-ref.js').blockWebImages(webEmbed.html);
        playerDocHtml = placeheld.html;
        webBlockedAtRender.push(...placeheld.blocked);
      }
      // The shared JPEG encoder (lib/export/chrome-recode.js) runs in its own short-lived hardened browser, like the CSS
      // prune below: the render browser is closed by now.
      // LAZY: the browser starts on the first picture the policy wants to re-encode, so a deck with no big photo
      // pays nothing, and a failure to start it keeps every picture as it was.
      let chromeEncoder = null;
      let encoderFailed = false;
      const lazyEncode = async (bytes, mime, plan) => {
        if (encoderFailed) return null;
        if (!chromeEncoder) {
          try {
            const encOpts = { args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', ...OFFLINE_ARGS], headless: 'new', timeout: LAUNCH_TIMEOUT_MS };
            if (CHROME_EXEC) encOpts.executablePath = CHROME_EXEC;
            imageEncoderBrowser = await puppeteer.launch(encOpts);
            chromeEncoder = await require('./lib/export/chrome-recode.js').createChromeEncoder(imageEncoderBrowser);
          } catch (e) {
            encoderFailed = true;
            await closeChrome(imageEncoderBrowser);
            if (!QUIET) console.error(`  ⚠ picture optimizer unavailable (${e?.message || e}); pictures keep their original bytes`);
            return null;
          }
        }
        return chromeEncoder.encode(bytes, mime, plan);
      };
      const { html: playerHtml, report } = await buildPlayerHtml({
        images: IMAGE_SETTING,
        fonts: FONT_SETTING,
        encodeImage: lazyEncode,
        // The deck directory, so a deck-relative `<img src>` becomes a `file://` URL the
        // asset inliner can bake in. Without it every prose image in a shared player is a
        // dangling relative path (see the note in html-player.js).
        assetBaseUrl: pathToFileURL(path.dirname(path.resolve(mdFile)) + path.sep).href,
        assetRoots: [path.join(PKG_ROOT, 'lib', 'samples')],
        // The browser-baked DOM (captured after the overflow-marker level was applied,
        // with state-chart / function-plot inflated to static SVG). Falls back to the
        // clean static render only if that capture failed — which also means no marker,
        // so the fallback is announced rather than silent.
        docHtml: playerDocHtml,
        consentOrigins: PLAYER_CONSENT,
        // The envelope carries verbatim source for lossless re-import — but under
        // `--strip-notes` / `--strip-say` that source is re-serialized WITHOUT the
        // respective comments (directive-safe: the kernel never takes a directive, a record
        // or a pragma), so the shared file leaks no private comment and/or no say text. A stripped file re-imports without them —
        // the stated privacy tradeoff (§Notes on export).
        //
        // `md`, the deck as authored, NOT `rawMd`: the plugins' bakes have replaced every
        // ```mermaid fence in `rawMd` with its drawn SVG and appended the auto-glossary, so a
        // re-import got frozen diagrams instead of their source
        // (decisions/2026-08-05-bake-before-render-ordering.md), and the Studio, which ships the
        // editor's text, shipped a different source for the same deck (2026-10-16 audit §11.9).
        // Through `attachableSource`, the guard for exactly this: the strip cut was measured on
        // `rawMd`, and it re-checks that cut on `md` (and warns once when neither cut reproduces it).
        source: attachableSource(md),
        // `false` FORCES the still; `undefined` inherits the deck's own registers
        // (`motion:`, with `player-motion: off` as the author-side opt-out). The flag can
        // only suppress, never force motion on — a deck that says `motion: off` means it.
        playerMotion: flags['no-player-motion'] ? false : undefined,
        // The Guide rides with the narration unless `--no-guide` (player-core.mjs).
        guide: !flags['no-guide'],
        title: deckTitle,
        // The deck's REAL canvas. Without it the player hardcoded 1280x720 and any deck
        // declaring a non-default `size:` exported laid out for its own canvas and then
        // crushed into an HD box — type at 3x, slides cut off mid-word, and silently, since
        // this same run's PDF was correct (#1577). Already resolved above for the render.
        width: slideW,
        height: slideH,
        theme: { name: paletteName, mode: PLAYER_MODE ?? deckScheme },
        ...(playerNarration ? { narration: playerNarration } : {}),
        // A deck written before 2026-11-20 may still hold a front-matter `say:` (or `captions:`)
        // map, which nothing reads now; an inline `say: {…}` form would echo here. Under
        // `--strip-say` drop both keys outright so the envelope config can't carry ANY
        // say-labeled text.
        //
        // Parsed from `md`, the deck as authored, like `source` above: `deckFm` reads `rawMd`, whose
        // `glossary: auto` trigger the auto-glossary strips once it has run, so the record described
        // a deck its own source contradicted, and the Studio's (parsed from the editor's text) said
        // otherwise (decisions/2026-10-16-player-as-library-audit.md §11.9).
        config: STRIP_SAY ? { ...parseFm(md).directives, say: undefined, captions: undefined } : parseFm(md).directives,
        // Describes the ARTIFACT — does this file carry notes — not the FLAG that made it.
        // `!STRIP_NOTES` was a one-bit answer to "did the author run the privacy flag?", sitting
        // in plain base64 at the bottom of a file you email to someone: a deck that never had a
        // note said `true`, and only a STRIPPED one said `false`, so `false` meant "there were
        // notes here and they were removed". Reading the materialized array instead collapses
        // those two cases — a stripped deck and a note-free deck now both say `false` — which is
        // also the honest meaning of the field. Nothing in the tree reads it (#1833).
        notes: materializedNotes.some(Boolean),
        // Term→definition projection from the acronym registry (#920) — carried in the manifest
        // for downstream tools; gated on the `glossary: auto` opt-in, so a deck that merely defines
        // terms (without opting in) is byte-identical. Empty → omitted (lean envelope).
        glossary: autoGlossaryEntries,
        // Pinned like every PDF date and the reopenable payload (SOURCE_DATE_EPOCH, else the
        // epoch), so two exports of an unchanged deck are byte-identical. A wall-clock stamp
        // here was the only difference between two runs (decisions/2026-10-16-player-as-library-audit.md §3).
        now: reopenableDate().getTime(),
        build: ENGINE_BUILD,
        playerVersion: PLAYER_VERSION,
        host: 'cli',
      });
      await closeChrome(imageEncoderBrowser);
      // P6 — used-selector CSS prune + used-family FONT prune. Authoritative Chromium
      // matching (+ a computed-style gate for CSS); a gate failure or css-tree-absent
      // silently keeps the full CSS, an empty font detection keeps every face. Never
      // fail-hard — these are size levers, not the deliverable.
      let finalPlayerHtml = playerHtml;
      const pruneNotes = [];
      try {
        const pr = await prunePlayerCssInPage(playerHtml);
        if (pr.applied) {
          finalPlayerHtml = pr.html;
          if (pr.saved > 0) pruneNotes.push(`  pruned unused CSS: ${pr.keptRules}/${pr.totalRules} rules kept, ${(pr.saved / 1024).toFixed(0)} KB saved`);
          if (pr.fontApplied) pruneNotes.push(`  pruned unused fonts: ${pr.fontsKept}/${pr.fontsTotal} faces kept${pr.fontsMerged ? `, shipped as ${pr.fontsKept - pr.fontsMerged} (identical files declared once)` : ''}, ${(pr.fontSaved / 1024).toFixed(0)} KB saved`);
        }
        if (pr.gateFailed) pruneNotes.push('  note: CSS prune skipped — computed-style gate flagged a diff; shipping full CSS');
      } catch (e) {
        pruneNotes.push(`  note: player optimization skipped (${e?.message}); shipping full CSS + fonts`);
      }
      // Reported outside the prune: the hoist runs in assemblePlayer, so it applies either way.
      if (report.assetsHoisted) pruneNotes.push(`  stored ${report.assetsHoisted} repeated background picture(s) once, ${(report.assetBytesSaved / 1024).toFixed(0)} KB saved`);
      fs.writeFileSync(outHtml, finalPlayerHtml);
      // The player carries its own, STRICTER policy (`default-src 'none'`). Record that it
      // is what landed at outHtml, so the subresource injection below skips it — see the
      // note there on why this is a flag and not a text match.
      playerOwnsOutHtml = true;
      if (!QUIET) {
        console.log(`Player: ${outHtml} (${report.images} image(s) inlined)`);
        // A player is the copy you SEND someone, and it carries your speaker notes by
        // default — the recipient reads them with one keypress in Present view. That is
        // the intended feature (you present the shared file yourself from any machine),
        // so the default stays opt-OUT; what was wrong is that it was SILENT. An author
        // who forgets `--strip-notes` ships their private remarks and is never told, and
        // the `player: true` front-matter path has no CLI moment at which to remember it.
        // So the export says what it is about to disclose, and names the flag. Counts the
        // MATERIALIZED array, so under `--strip-notes` there is nothing to warn about and
        // this stays silent (#1833).
        warnShippedNotes('player', { carriesSource: true });
        if (report.missing.length) console.warn(`  honesty: ${report.missing.length} asset(s) could not be inlined — ${report.missing.slice(0, 3).join(', ')}`);
        if (webEmbed?.count) console.log(`  embedded ${webEmbed.count} web picture(s) (--allow-remote), ${(webEmbed.bytes / 1024).toFixed(0)} KB`);
        if (webEmbed?.missing.length) console.warn(`  honesty: ${webEmbed.missing.length} web picture(s) could not be embedded and show as placeholders — ${webEmbed.missing.slice(0, 2).map((m) => `${m.url} (${m.reason})`).join('; ')}`);
        // --player-consent offers pictures placed with ![](…) only. Say what else the declared sites
        // carry that stays a placeholder (a web ![bg], a video), rather than let the author find out.
        if (PLAYER_CONSENT.length) {
          const unoffered = webBlockedAtRender.filter((b) => b.kind !== 'image' && PLAYER_CONSENT.includes(b.origin));
          if (unoffered.length) console.warn(`  note: ${new Set(unoffered.map((b) => b.url)).size} web background(s) or media from ${[...new Set(unoffered.map((b) => b.origin))].join(', ')} stay placeholders: --player-consent offers pictures placed with ![](…) only.`);
          if (!/id="lp-consent"/.test(finalPlayerHtml)) console.warn(`  note: --player-consent named ${PLAYER_CONSENT.join(', ')}, but no picture in the deck comes from there, so the player has no consent banner.`);
        }
        if (inflatedDocHtml && (hasStateChart || hasHydratedPlugins || hasFlowchart)) console.log('  baked dynamic components (state-chart / flowchart / plugin figures) to static SVG');
        else if (report.strippedScripts.length) console.warn(`  note: ${report.strippedScripts.length} runtime component(s) could not be baked — they will be blank in the player`);
        for (const n of pruneNotes) console.log(n);
      }
      // Say so rather than let the level go quietly missing: without the baked DOM the
      // player falls back to the pre-browser render, which carries no marker at all.
      //
      // UNGATED by --quiet, matching the mermaid re-render warnings above ("so an
      // automated pipeline sees them"): --quiet is exactly the mode a pipeline runs in,
      // and this is the only signal that a delivered artifact silently lost its marker.
      // Gated on there being something to mark, so a clean deck whose capture failed is
      // not told it is missing a marker that was never going to appear.
      if (!inflatedDocHtml && level !== 'off' && overflowing.length) {
        console.warn(`  honesty: the player DOM could not be captured — this player shows no overflow marker, not \`${level}\`.`);
      }
    } catch (err) {
      await closeChrome(imageEncoderBrowser);
      console.warn(`warning: --player assembly failed (${err?.message}); ${outFile} is unaffected, but ${outHtml} is the clean render, not the player.${unbuiltPlayerHint(err)}`);
    }
  } else if (FLUID_VIEW && FLUID_BEATS_READ) {
    // The fluid viewer runs the BUNDLED RUNTIME, which resolves the overflow level
    // from an export-settings block and otherwise falls back to `reader`. Without
    // the block the flag was silently ignored here: `--overflow-marker=off` still
    // drew a pill, and `author` drew a reader-styled pill with author wording.
    // Emitting it is the same channel the Marp bundle uses (lib/core/export-settings.js).
    fs.writeFileSync(
      outHtml,
      toFluidViewer(cleanDocHtml) + exportSettingsBlock({ overflowMarker: OVERFLOW_MARKER.marker }),
    );
    if (!QUIET) console.log(`Fluid viewer: ${outHtml}`);
  } else if (READ_VIEW) {
    // Projected from the measured, SPLIT-BAKED document — so the article reflects the pages a
    // reader actually gets, not the pre-layout guess. (The SOURCE is the baked capture where
    // one was taken; see the note at the call below. This comment said `cleanDocHtml` and was
    // left behind when that changed.) AFTER THE RASTER, deliberately, exactly as the fluid
    // rewrite above is: the PDF / PPTX / PNG were rendered from the clean file written before
    // this line, so those bytes do not move.
    //
    // `cleanDocHtml` IS NOT REASSIGNED, and that is load-bearing rather than style. It is
    // the module's one handle on the SLIDE document, and three things downstream still
    // need it: the caption projection narrates `section[data-lattice-slide]` from it, and
    // `notesPerRenderedPage` / `writeCaptionsSidecar` index off the same string. Pointing
    // it at the article — which by design contains no sections at all — silently produced
    // ZERO .vtt files for `--read --captions` and blamed the deck ("nothing to narrate")
    // rather than the flag. `--fluid` above never had the bug because it writes without
    // reassigning; this now does the same. Found by an independent checker.
    // THE BAKED CAPTURE, not the static render — see the `PLAYER || READ_VIEW` bake above.
    // `cleanDocHtml` still leaves a ```mermaid fence as its source, and the fence's rendered
    // SVG carries every label in a `<foreignObject>` that this function's own sanitizer
    // removes. Falls back to the static render whenever the capture did not happen, which is
    // the article that shipped before.
    //
    // The scheme is `readFrontMatterColorMode` rather than the palette-derived one: this is the
    // DECK's declared intent, which is what the slide sections carry and what the player honors.
    // See the mapping at the call — `print` resolves to a light canvas, `system` defers to the
    // reader's OS, and anything unrecognized falls through to the document's default.
    const articleDoc = await buildReadingArticleDocument(
      inflatedDocHtml || cleanDocHtml,
      (readFrontMatterColorMode(md) || '').trim().toLowerCase()
    );
    if (articleDoc) {
      fs.writeFileSync(outHtml, articleDoc);
      if (!QUIET) console.log(`Reading article: ${outHtml}`);
    } else if (!QUIET) {
      // Never silent: the operator asked for an article and is getting the slide stack.
      console.warn(`  warning: no reading article could be projected; ${outHtml} is the clean render.`);
    }
  }
  // The web-page notes warning is decided HERE, from what actually landed at `outHtml`, not up
  // where the plain render is written: the player (which warns for itself), the reading article
  // (which carries no notes) and the `--fluid` viewer (which does, even beside a pdf/pptx/png)
  // all rewrite that file after that point, and a player whose assembly failed leaves the plain
  // render behind (#1833). The `--keep-html` sidecar of a pdf/pptx/png is a tooling copy, not a
  // deliverable, and is not counted.
  if (!playerOwnsOutHtml && (OUT_FORMAT === 'html' || (FLUID_VIEW && FLUID_BEATS_READ)) && fs.existsSync(outHtml)
    && /<aside class="lattice-notes"/.test(fs.readFileSync(outHtml, 'utf8'))) {
    warnShippedNotes('web page');
  }
  // ── The LIVE document's remote-subresource policy ────────────────────────────────────
  // Whatever HTML this run leaves at `outHtml` is a document someone OPENS — the `.html`
  // deliverable, the `--fluid` viewer, or the sidecar written beside a pdf/pptx/png — and
  // `--fluid`'s own help calls its output "a single emailable file". A deck's remote image
  // therefore beacons on the RECIPIENT's machine, on every open: measured, 2 requests from a
  // plain `.html` and 2 from a `--fluid` export, against 0 from the player. That is the same
  // harm the preview CSP exists to stop, in a file that has left the building.
  //
  // AFTER THE RASTER, DELIBERATELY, and this placement is the whole reason the PDF/PPTX/PNG
  // bytes do not move: those were rendered from the clean file written above, before this
  // line. The raster renders are contained a different way, at launch: every browser this run
  // starts is kept off the network unless --allow-remote (lib/core/offline-chromium.js; the
  // 2026-09-01 posture, revised 2026-09-24 once packages let a stranger's content into a deck).
  //
  // SKIPPED ONLY FOR THE ASSEMBLED PLAYER, and decided from STATE rather than from the
  // document's text. This was `!/http-equiv=["']Content-Security-Policy["']/i.test(live)` —
  // a match against the WHOLE rendered file, deck body included — and that let a deck switch
  // off its own export's policy, which is the one actor this control exists to defend
  // against. Two vectors, both measured firing a beacon:
  //
  //   · a raw `<meta http-equiv="Content-Security-Policy">` written in the deck BODY. A CSP
  //     meta outside <head> is ignored by browsers, so the artifact ended up with no
  //     effective policy at all;
  //   · markdown-it's `escapeHtml` does not escape `'`, so an unhighlighted code block, an
  //     inline code span, or a front-matter `style:` comment carrying
  //     `http-equiv='Content-Security-Policy'` suppressed it by ACCIDENT, on a deck whose
  //     author was documenting the feature rather than attacking it.
  //
  // A `<head>`-scoped text match would still fall to the second one, because a deck's
  // `style:` lands in a `<style>` inside <head>. Nothing the deck writes can reach this
  // flag, which is why the skip is a flag.
  //
  // See engineering/decisions/2026-09-01-export-remote-subresource-posture.md.
  if (!playerOwnsOutHtml && fs.existsSync(outHtml)) {
    const live = fs.readFileSync(outHtml, 'utf8');
    // The same file keeps the deck's own raw HTML live, by design (theme-css note § 10): say
    // so when the deck carries any, rather than hand someone a file that runs code without a
    // word. Counted on the bytes this run leaves, so `--read`'s sanitized article reports
    // nothing, and a `--player` whose assembly failed (the plain render left in place) does.
    if (!QUIET) {
      const { countLiveAuthorHtml, formatLiveAuthorHtmlWarning } = require('./lib/core/live-author-html');
      const rel = path.relative(process.cwd(), outHtml);
      const shown = rel && !rel.startsWith('..') ? rel : outHtml;
      for (const line of formatLiveAuthorHtmlWarning(countLiveAuthorHtml(live), shown, { sidecar: OUT_FORMAT !== 'html' })) console.warn(line);
    }
    // The load lock (script, frame, stylesheet) applies unless the author passed --allow-remote, the flag that
    // already means "this export may reach the network" (lib/core/export-load-lock.js).
    // Immediately after `<head>`, because a CSP meta governs only what the parser has not
    // already reached — a stylesheet link above it is already in flight. Measured on a real
    // export: the meta lands at byte 56, the charset at 253, the (since inlined) KaTeX <link> at ~865k.
    const withCsp = live.replace(/<head(\s[^>]*)?>/i, (tag) => `${tag}${flags['allow-remote'] ? subresourceCspMeta() : lockedCspMeta()}`);
    if (withCsp !== live) fs.writeFileSync(outHtml, withCsp);
    else if (!QUIET) console.warn(`  warning: ${outHtml} has no <head>, so it carries no remote-subresource policy.`);
  }
  // Read-along captions ride alongside ANY output format — a .vtt is a sidecar next to the deck,
  // not baked into its bytes. `--strip-notes` blanks the note channel (materializedNotes) but NOT
  // the projection and NOT the captions: a caption is public-facing narration generated from slide
  // content, so it composes with `--strip-notes` (ship captions, drop notes). It used to suppress
  // the projection too, which was the only way to stop the flag leaking the notes it had just
  // scrubbed — unnecessary now that nothing promotes a note into narration.
  if (CAPTIONS) {
    // PAGE-bound notes, not authored ones: `projectDeckSpeechFromHtml` projects the
    // RENDERED sections, so feeding it the authored array made the two lengths disagree
    // the moment a slide split — and `mergeNarration` then dropped the projection
    // rather than misalign. One index space fixes all
    // three channels at once.
    const pageNotesForCaptions = notesPerRenderedPage(cleanDocHtml, materializedNotes);
    await writeCaptionsSidecar(outFile, pageNotesForCaptions.length, slideSayLines, captionScript);
  }
}

// P6 — the self-contained player's CSS + font prune. The orchestration (which probes run,
// the computed-style gate, the font merge, the guarded re-wrap) is ONE kernel shared with the
// Studio, `prunePlayerHtml` in lib/export/player-prune.js (HARD RULE #1; decisions/
// 2026-10-16-player-as-library-audit.md §11). This host supplies only the PAGE: a scratch
// Chromium tab holding the real player, where the kernel's probes run via `page.evaluate`.
//
// Runs in its OWN short-lived hardened browser (--disable-dev-shm-usage), NOT the
// render browser: by the time the player is assembled the render browser has
// consumed /dev/shm (raster + PDF + SVG twins), and a second 1 MB+ page on top of
// that crashes the small-container Chromium. A dedicated hardened instance is
// isolated from that pressure and can't perturb the deliverable render.
async function prunePlayerCssInPage(playerHtml, connector) {
  const { prunePlayerHtml } = require('./lib/export/player-prune.js');
  return prunePlayerHtml(playerHtml, async (html) => {
    const pruneOpts = {
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', ...OFFLINE_ARGS],
      headless: 'new',
      timeout: LAUNCH_TIMEOUT_MS,
    };
    if (CHROME_EXEC) pruneOpts.executablePath = CHROME_EXEC;
    // Every call races the browser's `disconnected` event and the watchdog, as the render's do, and the close cannot
    // hang (closeChrome). A page that will not open ships the full CSS (the kernel's rule), and says why on stderr.
    let pruneBrowser = null;
    const close = () => closeChrome(pruneBrowser);
    try {
      pruneBrowser = await puppeteer.launch(pruneOpts);
      const scratch = await guard(pruneBrowser, () => pruneBrowser.newPage(), 'CSS prune: new page', RENDER_WATCHDOG_MS);
      await guard(pruneBrowser, () => scratch.setContent(html, { waitUntil: 'domcontentloaded', timeout: 60000 }), 'CSS prune: load', RENDER_WATCHDOG_MS);
      return { run: (probe, arg) => guard(pruneBrowser, () => scratch.evaluate(probe, arg), `CSS prune: ${probe.name || 'probe'}`, RENDER_WATCHDOG_MS), close };
    } catch (e) {
      await close();
      if (!QUIET) console.error(`  ⚠ CSS prune skipped (${e?.message || e}); shipping full CSS`);
      throw e;
    }
  }, connector);
}

// The plain `.html` page: one view, no runtime, so the player's kernel runs with a connector that
// names the page itself and no view states, and keeps its overflow watcher's late classes
// (lib/export/player-prune.js PLAIN_PAGE_CONNECTOR). It keeps only the rules the deck's own elements match
// and ships the full sheet when its computed-style gate sees any difference
// (engineering/decisions/2026-12-05-css-architecture.md §10 item 5). Measured at 4x CPU: focus
// keeps 232 of 5,813 rules and reaches ready 39% sooner, the 120-slide gallery 21%; screen and
// print identical on every element.
// `LATTICE_CSS_TRIM=off` ships the whole sheet, with its sentinels (lib/core/export-shell-marks.js): for
// tools that swap or measure the full sheet in a plain `.html`, such as tools/conformance-render.js.
const CSS_TRIM = process.env.LATTICE_CSS_TRIM !== 'off';
async function prunePlainHtml(file) {
  try {
    const done = fs.readFileSync(file, 'utf8');
    const pr = await prunePlayerCssInPage(done, require('./lib/export/player-prune.js').PLAIN_PAGE_CONNECTOR);
    if (pr.applied && pr.html) fs.writeFileSync(file, pr.html);
    if (!QUIET) {
      if (pr.saved > 0) console.log(`  pruned unused CSS: ${pr.keptRules}/${pr.totalRules} rules kept, ${(pr.saved / 1024).toFixed(0)} KB saved`);
      if (pr.gateFailed) console.log('  note: CSS prune skipped — computed-style gate flagged a diff; shipping full CSS');
    }
  } catch (e) {
    if (!QUIET) console.log(`  note: CSS prune skipped (${e?.message}); shipping full CSS`);
  }
}

// Rasterize every SVG `<img>`/`background-image` reference in the loaded deck
// page to a right-sized PNG data URL, and swap the references in place — the
// vector-PDF portability fix for #690 (see the call site). Only <img> src and
// inline-style background-image URLs ending .svg (or data:image/svg+xml) are
// touched. Each unique URL is rendered once in a scratch page at its intrinsic
// aspect ratio, sized to 2x its largest on-slide placement (the raster-twin
// resolution #681 verified on-device), transparent background preserved. Any
// per-image failure warns and leaves that reference vector — the deck must
// never be lost to a portability fix. Returns the number of swapped references.
/**
 * Compose the vector PDF with the SHARED writer (lib/core/pdf-compose), inside this page.
 * Returns the PDF bytes, or null when the writer could not run — the caller then prints
 * with Chrome, exactly as before, and this says why. The page is read and photographed
 * on its export face (`.lattice-exporting`), the same face the Studio photographs.
 */
/** The shared writer's local-file reader: the deck's folder and Lattice's install only. */
const pdfAssets = require('./lib/export/pdf-asset-reader.js').createAssetReader([mdFile && mdFile !== '-' ? path.dirname(path.resolve(mdFile)) : process.cwd(), PKG_ROOT]);

// The shared slide camera for this run (lib/core/slide-camera.mjs): the one way a slide becomes a picture, here and in the
// Studio. Null when its bundle is missing, and every caller then keeps Chrome's own screenshot.
async function slideCameraFor(page) {
  slideCameraFor.cache ||= new WeakMap();
  if (!slideCameraFor.cache.has(page)) {
    let cam = null;
    try {
      // The same places the page itself may read: the deck, Lattice's install, and the folders of the stylesheet and palettes the command line names.
      const camConfine = require('./lib/core/file-confine.js').createFileConfiner([...DECK_CONFINE.roots, ...(cssFile ? [path.dirname(path.resolve(cssFile))] : []), ...paletteFiles.map((f) => path.dirname(path.resolve(f)))]);
      cam = await require('./lib/export/cli-camera.js').createCliCamera(page, { bundlePath: path.join(PKG_ROOT, 'dist', 'lattice-pdf-compose-min.js'), confine: camConfine, allowRemote: !!flags['allow-remote'], warn: (m) => { if (!QUIET) console.error(m); } });
    } catch (e) {
      if (!QUIET) console.error(`  ⚠ slide camera unavailable (${e?.message || e}); using Chrome's screenshot`);
    }
    slideCameraFor.cache.set(page, cam);
  }
  return slideCameraFor.cache.get(page);
}

async function composePdfInPage(g, page) {
  composePdfInPage.pages ||= new WeakSet();
  const bundle = path.join(PKG_ROOT, 'dist', 'lattice-pdf-compose-min.js');
  if (!fs.existsSync(bundle)) {
    if (!QUIET) console.log('  PDF writer: dist/lattice-pdf-compose-min.js is missing (run `npm run build`); printing with Chrome instead.');
    return null;
  }
  try {
    const wasm = fs.readFileSync(require.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm')).toString('base64');
    await g(() => page.addScriptTag({ content: fs.readFileSync(bundle, 'utf8') }), 'load the PDF writer');
    // THE CAMERA is the one piece each host supplies. Here it is Chrome itself: the page
    // calls back into Node, which screenshots the slide as it stands (the drawn text and
    // shapes already hidden). Chrome sees exactly what is on the slide — local images,
    // CSS backgrounds, filters. Both hosts now take the picture with the SAME camera (lib/core/slide-camera.mjs):
    // this binding is only where the CLI answers its request for a picture's bytes, and the fallback when the camera cannot run.
    const handles = await g(() => page.$$('section[data-lattice-slide]'), 'collect slide handles');
    const PHOTO_FN = '__latticePdfPhoto', ASSET_FN = '__latticePdfAsset', FACES_FN = '__latticePdfFontFaces';
    composePdfInPage.handles = handles;
    if (!composePdfInPage.pages.has(page)) {
      composePdfInPage.pages.add(page);
      await page.exposeFunction(PHOTO_FN, async (i, scale, type) => {
        // THE SHARED CAMERA (lib/core/slide-camera.mjs), the one the Studio's PDF takes: the same pixels from either
        // host. Chrome's own screenshot is the fallback when the bundle cannot be read.
        const cam = await slideCameraFor(page);
        if (cam) {
          const buf = await cam.shoot(i, { scale, type: type === 'jpeg' ? 'jpeg' : 'png', quality: PDF_PHOTO_QUALITY, face: 'screen', fastPng: PDF_PHOTO_FAST });
          return buf.toString('base64');
        }
        const h = composePdfInPage.handles[i];
        // deviceScaleFactor changes pixel density only, never layout.
        if (scale !== 1) await page.setViewport({ width: slideW, height: slideH, deviceScaleFactor: scale });
        try {
          // Align the slide's top edge with the viewport's exactly: scrollIntoView can leave
          // it a few px off (measured -4 px on slide 1), and the screenshot then clips it.
          await h.evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top));
          const buf = await h.screenshot(type === 'jpeg'
            ? { type: 'jpeg', quality: PDF_PHOTO_QUALITY, captureBeyondViewport: false }
            : { type: 'png', optimizeForSpeed: PDF_PHOTO_FAST, captureBeyondViewport: false });
          return Buffer.from(buf).toString('base64');
        } finally {
          if (scale !== 1) await page.setViewport({ width: slideW, height: slideH, deviceScaleFactor: 1 });
        }
      });
      // Image and font bytes, and a local stylesheet's @font-face rules, for the writer. The
      // deck's own scripts can call these too: lib/export/pdf-asset-reader.js is the boundary.
      await page.exposeFunction(ASSET_FN, async (url) => pdfAssets.asset(url));
      await page.exposeFunction(FACES_FN, async (href) => pdfAssets.fontFaceRules(href));
    }
    // Its own watchdog, scaled to the deck: the 116-slide 4K gallery composes in ~31 s (a 4K
    // slide's photo is JPEG at 2560 px; PNG-first is for 16:9 and HD), and a
    // bigger deck on slower hardware must not hit the per-call 90 s one mid-write.
    const composeMs = Math.min(COMPOSE_MAX_MS, Math.max(RENDER_WATCHDOG_MS, handles.length * 4000));
    const out = await guard(page.browser(), () => page.evaluate(async (wasmB64, fnName, assetFn, epochMs, facesFn, photoScale, failAfterHide, jpegQuality, imageSetting, fontPolicy) => {
      const L = globalThis.LatticePdfCompose;
      const secs = [...document.querySelectorAll('section[data-lattice-slide]')];
      // THE FACE: the export face (`.lattice-exporting`), the one the Studio photographs too.
      // NOT print media: the print face still draws a spotlight's hard 70% ellipse (#2400
      // softened it in the export face only), and a hard arc across the slide is the very
      // defect this work began from — measured on the owner's `backdrop: "full spot-tr"` deck.
      for (const s of secs) s.classList.add('lattice-exporting');
      const unb64 = (b64) => {
        const b = atob(b64);
        const bytes = new Uint8Array(b.length);
        for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
        return bytes;
      };
      // A busy slide's JPEG is the PNG just taken, re-encoded here by Chrome's own encoder: no second
      // screenshot (scroll, viewport, capture), so a busy slide costs ~50 ms more, not ~100.
      let lastPng = null;
      const camera = async (section, { scale = 1, type = 'png' } = {}) => {
        if (type === 'jpeg' && lastPng && lastPng.section === section && lastPng.scale === scale) {
          const bmp = await createImageBitmap(new Blob([lastPng.bytes], { type: 'image/png' }));
          const canvas = new OffscreenCanvas(bmp.width, bmp.height);
          canvas.getContext('2d').drawImage(bmp, 0, 0);
          lastPng = null;
          return { bytes: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: jpegQuality })).arrayBuffer()), type: 'jpeg' };
        }
        const bytes = unb64(await window[fnName](secs.indexOf(section), scale, type));
        lastPng = type === 'jpeg' ? null : { section, scale, bytes };
        return { bytes, type: type === 'jpeg' ? 'jpeg' : 'png' };
      };
      const fetchAsset = async (url) => unb64(await window[assetFn](url));
      const bin = atob(wasmB64);
      const wasmBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) wasmBytes[i] = bin.charCodeAt(i);
      let composed;
      try {
        const readFontFaceRules = (href) => window[facesFn](href);
        composed = await L.composeDeckPdf(secs, { camera, fetchAsset, fetchBytes: fetchAsset, readFontFaceRules, harfbuzzWasm: wasmBytes, date: new Date(epochMs), photoScale: Number(photoScale) || 1, failAfterHide, images: imageSetting, fonts: fontPolicy });
      } catch (e) {
        // Carry the page-side stack across CDP: puppeteer keeps only the message.
        return { error: String(e?.stack || e) };
      }
      const { bytes, report } = composed;
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { b64: btoa(s), report };
    }, wasm, PHOTO_FN, ASSET_FN, require('./lib/core/pdf-timestamps').resolveEpoch() * 1000, FACES_FN, process.env.LATTICE_PDF_PHOTO_SCALE, process.env.LATTICE_PDF_TEST_FAIL === 'after-hide', PDF_PHOTO_QUALITY / 100, IMAGE_SETTING, FONT_POLICY), 'compose pdf', composeMs);
    if (out.error) throw Object.assign(new Error(out.error.split('\n')[0]), { stack: out.error });
    await g(() => page.evaluate(() => { for (const s of document.querySelectorAll('section.lattice-exporting')) s.classList.remove('lattice-exporting'); }), 'restore the page after compose');
    if (!QUIET) {
      const r = out.report;
      const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
      const refused = sum(r.refusedText) + sum(r.refusedShapes) + sum(r.refusedImages);
      console.log(`  PDF writer: ${r.words} words, ${r.shapes} shapes and ${r.images} images drawn as vectors or originals${refused ? `, ${refused} left in the photo` : ''} (--chrome-pdf prints with Chrome instead)`);
      // Name the slides, so an author can go and look (a system font, an emoji, a filter …).
      for (const { slide, why } of (r.photoContent || []).slice(0, 12)) console.log(`    slide ${slide}: ${Object.entries(why).map(([k, v]) => `${v} ${k}`).join(', ')} kept in the photo`);
      if ((r.photoContent || []).length > 12) console.log(`    … and ${r.photoContent.length - 12} more slides (LATTICE_PDF_REPORT=file.json lists them all)`);
    }
    if (process.env.LATTICE_PDF_REPORT) fs.writeFileSync(process.env.LATTICE_PDF_REPORT, JSON.stringify(out.report, null, 2));
    return Buffer.from(out.b64, 'base64');
  } catch (e) {
    // Put the page back BEFORE Chrome prints it: the compose may have hidden every drawn word
    // and shape (and may still be running); the export face is the Studio's, not the printer's.
    try {
      // Guarded: on a wedged renderer an unguarded evaluate would wait out protocolTimeout.
      await g(() => page.evaluate(() => {
        window.__latticePdfAbort?.();
        for (const s of document.querySelectorAll('section.lattice-exporting')) s.classList.remove('lattice-exporting');
      }), 'abort the PDF writer');
    } catch {}
    // Said even under --quiet (on stderr): a silent switch of writer is a different PDF.
    console.error(`  PDF writer failed (${String(e?.message || e).split('\n')[0]}); printing with Chrome instead.`);
    if (process.env.LATTICE_PDF_DEBUG) console.error(e?.stack || e);
    return null;
  }
}

async function rasterizeSvgImagesInPage(browser, g, page) {
  // Pass 1 — collect: every SVG image URL (absolutized) with the largest
  // placement box it occupies, measured from the real layout.
  const refs = await g(() => page.evaluate(() => {
    // Fragment views (sprite.svg#view) are skipped: a raster twin would swap
    // the fragment's view for the whole sprite sheet. A data: URL can't carry
    // a raw `#` (it would have terminated the URL), so only fetchable URLs
    // get the fragment test.
    const isSvgUrl = (u) => /^data:image\/svg\+xml/i.test(u) || (!u.includes('#') && /\.svg(?:\?.*)?$/i.test(u));
    const out = {};
    const add = (url, rect) => {
      if (!url || !isSvgUrl(url)) return;
      const r = out[url] || (out[url] = { w: 0, h: 0 });
      r.w = Math.max(r.w, rect.width);
      r.h = Math.max(r.h, rect.height);
    };
    for (const img of document.images) add(img.currentSrc || img.src, img.getBoundingClientRect());
    for (const el of document.querySelectorAll('[style*="background-image"]')) {
      // Walk EVERY url() token — a declaration can layer a gradient scrim over
      // the image — and never let one malformed URL abort the collect: the
      // deck must not be lost to a portability fix.
      for (const m of (el.style.backgroundImage || '').matchAll(/url\(["']?([^"')]+)["']?\)/gi)) {
        try { add(new URL(m[1], document.baseURI).href, el.getBoundingClientRect()); } catch (_e) { /* skip this token */ }
      }
    }
    return out;
  }), 'collect svg images');
  const urls = Object.keys(refs);
  if (!urls.length) return 0;

  // Pass 2 — rasterize each unique SVG once in a scratch page.
  const map = {};
  const scratch = await g(() => browser.newPage(), 'svg raster page');
  try {
    for (const url of urls) {
      try {
        // A file:// SVG can't load as a subresource of the about:blank scratch
        // page (Chromium blocks local subresources off non-file pages), so
        // inline it as a data: URL; data:/http(s) sources load as-is.
        if (url.startsWith('file:') && !DECK_CONFINE.allows(url)) continue; // a real path outside the deck folder is not read
        const src = url.startsWith('file:')
          ? `data:image/svg+xml;base64,${fs.readFileSync(fileURLToPath(url)).toString('base64')}`
          : url;
        await g(() => scratch.setContent(
          '<!DOCTYPE html><html><body style="margin:0"><img id="t" style="display:block"></body></html>',
        ), 'svg scratch doc');
        // Assign src via evaluate (never string-interpolated into markup) and
        // wait for the actual load result — a failed load throws to the catch
        // below, leaving that reference vector instead of swapping in a blank.
        const nat = await g(() => scratch.evaluate(async (s) => {
          const i = document.getElementById('t');
          const loaded = await new Promise((resolve) => {
            i.onload = () => resolve(true);
            i.onerror = () => resolve(false);
            i.src = s;
          });
          try { await i.decode(); } catch (_e) { /* naturalWidth fallback below */ }
          return { ok: loaded, w: i.naturalWidth, h: i.naturalHeight };
        }, src), 'load svg');
        if (!nat.ok) throw new Error('image failed to load');
        // Intrinsic aspect from the SVG itself; a viewBox-less SVG reports 0,
        // so fall back to its placement box (then the slide) for the ratio.
        const disp = refs[url];
        const natW = nat.w || disp.w || slideW;
        const natH = nat.h || disp.h || slideH;
        // 2x the placement box on EACH axis independently: a cover placement of
        // an extreme-aspect asset (a pano full-bleed, a tall column) is
        // constrained by its SHORT axis, so a long-edge-only target would
        // under-resolve exactly the placements #690 is about. Floor for tiny
        // marks, cap the long edge so a pano can't paint an OOM-sized canvas.
        let scale = Math.max((2 * Math.max(disp.w, 1)) / natW, (2 * Math.max(disp.h, 1)) / natH);
        const longEdge = Math.max(natW, natH) * scale;
        if (longEdge < 64) scale *= 64 / longEdge;
        if (longEdge > 4096) scale *= 4096 / longEdge;
        const outW = Math.max(1, Math.round(natW * scale));
        const outH = Math.max(1, Math.round(natH * scale));
        await g(() => scratch.setViewport({ width: outW, height: outH, deviceScaleFactor: 1 }), 'size svg viewport');
        await g(() => scratch.evaluate((w, h) => {
          const i = document.getElementById('t');
          i.style.width = `${w}px`;
          i.style.height = `${h}px`;
        }, outW, outH), 'size svg');
        const png = await g(() => scratch.screenshot({
          type: 'png',
          omitBackground: true,
          clip: { x: 0, y: 0, width: outW, height: outH },
        }), 'raster svg');
        map[url] = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
      } catch (e) {
        console.warn(`  ⚠ Could not rasterize SVG image (${url.slice(0, 96)}): ${e.message} — leaving it vector.`);
      }
    }
  } finally {
    try { await scratch.close(); } catch (_e) { /* browser teardown owns it */ }
  }
  if (!Object.keys(map).length) return 0;

  // Pass 3 — swap in place, layout-neutrally. An <img> is pinned to its
  // laid-out box FIRST (the twin's intrinsic size is 2x the placement, so an
  // intrinsically-sized image would otherwise re-lay-out at double size — and
  // this runs after the overflow/autosplit measurements, which must stay
  // true). Background declarations replace only the matched url() tokens, so
  // layered gradient scrims survive.
  const swapped = await g(() => page.evaluate((twins) => {
    let n = 0;
    for (const img of document.images) {
      const key = img.currentSrc || img.src;
      if (!twins[key]) continue;
      const r = img.getBoundingClientRect();
      if (r.width && r.height) {
        img.style.width = `${r.width}px`;
        img.style.height = `${r.height}px`;
      }
      img.src = twins[key];
      n++;
    }
    for (const el of document.querySelectorAll('[style*="background-image"]')) {
      const bg = el.style.backgroundImage || '';
      const next = bg.replace(/url\(["']?([^"')]+)["']?\)/gi, (token, u) => {
        try {
          const abs = new URL(u, document.baseURI).href;
          if (twins[abs]) { n++; return `url("${twins[abs]}")`; }
        } catch (_e) { /* leave this token as-is */ }
        return token;
      });
      if (next !== bg) el.style.backgroundImage = next;
    }
    return n;
  }, map), 'swap svg images');
  // Let the swapped-in data: images decode before print.
  await g(() => page.evaluate(() => Promise.all(
    [...document.images].map((i) => (i.complete ? null : i.decode().catch(() => {}))),
  )), 'settle swapped images');
  return swapped;
}

// What a finished page's entities spell (`&#x1F389;`, `&laquo;`). A face is cut to every character in the raw page (player-fonts.js) plus
// these, so a character written only as an entity keeps its glyph. Only the entity references are decoded, by parse5 (the HTML parser jsdom
// uses): parsing the whole page in jsdom read every inline stylesheet into CSS objects, 1.6 s of a 4.2 s one-slide render. An entity in a
// <style> or <script> counts here although a browser leaves it as text: that keeps one glyph too many, never one too few.
function entityChars(html) {
  const refs = html.match(/&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);?/gi);
  if (!refs) return '';
  const { parseFragment } = require('parse5');
  let text = '';
  const walk = (node) => {
    if (node.nodeName === '#text') text += node.value;
    for (const child of node.childNodes || []) walk(child);
  };
  walk(parseFragment([...new Set(refs)].join(' ')));
  return text;
}

async function applyFontPolicyToHtml(file) {
  try {
    const done = fs.readFileSync(file, 'utf8');
    const shown = entityChars(done);
    const cut = await require('./lib/export/player-fonts.js').subsetEmbeddedFonts(done, { ...FONT_POLICY, extraChars: shown });
    if (cut.applied) fs.writeFileSync(file, cut.html);
  } catch { /* the finished render stays as written */ }
}

// Driver: render once; on a Chrome target crash / wedge (NOT an author-fixable
// layout error) retry exactly once with hardening flags before giving up loud
// and non-zero. This turns a transient, environmental Chrome failure into a
// few-seconds-then-retry instead of a multi-minute hang to the outer timeout (#502).
(async () => {
  try {
    await renderExport({ hardened: false });
  } catch (e) {
    if (isTargetGone(e)) {
      console.warn(`  ⚠ render failed (${(e.message || String(e)).split('\n')[0]}) — retrying once with hardening flags (--disable-dev-shm-usage --disable-gpu)…`);
      await renderExport({ hardened: true });
    } else {
      throw e;
    }
  }
  // The `font-embedding:` policy on every finished `.html` that is not a sealed player (lib/core/font-policy.js): the plain page, `--read` and
  // `--fluid`. The emoji slices are cut to the deck's own emoji, `font-embedding: system` drops the engine's faces, `font-embedding: exact` cuts the text
  // faces. The player cuts inside its own assembly, where its policy hashes are written, so it is left alone here.
  // The plain page carries only its deck's rules. Not the player (it prunes inside its own assembly), and not
  // `--fluid` or `--read`, whose runtime or article markup the probe does not see.
  if (OUT_FORMAT === 'html' && !PLAYER && !FLUID_VIEW && !READ_VIEW && CSS_TRIM) await prunePlainHtml(outFile);
  if (OUT_FORMAT === 'html' && !PLAYER) await applyFontPolicyToHtml(outFile);
  // Only here, on a fully successful render: the raster has been captured from the sidecar
  // and any viewer rewrite is done, so a byproduct `.html` can go (see removeSidecarHtml).
  removeSidecarHtml();
})().catch((e) => {
  // A FAILED `.html` render must not leave a complete-looking deliverable behind.
  // Every other format writes its artifact only on success, so a failure leaves no
  // file. `.html` is the exception by construction — outHtml IS outFile, and it is
  // written before the browser launches and rewritten on the hardened retry — so a
  // crash here left a 2.5 MB PRE-SPLIT, unmeasured document at the deliverable path,
  // indistinguishable from a good render and overwriting any previous good one
  // (red-team, this PR). Absence is the honest outcome; unlink so the caller sees
  // "no artifact" like every other format. Best-effort: a failing unlink must not
  // mask the render error we are about to report.
  if (OUT_FORMAT === 'html') {
    try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch { /* report the real error below */ }
  }
  // Surface render/export failures as a one-line error (matching readFileOrDie),
  // not a raw unhandled-rejection stack trace that reads like a crash.
  console.error(`error: ${e?.message ? e.message : e}`);
  process.exit(1);
});

// Attach each slide's speaker note as a PDF "Text" annotation (a sticky note)
// in the top-left corner of its page, so any PDF viewer surfaces it on click.
// Slides without a note get no annotation. Returns the modified PDF bytes; on
// any pdf-lib failure it falls back to the un-annotated bytes (the visible deck
// must never be lost to a notes problem).
/**
 * The per-PAGE notes of the FINAL, post-split document. Parses the sections and hands
 * them to notes-core, which owns the binding rule (and is dependency-free, so it takes
 * the parsed list rather than reaching for a parser itself). Falls back to the authored
 * array when the document has no recognizable sections, so a deck that never split is
 * byte-identical either way.
 */
function notesPerRenderedPage(docHtml, authored, opts = {}) {
  const at = String(docHtml || '').search(/<section\b[^>]*\bdata-lattice-slide=/);
  if (at < 0) return authored;
  try {
    const parts = splitSections(docHtml.slice(at))
      .filter((p) => p.type === 'section');
    // `opts.reader`: each page's reader note joins its speaker note, labeled (`exportedNotes` is the same join, per slide).
    return parts.length ? notesCore.notesPerRenderedPage(parts, opts) : authored;
  } catch { return authored; }
}

async function embedNotesInPdf(pdfBytes, notes) {
  if (!notes.some(Boolean)) return pdfBytes;
  try {
    const { PDFDocument, PDFName, PDFString } = require('pdf-lib');
    const doc = await PDFDocument.load(pdfBytes);
    const pages = doc.getPages();
    // notes[i] is keyed to PDF page i (both derive from the slide array). Guard
    // the invariant: if a future transform ever made puppeteer emit a different
    // page count, annotating by index would silently land notes on wrong pages.
    if (pages.length !== notes.length) {
      console.warn(`  ⚠ Speaker notes: ${notes.length} slide notes but ${pages.length} PDF pages — skipping note annotations to avoid misplacement.`);
      return pdfBytes;
    }
    pages.forEach((pg, i) => {
      const note = notes[i];
      if (!note) return;
      const { height } = pg.getSize();
      const annot = doc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Name: 'Note',
        Open: false,
        // 24×24 icon tucked into the top-left (PDF origin is bottom-left).
        Rect: [12, height - 36, 36, height - 12],
        Contents: PDFString.of(note),
        T: PDFString.of('Speaker notes'),
        // Hidden (flag bit 2) by default: the note is embedded and
        // tool-extractable, but no icon mars the boardroom slide and it never
        // prints. --notes-icon omits the flag, exposing a clickable sticky note.
        ...(NOTES_ICON ? {} : { F: 2 }),
      });
      const ref = doc.context.register(annot);
      let annots = pg.node.get(PDFName.of('Annots'));
      if (!annots) {
        annots = doc.context.obj([]);
        pg.node.set(PDFName.of('Annots'), annots);
      }
      annots.push(ref);
    });
    return await pinPdfLibDates(doc).save();
  } catch (e) {
    console.warn(`  ⚠ Could not embed speaker notes into the PDF (${e.message}); writing deck without note annotations.`);
    return pdfBytes;
  }
}

// Assemble the --raster PDF: one page per slide image, page box matching the
// vector path's geometry exactly (CSS px → PDF points at 96px/in → 72pt/in), so
// page-size expectations, N-up printing, and the note-annotation Rect math all
// hold. Unlike the post-pass helpers below this must NOT swallow errors — there
// is no deck without it.
// `sheet` (from resolvePrintSheet, px @96dpi) → each slide fit + centered on that paper
// size; absent → the historical full-bleed slide-sized page. All geometry is px @96dpi;
// PDF points are px × 0.75 (72/96). pdf-lib's Y origin is bottom-left, so the fit rect's
// top-left y is flipped to `pageH - y - h`.
async function assembleRasterPdf(jpegBuffers, sheet) {
  const { PDFDocument } = require('pdf-lib');
  const { fitSlideOnSheet } = sheet ? require('./lib/core/print-sheet.mjs') : {};
  const doc = await PDFDocument.create();
  const PT = 0.75;
  for (const buf of jpegBuffers) {
    const img = await doc.embedJpg(buf);
    if (sheet) {
      const place = fitSlideOnSheet(slideW, slideH, sheet.pageW, sheet.pageH, 'page');
      const pg = doc.addPage([sheet.pageW * PT, sheet.pageH * PT]);
      // White paper under the fit+centered slide so the letterbox bands print white.
      pg.drawRectangle({ x: 0, y: 0, width: sheet.pageW * PT, height: sheet.pageH * PT, color: rgbWhite() });
      pg.drawImage(img, {
        x: place.x * PT,
        y: (sheet.pageH - place.y - place.h) * PT,
        width: place.w * PT,
        height: place.h * PT,
      });
    } else {
      const pg = doc.addPage([slideW * PT, slideH * PT]);
      pg.drawImage(img, { x: 0, y: 0, width: slideW * PT, height: slideH * PT });
    }
  }
  return await pinPdfLibDates(doc).save();
}

// pdf-lib's white (avoids importing `rgb` at module top just for this one call).
function rgbWhite() {
  const { rgb } = require('pdf-lib');
  return rgb(1, 1, 1);
}

// When --embed-source is set, attach the deck's ORIGINAL Markdown (as read from
// disk — before the Mermaid pre-render) to the PDF as an embedded file, so the
// artifact alone round-trips back to an editable deck. Any viewer with an
// attachments panel (Acrobat, Firefox's pdf.js, most desktops) surfaces it;
// `pdfdetach`/pdf-lib extract it in tooling. On any pdf-lib failure it returns
// the input bytes unchanged — provenance must never cost the visible deck
// (mirrors embedNotesInPdf).
async function embedSourceInPdf(pdfBytes) {
  if (!EMBED_SOURCE) return pdfBytes;
  try {
    const { PDFDocument } = require('pdf-lib');
    const doc = await PDFDocument.load(pdfBytes);
    await doc.attach(Buffer.from(attachableSource(md), 'utf8'), path.basename(mdFile), {
      mimeType: 'text/markdown',
      description: 'Lattice deck source (Markdown). Re-render with: lattice <this file> out.pdf',
    });
    return await pinPdfLibDates(doc).save();
  } catch (e) {
    console.warn(`  ⚠ Could not attach the Markdown source to the PDF (${e.message}); writing deck without it.`);
    return pdfBytes;
  }
}

// The source a SHARED copy carries — `--embed-source`'s attachment and `--reopenable`'s
// `.lattice` — with the privacy strips applied. Memoized per input string, so a run with both
// flags scrubs once and warns once.
const attachableMemo = new Map();
function attachableSource(src) {
  if (attachableMemo.has(src)) return attachableMemo.get(src);
  // Under --strip-notes / --strip-say the attached source is scrubbed too — else the PDF leaks
  // the speaker notes and/or caption text the outputs were careful to remove. Under the cut
  // measured against THIS document (`attachmentCut`), not the one measured against the
  // re-rendered `rawMd` — they are the same string on most decks and the guard says so for
  // free, but where they are not, a cut measured elsewhere is a guess.
  const cut = STRIP_NOTES || STRIP_SAY ? attachmentCut() : { boundary: undefined, measured: true };
  // ONLY WHEN IT ADDS SOMETHING. `!cut.measured` is also true when pass 2 itself fell back, and
  // pass 2 already warned about that in full. On a deck where `md === rawMd` — no Mermaid
  // fence, no auto-glossary, which is the large majority — there is no second document and
  // therefore no second problem, so repeating the warning says the same thing twice and the
  // repeat claims a distinction ("on the pre-Mermaid source rather than the rendered one") that
  // does not exist for that deck. Two warnings for one fault is how the real one stops being
  // read, which is the same failure this guard's own no-op regression had. Once per run.
  if (!cut.measured && md !== rawMd && !attachableMemo.size) {
    // Names the flags that are on and the format, as `strippedSlidesOrAuthored` does: an author
    // who ran `deck.pptx --reopenable` must not be told about a PDF and `--embed-source`. The
    // player embeds the deck too (its envelope), so `--player` is named, but never offered as a
    // flag to drop: for the player that would be the export itself.
    const dropable = [EMBED_SOURCE && '--embed-source', REOPENABLE && '--reopenable'].filter(Boolean);
    const flagList = [...dropable, PLAYER && '--player'].filter(Boolean).join(' / ');
    const advice = dropable.length ? `Drop ${dropable.join(' / ')}, or move the comment out of the list.` : 'Move the comment out of the list.';
    console.warn(
      `  WARNING: the deck source embedded in the ${PLAYER && !dropable.length ? 'player' : `.${OUT_FORMAT}`} could not have a note or say comment `
      + 'removed without changing the deck. This is the block-boundary case --strip-notes '
      + `reports, measured separately here because ${flagList} embeds the deck as you `
      + 'wrote it, before the Mermaid pre-render, which is not the document the slides were '
      + 'rendered from. The text is still removed from every copy; the embedded source will '
      + `re-import with that block boundary changed. ${advice}`
    );
  }
  const out = stripSharedSource(src, cut.boundary);
  attachableMemo.set(src, out);
  return out;
}

// `--reopenable`: the deck's `.lattice`, built by the kernel the Studio's "Re-openable in
// Lattice" uses (lib/core/reopenable.js), so the payload is the same file either tool writes.
//   · SOURCE — `mdRaw`, the deck as the author wrote it: before the Mermaid pre-render, and
//     before `--size` / `--print` rewrite its front matter for this one run. The recipient
//     edits the deck, not this export's settings. The privacy strips apply under the cut
//     measured on `md`, which differs from `mdRaw` in front matter only — and a front-matter
//     key is never a note's block boundary.
//   · COMMENTS — none. Review comments never ride in a PDF or PPTX (reopenable-exports §3.5),
//     and the CLI has none to give.
//   · PACKAGES — the installed theme and components this render used, as package folders, so
//     the deck opens styled on a machine that never ran `lattice packages add`. The Studio's
//     import gates them exactly as it gates a `.lattice` from the Studio.
//   · CLOCK — pinned like every PDF date (SOURCE_DATE_EPOCH, else the epoch), so a re-render of
//     an unchanged deck writes the same payload bytes.
//   · PHOTOS — what `photosToCarry` (lib/export/lattice-input.js) allows, at MAX_EMBEDDED_MEDIA_BYTES: the photos a
//     `.lattice` input carried, as their bytes; a photo from `assets/`, cleaned as the Studio's "Keep original" stores
//     one (`cleanAssetPhoto`), or left out and named with the reason. A `.lattice` OUTPUT uses the same function.
/** Name every photo a carried deck leaves out, and why: one the cleaner refused, and the ones past the cap. */
function reportPhotosLeftOut(carry, maxBytes, where) {
  const { printableLine } = require('./lib/cli/package-gate.js');
  for (const r of carry.refused) console.warn(printableLine(`  ⚠ the photo ${r.name} is left out of ${where}: ${r.why}`));
  if (carry.omitted.length) {
    const n = carry.omitted.length;
    console.warn(printableLine(`  ⚠ ${n} photo${n === 1 ? '' : 's'} left out of ${where} to stay under ${Math.floor(maxBytes / 1_048_576)} MB (or ${require('./lib/packages/limits.js').MAX_LATTICE_PHOTOS} photos): ${carry.omitted.join(', ')}`));
  }
}
let reopenableMemo = null;
function reopenableDate() {
  return new Date(resolveEpoch() * 1000);
}
function reopenableLattice() {
  if (reopenableMemo) return reopenableMemo;
  const packages = [];
  if (installedTheme) packages.push({ type: 'theme', name: paletteName, files: packagesHome.readFolder(installedTheme.dir) });
  for (const p of REOPENABLE_COMPONENTS) packages.push({ type: 'component', name: p.name, files: packagesHome.readFolder(p.dir) });
  // The installed finishes the deck uses, as the `.lattice` output carries them (LATTICE-FILE-1.0 §4).
  const { refusePackage } = require('./lib/cli/package-gate.js');
  const finishes = require('./lib/cli/package-render.js').usedFinishNames(mdRaw);
  for (const p of packagesHome.listInstalledIn(PACKAGES_ROOTS).filter((x) => x.type === 'finish' && x.ok && finishes.has(x.name))) {
    const why = refusePackage(p.pkg, { forRender: true });
    if (why) console.error(`warning: the finish ${p.name} is refused and not carried: ${why}`);
    else packages.push({ type: 'finish', name: p.name, files: packagesHome.readFolder(p.dir) });
  }
  const { photosToCarry, mediaOf } = require('./lib/export/lattice-input.js');
  const { assetNamesIn } = require('./lib/export/deck-assets.js');
  const maxBytes = require('./lib/packages/limits.js').MAX_EMBEDDED_MEDIA_BYTES;
  const carry = photosToCarry({ fromLattice: LATTICE_INPUT, assetsDir: path.join(path.dirname(path.resolve(mdFile)), 'assets'), names: new Set(assetNamesIn(mdRaw)), maxBytes, now: reopenableDate().getTime(), confine: DECK_CONFINE });
  reportPhotosLeftOut(carry, maxBytes, 'the re-openable copy');
  const media = mediaOf(carry);
  const { buildLatticeZip } = require('./lib/core/reopenable');
  return (reopenableMemo = buildLatticeZip(require('jszip'), {
    source: attachableSource(mdRaw),
    title: deckTitle,
    comments: [],
    now: reopenableDate().getTime(),
    packages,
    ...(media ? { media } : {}),
    date: reopenableDate(),
  }));
}

// Attach the `.lattice` to the finished PDF. NOT forgiving, unlike the two passes around it:
// a provenance note may drop and leave the deck whole, but the author asked for a file someone
// can open and edit, and a plain PDF under that promise is found out by the recipient, too late.
// The deck's `author:` as the PDF's /Author. The composed PDF already carries it (pdf-compose reads the page's
// author meta), so this re-saves only Chrome's printed PDF and the raster one, which have none. A file that
// already names the author comes back byte for byte. On any pdf-lib failure the deck ships without the field:
// metadata must never cost the visible deck (mirrors embedNotesInPdf).
async function setPdfAuthor(pdfBytes) {
  if (!deckAuthor) return pdfBytes;
  try {
    const { PDFDocument } = require('pdf-lib');
    const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
    if (doc.getAuthor() === deckAuthor) return pdfBytes;
    doc.setAuthor(deckAuthor);
    return await pinPdfLibDates(doc).save();
  } catch (e) {
    console.warn(`  ⚠ Could not write the deck's author into the PDF (${e.message}); writing the deck without it.`);
    return pdfBytes;
  }
}

async function embedLatticeInPdf(pdfBytes) {
  if (!REOPENABLE) return pdfBytes;
  try {
    const { embedInPdfBytes } = require('./lib/core/reopenable');
    return await embedInPdfBytes(require('pdf-lib'), pdfBytes, await reopenableLattice(), { beforeSave: (doc) => pinPdfLibDates(doc) });
  } catch (e) {
    console.error(`error: --reopenable could not put the deck inside the PDF (${e.message}). No PDF was written.`);
    process.exit(1);
  }
}

// When --present is set, mark the PDF to open straight into full-screen
// presentation mode. These are document-catalog hints that Adobe Acrobat/Reader
// and most desktop viewers honor (it is exactly what Keynote / PowerPoint
// "Save as PDF" emit); browser-embedded viewers (Chrome's pdfium, pdf.js) and
// macOS Preview ignore them harmlessly, so there is no downside elsewhere.
//   /PageMode /FullScreen   open directly in presentation/full-screen view
//   /PageLayout /SinglePage one slide at a time (no continuous scroll)
//   /ViewerPreferences      clean page-only view when the presenter EXITS full
//                           screen (no panel auto-opening), and fit the window
//   per-page /Trans         subtle cross-fade on advance — tasteful, not a
//                           gimmick; NO /Dur, so slides stay presenter-driven
//                           (no kiosk auto-advance).
// On any pdf-lib failure it returns the input bytes unchanged — a presentation
// hint must never cost the visible deck (mirrors embedNotesInPdf).
async function applyPresentMode(pdfBytes) {
  if (!PRESENT) return pdfBytes;
  try {
    const { PDFDocument, PDFName } = require('pdf-lib');
    const doc = await PDFDocument.load(pdfBytes);
    const { catalog, context } = doc;
    catalog.set(PDFName.of('PageMode'), PDFName.of('FullScreen'));
    catalog.set(PDFName.of('PageLayout'), PDFName.of('SinglePage'));
    catalog.set(PDFName.of('ViewerPreferences'), context.obj({
      NonFullScreenPageMode: PDFName.of('UseNone'),
      FitWindow: true,
    }));
    for (const pg of doc.getPages()) {
      pg.node.set(PDFName.of('Trans'), context.obj({
        S: PDFName.of('Fade'),
        D: 0.4,
      }));
    }
    return await pinPdfLibDates(doc).save();
  } catch (e) {
    console.warn(`  ⚠ Could not mark the PDF for presentation mode (${e.message}); writing deck without it.`);
    return pdfBytes;
  }
}

// Plaintext speaker-notes sidecar: one block per slide that has a note.
function writeNotesSidecar(outPath, notes) {
  const blocks = [];
  notes.forEach((note, i) => {
    if (note) blocks.push(`# Slide ${i + 1}\n\n${note}\n`);
  });
  // Strip whichever output extension we were given, not just `.pdf` — an `.html`
  // deliverable should get `deck.notes.txt` like every other format, not
  // `deck.html.notes.txt`.
  const sidecar = outPath.replace(/\.(pdf|pptx|odp|png|zip|html)$/i, '') + '.notes.txt';
  fs.writeFileSync(sidecar, blocks.length ? blocks.join('\n') : '(no speaker notes in this deck)\n');
  if (!QUIET) console.log(`Notes: ${blocks.length} slide${blocks.length === 1 ? '' : 's'} → ${sidecar}`);
  // A deck written before 2026-11-20 kept its speaker notes as plain comments: asked for its notes, it gets none.
  if (!blocks.length) hintOldNotes();
}

// The reading article's stylesheet for `--read`. Targets the `lp-*` class contract the
// shared projection emits, so the markup is one thing across every host that shows it.
// Deliberately plain — the job here is legibility, not a second design language. The
// deck's own stylesheet still rides in the head, so palette tokens, web fonts and every
// component rule a re-hosted chart or table depends on resolve exactly as on a slide.
const READING_ARTICLE_CSS = `
html,body{background:var(--bg,#fff)}
#lat-read{--lat-prose:68ch;box-sizing:border-box;display:grid;
 grid-template-columns:[fig-start] minmax(0,1fr) [prose-start] min(var(--lat-prose),100%) [prose-end] minmax(0,1fr) [fig-end];
 padding:64px 24px 120px;color:var(--text-body,#1a1a1a);
 font-family:'Outfit',system-ui,sans-serif;font-size:17px;line-height:1.7}
#lat-read>*{grid-column:prose-start/prose-end;min-width:0}
#lat-read>.lp-figure:not(.lp-figure-note){grid-column:fig-start/fig-end;justify-self:center;width:100%;max-width:1100px}
#lat-read div[data-lattice-plugin]{contain:paint;max-width:100%}
#lat-read div[data-lattice-plugin] :is(svg,img){max-width:100%;height:auto}
#lat-read span[data-lattice-plugin][data-kind]{display:inline-block;unicode-bidi:isolate;contain:paint;max-width:100%;max-height:4em}
#lat-read h1{font-size:2rem;line-height:1.15;color:var(--text-heading,#0d0d0d);padding:1.3em 0 .35em}
#lat-read h1:first-child{padding-top:0}
#lat-read h2{font-size:1.4rem;line-height:1.2;color:var(--text-heading,#111);padding:1.6em 0 .35em}
#lat-read h3{font-size:1.08rem;color:var(--text-heading,#111);padding:1.3em 0 .3em}
#lat-read p{padding:0 0 .95em}
#lat-read ul,#lat-read ol{padding:0 0 1.05em 1.25em}
#lat-read li{padding:.14em 0}
#lat-read li>ul,#lat-read li>ol{padding-bottom:0}
#lat-read blockquote{border-left:3px solid var(--accent,#4338ca);padding:.15em 0 .15em 1em;color:var(--text-heading,#111)}
#lat-read .lp-kicker{font-size:.76rem;letter-spacing:.09em;text-transform:uppercase;color:var(--text-muted,#777);padding:0 0 .25em}
#lat-read .lp-subtitle{font-style:italic;color:var(--text-muted,#777);font-size:1.02rem;padding:0 0 1em}
#lat-read .lp-insight{background:var(--bg-alt,#f7f7f7);border-radius:0 8px 8px 0;margin:0 0 1.2em;padding:.75em 1.1em;color:var(--text-heading,#111)}
#lat-read .lp-insight>*{margin:0}
#lat-read .lp-insight>:last-child{padding-bottom:0}
#lat-read .lp-note{border-top:1px solid var(--border,#ddd);padding:.6em 0 1.2em;color:var(--text-muted,#777);font-size:.92rem}
#lat-read .lp-handout{border-left:3px solid var(--border,#ddd);margin:0 0 1.2em;padding:.1em 0 .1em 1em;color:var(--text-body,#333)}
#lat-read .lp-handout>p:last-child{padding-bottom:0}
#lat-read .lp-video{margin:0;padding:.2em 0 1.2em}
#lat-read .lp-video-link{display:flex;align-items:center;gap:.75em;width:100%;max-width:24em;box-sizing:border-box;padding:.65em 1.1em .65em .65em;border:1px solid var(--border,#ddd);border-radius:12px;background:var(--bg-alt,#f7f7f7);color:var(--text-heading,#111);font-weight:600;text-decoration:none}
#lat-read .lp-video-link:hover{border-color:var(--accent,#4338ca)}
#lat-read .lp-video-link:focus-visible{outline:2px solid var(--accent,#4338ca);outline-offset:2px}
#lat-read .lp-video-thumb{display:grid;place-items:center;flex:none;width:7.5em;max-width:40%;aspect-ratio:16/9;border-radius:7px;border:1px solid var(--border,#ddd);background:var(--bg,#fff) center/cover no-repeat}
#lat-read .lp-video-play{position:relative;flex:none;width:2em;height:2em;border-radius:50%;background:var(--accent,#4338ca)}
#lat-read .lp-video-play::after{content:"";position:absolute;left:54%;top:50%;width:.62em;height:.72em;transform:translate(-50%,-50%);background:var(--on-accent,#fff);clip-path:polygon(0 0,100% 50%,0 100%)}
#lat-read .lp-video figcaption{text-align:left;padding:.5em 0 0;font-size:.88em;color:var(--text-muted,#777)}
#lat-read .lp-stats{display:grid;grid-template-columns:auto 1fr;gap:.35em 1em;align-items:baseline;padding:0 0 1.2em}
#lat-read .lp-stats dt{font-size:1.5em;font-weight:700;color:var(--text-heading,#0d0d0d);font-variant-numeric:tabular-nums}
#lat-read .lp-stats dd{margin:0;color:var(--text-muted,#777)}
#lat-read .lp-roster{list-style:none;padding-left:0}
#lat-read .lp-roster>li{display:flex;align-items:baseline;gap:.6em}
#lat-read .lp-roster>li>img{flex:none;width:1.9em;height:1.9em;border-radius:50%;object-fit:cover;align-self:flex-start}
#lat-read .lp-roster>li>div{flex:1;min-width:0}
#lat-read figure{padding:0 0 1.4em;margin:0}
/* The player's #lp-article .lp-figure svg rule, which this article never got. A CHART is
   viewBox-only and token-driven, so it fills the figure band: width:100%, height:auto for
   the aspect, max-height so a tall or square one cannot eat the page (preserveAspectRatio
   letterboxes inside the capped box, no distortion), margin-inline:auto to center it.
   A mermaid diagram opts out of the fill on the next line. */
#lat-read figure svg{width:100%;height:auto;max-height:78vh;display:block;margin-inline:auto}
/* MERMAID SIZES ITSELF: width:auto takes the diagram's own viewBox size and
   max-width:100% scales it DOWN to the column, never up — forcing the band on a 238x67
   flowchart drew it at 1100x310, with labels 4x the body text beside it. NOT width:100%:
   a browser-rendered flowchart states its size as px ATTRIBUTES while every other family
   states it as an inline max-width, and auto reads both. Scoped by aria-roledescription
   so it cannot reach a chart, which is token-driven and must keep filling its band.
   The long form, with the measurements and why the rule is not in the kernel:
   lib/plugins/mermaid/mermaid.styles.css § THE RE-HOSTED FIGURE. */
#lat-read figure svg[aria-roledescription]{width:auto;max-width:100%}
/* A WIDE DIAGRAM STOPS SHRINKING AND SCROLLS. The kernel writes each diagram figure's
   natural width, floor width (a fixed share of natural) and aspect ratio inline, and makes
   it focusable; the values here are only defaults the inline ones override. The width is
   the column or the 78vh height cap, whichever binds, clamped between floor and natural,
   so past the floor the svg overflows and the figure pans instead. Computed outright, not
   width:auto + min-width: WebKit resolves that pair to the floor even when the diagram fits. The cue is the diagram itself, cut mid-node at the column edge; a
   scroll-shadow was tried and dropped, since a background paints UNDER the svg and showed
   only as a smudge below the nodes. Long form: engineering/mermaid.md § "How big the
   re-hosted diagram is". */
#lat-read figure.lp-diagram{--lp-fig-w:100%;--lp-fig-min-w:0px;--lp-fig-ratio:auto;overflow-x:auto}
#lat-read figure.lp-diagram[style] svg[aria-roledescription]{width:clamp(var(--lp-fig-min-w),min(100%,78vh * var(--lp-fig-ratio)),var(--lp-fig-w));height:auto;aspect-ratio:var(--lp-fig-ratio);max-width:none;max-height:none}
/* PAPER CANNOT SCROLL: in print the floor gives way and the diagram fits the page again,
   as it did before the floor existed. Otherwise a printed long flowchart loses its last nodes. */
@media print{#lat-read figure.lp-diagram{overflow:visible}#lat-read figure.lp-diagram[style] svg[aria-roledescription]{width:min(100%,var(--lp-fig-w))}}
/* display:block + margin-inline:auto on the image, text-align:center on the caption:
   parity with the player's article and the Studio's pane, which both centered a figure
   image and its caption while this one left them ragged against the band's left edge.
   Visible in a --read export of any deck with an image figure or a caption. */
#lat-read figure img{max-width:100%;height:auto;display:block;margin-inline:auto}
#lat-read figcaption{font-size:.82rem;color:var(--text-muted,#777);padding:.5em 0 0;text-align:center}
#lat-read .lp-figure-note{border:1px dashed var(--border,#ccc);border-radius:10px;padding:1em 1.2em;background:var(--bg-alt,#f7f7f7)}
#lat-read table{border-collapse:collapse;width:100%;font-size:.92em}
#lat-read th,#lat-read td{border:1px solid var(--border,#e2e2e2);padding:.4em .7em;text-align:left}
#lat-read th{background:var(--bg-alt,#f5f5f5);font-weight:600}
#lat-read pre{background:var(--bg-alt,#f5f5f5);padding:1em;border-radius:8px;overflow:auto;font-size:.85em}
/* Un-trim, as the player's Read view does: a slide's fit: trim clamp rides in on the
   cloned DOM, and this column scrolls, so the clamp is pure content loss here.
   display:revert, not display:block — block demotes an <li> out of display:list-item. */
#lat-read [data-lattice-trimmed]{display:revert!important;-webkit-line-clamp:none!important;overflow:visible!important}
`;

/**
 * The deck as a reading ARTICLE DOCUMENT — project the prose, then swap it in for the
 * slide stack, in ONE jsdom pass over the finished export document.
 *
 * WHY a deck needs one. Reader-mode text extractors score `p`, `pre` and `article`
 * elements, each needing 140+ characters. A slide stack is headings and short list items
 * inside `section` elements, which are not candidates, so most decks are invisible to
 * them — 2 of 6 test decks cleared the eligibility check. Wrapping the stack in an
 * `<article>` is the tempting one-line fix and is the WRONG one, measured: it flips the
 * check for all 6, but the extractor that follows keeps one top-candidate subtree and
 * discards the rest, so 45-76% of the deck reached the summarizer. The projection
 * extracts at 66-100% instead.
 *
 * Returns '' (never throws): a projection failure must not sink a render that succeeded,
 * and the caller keeps the clean slide render in that case.
 */
async function buildReadingArticleDocument(docHtml, deckScheme) {
  if (!docHtml || typeof docHtml !== 'string') return '';
  try {
    const { JSDOM } = require('jsdom');
    const DOMPurify = require('dompurify');
    const { createSlideSanitizer } = await import('./lib/core/sanitize-slide-html.mjs');
    const { projectDeckToProse } = await import('./lib/transformers/prose-projection.mjs');
    const sanitize = createSlideSanitizer(DOMPurify, new JSDOM('').window);
    const dom = new JSDOM(docHtml);
    const doc = dom.window.document;

    // SCOPED, and the scope is the whole of the second defect below. An unscoped
    // `section[data-lattice-slide]` also matches a `<section data-lattice-slide>` an AUTHOR
    // wrote in their own markdown — the engine passes raw HTML through unescaped, so it
    // parses as a section NESTED inside the real slide. Measured on a deck that teaches
    // slide markup by pasting one: 3 matches for a 2-slide deck, so the pasted example was
    // projected once as part of its parent slide and again as a phantom "Slide 2", with a
    // phantom table-of-contents row and every later slide's number shifted. Two copies of
    // the deck's text is the one outcome this flag exists to prevent.
    //
    // `#deck > …, body > …` rather than a bare `#deck > …`, because a slide is not always
    // inside the container: a deck that merely WRITES a closing main tag ends `main#deck`
    // where it sits, and the parser then hangs the remaining slides outside it as body-level
    // siblings. Both fixtures are pinned in `read-export.test.js`.
    //
    // KEYED ON THE CONTAINER NODE, not on an `#deck >` selector, and an independent checker
    // is why. A CSS id selector matches ANY element carrying that id, so a deck teaching the
    // export shell by pasting `<main id="deck"><section data-lattice-slide=…>` still minted a
    // phantom slide. The scope now lives in ONE kernel, lib/core/deck-slides.js, which the
    // emulator's overflow, content-cut and label-drop passes inject too, so the article and
    // the page numbers in the export's warnings count the same slides.
    const slideSections = () => deckSlideSections(doc);

    // Sanitize each section in isolation, then project the clean nodes — the
    // caller-sanitizes contract prose-projection states in its own header (HARD RULE #22).
    const clean = slideSections()
      .map((sec) => new JSDOM(sanitize(sec.outerHTML)).window.document.querySelector('section[data-lattice-slide]'))
      .filter(Boolean);
    if (!clean.length) return '';
    const { articleHtml } = projectDeckToProse(clean);
    if (!articleHtml) return '';

    // KEYED ON THE SLIDES, NOT ON THEIR CONTAINER — and both earlier attempts got this
    // wrong in the same way. The engine passes an author's RAW HTML through unescaped, so
    // a slide that merely WRITES the characters of a closing main tag (teaching HTML,
    // quoting one in an attribute) ENDS `main#deck` where it sits. A regex over the
    // document mis-split there; so does replacing the `#deck` NODE, because by then the
    // parser has already hung the remaining sections outside it as siblings — the same
    // thing a browser does with that markup. Either way a whole
    // `section[data-lattice-slide]` survived the swap, un-styled, with its text in the
    // document TWICE: exactly the double copy this flag exists to prevent, on the deck
    // most likely to carry the trigger.
    //
    // So the transform removes every slide section WHEREVER the parse put it, and the
    // article TAKES THE CONTAINER'S PLACE. That holds however badly the document was split,
    // because the thing being counted is the thing that must not survive.
    const sections = slideSections();
    if (!sections.length) return '';
    const main = doc.createElement('main');
    main.id = 'lat-read-main';
    const article = doc.createElement('article');
    article.id = 'lat-read';
    article.setAttribute('aria-label', 'Reading version');
    article.innerHTML = articleHtml;
    main.appendChild(article);

    // REPLACE `main#deck`, never nest inside it — and the ORDER here is the fix. This used
    // to insert the new main as a SIBLING OF THE FIRST SLIDE, i.e. inside `main#deck`, and
    // then ask whether the container was empty enough to drop. By that point the container
    // held the whole article, so `deck.textContent` was never blank, the drop could not
    // fire, and the shipped document carried a `<main>` inside a `<main>`. Measured with
    // axe-core on a plain `--read` export: 3 landmark violations
    // (`landmark-main-is-top-level`, `landmark-no-duplicate-main`, `landmark-unique`)
    // against 0 for the same deck exported plain. The old comment described an outcome its
    // own code could not reach.
    //
    // Anything still INSIDE the container once the slides are gone was never part of a
    // slide. It is kept — deleting an author's content to satisfy a landmark rule is the
    // wrong trade — but it cannot keep a `<main>` around it, or the second landmark comes
    // straight back. Measured on all three fixtures (plain, the closing-main-tag deck, the
    // nested-section deck) the container is EMPTY here and this branch adds nothing; it
    // exists so the guarantee is structural rather than a property of today's engine.
    const anchor = doc.createComment('lattice-read');
    sections[0].parentNode?.insertBefore(anchor, sections[0]);
    for (const sec of sections) sec.remove();
    const deck = doc.querySelector('main#deck');
    if (deck) {
      const orphans = doc.createElement('div');
      orphans.setAttribute('data-lattice-unprojected', '');
      while (deck.firstChild) orphans.appendChild(deck.firstChild);
      deck.replaceWith(main);
      if (orphans.textContent.trim() || orphans.querySelector('img, svg, video, canvas')) main.after(orphans);
    } else if (anchor.parentNode) {
      anchor.replaceWith(main);
    } else {
      doc.body.appendChild(main);
    }
    anchor.remove();

    // A "Skip to the slides" link aimed at a main#deck that no longer exists is a dead
    // anchor, so it goes with the slides.
    doc.querySelector('a.lat-skip-link')?.remove();

    // THE DECK'S DECLARED SCHEME, on the root. A deck that says `color-mode: dark` handed
    // `--read` a WHITE page: the engine sets dark as a `dark` CLASS on the slide SECTION and
    // every rule for it is section-scoped, so with the sections gone nothing carried the
    // scheme and the palette's `light-dark()` tokens all resolved to their light branch. The
    // player does not have this — it derives the deck's scheme for its own shell — so the
    // same deck read dark there and white here.
    //
    // One declaration is the whole fix, measured: `color-scheme: dark` on `<html>` takes the
    // body background from rgb(255,255,255) to rgb(0,29,51) and the article ink from
    // rgb(30,58,95) to rgb(203,217,232) — the same values the player's Read · Article shows
    // for that deck. It goes on the ROOT rather than the article so the page's own
    // background follows; an article on a white page in a dark deck is the same defect
    // one element smaller.
    // THE WHOLE REGISTER, not just the two obvious rows. `color-mode:` has five values and
    // each already has a defined `color-scheme` on the SLIDE SECTION (`lib/base/base.modifiers.css`
    // § the color registers); `--read` deletes the sections, so this is where they have to be
    // re-stated for the article.
    //
    //   dark / light  — as declared.
    //   print         — a CANVAS treatment, B&W-safe ink for paper, and `color-scheme` has no
    //                   print branch. A handout is a light canvas, so it resolves to `light`.
    //                   This is NOT a no-op, and an earlier draft of this comment claimed it
    //                   was: 14 shipped themes set `:root { color-scheme: dark }`, and an
    //                   inline declaration on `<html>` beats that. Measured on
    //                   `ardesia-dark` + `color-mode: print`: body rgb(15,15,15) → rgb(250,250,249),
    //                   ink rgb(200,200,197) → rgb(42,42,42) — which is what the player's
    //                   Read · Article already showed for that deck, so it closes a divergence.
    //   system        — `light dark`, exactly what `.color-system` sets, so the RECEIVER's OS
    //                   decides. Left out of the first cut and it was not an "unknown value":
    //                   it is a first-class shipped register, and without it a `color-mode: system`
    //                   deck read light in the article while the player read dark on a
    //                   dark-mode machine — the very divergence this change exists to close.
    //   inherited     — deliberately absent. `.color-inherited` is `color-scheme: inherit`, and
    //                   with the sections gone there is nothing between the article and the
    //                   theme's own `:root` to inherit FROM. Leaving the root alone inherits the
    //                   theme, which is what the register asks for; writing `inherit` on the
    //                   root would be a no-op at best.
    const SCHEME_BY_COLOR_MODE = { dark: 'dark', light: 'light', print: 'light', system: 'light dark' };
    const scheme = SCHEME_BY_COLOR_MODE[deckScheme];
    if (scheme) doc.documentElement.style.setProperty('color-scheme', scheme);

    // A PHONE LAYS THIS OUT AT ITS OWN WIDTH, and only with this tag. The slide render it
    // started from is a fixed-size stack with no viewport meta, so without one iOS Safari and
    // Android Chrome lay the article out at a 980px desktop width and zoom the whole page
    // out: body text and diagram labels alike drew at roughly 40% on an iPhone 15 Pro,
    // measured in WebKit. Desktop Chromium at a 390px window ignores the tag, which is how
    // every 390px screenshot of this article looked right while the phone did not. The
    // player has always carried the same tag (lib/export/player-core.mjs).
    if (!doc.querySelector('meta[name="viewport" i]')) {
      const viewport = doc.createElement('meta');
      viewport.setAttribute('name', 'viewport');
      viewport.setAttribute('content', 'width=device-width,initial-scale=1');
      doc.head.appendChild(viewport);
    }

    const style = doc.createElement('style');
    // textContent, never innerHTML: a closing style tag inside the sheet would otherwise
    // end the element and hand the remainder to the markup parser. Guarded as well, per
    // the census in test/unit/export/style-guard-census.test.js.
    style.textContent = sanitizeStyleText(READING_ARTICLE_CSS);
    doc.head.appendChild(style);

    return dom.serialize();
  } catch (e) {
    console.warn(`  warning: reading-article projection failed (${e?.message}); ${outHtml} is the clean render, not the article.`);
    return '';
  }
}

/**
 * Component-aware DOM speech projection for the export (2026-07-11-manifest-speech
 * -contract §6 Phase 2). Parses the sanitized-render HTML, sanitizes each slide
 * section (HARD RULE #22 — the caller-sanitizes contract prose-projection requires),
 * and projects each to natural narration DISPLAY text. Returns [] on a projection
 * failure — there is no fallback behind it, so the deck then gets no caption track.
 * It THROWS in exactly one case: the browser itself is gone, which is not a caption
 * failure but an export that cannot continue (see the catch). `docHtml` is the
 * emulator's cleanDocHtml.
 *
 * IT RUNS IN THE BROWSER WE ALREADY HAVE OPEN. This used to build three jsdom
 * windows — one to host DOMPurify, one for the whole document, and one more per
 * slide — a few lines away from a live puppeteer page. Two things were wrong with
 * that. It was slow: measured on `examples/read-along-captions.md`, whose render is
 * 2.9 MB of self-contained HTML, medians of five fresh processes — 536ms to
 * `require('jsdom')` cold + 122ms + 1715ms + 124ms = 2529ms, against 323ms for the
 * same work inside the page, scratch page opened and closed included. And it was BROKEN
 * for anyone but us: jsdom is a devDependency, so the `require` threw in a published
 * install and the catch below turned `--captions` into a warning and no `.vtt`.
 *
 * The projection kernel is untouched and still single-source (HARD RULE #1) — the
 * bundle evaluated here holds the same `prose-projection.mjs` the Studio's Present
 * path runs in a browser, and the same `createSlideSanitizer` seam with the page's
 * own `window` in place of a jsdom one. See
 * engineering/decisions/2026-09-20-dom-library-bakeoff.md § "Chromium — already
 * running, fastest of all".
 *
 * ONE round-trip for the whole deck. An empty CDP call costs ~0.5ms, so the parse,
 * the sanitize and the projection all happen inside a single `evaluate` and only the
 * finished script crosses the boundary — paying the floor once rather than per slide.
 *
 * A SCRATCH `about:blank` PAGE, not the render page. Three reasons, in order: deck
 * script runs in the render page and could have shadowed `DOMParser` or patched
 * `Object.prototype` under us, where jsdom always handed the projection a clean
 * realm; injecting a global into the page that produced the deliverable is a
 * side effect on an artifact-bearing surface; and a scratch page is what this file
 * already does for the SVG raster and look-diagram passes. It is ~30ms and it is
 * closed in a `finally`.
 *
 * WHAT THE SCRATCH PAGE COSTS, stated because it is a side effect too and the three
 * reasons above read like it has none. Opening a second page BACKGROUNDS the render
 * page for as long as this runs — measured on the repo's own Chromium 131:
 * `document.visibilityState` flips to `hidden`, `document.hidden` to `true`,
 * `hasFocus()` to `false`, and a `requestAnimationFrame` callback registered on the
 * render page does not fire. The vector-PDF path already did this to itself
 * (`rasterizeSvgImagesInPage` opens a scratch page before `page.pdf()`); with
 * `--captions` it now happens on `.html`, `--player`, PNG, PPTX and image-set too.
 * It is awaited, so the page is visible again before any pixel is taken, and it moves
 * no bytes: `.pdf`, `.html`, every PNG of the set and every member of the `.zip` are
 * identical with and without `--captions`. Recorded rather than argued away, because
 * a deck listening on `visibilitychange` would see a hide/show cycle that is ours.
 *
 * @param {string} docHtml   the emulator's cleanDocHtml
 * @param {import('puppeteer').Browser} browser  the render browser (page still open)
 * @param {(op: () => Promise<any>, label: string) => Promise<any>} g  the CDP watchdog guard
 */
async function projectDeckSpeechFromHtml(docHtml, browser, g) {
  if (!docHtml || typeof docHtml !== 'string') return [];
  // `g` is the render loop's CDP watchdog (crash + wedge). Hoisted out of the `try` so
  // the `finally` can close through it too — a `try/catch` answers a REJECTED promise
  // and does nothing for one that never settles, which is the whole reason `guard`
  // exists (#502, lib/engine/render-guard.js). Fall back to a bare call only so a
  // caller without a guard still works; the export always passes one.
  const run = g || ((op) => op());
  let scratch = null;
  // Held separately from `scratch` because `guard` RACES rather than cancels: if the
  // watchdog wins, `scratch` stays null while the real `newPage()` resolves later into
  // a page nothing would ever close, holding its /dev/shm share for the rest of the
  // run. The `finally` closes that late arrival.
  let pagePromise = null;
  try {
    if (!browser) throw new Error('no browser available for the caption projection');
    const { SPEECH_PROJECTION_JS } = await import('./lib/export/speech-projection-bundle.generated.mjs');
    pagePromise = browser.newPage();
    scratch = await run(() => pagePromise, 'speech projection page');
    await run(() => scratch.evaluate(SPEECH_PROJECTION_JS), 'install speech projection');
    return await run(
      () => scratch.evaluate((h) => window.__latticeSpeechProjection.projectDeckSpeech(h), docHtml),
      'project deck speech',
    );
  } catch (e) {
    // A DEAD BROWSER IS NOT A CAPTION FAILURE — rethrow, so the export routes to the
    // hardened retry the way every other CDP call on this path does. Swallowing it was
    // wrong on exactly one family of branches and silently: after `.html` / `--player` /
    // `--fluid` take their page count, the only remaining CDP call sits in a bare
    // swallowing `try` and `closeBrowser` swallows too, so a browser this projection
    // killed would have exited 0 with no `.vtt`, a wrong page count, and no retry.
    //
    // TEST THE BROWSER, NOT THE ERROR — and the first version of this line tested the
    // error, which was worse than the bug it fixed. `isTargetGone(e)` is true for any
    // `wedged` error, and a SCRATCH PAGE that dies on its own is measurably that: crash
    // only the scratch target and its `evaluate` never rejects with a target-gone
    // message at all, it hangs, so the 90s watchdog always wins and always sets
    // `wedged: true` — while `browser.connected` is still true and the render page still
    // prints the deck. `isTargetGone` therefore said "browser gone" for a browser that
    // was fine, throwing away a finished deliverable and re-rendering it; a
    // content-deterministic failure would fail the retry the same way and exit 1 with the
    // `.html` unlinked. `isTargetGone` also matches on message SUBSTRING, so any
    // projection error merely containing "Protocol error" would have done the same.
    // `browser.connected` asks the question this line means to ask, and it is the one
    // signal that separates "the export cannot continue" from "the captions failed".
    if (browser && browser.connected === false) throw e;
    // SURFACE THE FAILURE, and say what actually happens now. This used to read
    // "falling back to speaker notes only" — true of the old ladder, false since the
    // note rung was removed: there is no fallback left, so the deck gets NO caption
    // track at all. A wrong message is worse than none, because it tells an operator
    // whose projection just crashed that their captions survived it.
    //
    // UNGATED by --quiet, matching the honesty warnings above (`--quiet is exactly the
    // mode a pipeline runs in`): the user asked for --captions and is not getting them,
    // which is a silently missing deliverable, not chatter.
    console.warn(`  warning: caption projection failed (${e?.message}); no caption track will be written for this deck.`);
    return [];
  } finally {
    if (scratch) {
      // Through the watchdog: a wedged-but-connected Chrome leaves this await unresolved
      // and would hang the export to the outer CI timeout.
      try { await run(() => scratch.close(), 'close speech projection page'); } catch (_e) { /* already torn down */ }
    } else if (pagePromise) {
      // The watchdog-lost case above. Do NOT await it — that reinstates the hang this
      // branch exists to avoid; just close it whenever it turns up, THROUGH the watchdog.
      // The guard matters precisely here: the only way to reach this branch is a Chrome
      // slow or wedged enough to lose the race, which is exactly the Chrome whose
      // `close()` can hang forever and leave the page this branch exists to reclaim.
      // (While the rethrow above was unnarrowed this branch was dead — every path into it
      // carried `wedged`, so it rethrew and `closeBrowser` tore the browser down anyway.
      // Narrowing the rethrow to a genuinely dead browser makes it live again.)
      pagePromise
        .then((p) => run(() => p.close(), 'close late speech projection page'))
        .catch(() => { /* never arrived, or already gone */ });
    }
  }
}

// THE DECK'S NARRATION, resolved once for every CLI consumer: the `--captions` sidecars and the
// `--narrate` voice (lattice video deck.md). The slide's `@say{…}`, then the
// slide's own content projected to speech, with chart narration and emphasis — so the sentences a
// voice speaks are the sentences the captions show. Returns the per-slide texts beside the tracks.
async function resolveReadAlong(slideCount, sayLines = [], script = []) {
  const { buildReadAlong, emphasisForResolved, mergeNarration, refsForResolved } = require('./lib/core/read-along-build.js');
  // Deck term registry (`terms:`, with the `acronyms:` and `lexicon:` it absorbs —
  // engineering/decisions/2026-11-16-terms-registry.md) → key→spoken map. Parsed once from the
  // shared resolver so both producers can't drift (#904).
  let terms;
  let lang; // deck language (Marp `lang:`); a non-English deck bypasses English say-as (#919)
  let bookends; // the `greeting:` / `closing:` kernel (lib/core/resolve-bookends.mjs); a caption file has no viewer clock, so it takes the NEUTRAL greeting
  try {
    const { termsSpokenMap, frontMatterLang } = await import('./lib/core/resolve-narration.mjs');
    terms = termsSpokenMap(rawMd);
    lang = frontMatterLang(rawMd);
    const bookendsMod = await import('./lib/core/resolve-bookends.mjs');
    bookends = bookendsMod; // resolved against the slides' narration below, once it is known
  } catch (e) {
    if (!QUIET) console.warn(`  note: narration front-matter parse failed (${e?.message})`);
  }
  // The projection runs REGARDLESS of `--strip-notes`. It used to be suppressed by it, which
  // made sense only while the note was a narration rung: stripping notes then had to mean
  // "narrate nothing", or the caption track would have exposed the very text being scrubbed.
  // A caption is generated from the slide's own CONTENT — which is on the slide, in front of
  // the room — so it carries nothing `--strip-notes` is protecting, and emptying it was the
  // last place a note still decided what a caption said.
  // `script` was projected UPSTREAM, while the browser was still open — see the call
  // site. Every output branch closes Chromium as soon as it has its pixels, hundreds of
  // lines before this runs, so projecting here would find nothing to project on. That is
  // also why `docHtml` is no longer a parameter: the projection was its only reader.
  // `projected` stays a plain string[] so the length check, the narrateChart substitution and
  // mergeNarration below are all untouched; the emphasis rides alongside, keyed by the same index.
  const projected = script.map((x) => x.text);
  const projectedEmphasis = script.map((x) => x.emphasis);
  // THE PRE-SUBSTITUTION SNAPSHOT, and it is what the emphasis guard must compare against.
  // `projected` is mutated IN PLACE below (`projected[i] = chart`) when narrateChart fires, so by
  // the time the guard runs, `projected[i]` IS the chart narration — the test passes trivially on
  // exactly the slides it exists to reject, and char offsets measured against the figure projection
  // get applied to a different string. Measured before this line existed: 83 stale spans across 77
  // slides in 15 committed decks. The bake and Present are unaffected because `applyChartNarration`
  // returns a COPY; this producer is the one that mutates.
  const projectedForEmphasis = projected.slice();
  // THE BINDING rides the same way: a chart slide's refs from its narrator (spans over the chart
  // narration substituted below), any other slide's from the projection (`bindingRefsFor`), each kept
  // only while its text is the text read — the identity test the Studio's bake applies
  // (narration-bake.ts `refsOf`), so the two exports bind the same slides.
  const chartRefs = [];
  // A length mismatch (an autosplit deck renders more sections than authored slides)
  // makes the index mapping unsafe, so mergeNarration drops the projection wholesale
  // rather than misalign a caption — surface that here so it isn't silent.
  // A mismatch now means SILENCE, not a fallback, so say so plainly. While the note was a
  // rung this logged "narrating authored notes only" and the deck still got a caption track;
  // with captions generated from content there is nothing else to narrate, and a quiet .vtt
  // that nobody was warned about is the worst version of this.
  if (projected.length && projected.length !== slideCount && !QUIET) {
    console.log(`Captions: slide count and rendered sections differ (${slideCount} vs ${projected.length}) — captions will be EMPTY for this deck`);
  }
  // Chart-narration parity (#902 Gap 1). A chart slide (funnel / journey-weighted /
  // radar / quadrant / state-chart) narrates a COMPUTED fact — funnel conversion %,
  // the auto-fit scale an unlabeled axis is plotted against, an inferred start/terminal
  // state — that exists only in the render, never in the figure projection's
  // heading-only caption. Run the SAME shared narrateChart the live Studio Present uses
  // (lib/core/chart-narration.js) per chart slide and, when it fires (non-null),
  // substitute its FULL-slide narration for the figure projection at that index. It
  // sits at the PROJECTION precedence level (mergeNarration still lets the slide's
  // `@say{…}` win), exactly as Present's narrationAt
  // orders chart → projection. `partTexts` (Lente, lib/core/lente-host.mjs) gives each rendered
  // section's SOURCE Markdown, every part of every written slide, from the same deck model the
  // engine's boundaries come from, so blocks[i] ⇔ section i by construction — it can't drift from
  // the render the way a parallel line-splitter did (a chart binding to the wrong slide on a
  // `***` / setext / empty-section deck).
  // The count guard is a belt-and-suspenders: autosplit / focus-step expansion ADD
  // sections after this split, so a mismatch stands chart narration down (a logged
  // note) rather than misalign — the same guard mergeNarration applies to the projection.
  if (projected.length === slideCount && projected.length > 0) {
    try {
      const { narrateChartScript } = require('./lib/core/chart-narration.js');
      const { partTexts } = require('./lib/core/lente-host.mjs');
      // Narrate from a FENCE-INTACT source, not `rawMd`. `rawMd` bakes every ```mermaid
      // fence to `<svg>` BEFORE this split, so a `diagram` slide's Mermaid source is gone —
      // narrateChart's flowchart narrator (narrateDiagram) would then fire live (Present has
      // the fence) but be silent on export, breaking HARD RULE #1 parity. `appendAutoGlossary(md)`
      // is the ORIGINAL source (fences intact) with the SAME glossary slide appended, so it has
      // identical section boundaries/counts to `rawMd` (the Mermaid bake only swaps a fenced
      // block for an inline `<svg>` — it injects no heading/`---`/hr, and the glossary append is
      // front-matter-driven, mermaid-independent). The 5 chart narrators parse LIST Markdown the
      // bake never touches (and withoutFences-blank any fence anyway), so they're byte-identical
      // on this input; only narrateDiagram needs the fence. See
      // 2026-07-13-mermaid-diagram-narration.md §8 (Axis B1, trio-verified).
      // A HIDDEN slide is in the source but not in the export: keep only the shown slides' blocks, in order, so block i
      // is exported section i (`engineSlides`' `sectionIndex`). Without this every deck with a hidden slide lost its
      // chart narration (the counts differed) — the checker's finding.
      const allBlocks = partTexts(appendAutoGlossary(md));
      const shownAt = slides.sectionIndex;
      const blocks = shownAt && slides.hiddenSections?.length && allBlocks.length === shownAt.length + slides.hiddenSections.length ? shownAt.map((k) => allBlocks[k]) : allBlocks;
      if (blocks.length === projected.length) {
        for (let i = 0; i < blocks.length; i++) {
          // Per-slide guard: one pathological chart slide can't disable narration for
          // the rest of the deck (a deck-wide try/catch would).
          try {
            // The deck's switches (`callout: off`, `--disable-plugin callout`) live off the slide: the split
            // drops the front matter, so the narrator is handed it with this run's admission.
            const chart = narrateChartScript(blocks[i], { frontMatter: deckFrontMatterBody(md), pluginsOff: PLUGIN_ADMISSION.off });
            if (chart) {
              projected[i] = chart.text;
              if (chart.refs.length) chartRefs[i] = chart.refs;
            }
          } catch (e) {
            if (!QUIET) console.warn(`  note: chart narration skipped on slide ${i + 1} (${e?.message})`);
          }
        }
      } else if (!QUIET) {
        // Under autosplit / focus-step expansion the rendered section count no longer
        // matches the authored slides, so chart slides narrate from the heading-only
        // projection (Present, markdown-indexed, still narrates them richly) — surface
        // it so the divergence isn't silent.
        console.log(`Captions: rendered sections and authored slides differ (${projected.length} vs ${blocks.length}) — chart slides narrate from the projection (heading only) in the export`);
      }
    } catch (e) {
      if (!QUIET) console.warn(`  note: chart narration skipped (${e?.message})`);
    }
  }
  // NOTE: say lines are NOT stripped by `--strip-notes` — that flag removes the private NOTE channel; a say line is
  // public-facing narration the author opts into via `--captions`. A `@say{…}` rides with its section, so it stays
  // aligned past a split.
  // page → authored slide (1-based), from the contiguous `data-split-run` groups; [] when the
  // document has no lattice sections. Read by the glossary blank below.
  const pageOrigin = () => {
    const at = cleanDocHtml.search(/<section\b[^>]*\bdata-lattice-slide=/);
    if (at < 0) return [];
    const pages = splitSections(cleanDocHtml.slice(at)).filter((x) => x.type === 'section');
    return require('./lib/core/auto-split').authoredIndexPerPage(pages);
  };
  // `--strip-say` blanks the author's `@say{…}` lines, so those slides fall back to the generated
  // projection — the deck still gets an auto caption track. It has nothing to do with
  // `--strip-notes`: a note is not a narration source, so stripping the public channel cannot
  // hand anyone the private one.
  const inlineForMerge = STRIP_SAY ? [] : sayLines;
  // Precedence, highest first: the slide's `@say{…}` → projection.
  const slideTexts = mergeNarration(slideCount, projected, { sayLines: inlineForMerge });
  // THE AUTO-GLOSSARY PAGES ARE SILENT, as they are in the Studio. `glossary: auto` appends one
  // slide per glossary page, which the source does not contain, always last; Present never shows it, so the Studio has no clip for
  // it and its projection drops that section (`withoutAutoGlossary`, the same kernel). Narrating it
  // here made `lattice video` read four definitions the Studio export of the same deck never says
  // (engineering/pipeline.md §6).
  // Every page the appended slide became is blanked, should it ever paginate; `glossaryFrom` also
  // bounds the texts the bookends are checked against, so a closing the last AUTHORED slide already
  // says is dropped here as the Studio drops it, not compared against the silent glossary page.
  // A long glossary is appended as several slides (one per page of the glossary's venue budget),
  // so the silent run starts at the first page whose authored slide is one of the last `added`.
  let glossaryFrom = slideCount;
  const glossaryAdded = slideCount > 0 ? autoGlossarySections(preGlossaryMd) : 0;
  if (glossaryAdded) {
    const origin = pageOrigin();
    if (origin.length === slideCount) {
      const firstGlossary = origin[slideCount - 1] - glossaryAdded + 1;
      glossaryFrom = origin.findIndex((authored) => authored >= firstGlossary);
    } else {
      glossaryFrom = slideCount - glossaryAdded;
    }
    for (let i = Math.max(0, glossaryFrom); i < slideCount; i++) slideTexts[i] = '';
  }
  // Emphasis survives only where the resolved narration is still the projected text — the ONE
  // shared rule (read-along-build.js), fed the PRE-substitution snapshot because `projected` was
  // mutated in place above.
  const emphasis = emphasisForResolved(slideTexts, projectedForEmphasis, projectedEmphasis);
  const refs = refsForResolved(slideTexts, projected, chartRefs, projectedForEmphasis, script.map((x) => x.refs));
  // `greeting:` / `closing:`, minus any line the first or last slide already says.
  const ends = bookends ? bookends.withoutRedundantBookends(bookends.resolveBookends(rawMd), slideTexts.slice(0, glossaryFrom)) : null;
  const bookendTexts = ends ? { greeting: ends.greeting ? bookends.greetingText(ends.greeting.template, 'neutral') : null, closing: ends.closing?.text ?? null } : undefined;
  const readAlong = buildReadAlong(slideTexts, {
    // Voice is metadata for the manifest; captions time off `pace`, not the voice.
    voice: { model: 'hexgrad/kokoro-82m', voice: 'af_heart', speed: 1 },
    pace: 'moderate',
    terms,
    emphasis,
    lang, // non-English deck bypasses the English lexicon + number/period expansion (#919)
    bookends: bookendTexts,
  });
  // `inputs` and `emphasis` are what the tracks were built with, in the shape the Studio's bake
  // hands the player (narration-bake.ts `resolveDeck`), so a voiced player's LTT declares them and
  // its segment hashes are the ones the Studio would write for the same text.
  const inputs = {
    ...(lang ? { lang } : {}),
    // LTT 1.0's `acronyms` input hashes the whole term registry (narration-bake.ts does the same).
    ...(terms?.size ? { acronyms: Object.fromEntries(terms) } : {}),
  };
  return { readAlong, slideTexts, emphasis, refs, inputs };
}

// Read-along WebVTT sidecars from per-slide narration (--captions). Builds Cadenza
// estimate tracks via the shared root producer, then derives one deck-level .vtt
// (continuous, deck-absolute timeline) plus per-slide <base>.NN.vtt parts. Pure +
// offline — no audio, no TTS key. See 2026-07-08-read-along-export-manifest.md.
// EXPORT NARRATION SOURCE: the slide's own CONTENT, narrated by the component-aware
// DOM speech projection, unless the author overrode it — a `<!-- @say{…} -->` replaces
// the generated line entirely. A speaker
// note is NOT a source: it is the author's, and nothing here reads it. (It was the top
// rung until 2026-08-24, which is how a private remark reached a recipient's caption
// sidecar; see changelog.d/1810-notes-are-not-captions.fixed.md.)
// `--strip-notes` does not touch this path — it scrubs the note channel, and captions
// narrate content, so the two flags are independent.
async function writeCaptionsSidecar(outPath, slideCount, sayLines = [], script = []) {
  const { readAlongProblems, readAlongToVtt, readAlongToVttParts } = require('./lib/core/read-along-vtt.js');
  const base = outPath.replace(/\.(pdf|html?|pptx|odp|png|zip)$/i, '');
  const { readAlong } = await resolveReadAlong(slideCount, sayLines, script);
  if (!readAlong.slides.length) {
    if (!QUIET) console.log('Captions: nothing to narrate (no say lines, no projectable slide prose) — no .vtt written');
    return;
  }
  // A structurally broken track (a non-finite or out-of-order time) is DROPPED by the
  // serializer rather than written as `NaN:NaN:NaN.NaN` — so say which slide went and why,
  // or the deck quietly loses a caption nobody can account for.
  for (const { index, problems } of readAlongProblems(readAlong)) {
    if (!QUIET) console.warn(`  note: slide ${index + 1}'s caption track is not serializable and was dropped — ${problems.join('; ')}`);
  }
  fs.writeFileSync(`${base}.vtt`, readAlongToVtt(readAlong)); // deck-level, continuous
  const parts = readAlongToVttParts(readAlong); // per-slide, slide-relative
  const pad = Math.max(2, String(slideCount).length);
  for (const { index, vtt } of parts) {
    fs.writeFileSync(`${base}.${String(index + 1).padStart(pad, '0')}.vtt`, vtt);
  }
  if (!QUIET) {
    console.log(
      `Captions: ${parts.length} narrated slide${parts.length === 1 ? '' : 's'} → ${base}.vtt + ${parts.length} per-slide .vtt`,
    );
  }
}

/**
 * The deck's title when its front matter names none: the first heading of the first SHOWN slide. A hidden slide is in no
 * export, so it names none (the second checker's finding: a hidden title slide named the player's <title> and the PDF's
 * metadata), and the `.lattice` file reads it the same way (the deck facts note §8 question 1, the owner's answer A).
 * @param {string} body the deck without its front matter
 */
function firstShownHeading(body) {
  const { splitSlideChunks } = require('./lib/core/slide-boundaries.mjs');
  const { slideSourceHidden } = require('./lib/diagnostics/slice-equivalence-core.mjs');
  const shown = splitSlideChunks(body).chunks.filter((c) => !slideSourceHidden(c)).join('\n\n');
  return (shown.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, '').match(/^#{1,3}\s+(.+?)\s*#*\s*$/m) || [])[1];
}
