# Feybon Slide Deck Pipeline — Skill

## What This Skill Covers

Instructions for creating, rendering, and auditing Feybon presentation decks. Feybon Markdown is the single source of truth; output formats are PDF, HTML, PPTX, and PNG sets.

**`feybon.css` is the source of truth for visual output.** All rendering modes must produce output faithful to the CSS spec. When output deviates, the CSS wins — not the renderer.

---

## Load the Right Reference

Open the relevant file before starting work. Only load what the current task needs.

| Task | Load |
|------|------|
| **Understanding the catalog** — purpose families, frames, content kinds, the layout model | [design-system.md](./design-system.md) — the canonical four-decision model |
| Writing or editing slide content | [design.md](./design-principles.md) + `lib/layouts/<name>/<name>.docs.md` per layout |
| **Picking a layout** by purpose (the *what kind of slide*) | [design-system.md §3](./design-system.md#3-the-7-purposes) — purpose families table |
| **Cross-cutting authoring patterns** (eyebrow, subtitle, key-insight, state markers, dark/mirror/numbered, etc.) | [../lib/base/base.docs.md](../lib/base/base.docs.md) |
| Scaffolding a new slide from a known layout | `feybon layouts skeleton <layout>` (`npm run new:slide <layout>` in a clone); `feybon layouts` lists every shipped layout with its capacity |
| Adding a treatment — tint or mark (`tint-*` / `mark-*` classes, `at-*` placement) | [treatments.md](../engineering/treatments.md) |
| Adding a Mermaid diagram | [mermaid.md](../engineering/mermaid.md) |
| Running the render pipeline (PDF/HTML/PPTX) | [pipeline.md](../engineering/pipeline.md) |
| Verifying render correctness (semantic-invariant suite, visual review) | [visual-review.md](../engineering/visual-review.md) |
| Hitting an unexpected behavior, hack, or browser/Marp/Mermaid quirk | `dist/engineering/gotchas.md` — the symptom index, generated on install; `grep -rni <words> dist/engineering/gotchas/` or skim the one topic page it lists, then open the ONE `engineering/gotchas/<topic>.md` it names (searching by API or property name instead? `grep -rn <term> engineering/gotchas/`). Found a new one? Add it as a `##` entry to the topic file — never to the index or to [the guide](../engineering/gotchas.md). Keep the heading to a scannable symptom: it is billed twice per index row and capped at 280 characters |

**Do not load all files at once.** Load only what the task requires.

**Vocabulary.** A **layout** is what authors invoke as `<!-- @meta{cards-grid} -->`: a bare word in the record that names a layout is the slide's layout, the short form of `layout=cards-grid`, and the rest of the record follows it (`<!-- @meta{cards-grid, class=dark, footer="Q3"} -->`). Name one layout per record. The engine reads only `@meta` records: the old `<!-- _class: cards-grid -->` comment is a lint error (`legacy-directive-comment`), and `feybon migrate meta` rewrites a whole deck. The pre-design-system docs called these "layouts" or "templates" — the words are interchangeable in older prose, but design-system.md normalizes on *layout*.

---

## Rendering Modes (quick reference)

The owned engine renders every first-party path from the same `.md` source. Marp's own tools (the VS Code
preview, marp-cli) are covered in `dist/marp-kit/README.md`.

| Situation | Use |
|-----------|-----|
| Final PDF / PPTX / PNG for delivery | Mode 3 — the `feybon` CLI (owned engine; **default**) |
| Live preview while you write | the Studio, or `npm run preview` |
| Verifying layout spec compliance | Mode 3 (the owned engine is canonical) |

**Default to the bundled `feybon` CLI (Mode 3)** — the owned engine renders
every first-party path and needs no Marp. A Feybon deck is not a Marp deck:
Marp does not read `@meta` records, so a Marp tool (marp-cli, the marp-vscode
preview) gets an Export-to-Marp bundle (`npm run export:marp`), never the source.

