<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Laticent/feybon/main/docs/public/feybon-lockup-dark.svg">
    <img alt="Feybon" src="https://raw.githubusercontent.com/Laticent/feybon/main/docs/public/feybon-lockup.svg" width="440">
  </picture>
</p>

# Feybon

[![build](https://img.shields.io/github/actions/workflow/status/Laticent/feybon/docs.yml?branch=main&event=push&label=build)](https://github.com/Laticent/feybon/actions/workflows/docs.yml?query=branch%3Amain) [![CodeQL](https://github.com/Laticent/feybon/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/Laticent/feybon/actions/workflows/github-code-scanning/codeql) [![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](https://github.com/Laticent/feybon/blob/main/LICENSING.md) [![Node ≥22.17](https://img.shields.io/badge/node-%E2%89%A522.17-339933)](#install) [![Open Feybon Studio](https://img.shields.io/badge/Open-Feybon%20Studio-8a5a14)](https://feybon.studio/)

**Feybon** ([feybon.com](https://feybon.com/)) is the product, and **Laticent** is the company behind it.
On npm it is `@laticent/feybon`; the command is `feybon`.

Write a deck like a memo, and Feybon designs every slide. Decks come out boardroom-ready, as PDF,
PowerPoint, HTML, ODP or PNG sets. Share one palette, and every deck your team sends matches.

**Start in [Feybon Studio](https://feybon.studio/).** It runs in your browser, with no
Feybon account and nothing to install. You write in **Compose**, like a document, and pick each slide's
layout from a menu (title, diagram, verdict grid, big number and more than seventy others). The
Studio sets the type, spacing and color from one palette, and **Coach** checks each slide as you
go. **Chat** uses your own AI account to draft and tighten slides; in Review mode, the default,
nothing changes until you press Apply. **Share…** exports a PDF or a PowerPoint. **Feybon Studio Desktop**, the same Studio in a
native window, is built from `desktop/` in this repository and has no public release yet.

Slides read as ink on paper, and every palette's text colors meet WCAG AA. Each field gets its own layouts.
Mathematicians and quants get KaTeX with Definition/Theorem/Proof cards and derivation chains.
Project leads get Gantt charts, kanban boards and roadmaps, and engineers get all 25 Mermaid
diagram types and side-by-side code diffs. Lawyers and compliance teams get statute stacks,
authority chains and obligation matrices, and analysts get radar, quadrant and KPI layouts.

**Underneath, every deck is a plain-text Markdown file you own.** The Studio's Source view
shows it. Git diffs it line by line, and the `feybon` command renders it in a build or CI job,
as the Studio does. AI agents write it from a short contract
([`/agents/start.md`](https://feybon.com/agents/start.md)). The rest of this README is that
developer track: install, render, embed and test.

Feybon is the first product of **Laticent**, the project born
from a refusal to keep fighting the slide tools we all use, one that
builds deck-quality documents with the discipline of a design system.
([Read the story](#why-laticent-exists).)

## Why Laticent exists

I built Feybon because the slide tools we all use make authors
unproductive by design — a blank canvas, no guardrails, and no way to see
what changed between two versions. Feybon is the fix I wanted: a deck as
a text file, where the design system's discipline and taste live in the
engine instead of being left to chance. The full story —
and what the name means — is at
[feybon.com/story](https://feybon.com/story/).

> **Documentation:** <https://feybon.com/> — intro,
> [getting started](https://feybon.com/getting-started/),
> [authoring](https://feybon.com/guides/authoring/) and
> [theming](https://feybon.com/guides/themes/) guides, and the interactive
> [layout reference](https://feybon.com/components/)
> (every layout, themable in any palette). Built from `docs/`; see
> [`docs/README.md`](https://github.com/Laticent/feybon/blob/main/docs/README.md).

## What you get from the command line

- **A renderer.** The `feybon` command emits PDF, PPTX, ODP, and PNG
  sets (plus an HTML sidecar) from the same source — the output extension picks
  the format, and PPTX/PNG rasterize from the same render as the PDF. Mermaid diagrams pre-render
  as inline SVG. Code blocks syntax-highlight. Slides are 1280×720.
- **More than slides.** Each is one flag or command; the
  [command-line guide](https://feybon.com/guides/cli/) has the details.
  - `--player` writes one HTML file that plays the deck offline in any modern browser, with
    an optional voice-over and nothing to install.
  - `--read` writes the deck as a web article instead of a slide stack.
  - A `.feybon` output is a project file the Studio opens, and the CLI renders it like a `.md`.
  - `feybon video` renders a narrated MP4 with captions, using an on-device voice.
  - `feybon fmt` pretty-prints a deck's code blocks; `--check` fails CI when one would change.
- **Fourteen palettes.** `cuoio` (warm leather, the default) and `indaco`
  (cool indigo) are the canonical pair, alongside `ardesia`, `atelier`,
  `brina`, `burgundy`, `carbone`, `carta`, `concrete`, `crepuscolo`,
  `laguna`, `magnolia`, `mustard`, and `onyx` — most with a paired dark-canvas
  variant. Authors pick one in front matter (`palette: indaco`). Each
  supplies pale fills, saturated brand borders, and dark ink; saturated
  red is reserved for alarm states. A test checks each palette's text colors
  against WCAG AA on every change, on the slide and on cards. Each night, the
  shipped decks that changed are checked against a list of known misses that
  can only shrink.
  Four additional **color-blind-safe** palettes
  (`a11y-deuteranopia`, `a11y-protanopia`, `a11y-tritanopia`,
  `a11y-achromatopsia`) re-tune the categorical hues for the common
  color-vision deficiencies and are selectable in the picker. Preview them all in the
  [layout reference](https://feybon.com/components/).
- **More than seventy layouts.** Title, divider, content, diagram, cards-grid,
  compare-prose, quote, timeline-list, big-number, split-panel, verdict-grid, more.
  Each layout has an authoring contract documented in [design/skill.md](https://github.com/Laticent/feybon/blob/main/design/skill.md).
- **Mermaid integration.** All 25 renderable Mermaid diagram types are
  themed to match the deck. Per-diagram CSS overrides for the nine that
  ignore `themeVariables`. Documented in [design/theming.md](https://github.com/Laticent/feybon/blob/main/design/theming.md).

## Install

```sh
git clone https://github.com/Laticent/feybon.git
cd feybon
npm install
```

`npm install` also **builds `dist/`** — the engine bundles, the CLI and the
docs-site bundles are generated, not committed (they conflicted in the merge
queue on every other PR). It takes ~16s and needs no browser. If you ever need to
regenerate them by hand, `npm run build`.

Requires Node 22.17+ (the package's entry is an ES module that `require()` also
loads, and Node 22.13 to 22.16 mishandle an ES module that imports both the package
and a CommonJS file requiring it; jsdom needs 22.13 and `require()` of an ES module
22.12, both below that). `npm install` pulls in Puppeteer
(which downloads a matching Chromium). It does **not** pull Marp — the owned
engine renders every first-party path.

## Use as a package

Distributed on npm as `@laticent/feybon` (how a release ships:
[RELEASE.md](https://github.com/Laticent/feybon/blob/main/RELEASE.md)). The bundled `feybon` bin renders through the owned
engine — there is no Marp dependency or Marp render path:

```sh
npm install @laticent/feybon

# Render a deck. Inside your project, npx runs the local install; outside a
# project, it fetches the package. Either way it resolves the engine and
# every theme relative to the package.
npx @laticent/feybon deck.md deck.pdf

# The unscoped `feybon` package runs the same CLI, at the same version.
npx feybon deck.md deck.pdf
```

Tab completion for bash, zsh, fish and PowerShell is one line, for example
`eval "$(feybon completion bash)"` in `~/.bashrc`; `feybon completion --help`
lists the line for each shell.

Need a portable bundle for someone who renders with Marp? The docs-site
**Studio**'s **Export to Marp** (or `npm run export:marp` in a clone of this repository)
produces a self-contained `.zip`. That bundle
is the only Marp interop surface; Feybon itself never renders through Marp.

The package also exposes these named entry points:

| Subpath | Resolves to | For |
|---|---|---|
| `@laticent/feybon/default` | `dist/feybon-default.css` | **zero-config default** — engine + the cuoio palette, flattened into one stylesheet that loads without a palette set. Not a slide renderer on its own (see the note below) |
| `@laticent/feybon/default/min` | `dist/feybon-default-min.css` | minified zero-config default, for production or a CDN |
| `@laticent/feybon` (`.`) | `lib/engine/index.mjs` (`main`: `lib/engine/index.js`) | the **canonical render kernel** (`render()` + the transform pipeline) — for embedding the engine directly (HARD RULE #1: this is the source of truth all render paths share). An ES module: `import { render } from '@laticent/feybon'` names each export, and `require('@laticent/feybon')` returns the same engine object in Node 22.17+. Known limits: [Use the engine from code](https://feybon.com/getting-started/#use-the-engine-from-code) |
| `@laticent/feybon/runtime` | `dist/feybon-runtime.js` | the preview / web-export runtime transforms |
| `@laticent/feybon/runtime/min` | `dist/feybon-runtime-min.js` | minified runtime — production / CDN drop-in. **Not self-sufficient:** ship `dist/feybon-dagre-min.js` beside it (see [Embed in a browser](#embed-in-a-browser)) |
| — | `dist/feybon-dagre-min.js` | the graph-layout engine for a state chart that BRANCHES. Load it *before* the runtime. Its absence is silent on the slide — the chart draws its branches as skips on the reading-order grid a chain uses |
| `@laticent/feybon/css` | `dist/feybon.css` | the engine bundle — **palette-blind** (layouts only, no color tokens) |
| `@laticent/feybon/css/min` | `dist/feybon-min.css` | minified engine bundle (Marp `@theme`/`@size` directives preserved) |
| `@laticent/feybon/palettes/<name>.css` | `dist/palettes/<name>.css` | one palette's **tokens**, imports resolved, for a bundler (Vite, webpack) or your own UI. Not a slide renderer on its own: to show slides, use `render()` from `@laticent/feybon`, or the packed pair below (see the palettes guide) |
| `@laticent/feybon/slides.css` | `dist/slides.css` | the **packed slide form**: the engine scaffold and CSS scoped to `article.feybon > section`, plus the 16:9 slide box. Link it with one `palettes/<name>.slides.css`, around the markup `render()` returns. 16:9 only, no panes (use `render()`'s own `css` for those) |
| `@laticent/feybon/palettes/<name>.slides.css` | `dist/palettes/<name>.slides.css` | one palette's tokens moved from `:root` onto every slide, so a palette swap is a different second `<link>` with no second render |
| `@laticent/feybon/palettes/<name>.palette.css` | `palettes/<name>/<name>.css` | one palette's **palette file**: `@theme <name>` and `@import 'feybon'`. Register it with `addThemes` (or a Marp theme set); a bundler stops on its import |
| `@laticent/feybon/palettes/<name>.manifest.json` | `palettes/<name>/<name>.manifest.json` | one palette's manifest: its name, role, tier and modes |
| `@laticent/feybon/layouts.json` | `dist/docs/layouts.json` | the machine record of every layout: slots, skeletons, variants, capacity |
| `feybon` bin (not an import path) | `dist/feybon.js` | the bundled CLI renderer / PDF exporter (`npx @laticent/feybon deck.md out.pdf`). Run it; don't `require` it — it reads the process's arguments and exits. `dist/feybon-min.js` is its minified twin, shipped in the tarball and the release zip but not exported |

The `-min` variants are byte-for-byte render-faithful to their unminified
siblings — the CSS minifier preserves Marp's directive comments, so a
minified bundle still registers as a palette. Pick the unminified files for
debugging (the CLI and runtime keep their function names and a comment naming
each source file; the CSS keeps its comments) and the `-min` files for
production / CDN delivery.

**The default palette is cuoio** (warm leather/cream). In a deck,
`palette: cuoio` selects it; with no palette chosen, decks render against the
engine's neutral built-in tokens. Outside Marp, the flattened default
loads as one stylesheet with no palette set, for your own UI or a page you
style yourself:

```html
<link rel="stylesheet" href="…/@laticent/feybon/default">  <!-- engine + cuoio -->
```

To show slides, render them with `render()` from `@laticent/feybon`
instead; the note below says why.

> **The palette stylesheets are tokens, not slide renderers.** A palette file
> (`palettes/<name>.palette.css`) declares `@theme <name>` and pulls the engine in
> with `@import 'feybon'`, which only the engine and a Marp theme set resolve.
> The flattened `dist/feybon-default.css` and each
> `@laticent/feybon/palettes/<name>.css` resolve that import at build time,
> so they load in a browser or a bundler without error. **They are not slide
> renderers.** Neither sizes the slide, and their tokens resolve once on the
> page root, so a `dark` slide keeps the light canvas: measured against the
> CLI's render, the engine-plus-palette stylesheet matched none of 51 slides.
> To show slides in a web page, render them with `render()` from
> `@laticent/feybon`, which composes the stylesheet each slide needs
> and matched the CLI on all 51. The recipe is in the palettes guide
> (`docs/src/content/docs/guides/themes.md`, "Using a palette in a web app").

The published tarball ships only what these entry points need — engine
source, `dist/`, `palettes/`, and the authoring docs. Regression-baseline
PDFs and per-bucket galleries stay in git but are excluded from the
package.

### The engine API

`@laticent/feybon` exports six names; this list is the whole public API.

| Name | What it does |
|---|---|
| `render(markdown, palette?)` | Renders a deck. Returns `{ html, css, width, height }`: the slides, the stylesheet each one needs, and the slide box in px |
| `geometry(markdown, palette?)` | The slide box `{ width, height }` in px that `render()` would use, without rendering: for a host that fits slides to a screen |
| `addThemes(entries)` | Registers palettes, each `{ name, css }`, so a deck can name them in `palette:` |
| `hasTheme(name)` | Whether a palette of that name is registered |
| `languages` | The code-highlighting languages the engine knows (`has`, `list`), shared by every engine |
| `createEngine(opts?)` | A fresh engine with its own palettes, for a host that needs two at once. The other names are the default engine's |

### Render to PDF, PPTX, ODP, or PNG

The `feybon` command emits all of them from one source —
the **output extension picks the format** — plus an HTML sidecar:

```sh
feybon deck.md deck.pdf     # vector PDF, selectable text
feybon deck.md deck.pptx    # PowerPoint, one full-bleed image per slide
feybon deck.md deck.odp     # LibreOffice Impress (OpenDocument), same image slides
feybon deck.md deck.png     # one PNG per slide → deck.001.png, deck.002.png, …
```

By default, PPTX, ODP and PNG are pictures of the slides, taken from the same
headless-Chromium layout the PDF is made from. Rendering needs Chromium — set
`CHROME_PATH` if no system Chrome is found.

The recognized extensions are `.pdf`, `.pptx`, `.odp`, `.png`, `.zip` (an image set) and
`.html`; anything else is a usage error rather than a silent PDF under the wrong
name. (An output path with no extension at all still renders the PDF — nothing is
mislabeled when nothing is labeled.) For per-slide JPEG or WebP, render a `.zip`
with `--image-format jpeg|webp`.

> **PPTX / ODP note.** By default each slide exports as one full-bleed *image*,
> with speaker notes and alt text carried along. Add `--editable` to get real
> text boxes over a picture of the slide with its text removed;
> charts, diagrams and equations stay in the picture. Feybon writes both files
> itself, so exporting needs no LibreOffice install.

Pass `--present` to mark the PDF to **open straight into full-screen
presentation mode** with a subtle cross-fade between slides:

```sh
feybon deck.md deck.pdf --present
```

Adobe Acrobat/Reader and most desktop viewers honor this (it's the same
document hint Keynote and PowerPoint emit); browser-embedded viewers and macOS
Preview ignore it harmlessly. Slides stay presenter-driven — no auto-advance.
A deck can also bake this in with a `present: true` front-matter key.

Pass `--fluid` (or `fluid: true`) to emit a **responsive, phone-readable HTML
viewer** instead of a fixed-box export — slides reflow to the viewport and you
swipe between them, so the same deck reads on a phone without pinch-zooming:

```sh
feybon deck.md deck.html --fluid
```

Three more PDF delivery options:

```sh
feybon deck.md deck.pdf --raster              # one full-page image per slide
feybon deck.md deck.pdf --embed-source        # attach the .md inside the PDF
feybon deck.md deck.pdf --reopenable          # carry a .feybon the Studio can import (also .pptx)
feybon deck.md deck.pdf --keep-vector-images  # keep SVG images as vectors
feybon deck.md deck.pdf --chrome-pdf          # print with Chrome instead of Feybon's writer
```

`--raster` trades selectable text for maximum viewer compatibility — every page
is a single full-bleed JPEG, 2× for an HD deck and 1× for a 4K one (speaker
notes, `--present`, and `--embed-source` still apply). `--embed-source`
attaches the deck's Markdown source as a PDF embedded file, so anyone holding
the PDF can recover and re-render the deck (note: that ships your source,
speaker notes included, inside the artifact). By default the exporter also
**rasterizes SVG images**
(a placed photo `photo.svg`, inline `![](photo.svg)`) into the otherwise-vector PDF,
because iOS's built-in PDF viewer mishandles the vector constructs Chromium
prints for them; `--keep-vector-images` opts back into vectors. Inline SVG —
Mermaid diagrams, charts, logo marks — is drawn as vector shapes; a shape the
writer cannot draw exactly, such as a line with an arrowhead or a masked shape,
stays in the slide's photo.

The PDF is written by **the same code as the Studio's Export to PDF**
(`lib/core/pdf-compose`): each slide's background — box fills and anything
the writer does not draw — is one photo, and the words, charts, images and
links go on top as real text, vector shapes, original images and clickable
links, tagged for screen readers. It opens several times faster in iOS
Preview and Acrobat than Chrome's own printing, which drew a finish's
gradients about a second a slide. `color-mode: print` drops the finish
altogether. `--chrome-pdf` prints with Chrome instead.

## Render the gallery deck

```sh
npx @laticent/feybon test/integration/baseline-decks/gallery.md gallery.pdf
```

The gallery is committed to `test/integration/baseline-decks/` as the
ground-truth fixture for what the renderer produces (the docs site serves
the rendered PDF at
[/gallery.pdf](https://feybon.com/gallery.pdf)).
Re-rendering it after an engine or palette change should produce visually
equivalent output; it's the regression check for the project.

For other delivery formats from the same source, just change the output
extension — the deck's `palette:` front matter selects the palette:

```sh
npx @laticent/feybon deck.md deck.pptx   # PowerPoint (image slides)
npx @laticent/feybon deck.md deck.png    # → deck.001.png, deck.002.png, …
```

PNG and PowerPoint slides rasterize at 2× the slide dimensions at HD (2560×1440
from 1280×720) and at 1× at 4K — sharp on retina displays and projectors. In the
PDF, text, Mermaid diagrams and code are normally drawn as real text and vector
shapes; box fills and whatever else the writer cannot draw exactly, such as a
line with an arrowhead, sit in a picture behind them.

The full pipeline (Mermaid pre-rendering, image conversion, PPTX
assembly) lives in [engineering/pipeline.md](https://github.com/Laticent/feybon/blob/main/engineering/pipeline.md).

## Use a different palette

Set `palette:` in your deck's front matter:

```yaml
---
palette: cuoio    # warm leather (default)
---
```

or

```yaml
---
palette: cuoio    # warm leather
---
```

For CLI builds, the active palette can also be overridden positionally:

```sh
npx @laticent/feybon deck.md out.pdf <palette-name>
```

The third positional argument names a file in `palettes/`. The default is
`indaco`. To author a new palette, copy `palettes/indaco/indaco.css`, change its
`@theme` directive to your name, and edit the tokens. See
[design/theming.md](https://github.com/Laticent/feybon/blob/main/design/theming.md) for the variable contract and the per-diagram
Mermaid override surface.

## Embed in a browser

For web-export contexts, include `dist/feybon-runtime.js` and the two engines it
expects to find beside it:

```html
<link rel="stylesheet" href="dist/feybon.css">
<link rel="stylesheet" href="dist/palettes/indaco.css">
<script src="mermaid-v11-min.js"></script>
<script src="dist/feybon-dagre-min.js"></script>
<script src="dist/feybon-runtime.js"></script>
```

The two stylesheets load the engine and a palette's tokens, but they do not
compose a slide the way the renderer does: nothing sizes the slide, and a
`dark` slide keeps the light canvas. For slide markup you render yourself, take
the stylesheet from `render()` in `@laticent/feybon` instead (the palettes
guide, "Using a palette in a web app", has the recipe and the measurement).

**Order matters, and so does the third tag.** Mermaid and dagre install globals the
runtime reads on its first pass, and classic scripts run in document order — a tag
placed after the runtime arrives too late. Omitting `feybon-dagre-min.js` is the
quiet one: a state chart still draws, but one that BRANCHES falls back to the
reading-order grid a chain uses, drawing each branch as a skip — which looks like a
deliberate layout rather than a missing asset.
The runtime says so on the console. The Studio's Export to Marp and
the Marp kit carry all three automatically.

Both engines are vendored, not fetched: this snippet used to point Mermaid at
jsdelivr, which is the CDN dependency
`engineering/decisions/2026-09-03-self-hosted-runtime-deps.md` removed from the
codebase — the Mermaid plugin owns a committed copy (`lib/plugins/mermaid/vendor/mermaid.min.js`), and every export bundle and the Marp kit carry it as `mermaid-v11-min.js`. In an npm install, load it from `node_modules/@laticent/feybon/lib/plugins/mermaid/vendor/mermaid.min.js`.

Keep `dist/fonts/` beside `dist/feybon.css` — the `@font-face` srcs are
stylesheet-relative, so moving the CSS without the directory drops the deck to
system serif/sans on every slide.

The runtime reads the palette's CSS custom properties from the rendered
slide and derives Mermaid's `themeVariables` from them
(`lib/plugins/mermaid/mermaid.hydrate.js`); it fetches no palette file. Same
palette as the build path; one file to edit.

It also composes every slide as **Form** — the masthead band, bay, progress track,
and section watermarks — matching the engine, so an Export-to-Marp bundle opened in a Marp tool
gets the full layout with no per-slide tagging. Form is unconditional: there is no
front-matter key and no per-slide opt-out, on any render path. What varies is which
**Frame** a slide composes as, and its layout decides that: ten sovereign Frames
(`title`, `divider`, `closing`, `image`, `premise`, `scene`, `split-panel`,
`split-compare`, `compare-code`, `topic`) declare a single Cell and carry no chrome, while
everything else composes as the chrome-hosting `standard` Frame. See
`design/forms.md`.

**Where this actually runs.** Anywhere the browser executes the `<script>`
tags: a plain HTML page, an Export-to-Marp bundle's `.html`, and marp-cli's
`marp --html … --pdf` (it drives a real headless browser). Marp tools need
raw HTML enabled or the tags are escaped into visible text — for marp-cli, an
Export-to-Marp bundle's own `marp.config.cjs` (an HTML allowlist; do not add
`--html`, which replaces it with "everything") or `html: true` / `--html` for
the Marp kit and a bare deck; `markdown.marp.html: "all"` for the VS Code extension.
The one surface where this is **not** guaranteed is the **marp-vscode preview
pane** — its webview is understood to block script execution, which would leave
runtime-composed structure (Form, split panels, Mermaid, the chart family) flat
there. That reading is unverified and disputed by at least one field report, so
treat the preview as best-effort: use `feybon render` or the exported HTML/PDF
when you need to trust what you see. See `engineering/gotchas.md`
§ "VS Code / marp-vscode".

## Project layout

A count-free orientation — exact file lists and component/theme/gallery counts
drift, so they're not duplicated here. The canonical maps are generated or
indexed elsewhere; follow the pointers.

```text
./
├── feybon.js            # the `feybon` command's source (bundled to dist/feybon.js)
├── dist/                 # GENERATED, NOT committed — built by `npm install` / `npm run build`
│                         #   (feybon.css, the runtime and CLI bundles, docs/).
│                         #   Regenerate: npm run build · index: dist/README.md
├── lib/                  # engine source: core kernels, transformers, components/, theme/, forms/
├── palettes/               # palettes (each light theme + a paired dark variant)
├── examples/             # the galleries + per-feature demo decks (PDFs committed by the nightly bless)
├── docs/                 # the public documentation site (separate Astro package)
├── engineering/          # internal engineering references (+ decisions/ — design/ADR notes)
├── design/               # the design system + the deck-authoring contract
├── test/                 # unit/ (fast, no child procs) + integration/ (renders)
└── tools/                # build, lint, render, and audit scripts
```

- **What lives where** → `dist/engineering/codemap.md` (generated from `tools/structure.js`
  by `npm install`; not committed): every folder, code part, plugin and workspace library, one
  line each.
- **Which doc covers what** → the "Read the canonical doc before working in its
  area" table in [`CLAUDE.md`](https://github.com/Laticent/feybon/blob/main/CLAUDE.md).
- **Every script/tool that exists** → `grep -rni <term> dist/engineering/capabilities/`
  (`dist/engineering/capabilities.md` lists its pages; generated from `package.json` + `tools/` by `npm install`; not committed).
- **The layout/palette/token catalog** → `dist/docs/layouts.pick.md` (pick a
  layout), `dist/docs/layouts.json` (the full machine record) and
  [`design/design-system.md`](https://github.com/Laticent/feybon/blob/main/design/design-system.md). `dist/` is generated —
  `npm install` builds it; without a clone, the same catalogs plus the authoring
  primer are published in [Laticent/kits](https://github.com/Laticent/kits/tree/main/ai) as `ai/`.

## Testing

Two tiers, both built on Node's `node:test`:

```sh
npm test                  # unit tier — palette, var-map contract, source parse
npm run test:integration  # integration tier — rebuilds the galleries through
                          # the engine and the runtime; cross-renderer parity
npm run test:all          # both tiers
```

The unit tier finishes in under 100 ms and is the inner loop. The
integration tier takes ~30 s and is what CI runs before merge. The
top-level gallery (`test/integration/baseline-decks/gallery.md`) is the
authoritative test fixture; its committed PDF is the regression
baseline. Expected page counts are inlined in each test file; the 58
per-layout galleries derive their counts from the manifest itself
via `expectedGallerySlideCount()`.

The integration suite asserts cross-renderer parity between the two
render paths — the owned engine (`feybon.js`) and the browser
runtime (`dist/feybon-runtime.js`).

## The Laticent project

Feybon is the product at the core of **Laticent**, the company that
publishes tools for crafting deck-quality documents. The repositories
(current and planned) live at
[github.com/Laticent](https://github.com/Laticent):

- **This repo** ([Laticent/feybon](https://github.com/Laticent/feybon)). The deck rendering engine + default palette,
  and the home of **Feybon Studio Desktop** (Tauri, `desktop/`), which
  wraps the Studio (markdown editor, live preview, palette picker, and PDF,
  PowerPoint and HTML export) for people who don't run `node` from a
  terminal. Linux ships first, as a preview; it does not get a repository
  of its own. Build steps: `desktop/README.md`.
- **palettes** — additional palette packs that can drop into Feybon.
  (Future.)

## Versioning

Feybon follows semantic versioning with one explicit contract: **layouts
and palette tokens are stable.** A breaking change to either is a major
version bump. New layouts and new palettes are additive minor versions.
Mermaid CSS overrides are internal and may change in patch versions.
See [CHANGELOG.md](https://github.com/Laticent/feybon/blob/main/CHANGELOG.md) for the per-version detail.

## License

The engine is licensed under the GNU Affero General Public License v3.0
(`AGPL-3.0-only`); see [LICENSE](https://github.com/Laticent/feybon/blob/main/LICENSE). Most of its libraries are licensed under
Apache-2.0 instead, and the specifications under CC-BY-4.0; [LICENSING.md](https://github.com/Laticent/feybon/blob/main/LICENSING.md)
says which part is which.
Copyright © 2025–2026 Sharmarke Aden, doing business as Laticent.

Feybon is free and open source. Running it on your own laptop or in CI is not
distribution, so that use carries no copyleft obligation. The content of your
decks (your text, images and data) was never covered by the AGPL. A PDF,
PowerPoint or ODP export carries no engine CSS or JavaScript, so it needs no
exception.

An HTML export is different: Feybon embeds the engine and palette CSS in it, and
a fluid HTML export also inlines the runtime JavaScript. The [Feybon Output
Exception](https://github.com/Laticent/feybon/blob/main/LICENSE-EXCEPTIONS) lets you convey those embedded assets as part of
that deck, under terms of your choice: the AGPL does not extend to the deck as a
whole, and you need not offer the assets' source. The same holds for an HTML
deck that Marp CLI or Marp for VS Code renders from the Marp kit or an
Export-to-Marp bundle (`marp --html`, for example), together with the script and
style files that deck loads from beside it, as long as you leave the kit's or
bundle's CSS and JavaScript unmodified. It does not cover:

- the engine or its assets, conveyed any way other than inside a rendered deck,
  including the Marp kit and the Export-to-Marp bundle themselves (beyond the
  files a rendered deck loads);
- assets extracted from a rendered deck for reuse;
- a modified engine, or embedded assets changed beyond what the export pipeline,
  Marp CLI or Marp for VS Code does;
- a deck that any other tool builds from Feybon's files, including another
  program that uses Marp Core or Marpit.

Outside the exception, the AGPL's conditions apply to the engine code a file
carries. They also attach to the engine itself: if you redistribute it, serve it
to browsers (shipping the JS/CSS bundles in a web app counts), or run a modified
version as a network service, your engine source must be available under the
same license. To embed Feybon in a closed-source product under different
terms, contact Laticent about a commercial license: <sharmarke.aden@gmail.com>.

The "Feybon" and "Laticent" names and logos are trademarks — the licenses
do not grant them; forks must rename. See [TRADEMARKS.md](https://github.com/Laticent/feybon/blob/main/TRADEMARKS.md).