**Image quality.** PDF and HTML are vector end-to-end (text, SVG-rendered Mermaid,
code highlighting) — no DPI knob to turn. PNG export rasterizes through Chromium;
the `feybon` CLI emits 3840×2160 PNGs (3× the 1280×720 slide) by default.

**Mode 3 — the `feybon` CLI (`feybon.js`, the default):** the owned
engine — no marp needed. `feybon.css` is auto-resolved; the deck's `palette:` front
matter selects the palette; the OUTPUT EXTENSION picks the format.
```bash
npx @laticent/feybon examples/gallery-jargon.md output.pdf
# vector PDF (+ HTML sidecar); bundled feybon.css; palette from front matter
npx @laticent/feybon examples/gallery-jargon.md output.pptx
# PowerPoint (one full-bleed image per slide)
npx @laticent/feybon examples/gallery-jargon.md output.png
# one PNG per slide → output.001.png, output.002.png, … (2× = 2560×1440)
npx @laticent/feybon examples/gallery-jargon.md output.pdf cuoio
# explicit palette override (CLI arg has highest precedence)
npx @laticent/feybon -o output.pdf -p cuoio examples/gallery-jargon.md
# named flags: -o/--output, -p/--palette, -c/--css, -q/--quiet (positional still works)
```
Always name the scope: the unscoped `feybon` name on npm is not ours.

Palette resolution precedence: CLI flag > positional palette > `FEYBON_PALETTE` env > deck front matter `palette:` > default `cuoio`. Run `npx @laticent/feybon --help` for the full reference. Exit codes: `0` success, `1` usage/file/render error.

The 2nd positional accepts either an output path or a `.css` path; if it ends in `.css` the CLI treats it as a custom layout CSS and shifts the remaining args right (backward-compat with the old 3-arg form).

Full rendering pipeline (Mermaid, PPTX, image conversion): see [pipeline.md](../engineering/pipeline.md).

---

## Dark canvas (quick reference)

Feybon renders dark canvas via the native CSS `color-scheme` cascade —
no class-list surgery, no per-renderer logic. Same recipe in the engine and the
CLI; in a deck Marp renders (the VS Code preview, marp-cli), put `color-mode: dark`
in the settings block, because Marp drops the front-matter key.

| Goal | Front-matter |
|---|---|
| Whole deck dark (or light) | `color-mode: dark` (or `color-mode: light`) |
| Follow the viewer's OS preference | `color-mode: system` |
| Adopt the host (site toggle / reader's OS) | `color-mode: inherited` |
| Whole deck dark, simplest palette swap | `palette: cuoio-dark` (or `indaco-dark`) |
| One slide dark on a light deck | `<!-- @meta{class=dark} -->` on that slide |

`color-mode:` is the one deck-wide color setting; a color word in the deck-wide `class:`
does nothing. Default is light. Layout classes that always want a dark canvas
(`section.title`, `section.divider`, `section.closing`) keep their dark
chrome regardless of the deck's color-scheme.

For the architectural detail (why `light-dark()` + `:where(:root)`),
see [theming.md § Dark mode](./theming.md#dark-mode).

---

## When a slide overflows (quick reference)

A slide whose content exceeds the frame is **clipped** — the overflow is not
scrollable and it is not printed. Feybon never lets that happen quietly: the
overflowing slide is marked. **While you are editing you always see the full
signal** — a red ring, an "Overflows" tag, per-cell "Fix Me" overlays — because you
are the one who can fix it. The marker is drawn over the slide and never changes
its layout. It is a label on a loss, not a way to recover it: trim the content, or
move it to a layout with more room.

**Who the marker speaks to in a deck you EXPORT is a setting, not a deck key.** The
same source is previewed while authoring, exported for a recipient, and printed to
PDF, and those three want different answers — so it belongs to what you are
producing, not to the deck. There is nothing to write in your front matter (and
`lint:deck` will tell you so if you try).

| level | an overflowing slide shows |
|---|---|
| `reader` | a calm "Content clipped" pill, no ring — **the export default** |
| `author` | the red ring, the "Overflows" flag and the small-type alarm, for a deck you are still working on. The per-cell "Fix Me" tags stay preview-only — they need the runtime an export does not carry |
| `off` | nothing. Only for a deck you have already checked fits |

**Every export path reads it** — a PDF, a PNG set, a PPTX, and a Marp bundle alike.
Your live preview is the exception, and deliberately: you are the one who can fix a
clipped slide, so it always shows the full editing signal. There is nothing to write
in your deck either (`lint:deck` will tell you so if you try) — it is chosen where
the export is.

Choose it per export, or once for everything:

```sh
npx @laticent/feybon <deck.md> <out.pdf> --overflow-marker=off   # this PDF
node tools/export-marp.js <deck.md> <out> --overflow-marker=author   # this bundle
FEYBON_OVERFLOW_MARKER=author npx @laticent/feybon …            # every export here
```

`off` is per-export only. A standing default cannot be `off` — a silence applying to
every future export, with nothing to notice it by, is the thing this setting exists
to prevent — so the standing channels take `reader` or `author`, and both refuse
`off` out loud rather than downgrading it quietly.

In the Studio it is both: **Share → Marp bundle** has a pre-export step where you
pick it for that one export (including "No marker"), and **Settings › Export** holds
the standing default that step starts from, beside the PDF page-format choice.

**Whatever you choose, the console still tells you.** `feybon.js` renders,
so it names the clipped pages on stderr at every level — including `off`, where it is
the only channel. `export-marp` does not render, so it says so rather than implying a
check it never ran.

Design record: [2026-07-30-overflow-marker-register.md](../engineering/decisions/2026-07-30-overflow-marker-register.md).

---

## One paragraph, one source line (quick reference)

**Write each paragraph and each list item on ONE source line.** The engine runs
markdown-it with `breaks: true`, the setting Marp Core ships, so a single newline
inside a paragraph is a hard line break on the slide, not a space. A paragraph
wrapped at 80 columns in the source ships with visible breaks mid-sentence:

```md
The pilot cut onboarding time by a third
across all four regions.
```

renders as `<p>The pilot cut onboarding time by a third<br />across all four regions.</p>`,
two ragged lines on the slide. The same holds inside a list item and a blockquote. Let
the editor soft-wrap long lines instead of inserting newlines.

The break is sometimes what you want, and then it is the right tool: the two lines of
a `stats` confidence interval, an address, a verse. A blank line still starts a new
paragraph. In Compose, Shift+Enter writes that one new line inside the paragraph and Enter
starts the next paragraph. Nothing warns about a wrapped paragraph, because the source cannot say
whether the break was meant, so the only check is to look at the render.

Why `breaks: true` stays on: `lib/engine/index.js`, where it matches Marp Core so a
deck renders the same on both. Symptom row: `engineering/gotchas/marp.md`.

---

## Raw HTML in a deck (quick reference)

A deck can carry raw HTML — markdown-it runs with `html: true`, so a `<div>`, an
`<img>` or a `<script>` in your markdown reaches the page verbatim. Two things
about that are worth knowing before you rely on it. (One export narrows it: the
Export-to-Marp bundle removes a deck's own `<script>`, `on…` handlers and
`javascript:` URLs, because marp-cli would run them on the recipient's machine,
and its marp-cli config passes only a list of tags and attributes — text,
tables, images, video, `https:` frames and inline SVG. Anything else prints as
text there, and the export says which —
engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 11 and § 13.)

**A `<section>` tag is the engine's, not yours.** Each slide IS a top-level `<section>`, so the
engine renames a raw `<section>` or `</section>` to `<x-section>` / `</x-section>`
(`lib/core/reserved-attrs.mjs`). Its content still shows, as an unstyled inline element; to group
content, write a `<div class="…">`. Without the rename a stray `</section><section>` added a
slide and renumbered every slide after it. A speaker note that mentions `<section>` still reads as
you wrote it.

**The export captures the page at the `load` event.** Everything the browser has
painted by then is in your PDF. Feybon adds one explicit step past that — it
promotes deferred media (`loading="lazy"`) to eager and waits for the pixels,
because the browser deferred that on its own and the document did ask for it.

**It does not wait for your `<script>`'s timers.** A slide that paints itself from
a `setTimeout`, a `fetch(...).then(...)`, or a `Worker` reply ships **without** that
content. This is deliberate: there is no wait that is correct for author code racing
the exporter — whatever budget we published, the next deck could ask for one
millisecond more.

`requestAnimationFrame` is the exception, and it is safe: a rAF scheduled while the
page parses runs at the next paint, which happens well before the export captures. Its
output does land in the PDF.

```md
<div id="chart">loading…</div>

<script>
  // ✗ 400 ms too late — the PDF says "loading…"
  setTimeout(() => { document.getElementById('chart').textContent = 'ready'; }, 400);

  // ✓ runs before the export captures
  document.getElementById('chart').textContent = 'ready';
</script>
```

**You will be told, twice.** `lint:deck` flags a deferring inline `<script>` while
you are writing (rule `author-script-defers`), and the render names what had not run
at the moment it captured. The linter is the wider net of the two — it also catches
`fetch`, `Worker`, `requestIdleCallback` and a `<script type="module">`, which the
render cannot attribute to you — so **run it**:

```
  ⚠ 1 deck-authored script task had not run when the export captured:
      slide 3 · inline <script> · setTimeout(400ms)
    …so anything that task would have written is NOT in this file.
```

The fix is to do the work synchronously, or — better — to author the content in
markdown and let a layout render it. One deliverable is exempt: a plain `.html`
export keeps your `<script>` live in the file, so the recipient's browser runs it.
Every captured format (PDF, PPTX, PNG, image set) and `--player` freeze the DOM as
it stands.

**A plain `.html` runs your HTML in whoever opens it.** That holds for the `.html`
you ask for and for the sidecar written beside every PDF, PPTX and PNG: both keep
your `<script>` and `on…` handlers as written, and the CLI warns when a deck carries
any. This is deliberate, because the PDF is captured from that same page. To send a
deck to someone, export it with `--player`, which drops script and `on…` handlers
and runs under a strict CSP. Record:
[2026-08-17-theme-css-is-a-preview-sink.md § 10](../engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md).

Design record:
[2026-08-16-render-format-cost-assessment.md § 2a-ter](../engineering/decisions/2026-08-16-render-format-cost-assessment.md).

---

## Picking a slide by its place in your CSS (quick reference)

A deck's own CSS, written in the front matter's `style:` (not an HTML `<style>` tag in a slide), may pick a slide by where it sits:
`section:nth-of-type(3)`, `section:first-child`, `section:last-of-type`, `section:not(:first-child)`,
`section:nth-of-type(2n+1)`. Feybon counts the place in the deck **as you wrote it**: every slide counts,
hidden ones too, and each page a heading split or a pane split makes counts as its own slide. The rule
lands on that slide in every export the CLI writes (HTML, PDF, PNG, PowerPoint, Export to Marp). The Studio
does not render a deck's own CSS yet (followups.d/2388-p2). A reader view (lens) keeps each slide's place in the full
deck: a rule on the deck's fourth slide still styles that slide when the lens shows it second.

The engine does this by turning each such rule into a class named after the rule (`feybon-pos-n0p3` for
the third slide) and stamping it on the slides that earn it. The prefix `feybon-pos-` is the engine's:
don't write it yourself.

Two shapes cannot be answered that way and stay exactly as you wrote them, which means they work in the
HTML export and nowhere else: a slide picked by its neighbor (`section + section`, `section ~ section`,
`:has(+ …)`) and `:nth-child(2 of .x)`. The linter names each one (`positional-css-as-written`). To style a
particular slide in every format, give it a class (`<!-- @meta{class=hushed} -->`) and write `section.hushed`. Record:
[2026-12-22-positional-css.md](../engineering/decisions/2026-12-22-positional-css.md).

---

## Custom logo (quick reference)

Discreet top-right brand mark; the img is desaturated to a faint
grayscale watermark via CSS `filter`, with brightness inverted on
dark-canvas layouts so the mark adapts without per-author variants.
Works on SVG, PNG, and JPEG. Composes with every treatment
(`tint-*` or `mark-*`).

| Goal | Front-matter |
|---|---|
| Logo on every slide | `logo: ./logo.svg` |
| Title slide only | `logo: ./logo.svg title` |
| Logo in its own colors on a small tile | nothing to add: it is the default |
| No tile, a faint gray watermark | `logo: ./logo.svg bare`, or `<!-- @meta{class=logo-bare} -->` on one slide |
| The file's own colors with nothing behind them | `logo: ./logo.svg brand` |
| Keep the tile on one slide of a recolored deck | `<!-- @meta{class=logo-tile} -->` |
| Recolor from the palette (follows light and dark) | `logo: ./logo.svg accent` or a blend, `accent-ink` |
| Another berth (hides the header, footer or page number there) | `logo: ./logo.svg bottom-center` |
| Several at once, one line | `logo: ./logo.svg bottom-center accent-ink lg title` |
| Hide it on one slide | `<!-- @meta{class=no-logo} -->` |

The logo is placed at build time. The published-HTML path
(`feybon-runtime.js`) places it too, for any deck served from a web
origin. See [lib/base/base.docs.md § Custom logo](../lib/base/base.docs.md)
and [gotchas.md](../engineering/gotchas.md).

---

## Visual testing — pick the right path

Five paths can produce a slide screenshot or rebuilt PDF. They have meaningfully different costs; choose by what's changing and how many slides.

| Need                                                | Path                                              | 1 slide (cold) | 4 slides (amortized) | Resolution  |
| --------------------------------------------------- | ------------------------------------------------- | -------------: | -------------------: | ----------- |
| **Fast author loop on a deck or layout** (default during development) | `npm run preview` (auto-scope from `git diff`) or `npm run preview:watch -- <deck>` for live rebuild | ~2s/deck | scope-detected | PDF (vector) |
| Inspect **committed baseline** (CSS unchanged)      | `pdftoppm` on `examples/gallery.pdf`              |          0.3s  |              0.1s/slide | 4000×2250   |
| **Single slide, fastest** (PNG)                     | `feybon` → `screenshot-slides.js`       |          1.6s  |              0.5s/slide | configurable (use scale 3 → 3840×2160) |
| **Multi-slide** (one PNG per slide)                 | `feybon` → `rasterize-for-review.sh --overview` |   2.4s  |              0.7s/slide | 300dpi      |
| Iterative loop on prebuilt HTML                     | `screenshot-slides.js` against existing HTML      |          1.6s  |              0.5s/slide | configurable |
| Cross-renderer regression                           | `npm run test:integration`                        |             —  |                  ~30s | full check  |

**`npm run preview` is the primary visual loop during development.** It reads `git diff` and only rebuilds the decks affected by the change (L0 nothing → L3 full). PNG screenshot paths below are for spot-checks and screenshot capture, not the everyday "did this change break anything" loop. See [workflow/decks.md § Iteration cycle](../engineering/workflow/decks.md#iteration-cycle) for the L0–L3 scope taxonomy and the `SendUserFile`-based share contract.

**Picking the path.**

- **No CSS changes? Just inspecting what's shipped?** → `pdftoppm` on the committed gallery PDF. ~10× faster than any render path because no browser is involved.
- **Single-slide spot check on current CSS?** → `feybon` to produce HTML, then `screenshot-slides.js` against that HTML. Skips loading a prebuilt HTML — fastest for one slide.
- **Multi-slide preview?** → render with `feybon` then `tools/rasterize-for-review.sh <pdf> --overview` (one PNG per slide). Per-slide cost amortizes well across a deck.
- **Iterative inner loop (changing the deck or screenshotting different slides repeatedly)?** → Build HTML once with `feybon`, then loop `screenshot-slides.js [html] [out] <idx> 3`. Each screenshot is ~1.6s with no re-render.
- **Suspect renderer drift?** → `npm run test:integration` rebuilds both galleries through both renderers and asserts page counts.

**Identifying which slide.** Don't count `---` separators in source — that's fragile during authoring (code fences containing `---`, WIP decks with stray rules, `headingDivider` mode). The reliable way is to identify slides by their *content*. `tools/screenshot-slides.js` accepts a content selector as its 3rd positional arg or `--selector EXPR`:

| Selector form        | Matches                                              |
| -------------------- | ---------------------------------------------------- |
| `all`                | every slide (default)                                |
| `<integer>`          | 1-based index (e.g. `47`)                            |
| `h2:<substring>`     | first slide whose first `<h2>` contains substring    |
| `class:<substring>`  | first slide whose `<section class="…">` contains substring |
| `footer:<substring>` | first slide whose `<footer>` contains substring     |
| `match:<substring>`  | first slide matching any of the above               |

Substring match is case-insensitive; first hit wins. When a selector matches zero slides the tool prints the first 10 H2 titles to help you correct the term.

The CLI's source splitter is fence-aware — `---` lines inside fenced code blocks (` ``` ` or `~~~`) are *not* treated as slide breaks, and `headingDivider: N` from front matter splits on h1..hN as Marp does. Rendered HTML therefore reliably has one `<section>` per intended slide, which is what the selector logic above walks.

**Recipes.**

```bash
# 1. Inspect the committed baseline (no render — fastest)
mkdir -p .scratch/peek
pdftoppm -png -r 300 -f 47 -l 47 examples/gallery.pdf .scratch/peek/slide

# 2. Single slide on current CSS, by H2 substring (no slide-counting)
mkdir -p .scratch/peek
npx @laticent/feybon deck.md .scratch/peek/deck.pdf
#  feybon.css auto-resolved · palette from front matter (no CLI args needed) ↑
node tools/screenshot-slides.js .scratch/peek/deck.html .scratch/peek h2:card-tag-band 3
#                                                                    │             │
#                                                content selector ───┘             └─ deviceScaleFactor (3 = retina)

# 3. Multi-slide, single-step (owned engine → one PNG per slide)
mkdir -p .scratch/peek
npx @laticent/feybon deck.md .scratch/peek/deck.pdf
tools/rasterize-for-review.sh .scratch/peek/deck.pdf --overview
# Front matter `palette:` selects the palette. Outputs are .scratch/peek/p-NN.png.
```

`screenshot-slides.js` 4th arg is `scale` — defaults to **3** (retina/projection-quality 3840×2160, matching the `feybon` CLI's 3× export). Pass `1` for fast smoke-tests where pixel quality doesn't matter. Run `node tools/screenshot-slides.js --help` for all options. Exit codes: `0` success, `1` HTML missing or selector matched no slide, `2` selector syntax error. Named-flag form: `--html PATH --out DIR --selector EXPR --scale N --quiet` — positional still works.

Numbers benchmarked on this repo with a 4-slide preview deck. Cold-start dominates single-slide cost; per-slide cost on larger decks amortizes the Chromium launch. Loading a large HTML (e.g. the 74-page gallery) into Puppeteer adds ~1s of DOM-parse time on top of Chromium cold-start, even when only one slide is screenshotted — so for repeated single-slide work against the same HTML, a future `--watch` mode that keeps the page hot would drop subsequent screenshots to ~200ms.

---

