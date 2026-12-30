# Rendering pipeline — running PDF / PPTX / ODP / PNG / HTML

<!-- Output-format table below: keep in sync with `feybon.js` --help and
     the format switch (`OUT_FORMAT`). Cost figures come from
     engineering/decisions/2026-08-16-render-format-cost-assessment.md. -->

This is the operational how-to: the commands that turn a deck's Markdown into
shipped output. For the pipeline's internals (how the engine actually
transforms Markdown into HTML, why it works the way it does), read
[`architecture.md`](./architecture.md) § "The build pipeline" — this doc
doesn't repeat that, it tells you how to run it and what to do when it
misbehaves.

**One render path, one engine.** `dist/feybon.js` (built from
`lib/engine`) IS the renderer — there is no separate "when the real tool
isn't available, fall back to a hand-rolled one" path. If you're rendering a
Feybon deck, this is the tool, full stop.

## 1. Run it

```bash
node feybon.js <source.md> <output.pdf|.pptx|.odp|.png|.zip|.html> [palette]
```

The output extension picks the format — `.pdf` (vector, selectable text),
`.pptx` (one full-bleed slide image per slide), `.odp` (the same, as a
LibreOffice Impress / OpenDocument deck), `.png` (one file
per slide, `<output>.NNN.png`), `.zip` (an **image set** — see §5), `.html`
(the rendered HTML *as* the deliverable, no PDF). For every format except
`.html`, an HTML sidecar is written alongside the output, and deleted once the raster
is done unless `--keep-html`, a viewer flag or an extensionless output keeps it. That
byproduct is named `<out>.feybon-<pid>-<random>.html`, never `<out>.html`: a sibling
`deck.html` the author wrote is not overwritten or deleted, and two exports of one deck
to different formats (`d.pdf` and `d.pptx`) cannot race on one file. With `.html` the sidecar **is** the
output file.

**The input is a deck or a `.feybon`, judged by its bytes.** A zip is a `.feybon`
project file from the Studio. `lib/export/feybon-input.js` opens it with the Studio's own
reader (`lib/packages/feybon-read.mjs`) in a short child process, because JSZip reads
asynchronously and the CLI is synchronous up to its render. The child is that file by its path in
the package (`ENTRY`), never `__filename`: inside the bundle (dist/feybon.js) `__filename` is the
CLI itself, and a `.feybon` input once started the CLI again, forever. The child exits if its
parent dies, is bounded by a timeout, and hands its result back in a file in the private folder.
It unpacks the file into that private temporary folder, shaped like a deck: `deck.md`,
`assets/<name>.<ext>` holding each photo the deck names ONCE (an old name, an alias, answers
through the `asset:` map, never as a copy, and the bytes written are counted against
`MAX_FEYBON_MEDIA_BYTES`), and a package store holding the file's packages. The rest of the run
takes the same path as a `.md` deck. Packages are looked up in the file's store first and the
user's installed store after (`PACKAGES_ROOTS`, `home.js` `findInstalledIn` / `listInstalledIn`):
a file package wins over an installed one with the same name, the installed ones still work, and
nothing is linked, copied or written to `~/.feybon`. A code package in the file still needs
consent: `feybon packages trust`, or `--trust` for that render (`lib/cli/code-door.js`
`grantForThisRun`, never written to the trust store). The private folder is removed at exit,
including after SIGINT, SIGTERM or SIGHUP. Any other binary input, such as a PDF or a picture, is
refused at once. It used to be parsed as Markdown and fail after a 60 s navigation timeout.

**A `.feybon` output** (`feybon deck.md deck.feybon`) is written before the code packages are
filled and before any HTML or browser: a `.feybon` is the deck, not a render, so an unapproved
code package rides in it as its files and is never run. The writer is the Studio's
(`buildFeybonZip`), run in the same child (`writeSync`). From a `.feybon` input the deck, its
title, its review comments and every package it carried (used or not: a finish, a plugin, a
layout the deck does not name) go back out as they came. From a `.md`, the installed palette and
layouts the deck uses go. Which photos it carries is one function, `photosToCarry` in
`lib/export/feybon-input.js`: photos from a `.feybon` input go through lastra's `cleanerFor` when the file is unpacked
(`unpack`; a `.feybon` is a file from anyone, and one built by hand can carry a camera original),
so a render, a copy and `--reopenable` all carry the cleaned bytes, and a photo the Studio wrote
comes out byte for byte (only the ones the deck names, as in the Studio); photos
from `assets/` are cleaned as the Studio's "Keep original" intake stores one
(`cleanAssetPhoto`: `@laticent/lastra` `cleanerFor` cuts EXIF, XMP, text chunks and comments and
keeps the pixels and an orientation-only EXIF block), with the Library's row (`original: true`,
the DISPLAY width and height, lastra's `displaySize`, as the Studio records them). The packer
reads only what the render may read: the render's own confiner (`DECK_CONFINE`, real paths), so
a link in `assets/` that points outside the deck's folder is refused and named. Where the Studio would re-encode instead (HEIC, AVIF,
SVG, or a file the cleaner cannot parse), the CLI, with no encoder for that, leaves the photo out
and names it with the reason. Both kinds are held to the byte cap and MAX_FEYBON_PHOTOS, and the
ones past it are named. `--reopenable` uses the same function at the embedded cap
(`MAX_EMBEDDED_MEDIA_BYTES`). `--strip-notes` and `--strip-say` scrub the carried `deck.md` with
the functions `--reopenable` uses (`stripSharedSource`, the cut from
`notesCore.measureScrubBoundary`), fed by an engine render that runs no package code
(`feybonStrippedSource`); under a strip the review comments stay out, as `--reopenable` leaves
them out. `strip-notes-every-format.test.js` holds a `feybon` case.

**That list is closed** — an extension not on it is a usage error. It used to fall
through to the PDF path, which wrote PDF bytes under whatever name was asked for:
`feybon deck.md out.webp` exited 0 and left a file `file(1)` reads as *"PDF
document"*. For per-slide JPEG or WebP, ask for a `.zip` and pass
`--image-format jpeg|webp` (§5) — the refusal prints that command.

An output path with **no** extension is not an unknown format and still renders the
PDF. That is the sidecar idiom: `tools/verify-player-input.mjs` and
`tools/verify-narrated-player.mjs` render `.scratch/out/<name> --player` and read
`<name>.html`, where the sidecar is the deliverable and the PDF a byproduct.
Nothing is mislabeled when nothing is labeled.

**Pick by cost, and it is not the ordering people expect.** Measured on a
58-slide deck (`2026-08-16-render-format-cost-assessment.md`):

| Output | Wall | Use it when |
|---|---:|---|
| `.html` | 6.77s | You want the HTML itself — `--player`/`--fluid` viewers, or anything reading markup or structure |
| `.pdf` | 8.24s | Sharing, review, goldens. **The cheapest artifact we commit** — 3–12× smaller than any image golden |
| `.pptx` / `.png` / `.zip` | 58–74s | You genuinely need pixels. ~860 ms/slide to rasterize |

`.odp` runs the same raster loop as `.pptx`; it was not in the measured set.

The vector PDF is **not** the expensive option — every image format costs 7–9×
more and 3–12× more bytes. To review a PDF as images, rasterize it
(`tools/rasterize-for-review.sh`, §3) rather than re-rendering to `.png`:
render + `pdftoppm -r 30` is 15.5s against 59.0s.

**Pick `.html` because you want HTML, not because you want speed.** The saving
is proportional to how much PDF there is to encode: ~18% on the 58-slide gallery
and 20% on the chart gallery, but **under 1% on a one-slide fixture**, where
browser startup and `mmdc` dominate and the PDF is a few tens of milliseconds.

Its best use is with **`--player` / `--fluid` / `--read`**: those build a viewer
at the `.html` path, and before `.html` was a real format they forced a full PDF
encode plus a megabyte-plus artifact nobody asked for. That win is real at any
deck size, unlike the percentage above.

**`--read` is the odd one of the three: it replaces the slides rather than
re-presenting them.** It writes the deck's prose — the shared
`projectDeckToProse` projection — *instead of* the slide stack, which is the form
a reader mode or a "summarize this page" feature can actually read. A slide stack
is headings and short list items inside `<section>` elements, and those tools
score only `p`, `pre` and `article`, so most decks are invisible to them: 2 of 6
test decks cleared the eligibility check, and wrapping the stack in an
`<article>` passes the check but hands the summarizer only 45–76% of the deck.
**Instead of, not beside** — a page carrying both copies feeds a summarizer the
same deck twice (measured: 2123 extracted words for a 1080-word deck). All three
flags run *after* the raster, so the PDF/PPTX/PNG bytes are identical either way,
pinned by `test/integration/invariants/read-export.test.js`.

**Precedence, when more than one is asked for.** `--player` wins over both: it already
carries a Read · Article view and switches to it rather than shipping a second copy.
Between `--fluid` and `--read` the rule is **direction-dependent, because an explicit
flag beats a front-matter key** — `--read` wins over a deck's `fluid: true`, `--fluid`
wins over a deck's `read: true`, and when both come from the same kind of source
(two flags, or two keys) `--fluid` wins. Whichever loses is named on stderr; none of
them is dropped silently, which they were until #2271.

**A player's charts open their detail cards.** When a deck carries a chart detail (a mark with a
`>` description or nested bullets, written as `<template class="chart-detail">`), the `--player`
page answers in Present the way the Studio does: hover a mark (or tap it on a phone) and its card
opens beside it; digits 1-9 open mark *n* and 0 or Escape closes; each such chart is one Tab stop
whose arrow keys walk its marks without turning the slide. The card is drawn by Cenno
(`docs/src/lib/cenno/`) from the same model the Studio reads (`lib/runtime/chart-reveal/model.mjs`),
skinned by the deck palette in either mode, and its description keeps the deck's own pills and
sparks. The bundle (about 9 KB gzipped) ships only with such a deck; no other player carries any of it.
On a touch screen the present stage measures a swipe from where the finger went down to where it last
moved, never to the pointerup's own point, which Mobile Safari reports as (0, 0). Design and decisions: `engineering/decisions/2026-11-16-cenno-popover-library.md`.

**Reader views travel two ways (#1853, #1854).** `--lens <id>` exports one approved view and nothing else:
the deck is materialized first (`lib/core/lente-cut.mjs`), so a slide outside the view is in no output, and the
export refuses an unknown, staged, unapproved, empty or changed view, a deck whose CSS restyles a kept slide once
others are dropped (the #2053 check, `lib/export/lens-guard.js`, every export), and a render whose page count is
not the one its slides make (§9.5). `--player --lenses <all|ids>` hands every approved view over in one `.html`
(the full deck only when named, since `full` is never approved):
each view is exported as `--lens <id> --player` and the page (`lib/export/lens-handover.js`) holds them as data,
one sandboxed frame at a time. The page has no bar: it posts the frame its view list, the player draws a View menu in
its own bar, and a pick comes back by `postMessage` (#4063; the protocol is in `lib/export/README.md`). It hides, it
does not withhold: the file holds every view in it. Measured on `examples/lens-export.md` (7 slides): two views
1,228 KB, so each view costs a whole player. Design: `engineering/decisions/2026-12-11-lente-deck-state-machine.md` §5, §9.5, §12.

**The reading article follows the deck's `color-mode:`**, which the slide sections
carry and `--read` removes with them: `dark`/`light` as declared, `print` as a light
canvas (a B&W handout is one), `system` as `light dark` so the reader's OS decides, and
`inherited` left alone so it inherits the palette. Why, and what was measured:
`engineering/decisions/2026-09-20-reader-mode-text-extraction.md`.

**The reading article carries a viewport meta tag** (`width=device-width,initial-scale=1`),
as the player always has. The slide render it starts from has none, so until 2026-09-24
a phone laid the article out at a 980px desktop width and zoomed the page out, and every
390px screenshot missed it because desktop Chromium ignores the tag. A long Mermaid diagram
in the article also stops shrinking at a legibility floor and scrolls sideways:
`engineering/mermaid.md` §"How big the re-hosted diagram is".

`.html` is a **full browser render minus the PDF encode**, not a browser-free
path: the overflow/legibility passes measure laid-out DOM, and the written file
is the post-split result — an `.html` render pages identically to the same
deck's `.pdf`. (Auto-split itself stopped measuring on 2026-09-01; it reads the
markup. The browser is still needed here for everything else.) For markup with **no** layout (0.78s,
and no fonts/measurement/overflow/split), call `lib/engine` directly instead —
a different coverage tier, not a faster version of this one.
`node feybon.js --help` is the full reference (flags for speaker
notes, WebVTT captions, the fluid-box mobile viewer, the offline player, and
more — it's grown considerably past a bare PDF exporter).

Installed via npm, the same binary is `feybon`, or `fey` for short; with no install, `npx @laticent/feybon`.

**Palette resolution** (highest wins): CLI positional/`--palette` flag →
`FEYBON_PALETTE` env → the deck's own front-matter `palette:` → default
`indaco`.

**Switching a plugin off for one run:** `--disable-plugin mermaid,math` (repeatable) hands one
list to both the engine and the plugins' CLI bakes (`lib/plugins/host-bake.js`), so a
switched-off Mermaid does not bake — its fences export as their highlighted source in the PDF,
PNG and PPTX — and every plugin that `requires` one goes with it. A deck's `plugins:` list
cannot turn it back on. A name no plugin has fails the run. A `--fluid` or `--player` page honors
it too: the engine marks a switched-off plugin's fence `data-feybon-off`, and the runtime's pass
skips it, so the page shows the source at once instead of waiting on a library.

**Narrowing the default set for one run:** `--default-plugins math,mermaid` (or `none`) replaces
the shipped default set — every plugin — for this run. A plugin outside it loads only when the
deck lists it in `plugins:` or a slide class the deck uses requires it. The CLI admits ONCE
(`admitPlugins`, with the same `defaults` and `disabled` the engine and `bakeDeck` take) and sets
the boundary parser from the answer (`setBoundaryPluginsOff`), so a source-side slide split agrees
with the engine's when math is off.

**A palette or layout the deck names but Feybon doesn't ship** resolves from the
installed packages, `~/.feybon/packages/<type>/<name>/` (or `$FEYBON_HOME/packages`,
or `--packages <dir>` for one run). Install one with `feybon packages add
<studio-export>.zip`; the gates are the Studio's import gates, so a palette that reaches
off the device is refused by name. A layout that carries JavaScript (a code package)
runs only after the user approves its code at its SHA-256, in the registry's code-packages
slot, sandboxed (`lib/cli/code-door.js`; `2026-09-24-code-package-contract.md` §9). A deck naming
a palette that is neither shipped nor installed fails with that name and the `add`
command; it never falls back to another palette. A slide class that is not shipped,
embedded or installed renders unstyled, so the render warns with the class name and the
`add` command. The store is a plain folder, so the render gates every package again
(`lib/cli/package-gate.js`): a refused palette fails the render with the reason, and a refused
layout is left out and named. An installed palette may import the base theme and
nothing else (the Studio's rule), so its file is the whole palette chain. An installed
layout's CSS is embedded into the deck the way the Studio's Markdown export does it
(`lib/cli/package-render.js`), so neither needs a special case in the engine; a layout the
deck already embeds keeps the deck's copy. `feybon packages list | add | check | export |
remove`; `feybon packages --help` prints the usage;
`engineering/decisions/2026-09-23-portable-packages.md` §6 is the design.

**The render is kept off the network.** Every browser the CLI starts to render a deck — the
main render behind pdf/pptx/png/imageset, the CSS-prune pass and the Mermaid worker — launches
behind a dead proxy, with WebRTC kept to proxied traffic and every host name failing to
resolve (`lib/core/offline-chromium.js`). So a remote image, media file, font, stylesheet or
script fetch in the deck reaches nothing, a deck script's WebRTC sends no UDP, no DNS query
leaves. A web image (`http:`, `https:` or `//host`) becomes a drawn placeholder, a hatched
16:9 box in the deck's own tokens that keeps its address in `data-feybon-web-src`, and a web
`url()` background becomes the same hatch (`lib/core/remote-ref.js` `blockWebImages`, the one
kernel the Studio uses too); the run prints one line saying how many were left out, from which
sites, and that `--allow-remote` loads them. Local files, `data:` URIs and the bundled Mermaid, KaTeX and fonts are untouched:
the data-viz gallery renders byte-identical PDFs either way, light and dark. `--allow-remote`
restores fetching for an author who wants a remote image baked into a PDF. Why:
`engineering/decisions/2026-09-01-export-remote-subresource-posture.md`, revised 2026-09-24.

PNG, PPTX and ODP slides rasterize at 2× the slide dimensions at HD (2560×1440
from 1280×720) and at 1× at 4K — sharp on retina displays and projectors. In the
PDF, text, Mermaid diagrams and code are normally drawn as real text and vector
shapes; box fills and whatever else the writer cannot draw exactly, such as a
line with an arrowhead, sit in a picture behind them (§ 4a0).

## 2. Mermaid diagrams

Handled automatically — no separate step. The engine resolves each
` ```mermaid ` block's palette variables from the active palette, renders it to
an inline SVG via `mmdc` (bundled), and substitutes the SVG for the fence
before layout runs. See `engineering/mermaid.md` for authoring Mermaid
blocks and the theming contract; this doc doesn't duplicate it.

## 3. Iterating during development

**`npm run preview` + `SendUserFile`** is the loop — never hand-roll a
Puppeteer/pdftoppm script for this. `npm run preview` auto-detects scope
from `git diff` (one deck vs. every deck using a touched layout vs. the
whole gallery) and rebuilds only what changed; `SendUserFile` shares the
resulting PDFs/diff PNGs. Full loop + scope table: `engineering/workflow.md`
§ "Share — during dev, SendUserFile; at PR end, the raw URL".

`npm run preview:watch -- <deck>` runs a file watcher for a live desktop
loop. In VS Code, the Marp for VS Code preview pane is the fastest inner
loop for CSS/layout-only changes (no build step) — see `gotchas.md`'s
"Known preview gaps" register for what it does and doesn't cover relative
to the real render.

**Reviewing a rendered PDF in chat:** `tools/rasterize-for-review.sh <pdf>
[output-dir] [options]` rasterizes pages to PNG at review quality —
`--overview` for a whole-deck skim (auto-sized under the 2000px image
limit), `-f`/`-l` to bound a page range, `--region`/`--crop` to zoom a
specific area. Never downscale a rasterized slide yourself to fit an image
limit — low-DPI rasterization (what this script does) keeps vector edges
sharp at a smaller pixel count; naive downscaling blurs them. Full option
reference: run the script with no args, or read its header comment.

## 4. PPTX / ODP / PNG specifics

Both rasterize through the same screenshot path the PDF's `--raster` flag
uses — one full-bleed image per slide, selectable text is lost (the plain
PPTX is image slides; `--editable` below writes real text boxes instead, and
`--raster` opts a PDF into the picture trade for maximum viewer compatibility).

**A slide picture is a PNG or a JPEG.** A `.pptx` or `.odp` slide is one picture, and PNG is the
wrong format for a photograph or a soft gradient wash: 1 to 6 MB per 2560 × 1440 slide and about 1.2 s
to encode, where a quality-92 JPEG is a fifth of the size and 0.36 s. A flat slide (text on a color)
is the opposite: a smaller, crisper PNG in 0.2 s. The page says which kind a slide is before any
shot (`isContinuousTone`: raster images or gradients cover a quarter of it), so the CLI
(`lib/export/slide-picture.js`) and the Studio (`canvasToPictureBlob`, `deck-export.js`) shoot a
continuous-tone slide as a JPEG first and never take its PNG when the JPEG is 100 KB or more, and
shoot any other slide as a PNG first, trying a JPEG only when the PNG is over 600 KB and keeping it
only when it is under 70% of the PNG. The rule and its thresholds live in `lib/core/office-export-policy.js` (`choosePicture`, `PICTURE`), not in Calco; the
writers name the part by the bytes (`imageMime`). A capture that keeps a rounded corner as
transparency (`.png` output only) is never a JPEG. A 35-slide photo deck: 76.6 MB and 44 s before,
16 MB and 15.5 s now; the Studio, 8 photo slides: 38.2 MB and 7.4 s before, 8.9 MB and 5.3 s now.
`engineering/decisions/2026-10-21-slide-pictures-png-or-jpeg.md`.

**`.odp` and `--editable` go through Calco.** Calco (`@laticent/calco`,
`docs/src/lib/calco/`) is the office-export library; `lib/export/office-export.js`
is the Feybon host that hands it JSZip, the deck's fonts and the HarfBuzz
pinner. Two modes:

- **Picture** (every `.odp` without the flag): one full-bleed PNG per page, the
  speaker notes on each page's notes view, the `@alt` text as each picture's
  alt text. The PPTX twin is the plain `.pptx` (`lib/export/pptx-export.js`), written by
  the same Calco `writePptx` from a deck of pictures with no text frames.
- **Editable** (`--editable` on `.odp` or `.pptx`; the Studio's Editable text switch runs the same capture, `captureOfficeSlides`): Calco reads every paragraph off
  the rendered slide, hides that text, photographs the slide, and writes each
  paragraph back as a real text box in its own font, with the browser's line
  breaks. Both embed the fonts, each pinned to one weight with every character
  kept: the `.odp` as TrueType, the `.pptx` as Embedded OpenType, one family
  per weight.
  Charts, diagrams, equations, `::before`/`::after` text, rotated text and
  ellipsized lines stay in the picture.
  **A picture that is one inline SVG is also SVG** (an icon, an avatar's face, a spark and its end dot). The
  reader writes the drawing as SVG markup in the picture's box (`svgOf`, `reader.ts`): plain shapes under their
  screen transform folded into slide px, computed colors as SVG 1.1 `#rrggbb` plus an opacity (no office
  reader reads `color(srgb …)`), the clips the browser drew it under, and a non-scaling stroke baked into slide
  px. `placePictures` cuts it to the crop's box. The `.pptx` stores it as PowerPoint does, an `asvg:svgBlip`
  extension on the PNG's blip (Calco's `writePptx` writes both);
  the `.odp` puts the SVG before the PNG in one frame. The PNG stays the fallback for a reader without SVG.
  Text, images, masks, filters, gradients, `<use>` and a character XML forbids keep the PNG alone; the fade of the `<svg>` and its page ancestors wraps the drawing. `calco-svg-pictures.test.js` holds
  each SVG to its PNG (the same ink, in the same place).
  **Fidelity needs the deck's fonts at the reader.** Lines are broken where the
  browser broke them (no wrap), and each word is placed from the browser's
  measure, so the file matches the slide only when the reader draws the same face.
  LibreOffice does not use a `.pptx`'s embedded fonts: with Outfit missing it falls
  back to Inter, every line runs wider, and a picture set mid-sentence (an
  inline icon, spark or avatar, which stays a picture at the x the browser
  measured) sits off its words. With Outfit installed, the same file keeps every
  picture beside its words (measured on a deck with `^{bucket}` and `!{Ada}` spans,
  2026-10-11). Not a writer defect, so no writer change. Real PowerPoint was not
  checked; it should read the embedded fonts. If font-less readers matter later, the
  options are splitting each line at its pictures, or leaving such a paragraph in the
  picture whole.

**Layouts, shared backgrounds and roles (editable).** Each slide is photographed twice: its
own paint alone (the fill, a `border-image` rule, a wash, a ghost numeral — the section's own
paint plus any absolutely placed child under the content that holds no text), and its content
over transparency. Slides whose backgrounds match (within 3 levels per channel, so a dithered
gradient still matches) share one `.odp` master page or `.pptx` layout; a flat background is a
solid fill, not a picture. Because the foreground picture is transparent, the background shows
through and is not an object on any slide. A slide that blends or blurs what is behind it
(`mix-blend-mode`, `backdrop-filter`) is checked against an opaque photograph and keeps that
picture if the layers do not add back up; `feybon` prints how many slides did. Each frame also
carries a `role` read from the page (`h1`/`h2`, the eyebrow and subtitle inline-code
paragraphs, `<header>`, `<footer>`, `.fey-pagination`): the title is a title placeholder, the
page number is a slide-number field when it equals the slide's position (a split run's "2.2" stays text), and a header, footer or page number that two or more
slides share on one background moves to the layout. The foreground picture is locked against moving
and resizing in the `.odp` (honored by LibreOffice; Collabora is untested) and in the `.pptx` markup
(LibreOffice ignores it). In the CLI, what cannot be a shape is then cropped from the foreground
capture as pictures of its own, in paint order among the shapes (`captureSlides`, `cropPictures`;
`2026-10-21-calco-lift-what-can-be-lifted.md` §6); the whole-slide picture remains only for a slide
that reads its finish layer (ink no crop covers becomes one more picture). The cost is one more screenshot per
distinct background and one for the foreground: about +0.16 s per slide for the shared backgrounds alone (`accent-finishes`, 12 slides: 6.2 s → 8.1 s). The whole editable export, with shapes, pictures and chips, takes 2 to 2.5 times what `main` does (independent runs: `accent-finishes` 5.2 s → 11 to 15 s, the 120-slide gallery 127 s → 321 s), with
slides that draw the same background photographed once. Design, measurements and what is not
verified: `engineering/decisions/2026-10-17-calco-shared-backgrounds.md`.

Calco writes the zip itself, so no `soffice` is needed to export — LibreOffice is
only the reader. Rounded corners square on both, as on the PPTX: the page sets no
fill, so a transparent corner would show the reader's own template
(`lib/core/corner-export-capability.mjs`). How it was built and measured, and the six
LibreOffice behaviors the writer works around:
`engineering/decisions/2026-10-06-calco-office-export-library.md`.

**The Studio's browser PDF is not a picture per page.** It runs the shared
writer first (§ 4a0): real text, vector charts and original images over one
photo per slide. The picture-per-page lanes stay as its fallback, so a deck is
never lost. If the shared writer fails, the worker lane rasterizes like the
above, then writes every word back over the page image in PDF text rendering
mode 3 — invisible ink, so the page looks identical (measured: AE = 0) and
`pdftotext`, a text cursor and a screen reader all find the copy. Where the
worker cannot run, or fails, the main-thread lane ships pictures alone, as the
print `sheet` lane and the default PPTX do. Mechanism of the text layer, what it
deliberately leaves out, and why the main-thread fallback does not get it:
`engineering/decisions/2026-09-13-pdf-export-text-layer.md`.

## 4a0. How the CLI writes a PDF — the shared writer

By default, the CLI does not print its PDF with Chrome any more. It lays the deck out in its
Chrome page as before, then runs **the same code as the Studio's Export to PDF** inside that page
(`lib/core/pdf-compose`, bundled to `dist/feybon-pdf-compose-min.js` by
`tools/build-pdf-compose.js`):

1. **Read** each slide (`read-slide.mjs`): every word's box, font, size, color and spacing; every
   chart shape with its matrix, gradient and clip path; every `<img>` and single-layer CSS
   background image; every link.
2. **Fonts** (`font-subset.mjs`): HarfBuzz cuts each web font to the characters used and pins a
   variable font's weight, so the PDF embeds a small static font per weight. It keeps the
   OpenType features the slide asked for (`tnum`); the writer's `coverShapedGlyphs` then gives
   the alternates those features draw their own widths and text, which pdf-lib leaves out.
3. **Photograph** what is left. The drawn text, shapes and images are hidden, and the slide is
   photographed on its export face (`.feybon-exporting`). The camera is the one piece each host
   supplies. It used to be a native Chrome screenshot in the CLI and html-to-image in the Studio; both now run one camera
   (`lib/core/slide-camera.mjs`, § 4a2), and only the bytes of a picture come from the host.
4. **Write** (`write-pdf.mjs`, pdf-lib): the photo, then images at their original bytes, then
   chart shapes as vectors, then every word as real text, tagged (Document › H1…/P/LI/Figure)
   with the title and `/Lang`. A picture stored turned (EXIF orientation 2 to 8) is embedded at its
   own bytes and drawn through the same turn (`turnMatrix`) only where the browser's turn and the
   PDF's provably agree and the PDF does not grow (`compose.mjs` `drawableTurned`): an `<img>`, a
   JPEG whose turn every engine applies (lastra `orientationAgreed`, read from the bytes the browser
   painted, before cleaning; for a quarter turn the laid-out sides must also show the swap),
   `image-orientation` not `none`, and a file an upright copy of the policy would also embed as it is. Every other turned picture stays in
   the photo, which the browser painted upright: a CSS background (its box comes from a detached
   image, which ignores the element's `image-orientation`), a PNG turned by `eXIf` (WebKit does not
   turn it), an `image-orientation: none` (Chromium ignores it cross-origin), and a phone photo the
   policy would shrink were it upright (the policy never re-encodes a turned picture, so it would go
   in at full size; `followups.d/3183-p10`).

Anything the writer cannot reproduce exactly stays in the photo, which is taken at 2x on a slide
that keeps text or a raster image in it. That covers:

- rotated text, a text shadow, and text or an image that something paints over;
- a masked or filtered shape;
- a character the deck's fonts lack (a system-font fallback). An emoji is the exception: it is drawn as a
  glyph of a Type 3 font whose procedure paints the emoji's picture, so it and the words beside it stay
  real text (`emojiArt` in `read-slide.mjs`, `embedEmoji` in `write-pdf.mjs`; Chrome's own print does the same);
- pseudo-element text (page numbers, bullets).
- a text decoration (an underline, a strikethrough). The word itself is drawn as text; the line
  stays in the photo, where the browser placed it. `hideDrawn` pins each declaring element's
  `text-decoration-color` first, because Blink paints a `currentcolor` decoration with the text
  fill, and hiding the text by fill color used to erase the line with it (a rejected option's
  struck tag read as live; `test/integration/export/pdf-text-decoration.test.js`).
- a list marker (a bullet or a number). It inherits its item's text fill, and Chromium ignores
  `-webkit-text-fill-color` in a `::marker` rule (and in `::first-letter`/`::first-line`), so hiding
  the item's words by fill used to take the marker of every drawn list item out of the PDF.
  `hideDrawn` first applies that fill hide to everything, as before; then `markerPass` tries the
  list items in one batch: it reads the item, its pseudo-elements and every descendant (every
  property a change of color can reach, found once per document by `colorReach`), switches the item to `color: transparent` with its fill following (`::marker` honors
  `color`, so a per-item rule gives the marker its paint back; descendants' colors and the item's
  own painting box colors are pinned), reads them all again, and keeps the switch only if every
  difference is an intended one (the item's own text color, the marker, its first line and letter
  going transparent, colors that painted nothing before and after). Anything else puts the fill
  hide back, and the rest are read again until a round finds no failure, so the
  photo is never worse than before by construction: a case nobody listed costs that item its
  marker, not its look. Styles only: a span around the words would change what structural
  selectors (`li > code:first-child`) match. The camera copies each `<style>` element's TEXT, so
  the per-item rules are written back into the element's text once at the end.
  `FEYBON_PDF_REPORT` carries `markers: { tried, kept, refused }`, `refused` counting the first
  difference that sent each other item back to the fill hide
  (`test/integration/export/pdf-list-markers.test.js`, `docs/e2e/studio-pdf-list-markers.spec.ts`).

Otherwise the photo is 1x: what the background keeps (box fills, a border the writer cannot draw
exactly, and a finish the writer cannot draw) is sharp on screen but soft at deep zoom or in print.
A solid border it can draw is a vector, not part of the photo (`read-slide.mjs`, "HTML borders").
`FEYBON_PDF_PHOTO_SCALE=2` doubles it, about 2x the file size. Every
photo stops at 2560 px on the long edge, so a 4K slide's is downsampled. A downsampled photo is
JPEG only: PNG there cost the 4K gallery ~13 s a render.

**The slide's own edge is a vector, not part of the photo.** The section paints its top edge
itself, as a gradient: a light slide's spectrum bar is a `border-image` on its top border, and
a dark slide's 1 px hairline is a `background-image` (the `spectrum-<edge>` rails are the same
two shapes on other sides). The reader (`readSectionEdges`) draws each as an axial shading over
the photo and drops it from the photo, so the edge is exact at any size: at 4K, where the
downsampled photo wrote the dark hairline 86 levels off Chrome's print, it is now within 1.
A gradient whose stops are not legacy sRGB colors (the `mono` style's `color-mix`) is sampled
through the browser's own `color-mix` in the gradient's interpolation space. Only a strip flush with one side, the side's full length and at
most 1% of the slide thick, counts as an edge. The edge is drawn straight over the photo, before the slide's
images and shapes, because a section's background and border paint under everything on it. A
background edge (the hairline, a rail) is checked twice before it is drawn: by geometry in the
reader, and then by the photo itself. With the edge hidden, the band must show nothing but the
slide's own color (`bandIsClear`, `compose.mjs`); anything else drops the vector edge and retakes
that slide's photo with the edge in it (`edge-ink`). A border bar needs neither, since the section
clips its content inside the bar. The edge stays in
the photo when anything's ink can reach it (a finish's pseudo-element layer, an inset shadow over
the hairline, an outer shadow, a list marker, a full-bleed image), when the slide is clipped or rounded (`slide-corners-rounded`), or
when its geometry is not one the reader models; `FEYBON_PDF_REPORT` names the reason
(`edge-covered`, `edge-clip-path`, …). Other 1 px rules a finish paints (the frame keyline, an
inset ring) are drawn with the finish layer, below; when the finish layer stays in the photo, so do
they, and they stay soft at 4K.

**A finish layer is drawn, not photographed.** A finish paints its glow and its texture as CSS
gradient layers on the slide's `.finish-layer` (`lib/base/base.finish.css` § COMPOSITOR). Left in the
1x photo, usually a JPEG, a faint glow came out in 8x8 blocks with color patches, the "dithering"
the owner reported, and those photos were 81% of a finish deck's bytes
(`engineering/decisions/2026-11-20-backdrop-gradient-fidelity.md`). The reader (`readFinishLayer`,
`read-slide.mjs`) reads the finish layer's computed layers, and `finish-layer.mjs` turns them into drawing:

- every glow under the first texture becomes **one opaque picture**, blended onto the slide's color and
  computed from the gradients' own math at a quarter of the slide's resolution (no dither, no JPEG,
  Flate with a row predictor, `/Interpolate`). A glow is low-frequency; poppler, MuPDF, Ghostscript
  and PDFium all scale it smoothly. It replaced vector shadings, which cost Chrome's PDF engine
  (PDFium) 0.07 s a full page against 0.012 s for the picture;
- a texture (a grid, a weave, rings, dots) becomes **filled paths**, never a per-pixel function:
  Chrome's own print writes a repeating gradient as a PostScript-function shading, which took
  PDFium 12.8 s and poppler 17.4 s on the 15-slide `finish-showcase` deck;
- a fade of one color above a texture (a vignette, a spotlight's scrim, a strength veil, the clear
  panel) becomes an **opacity map**: a flat color image whose soft mask is the map, both at the same quarter
  resolution. Neighbors of one color merge. The clear panel is read on its EXPORT face, two ramps
  multiplied (`mask-composite: intersect`), which is the documented stand-in for the screen's blur;
- the mark and edge pseudo-elements, the mask layer and its pseudo-elements, the section's own
  background layers and its sharp inset shadows (a `frame` keyline, a tone rail) join the drawing in
  paint order. The first thing that cannot be drawn (a ghost numeral is text) stays in the photo with
  everything above it, so the order holds.

The writer then paints the slide's color, the drawing, the slide's own edge, and the photo, taken with
all of that hidden: a transparent PNG cut to the boxes that hold ink (`cropToInk`, `compose.mjs`), so a
slide whose page number and title are drawn as text often has no photo at all. A drawn finish layer reads
the finish's SCREEN face, the look the Studio shows, unless something of the finish stays in the photo,
which keeps the export face throughout. `--chrome-pdf` still prints the export face.

A group opacity (`finish: atrium 40` without a mask, `--finish-opacity`, a Foundry finish's baked
strength) is applied piece by piece: exact for the glow picture, within a level for a texture or fade
over it. The section's own rings keep full strength, as on screen.

What keeps the finish layer in the photo, named in `FEYBON_PDF_REPORT` as `finish-layer-*`: an effect on it or
an ancestor (`finish-layer-effect`, `finish-layer-transform`, a rounded slide `finish-layer-radius`), a blurred
inset shadow under it (`finish-layer-under-shadow`), anything painted under its plane, a flex or grid item
with a lower `z-index` included (`finish-layer-under`, `finish-layer-plane`), a see-through slide, a gradient
form `finish-layer.mjs` does not read (`finish-layer-color`, `finish-layer-tile`, `finish-layer-texture-ramp`,
`finish-layer-too-many-bands`, …), and, behind a group opacity, anything of it that would stay in the photo
or a section layer the glow picture would dim (`finish-layer-group`). Two more are decided once the photo
is taken: a camera that returned no transparent PNG (`finish-layer-camera`: a JPEG-only camera, a host's
opaque fallback), and a BUSY photo (`finish-layer-busy-photo`: past 64 KB of pieces, the old opaque photo is
taken too and the smaller kept, so a filtered picture left in the photo is never stored as a transparent
PNG eight times its JPEG). A gradient with a hard stop, or one covering only a strip, is not blurred into
the quarter-resolution picture: it draws as its own shading. A wide-gamut color is clipped as the
screen clips it. `FEYBON_PDF_REPORT` also carries `finishLayers: { vector, screenFace }`.
Measured on three of the owner's decks: 455 to 193 KB, 4.4 MB and 5.4 MB unchanged (photographs);
PDFium draws them in 0.48, 0.51 and 3.43 s against 0.39, 0.42 and 1.88 s before.
`test/integration/export/pdf-finish-vector.test.js`, `test/unit/core/pdf-compose-finish-layer.test.js`.

**A check is drawn, not photographed.** A check (`.fey-state`, a matrix or state-cells `.state`, a
checklist row's `li.state`) is a circle painted by box-shadow rings with a `--mark-*` mask over it, so
it used to land in the 1x photo as a 13-pixel picture. `checkOf` (`read-slide.mjs`) draws each part
in the order the browser paints it: the outer rings, the fill, the inset rings, then the mark's own
path, read from the mask's bare `<svg><path/>` and clipped to the mask's box. The disc's host goes
`visibility: hidden` in the photo; a checklist row keeps its words and only its `::before`/`::after`
go, through `data-pc-check`. A check stays in the photo, and `FEYBON_PDF_REPORT` names it
`check-<reason>`, when it sits in a see-through group, under a transform or an effect, under
something that paints over it, or when its disc or mask is drawn some way this does not model. The
writer also honors `stroke-linejoin` now: pdf-lib sets the cap but not the join, so a round-joined
tick or chart line used to print with mitred corners. `test/integration/export/pdf-check-vectors.test.js`
pins every answer in every style and container, light and dark.

**An avatar's tile, a spark's end dot and a masked mark are drawn too.** Their SVG parts (an avatar's face, a
spark's line and bars) were already vectors; the pieces around them were not. `tileOf` draws an avatar's
rounded ground before its face and its ring after it (the ground leaves the photo by its fill, the ring by
`data-pc-mark`). `dotOf` draws a sparkline's end dot over its line, and tells the overlay model the dot is
drawn above (`drawnOver`), so the line is no longer refused as covered by it. `maskedMarkOf` draws any
absolutely placed `::before`/`::after` painted through a `--shape-*` or `--mark-*` mask (the recommended
card's spark) with `markOf`, its opacity on the one shape. A mark the mask reader does not model stays in
the photo: an in-flow pseudo silently, as before, and otherwise named `mark-<reason>` in the report (a mask
placed `left center / 1em`, a `translate`/`rotate`/`scale` property, a negative z-index under its host, a
see-through ancestor, a cover over it). A spark's dot stays with its line when something covers it.
`pdf-small-drawings.test.js` pins each.

**A chip goes back to the photo with its words.** The reader draws an inline chip's fill when all
its words are drawn, but the font check runs after it and can send those words back to the photo (a
glyph the deck's fonts lack, such as an emoji). The chip's fill, its border and a check whose host
holds the words then go back too (`compose.mjs`); drawn over the photo, the fill buried its own words,
and `{Launch 🚀}` printed as an empty pill (`pdf-inline-chip.test.js`).

**A border on a rounded box is not covered by the box that holds it.** `borderCovered` samples
points down the middle of each drawn side; on a pill's capsule end those points fall outside the
pill, onto the cell or row behind it, and read as a cover, which kept every pill's outline in the
photo. A hit on the element's own ancestor is now beneath it, as `chipOf` already had it, and an
positioned pseudo-element (the element's own or an ancestor's) covers the border only where its box
reaches one of the drawn sides; one with a shadow, an outline, a margin or under a scale still counts as
covering, since its box is not where its ink ends.

**The photo is PNG first.** A flat photo (`pngIsFlat`) is kept as PNG; a busy one is also
taken as JPEG and `smallestPhoto` (`compose.mjs`) keeps the smaller file. A busy slide's JPEG
is that PNG re-encoded in the page rather than a second screenshot. The CLI's PNG uses Chrome's
default encoder, except under a test: there it takes the fast encoder (`optimizeForSpeed`), which
gives the same pixels at about 3x the bytes on a flat slide, as quick as a JPEG. CI's integration
job renders hundreds of decks, and the default encoder pushed it past its timeout. The emulator
picks the fast encoder when `NODE_TEST_CONTEXT` is set (`node --test` sets it on every process a
test starts); `FEYBON_PDF_PHOTO_FAST=1` or `=0` overrides that. A shipped PDF and a committed
golden take the default encoder: `examples/topic.pdf` is 109 KB, against 245 KB fast and 141 KB
for the all-JPEG writer before #2503. On a flat slide background that is the PNG, which keeps
a 1 px colored rule exact; JPEG stores color at half resolution at every quality, and wrote the
top keyline of a dark slide as rgb(42,132,176) for rgb(0,146,216). On a photograph the JPEG is
smaller and is kept (`FEYBON_PDF_PHOTO_QUALITY` overrides the quality, which otherwise is the shared picture quality, 90 by default).

**The CLI's file reader is a trust boundary.** The page calls back into Node for local images and
fonts, and a deck's own scripts can call it too. So `lib/export/pdf-asset-reader.js` reads local
files only (never http), confined by real path to the deck's folder and the Feybon install,
regular files under 64 MB, and returns only image or font bytes. Set `FEYBON_PDF_REPORT=report.json` to see what was drawn and what
was left in the photo, and why. `--chrome-pdf` prints with Chrome instead; the CLI also falls
back to Chrome, and says so (on stderr, even with `--quiet`), when the bundle is missing or the
writer fails. All three live in `lib/export/cli-pdf.js` (`createCliPdf`): the writer call, the
`--chrome-pdf` choice and the fallback. `feybon.js` still owns the browser and hands
`closeBrowser` in; `printVectorPdf` closes it once it has the bytes and on every failure, before
the notes, author and embed passes. The reasons and the
measurements are in `engineering/decisions/2026-09-27-studio-export-one-engine.md`.

**The capture page reads the deck's relative addresses from the deck folder.** The CLI writes the page
it captures into the OUTPUT folder, so a deck's own `<script src="lib/x.js">` used to resolve there; with
`-o` in another folder it named a missing file and printed `⚠ refused …: it resolves outside the deck
folder` (the diagram gallery's vendored Mermaid did it). The request guard in `feybon.js` (`renderBody`,
"LOCAL FILES stay inside the deck") now maps a refused subresource from "relative to the output page" to
"relative to the deck" and serves it when the confiner allows that path, which is the file the author
meant. The mapped path passes the same real-path check, and the exported HTML keeps the author's
addresses as written. `test/integration/export/confine-cli.test.js` holds both arms.

**SVG text takes its fill per character.** `read-slide.mjs` reads each character's fill from
the element that holds its text node, and splits a run where the fill changes. It does not use
the `<text>`'s own fill: Mermaid paints a sequence participant's name on the `<tspan>`
(`text.actor > tspan`) and gives the `<text>` the box's fill, so the `<text>` fill drew every
name in its box's color. `test/integration/export/pdf-svg-text-owner-fill.test.js` renders the
real PDF and counts ink inside each box. After editing `read-slide.mjs`, run
`node tools/build-pdf-compose.js`: the CLI runs the built `dist/` bundle, not the source.

## 4a1. Pictures: one policy for PDF, player, Studio and CLI

**No photo leaves with its metadata (2026-11-13).** Every export that carries a picture's own file
runs it through the image library's cleaner first, `@laticent/lastra` `cleanerFor`, the function
the Studio's Library intake and the `.feybon` writer use. It drops EXIF (a phone's location
among it), XMP, IPTC, text chunks and comments and keeps the pixels, transparency, animation and an
orientation-only EXIF block. The three paths that carry a source file:

| Export | Where | A file the cleaner refuses |
|---|---|---|
| PDF (both hosts) | `lib/core/pdf-compose/compose.mjs`, once per distinct address, before the image policy | stays in the slide's photo (pixels only), counted as `refusedImages.uncleanable` |
| Player (`--player`, the Studio's Webpage) | `lib/export/player-images.mjs` `cleanDocImages`, from `assemblePlayer`, whatever `images:` says: every `data:image/…` picture in `src`, `srcset`, `poster`, SVG `href`, `style` and `<style>`, once per distinct picture, and every picture inside a baked SVG | the drawn stand-in, named in the report |
| `npm run export:marp` | `tools/export-marp.js` `localizeOne`; an SVG is copied with the pictures inside it cleaned (`cleanSvgText`) and is otherwise the same file | not copied, named on stderr |

**Which `data:` pictures the player reads.** Any address a browser draws: any letter case
(`DATA:IMAGE/JPEG`), any parameters (`;name=x.jpg`), a base64 body wrapped across lines, or a
percent-encoded body. The decoded bytes decide what the picture is (lastra `imageFormat`), never the
address's type, so `image/jpg` and a JPEG labelled `image/png` are cleaned as JPEGs. An escaped
spelling is read the way the browser reads it: CSS (a `style` attribute, a `<style>` element, and
the CSS places inside an SVG) through `cssRefSpans`, so `url('data\3a image/…')` and `u\72l(…)`
are found, and an SVG's XML character references (`data&#58;image/…`) are decoded first. An SVG is
read for the pictures inside it (four levels deep at most), each cleaned by the same rule; it is
re-encoded only when one of them changed. Inline deck SVG goes through the slide sanitizer after
cleaning; nothing sanitizes inside an SVG kept as a picture (`<img src="data:image/svg+xml…">`,
a copied `.svg` file), and the image context is what keeps its script inert. A picture that does not
decode, or whose type the cleaner does not read (AVIF), becomes the stand-in, percent-encoded so it
cannot end the quote, attribute or `url(…)` it is pasted into.

**Not cleaned yet: the deck's own source. The owner chose to clean it (2026-11-15); how the author is told is still open.** A `data:` picture written in
the Markdown rides verbatim wherever the source does (cleaning it rewrites the deck as written,
which the owner accepted; `followups.d/3183-p9-inline-data-pictures-in-carried-source.md`): the player's `feybon-doc` envelope, a
`.feybon` file's `deck.md`, `--embed-source`, and the Marp bundle's `deck.md`. The same holds for an
address the renderer declines to draw (markdown-it accepts only `data:image/(gif|png|jpeg|webp)`
links, so `![a](data:image/jpg;…)` stays as text on the slide): the bytes are the author's text, not
a picture. The plain `.html` export (no `--player`) inlines no picture, so it has no pass of its own.

PNG, PPTX, ODP (picture and editable: Calco crops canvas pixels) and the image set carry rasters,
never a source file, and are unchanged. Measured on the repo's own pictures (`lib/samples`,
`examples`, `assets`, the fixtures, `docs/public`): 64 of 69 come out byte-identical, so their
exports do too; the four that change (`examples/media/canoe.jpg` and `mug.jpg`, each losing a
222-224 byte EXIF block, and two test fixtures) decode to the same pixels before and after (PIL,
which decodes JPEG with libjpeg), and one damaged fixture is refused. Rendered before and after with
the CLI, `gallery.md`, `data-viz-gallery.md` and a 50-slide photo deck are byte-identical as PDF and
as player; `examples/image-plugin.md`, which shows canoe and mug, changes by -227 bytes (PDF) and
-3600 (player), and its nine pages rasterize identically.

Before 2026-10-25 the PDF and the HTML player embedded every picture at the bytes the author added
(a 2.5 MB PNG screenshot stayed 2.5 MB, and the player held each `<img>` twice), while the PPTX and ODP
wrote slide pictures and already chose JPEG for photographs. One 52-slide deck of 21 PNG screenshots
(23.9 MB) came out at 33.5 MB as a PDF and 66.6 MB as a player, against 13.7 MB as a PPTX.

The plan is `lib/core/image-policy.js` (pure, no dependencies). `planRecode` says what to do per picture and
`acceptRecode` says whether the result replaces the original:

- **Optimized (default).** A PNG or JPEG of 150 KB or more is capped to 2560 px on its long edge and
  re-encoded as JPEG at quality 90. A format change (PNG to JPEG) is kept only if it comes in under 70% of
  the original; a resize that keeps JPEG must come in under 90%. A JPEG that is already at or under 0.5 bytes
  per pixel at a size we would not shrink is skipped without an encode. A PNG that has any non-opaque pixel
  stays a PNG (the header gives the hint; the encoder checks the pixels). GIF, WebP, AVIF and SVG are never touched.
- **Original.** `images: original` in the front matter, or `--images original`, embeds every file as added.
  A number on the same line sets the JPEG quality: `images: optimized 90`.
- **Same answer in both hosts.** The encoder is `encodeJpegInPage` (`lib/core/image-recode.mjs`), Chromium's canvas.
  The Studio calls it in the tab; the CLI sends the same source into a page (`lib/export/chrome-recode.js`).
  The PDF applies it in `compose.mjs` (one place, both hosts run it in a page); the player applies it in
  `assemblePlayer` (`lib/export/player-images.mjs`), after the host has baked pictures into `data:` URIs.

Measured with the CLI on the deck above: PDF 33.5 to 6.0 MB, player 66.6 to 12.6 MB. A 35-slide deck of photos
that were already 1920 px JPEGs: no change in either, because no re-encode won. PPTX and ODP store one picture per slide,
not the source files, so for them the policy decides the slide picture: optimized keeps the existing
PNG-or-JPEG rule (`lib/export/slide-picture.js`, `canvasToPictureBlob`), and `images: original` keeps every slide a
lossless PNG (the same deck: 13.7 MB optimized, 26.3 MB original). The image-set zip keeps its own
`--image-format` / `--image-quality` controls; those already are the author's choice.

**One quality, one canvas rule.** Every picture an export writes takes `policy.quality` (90): source photos,
PPTX/ODP slide pictures (`slide-picture.js`, `canvasToPictureBlob`) and the PDF's slide-photo layer
(`PDF_PHOTO_QUALITY`, `canvasCamera`). 90 is measured: against 88 it costs 10% more bytes for about 1 dB, and
the worst of 21 photos stays above 38 dB PSNR. The canvas rule is `lib/core/export-canvas.js`: an export renders on
the deck's own `size:` unless the author asks for another canvas, with `--size NAME` (CLI; `--size deck` names the deck's
own) or the panel's Resolution (Studio). The deck is never rewritten. The CLI keeps a 4K deck at 4K and says what that
costs: on the 52-slide photo deck the PDF is 5.5 MB vs 8.4 MB at HD and the PPTX 11.9 MB vs 27.5 MB (quality 90), and
`--size hd` takes the smaller file. The Studio's Resolution defaults to HD and asks for it explicitly. HD is not free:
line weights are not slide-relative yet, so a 4K deck laid out on HD draws its lines 3x heavier than its goldens
(followups.d/3304-p1-slide-relative-lines.md); until 2026-12-05 the CLI lowered a 4K deck to HD by default. The player,
the HTML and the image set do not follow the canvas, and a run that also writes the player renders both on one canvas.

**Where the author chooses.** One front-matter line, `images:` (`original`, `90`, `optimized 90`); the CLI flag `--images` takes the same words
(the flag wins); and in the Studio, a **Pictures** control in each export panel (PDF, PowerPoint, LibreOffice,
Webpage), remembered per deck, seeded to "Deck setting" (`PicturesControl.tsx`, `export/images-override.js`). Each Studio
export passes its setting down its own calls (`deck-export.js`, `canvasToPictureBlob(canvas, section, images)`); until the #2904
follow-up it sat in one module variable, so two exports started in the same frame could encode with each other's.

Not done: the player still stores a repeated `<img src>` (a logo on every slide; each photo again in the
Read article) once per use, because a no-JavaScript-safe store exists only for CSS backgrounds
(`hoistRepeatedAssets`).

## 4a2. One camera: how a slide becomes a picture

A slide becomes pixels in six places (the PDF's photo layer, PowerPoint, LibreOffice, a PNG set, a raster PDF, and
thumbnails). Until 2026-10-25 the two hosts photographed it differently: the CLI took a native Chrome screenshot and the
Studio ran html-to-image, which copies computed styles onto a clone and floors every `font-size` to `floor(px) - 0.1`
(`html-to-image/es/clone-node.js:96`). Measured on a 52-slide deck, every slide differed between hosts (median 3.2% of
pixels off by more than 8 levels, worst 21%) and the Studio's PNG set was 39 MB against 26 MB.

`lib/core/slide-camera.mjs` is now the only camera. It runs in a page (the Studio's tab, the CLI's headless Chrome) and
needs one thing from its host, `toDataUri(url)`, which turns a picture or font address into a `data:` URI: the Studio fetches
`blob:` and same-origin URLs, the CLI reads confined local files (`lib/export/cli-camera.js` `createCameraReader`).

In the CLI the camera runs in an **isolated world**, a second JavaScript context over the same page (the one browser extensions
use), because the page also runs the deck's own scripts. The deck's world cannot see the camera's globals, so a script that
defines `FeybonPdfCompose` first cannot stand in for `captureSlide`, and the read hook is a CDP binding added to that world
alone (`Runtime.addBinding` with the world's name, after `Runtime.enable` and before `Page.createIsolatedWorld`: measured, any
other order leaves the world without it). Until the #2904 follow-up the camera shared the deck's world and guarded the hook with
a per-run secret, which such a deck received on the camera's first call. The deck can still OBSERVE a picture the camera has
inlined: a custom element on the slide runs its callbacks in the deck's world even inside the camera's clone, so it can read
the `data:` URI of a confined picture the slide names, which the PDF path's `__feybonPdfAsset` already answers it. Only the shared picture writers Calco needs go into the
deck's world (`installPictureWriter`, editable office exports only): they encode pixels Calco hands them and read nothing.
`test/integration/export/cli-camera-isolation.test.js` holds both halves.

- **No style is copied.** The slide and a shallow clone of its ancestors go into an SVG `foreignObject` with the page's own
  stylesheet text, `html`, `body` and `:root` re-pointed at two wrapper divs. The same selectors match the same elements, so
  nothing can drift.
- **Ancestors keep what inherits, lose their box.** The Studio's preview wraps a slide in a frame (shadow, margin, background);
  a native screenshot of the slide never includes it, so the wrappers get `ISOLATE` (`display:block`, no margin, padding,
  background, shadow or transform). Custom properties, `color-scheme`, fonts and `container-type` still inherit.
- **Face.** `face: 'screen'` is the slide as the live preview shows it: PowerPoint, LibreOffice, PNG and image sets, in both
  hosts. `face: 'export'` adds `.feybon-exporting` (the flat finish): the PDF's photo layer only, because PDF viewers such as
  poppler draw soft finishes and directional fades badly (`base.finish.css`, THE OPAQUE FLIP). That is a workaround for a
  viewer deficiency, not a design choice, and the PDF therefore lacks, for example, a topic slide's lighter shelf.
- **Each picture at the pixels it covers.** Before the draw, the camera measures every `<img>` and CSS background on the
  live slide (`object-fit`, `background-size`) and shrinks a picture with twice or more the pixels it covers to that size itself
  (a Lanczos-3 resize, `@laticent/lastra` `lanczosResizeAsync`, as lossless PNG), so no engine scales it inside the SVG. WebKit's own shrink left
  grain a JPEG cannot compress, and an iPhone's PowerPoint came out larger and further from the photo than Chromium's. Only the
  uses it measured get the shrunk copy, grouped by the picture's bytes so the largest use sets the size; any other use (a mask,
  a pseudo-element, a poster, the stylesheet) keeps the original (`decisions/2026-11-03-pictures-at-drawn-size.md`).
- **The draw is done before the canvas leaves.** WebKit runs a canvas's drawing lazily; one pixel read back after the slide draw,
  and again at the top of `encodeCanvas`, makes it run before a worker or writer takes the canvas (it otherwise got a blank, or the
  previous slide).
- **One PNG encoder** (`@laticent/lastra` `encodePng`, fed a canvas's rows by `lib/core/canvas-encode.mjs`): per-row adaptive filtering and the platform's deflate, 8-bit RGB for an opaque slide.
  The browser's `toBlob('image/png')` wrote files about 40% larger.
- **One JPEG encoder** (`@laticent/lastra` `createJpegEncoder`, `docs/src/lib/lastra/jpeg.ts`): baseline JFIF, 4:2:0 color, libjpeg's quality tables, Huffman tables built per picture, the AAN DCT with
  its constants written out, transparency composited onto white. The browser's `toBlob('image/jpeg')` writes different bytes
  in every engine: on the Yearn deck's 52 slide pictures Firefox's wrote 16.59 MB where ours writes 12.45 MB, and the same
  picture PowerPoint was 12.5 MB from Chromium and 43.3 MB from an iPhone. Apple's encoder is the cause: in an iOS 26.5
  Simulator (the `ios-safari-jpeg-ipad` and `-iphone` platform suites) Safari's `toBlob('image/jpeg', 0.9)` wrote 1.5 to 2.2 times our bytes on
  the same pictures, 4:2:0 like ours but with finer tables (3 to 5 dB more luma PSNR), and an Office export keeps a
  continuous-tone slide's JPEG at that size without trying the PNG. No Linux engine uses Apple's encoder. Ours writes the same file from the same
  pixels in Chromium, Firefox, WebKit and Node (`docs/e2e/jpeg-encode-engines.spec.ts` checks the bytes against the golden
  hash in `test/unit/core/jpeg-encode.test.js`). Against libjpeg with optimized coding at the same quality it is within about
  1% on real pictures (0.1% on the Yearn slides) and never meaningfully larger. A 2560 × 1440 slide takes 150 to 230 ms in
  Node and 340 to 440 ms in Chromium, WebKit and Firefox on a CI-class machine.
- **Every export picture in either host goes through them** (`encodeCanvas`), apart from three command-line fallbacks that
  are always Chromium's own encoder: `cli-camera.js` `native()` (a slide the camera could not photograph), `slide-picture.js`
  without a camera (the bundle is missing), and `makeHtmlToImageCamera`'s pre-#2503 `{ toJpeg }` signature. They are: the slide camera, the PDF's photo layer, the PDF worker lane,
  image sets, PowerPoint and LibreOffice slide pictures, Calco's cropped pictures (the host installs the writer under
  `PICTURE_WRITER`, lib/core/office-export-policy.js, and Calco stops with an error if a named writer is missing), and the author-photo
  recode (`lib/core/image-recode.mjs`; the CLI sends both functions' source into its page). In the Studio the worker pool
  (`docs/src/components/studio/export/picture-encoder-pool.js`) runs them off the main thread. WebP has no shared writer and
  stays the browser's.

Measured against a native screenshot on the 52-slide deck: at most 0.0065% of pixels differ by more than 8 levels at scale 1
and at most 0.0003% at scale 2 (4 slides checked). Studio against CLI, same deck, same format: PNG set worst slide 0.03%, PowerPoint and
LibreOffice 0.06%, PDF 0.14%; file sizes agree to 2 decimals. `test/integration/export/slide-camera.test.js` holds the
camera to the native screenshot.

Defects the independent review found, and what holds them now (`test/integration/export/slide-camera.test.js`):
the page-level `<svg><defs>` that accessibility and print textures fill from (cloned into the image, or every textured wedge
came out empty); a form feed or other XML-illegal character pasted into a slide (stripped, or the SVG would not parse and
the export failed); relative `url()` in author CSS, inline styles and Marp's `backgroundImage:` (made absolute, since a
data: SVG has no base); `<picture>` and `<video poster>`; and a stylesheet cache keyed on a count, which served slide 1's
Calco freeze sheet to every later slide (now keyed on the text). A slide the camera still cannot photograph falls back, for
that slide only, to Chrome's own screenshot with a warning on stderr; a picture the CLI cannot read is named once on stderr.

What the camera does not do: video playback frames, an `<iframe>`'s content, `:nth-*`, sibling and cross-slide counter rules
(the slide is the only child of its clone, so `section:nth-of-type(2)` and a `counter()` that runs across slides resolve
against one slide), and live `<canvas>` beyond a PNG snapshot. The `html`/`body`/`:root` rewrite skips CSS comments and strings
(`repointRootSelectors`), so `content:" body "` stays text; before the #2904 follow-up it drew as ` .__lc-body `. Shipped engine CSS uses none of these; an author's own CSS might. A picture the host
cannot read is hidden, not left broken, and counted. `withCaptureFixups` (deck-export.js) no longer repaints the spectrum ribbon: that
hack worked around html-to-image's border-image bug.

## 4a3. Fonts in each format, and what is not embedded

- **PDF:** the shared writer embeds every web font the deck draws with, cut to the characters used (HarfBuzz; the same code in
  both hosts). Both hosts' PDFs of a 52-slide deck carry the same 14 embedded faces and no system font.
- **A deck's own fonts (#3095).** A `@font-face` in the deck's `style:` block or a `--css` sheet that names a file, such as
  `url('fonts/x.woff2')`, loads in every format, not only HTML. The PDF writer reads it through `lib/export/pdf-asset-reader.js`;
  the slide camera (PNG, image set, raster PDF, picture-mode office files, the PDF's photo layer) reads it through
  `createCameraReader` in `lib/export/cli-camera.js`. Both read only inside the same roots, by real path: the deck's folder,
  Feybon's install, and the folder of a stylesheet or palette the command line names (`lib/core/file-confine.js`). The camera
  also checks the bytes are a font by magic number. A face it refuses (a file outside those roots, or any `http(s)` font, which is
  never fetched, `--allow-remote` included) prints `⚠ a font could not be read for the export …` with the address and the reason,
  and that text draws in the fallback face. Until #3095 the camera answered fonts with the player's picture-only reader, so a PNG
  fell back silently except for a warning that called the font "a picture".
- **PowerPoint and LibreOffice, picture mode:** no live text, so no fonts to embed; the type is in the picture.
- **PowerPoint and LibreOffice, editable mode:** Calco embeds the deck's faces (`ppt/fonts/*.fntdata` in a `.pptx`, `Fonts/*.ttf`
  in an `.odp`). A face is left out when the host has no file for the family (a system font such as Arial) or its OS/2 `fsType`
  forbids embedding; since 2026-10-26 that is REPORTED (stderr in the CLI, the "ready" message in the Studio), not silent. Every
  font file Feybon ships has an installable `fsType`.
- **Emoji are self-hosted and embedded as a font.** Noto Color Emoji ships as 11 unicode-range woff2 slices
  (`lib/fonts/emoji-faces.js`, `assets/fonts/noto-color-emoji-*.woff2`, about 2 MB together) and leads every emoji fallback, so a
  deck draws the same emoji on every machine. The `font-embedding:` line (`lib/core/font-policy.js`) says how much a file carries:
  `exact-emoji` (default) cuts the font to the deck's own emoji, about 2 KB each, `used-emoji` keeps the whole slices that hold them,
  `full-emoji` all 11, `system-emoji` none, in every format. An emoji a pseudo-element draws (`::before{content:"🎉"}`, or the escape `"\1F389"`) counts too: the Studio's picker and the camera read the computed `content` (`pseudoContentText`, `lib/core/slide-camera.mjs`), because `textContent` never holds it. In the CLI the slice picker runs before any page exists, so it reads the deck's HTML and the author's own CSS (the front matter's `style:`, and a `--css` stylesheet that is not the shipped one), and `slicesFor` reads a CSS escape as the emoji it spells. The shipped stylesheet stays out: its own escapes would pull two slices into every deck. A PDF or picture export under `system-emoji` draws with the drawing machine's own emoji font (the shared camera drops the emoji `@font-face`, `withoutFontFaces` in `lib/core/slide-camera.mjs`). The cut runs through a COLOR build of HarfBuzz's subsetter
  (`lib/fonts/subset-color.js` over `lib/fonts/hb/hb-subset-color.wasm`, rebuild recipe in the README beside it); the stock wasm
  drops the color tables and would leave every emoji blank. The font is COLR v1, which PDF and PowerPoint cannot use. So the PDF
  writer draws each emoji from a picture of its glyph (160 px an em, cached once per emoji), as a glyph of a Type 3 font with a
  ToUnicode map: the emoji and its paragraph are real text, selectable and searchable, and the picture stays sharp to about 400%
  on body text (`pdf-emoji-text.test.js`). An emoji typed into PowerPoint later uses that machine's own emoji font. The HTML player keeps real emoji text. HARD RULE #29 and
  `lint:deck` steer authors to drawn shapes for the glyphs that
  do a drawing's job (a check mark, an arrow).

## 4a4. Small drawings in each format

A slide holds small things that are drawings, not words: a check, an emoji, an icon, an avatar, a
spark, a mark a pseudo-element paints through a `--shape-*` or `--mark-*` mask. Each format keeps
each one as sharp, selectable or editable as it can, and the rest stays in the slide's picture. This
table says what each format does with each, and names the test that holds it. "Photo" is the PDF's
1x background photo (§ 4a0); "picture" is an office slide's cropped picture (§ 4).

| Drawing | PDF (CLI and Studio, § 4a0) | PowerPoint / ODP, editable (§ 4) | HTML player |
|---|---|---|---|
| Check (`.fey-state`, `.state`, `li.state`) | Vector: rings, disc and mark path (`checkOf`). Photo when it is under a transform, an effect, a cover or a see-through group. `pdf-check-vectors.test.js` | Native shapes: the disc a box, the mark a freeform path. In a `.pptx`, a card that holds the mark (custom geometry) is written loose, in paint order, since Apple's Office importer drops custom geometry inside a group; an `.odp` keeps the card in its group. `calco-pseudo.test.js`, `shapes.test.js` | The page itself: CSS mask, any size |
| Emoji | Real text: a Type 3 glyph that paints the emoji's picture, with a ToUnicode map, so it selects and searches (`emojiArt`, `embedEmoji`). `pdf-emoji-text.test.js` | Real text in its run, drawn by the reader's own emoji font. No emoji font is embedded: LibreOffice draws nothing for a COLR v1 face. `emoji-font-cut.test.js` | Real text in the embedded emoji font, cut to the deck's own emoji. `emoji-font-cut.test.js` |
| Icon (`^{…}`, a pill's `icon=`) | Text: a glyph of the embedded Feybon Icons font, copying as the icon's label (`icon: font`, the default). Under `icon: svg` or `font-embedding: system-emoji`, vector paths. `icon-font-exports.test.js` | A native outline shape, drawn from the icon's paths (`iconSvgMarkOf`), always, so every app draws it; its `label=` is the shape's description. A drawing a shape cannot reproduce (a translucent or dashed stroke) stays an SVG picture with a PNG fallback (`svgOf`, and `writePptx` stores both). Only the editable file switches; a picture-per-slide file draws the page. The line an inline icon sits in is split into one box per piece (a heading never), so no app's handling of character spacing can slide a word under it. A card holding an icon is written loose in a `.pptx` (Apple's Office importer drops custom geometry inside a group). | The page itself: the glyph, or the inline SVG |
| Avatar | Vector: the tile, then the face, then the ring (`tileOf`). `pdf-small-drawings.test.js` | A group: the tile a native rounded shape, the face an SVG picture with a PNG fallback. `calco-svg-pictures.test.js` | The page itself |
| Spark | Vector: the line or bars, and the end dot over them (`dotOf`). The dot stays in the photo, with its line, when something covers it. `pdf-small-drawings.test.js` | A group: its frame a native shape, the line and dot one SVG picture with a PNG fallback. `calco-svg-pictures.test.js` | The page itself |
| Masked mark (an absolutely placed `::before`/`::after`, such as a recommended card's star) | Vector: the mask's path (`maskedMarkOf`). Photo when in flow, transformed, below its host, see-through or covered, named `mark-<reason>`. `pdf-small-drawings.test.js` | Native freeform path when the mask is one path centered in its box; picture otherwise. `calco-pseudo.test.js` | The page itself |

Icons draw as glyphs of our own font unless a deck says `icon: svg` (`engineering/decisions/2026-11-01-icon-font.md`); the
font follows the Emoji font setting, and under `system` every format falls back to the SVG. The PDF column holds in both hosts: `docs/e2e/pdf-small-drawings.spec.ts` drives the Studio's Share → PDF on
Chromium, WebKit and Firefox with the CLI test's oracle. The plain `.pptx` and picture-mode `.odp` keep every one of these in the slide's picture, and the
Studio's worker-lane PDF keeps them in its page image (§ 4). `pipeline-drawings-table.test.js`
fails when a test this table names is renamed or removed.

## 4a. CLI PDF output is byte-reproducible

Rendering the same deck twice **on the same machine** writes the same bytes, with one measured
exception: a 4K deck rendered while the machine is busy (its photo is taken at a fractional
`deviceScaleFactor`; gotchas/export.md, "A 4K deck's PDF changes bytes from run to run"). So
re-blessing a golden that did not visually change adds nothing to git, and `git
diff` on a committed PDF means the picture actually moved.

What made it churn was the wall clock: `/CreationDate` and `/ModDate` carried
the render time, and four differing bytes in 1.5 MB is a whole new blob as far
as git is concerned. Both fields are now pinned to the Unix epoch by
`lib/core/pdf-timestamps.js`, on every PDF path the **CLI** writes — vector,
`--raster`/`--paper`, and the `--notes` / `--present` / `--embed-source`
post-passes. The docs-site Studio's export is a different producer (jsPDF, in a
browser worker) and is **not** pinned; its output is a user download, never a
committed golden.

Set `SOURCE_DATE_EPOCH` (the [reproducible-builds][rb] convention) to stamp a
real date instead, and still get stable bytes:

```bash
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct) node feybon.js deck.md out.pdf
```

[rb]: https://reproducible-builds.org/specs/source-date-epoch/

**The `--player` HTML export is reproducible the same way.** Its envelope's `generatedAt` reads
the same pinned instant (`SOURCE_DATE_EPOCH`, else the epoch), and
`test/integration/export/player-reproducible.test.js` exports a deck twice and compares the bytes.
Before 2026-10-16 the CLI stamped the wall clock there, the only byte that moved between runs.

**The same deck gives the same player from the CLI and the Studio**, apart from three things: the
time stamp, the policy's script hashes, and the envelope's `host` field (`cli` or `studio`), which
records which tool wrote the file. Everything else is meant to match, formatting included: both
hosts compose the deck sheet from the minified builds (`lib/export/cli-deck-sheet.js`
`shippedSheetText`), build the document's stylesheet from `lib/export/export-scaffold.js`, embed
the same font files, and stamp the same `build` and `playerVersion`. What still differs is listed
in `engineering/decisions/2026-10-16-player-as-library-audit.md` §11.9.

**What keeps a player file small**, in the order the passes run. Both hosts run every pass with
the same code: the first two inside `assemblePlayer`'s tail (`player-seal.mjs` `sealPlayer`,
which also writes the CSP), the rest in `player-prune.js` `prunePlayerHtml`, to which each host
hands only a page (`feybon.js` a scratch Chromium tab, the Studio an offscreen iframe).

| Pass | Where | What it removes |
|---|---|---|
| Glyph subset | `player-fonts.js` `subsetEmbeddedFonts` (both hosts; the Studio runs it from the player-prune bundle) | characters the deck never draws |
| Asset hoist | `player-assets.mjs` `hoistRepeatedAssets` | the second and later copies of a picture: each large base64 `url(data:…)` used twice or more is stored once as `:root{--lp-asset-N:url(…)}` and referenced with `var()` |
| CSS prune | `player-prune.js` `prunePlayerHtml`, in a real browser | rules no element matches, behind a computed-style gate; it never targets the dark block or the `lp-assets` block (`PRUNE_SKIP_STYLE_IDS`) |
| Font prune | `player-prune.js` `prunePlayerFontFaces` | families nothing uses |
| Font merge | `player-prune.js` `mergeIdenticalFontFaces` | an identical font file declared once per weight: adjacent weights that share one file become one face with a weight range, unless a weight the page uses (measured, or written in the shipped CSS) falls strictly inside the run undeclared, or another stylesheet also declares the family |

The font merge is exact for every weight a face declares and every weight outside a run, which
was checked by rendering every weight from 100 to 900 in Chromium, WebKit and Firefox. A weight
inside a run that no face declares (550 between 500 and 600) is the one case that would render
differently, so the guard refuses the merge. Record: `decisions/2026-10-16-player-as-library-audit.md` §3.

**The Studio's raster exports carry the export setting's overflow marker.** PDF, images, PowerPoint and LibreOffice rasterize a
capture frame whose runtime paints the marker, so `share-export.ts` passes each one the workspace's level (`reader` by
default); `docs/e2e/studio-raster-export-marker.spec.ts` reads the left-edge pixel of a clipped slide in each (an
authoring ring is red there).

**The Studio's Webpage export takes `--player-consent`'s choice.** Share → Webpage lists the other sites a deck's pictures use
(`webPictureOrigins`, `lib/export/inline-url-media.mjs`); a ticked site goes to `assemblePlayer` as `consentOrigins`, the field
the CLI sets. `docs/e2e/studio-player-consent.spec.ts` drives it on Chromium, Firefox and WebKit against a loopback server:
the export, and the file before the reader consents, make no request.

**The CLI draws a Mermaid fence in a quote or a list item.** `lib/core/mermaid-fences.js` (shared with the narrator) opens a
fence only at 0-3 spaces, so `mermaid.bake.js` also asks `lib/plugins/mermaid/shared/nested-fences.js`, which reads the fence
tokens markdown-it reports for the deck and re-quotes the baked figure with the opener's prefix. A fence indented one to three
spaces under a list item is found by both walkers; the nested entry wins, so the figure keeps the item's indent and stays in
the list, as the Studio draws it. In the Studio a quoted or list-nested figure sizes as the CLI's baked one does: the
container's width and the height its viewBox gives (`mermaid.styles.css`, followups.d/2739-p11). Before, it kept the 1152×480
box meant for hosts that are not slides, filled the stage and flagged the slide as overflowing. The parity spec carries both
shapes (`examples/mermaid-nested-fences.md`, `examples/mermaid-quoted-fence.md`). On a `diagram` slide a bulleted fence keeps the
slide-level splice, so the figure fills the stage. The bake ends each figure with a blank line (quoted for a quote) when
the next line would otherwise join its HTML block, so a caption under the fence renders as markdown (followups.d/2739-p12). In a tight list that blank line makes the list
loose (each item's text in a `<p>`), where the Studio, which never bakes, keeps it tight: only a blank line ends that HTML
block, so this is the price of the caption rendering at all, and `section p` carries no spacing of its own.

**The two hosts pack the same input to the same bytes.** `test/integration/export/player-host-parity.test.js`
fires every pass above on one fixture and asserts one SHA from the CLI's code and from the
Studio's own modules bundled into Chromium. That covers the packer.

**And the two hosts render the same deck to the same file.** The Studio's Share → Webpage export and
the CLI's `--player` write identical bytes for one deck, apart from three things the owner ruled out:
the record's `generatedAt`, its `host` field (`cli` or `studio`), and the policy's script hashes.
`docs/e2e/player-host-parity.spec.ts` asserts it from markdown in both hosts (nightly, in its own
`player-parity` job in `studio-e2e-nightly.yml`, which also runs on every dispatch) over the whole 27-deck corpus: `PARITY_CORPUS=1`, the 25 example decks §11.9
measured (all byte-identical on 2026-10-20) plus two added since. The job runs in two parts on two runners: the 234-slide
`system-design-foundations` alone, and the other 26 (`PARITY_SKIP`), so the big deck cannot run the others out of time.
Without the variable the spec runs five decks, and `PARITY_DECKS=a,b` runs a named list: run the corpus before shipping a change to the
Studio's bake or to a runtime pass its bake frame runs, because a new runtime stamp is a byte only the Studio's file carries. **The claim is per browser build:** both hosts read computed styles, and two Chromium
versions spell some computed colors differently, so the spec runs the CLI on the Chromium the suite
uses, and a Studio export made in Safari or Firefox will differ. **It is also per font
configuration:** a hosted runner's Playwright headless shell hints glyph advances to whole pixels
while the CLI's page does not, which moved a Mermaid node 4.8 px (three red nightly dispatches,
2026-10-18), so the spec runs in its own `player-parity` Playwright project with
`--font-render-hinting=none`. Record:
`decisions/2026-10-16-player-as-library-audit.md` §11.9.

**This is same-machine reproducibility, and the cross-machine gap is much bigger
than people expect.** Skia's rasterization is CPU-dispatched and not
bit-identical across hosts, so a golden blessed on another machine still
differs — measured on one sandbox against the committed deck goldens, most sit
under 2% but **29 decks exceed 5% and one reaches 64%**. A thirtieth used to
**re-paginate entirely** — auto-split was height-driven, so its page count
flipped when font metrics shifted. It cannot any more: the cut is read from the
markup (2026-09-01), so page COUNT is now stable across hosts and only pixels
drift. The percentages above predate that change and have not been re-measured.
That is why `tools/regression-gate.mjs` compares pixels with a tolerance rather
than bytes, and why it stays a local spot-check instead of a CI gate.

**Do not read a drift percentage as evidence of a regression** — reproduce it at
a commit predating the suspected cause first (`npm run regress -- --only examples/<name>
--control` does that on this machine, against the commit the golden was rendered from).
It is not the browser version: on 2026-11-27, Chrome 157 and 158 wrote byte-identical
PDFs in the sandbox, and only the raster photo XObjects differed from the runner's golden. The numbers, the controls, and how
that triage goes wrong are in
`engineering/decisions/2026-06-12-p4-regression-gate-retire-marp.md` §0a.

## 5. Image set (`.zip`)

A `.zip` output writes an **image set**: one raster per slide plus, by default,
small thumbnails and the deck's charts + Mermaid diagrams as standalone SVGs.

```bash
node feybon.js deck.md out.zip                              # perfect-fidelity PNG
node feybon.js deck.md out.zip --image-format webp --image-size 1x
```

The zip is one folder (`<deck>/`) holding `slides/`, `thumbnails/`, `assets/`
(the SVGs), and a `manifest.json` index. The default is lossless PNG at the
`max` size (2× HD, 1× for 4K — the same cap the PNG/PPTX paths use); flags trade
size for fidelity:

| Flag | Values (default first) | Effect |
|---|---|---|
| `--image-format` | `png` · `jpeg` · `webp` | Lossless PNG, or a lossy format for a smaller set (WebP smallest at equal quality). |
| `--image-size` | `max` · `2x` · `1x` · `half` | Raster scale — the "size selection" lever; lower shrinks each image and the whole zip. |
| `--image-quality` | `92` (1–100) | JPEG/WebP encoder quality; ignored for PNG. |
| `--image-mode` | `inherit` · `light` · `dark` · `print` | Color mode for the whole set, and for `.png` output too. light/dark render the palette's light / dark variant with that `color-mode:` written into the deck, so the images match a deck that declares it; a palette with no dark variant stays light. print is the B&W-safe handout. `inherit` (the default) = the deck's own / palette-resolved. Any other output warns and ignores it. |
| `--svg-background` | `inherit` · `light` · `dark` · `print` | The **look** of each standalone chart/diagram SVG — controls both its render and its canvas, *independent* of `--image-mode`. `light`/`dark` render the chart in that scheme; `print` renders it B&W-safe (grayscale + textures) on white — so you can export color slides but print-ready chart/diagram vectors. `inherit` (the default) follows the slides' color mode with no canvas. |
| `--thumb-width` | `480` (px) | Thumbnail width; height follows the slide aspect. |
| `--no-thumbnails` | — | Omit the `thumbnails/` folder. |
| `--no-svg` | — | Omit the `assets/` folder (the standalone chart/diagram SVGs). |

**How the SVG look is applied (a cross-surface nuance):** charts are token-driven, so both
surfaces recolor them fully for any look via an in-place restyle. Mermaid **diagrams** bake their
colors at render time (mmdc), so a CSS restyle can't recolor them — they need a re-render. Both
surfaces re-render for **any** cross-scheme look (light, dark, or print): the **Studio** re-renders
the whole deck in the look (a second render pass), and the **CLI** re-renders each diagram with the
**look palette's** palette vars and flattens it in an *isolated* page held in the look scheme (a clean
document — a page already rendered dark/color can't be faithfully retrofit to another scheme in
place, its rendered-scheme CSS leaks into the flatten). So a **dark-source deck → `light`** exports
dark-ink-on-light diagram vectors matching a native light render, **→ `dark`** exports a dark
diagram, and **→ `print`** exports print-ready black-on-white — the diagram look is now correct on
the CLI for every scheme, not just print. Charts recolor fully on both surfaces regardless.

The re-render is keyed on each diagram's **own bake scheme** (the deck's `color-mode:`), not the
palette-derived slide scheme — so a `color-mode: dark` deck exported to a `light` look re-renders
even when no `--image-mode` is set (the two can disagree). A diagram already in the look scheme keeps
its live markup (its context already matches).

Two caveats on the CLI diagram re-render: (1) it re-runs `mmdc` once per re-rendered diagram (a second
headless render), so a cross-scheme `--svg-background` on a diagram-heavy deck is noticeably slower
than a CSS-only look — expected, not a hang. (2) Two things a re-render can't fix, each **warned with a
count** (ungated by `--quiet`): a diagram that sets its **own** colors — an author `%%{init}%%` palette or
explicit `fill:`/`stroke:` in `style`/`classDef`/`linkStyle` — keeps them (the look can't override); and
a diagram whose `mmdc` re-render **fails** stays in the slide scheme and may read wrong on the look
canvas. The two are reported distinctly so an accidental render failure isn't mistaken for an intended
author color.

**The `manifest.json` index** (`kind: "feybon-image-set"`, `version: 2`) lets a
downstream tool wire up the set without probing files. It records: the deck `title`,
`palette`, `engine` version, and `createdAt`; the `format`/`colorMode`/`svgBackground`
(the RESOLVED scheme, not the raw `inherit`); `orientation` (landscape/portrait/square),
the `slide` (CSS px) and `pixel` (raster px) boxes, the `physical` size (inches, long edge
= 13.333in like the PPTX export) and the effective `dpi`; and per-file entries — each
slide's `title`, `image`/`thumbnail` paths and `bytes`, and each chart/diagram asset's
`kind`, `chartType`, and `bytes`. **The `dpi` is also baked into the PNG/JPEG bytes**
(a `pHYs` chunk / JFIF density) so the images drop into a print/office document at the
right physical size instead of the tool's 96dpi guess.

**One contract, two surfaces.** The zip layout, file naming, size presets, DPI, and
manifest live in one pure kernel (`lib/export/image-set.js`), so the CLI here and
the Studio's Share → **Images (.zip)** export emit the same set (HARD RULE #1).
For a **very large or 4K deck, prefer this CLI**: the Studio rasterizes in-tab and holds
every slide + thumbnail blob in browser memory at once, so a big deck can exhaust a
mobile/Safari tab — the CLI (Node, no per-tab ceiling) has no such limit.
The per-slide raster differs by surface (headless Chromium screenshots here;
`html-to-image` → `canvas` in the browser); the standalone SVGs reuse the
chart-SVG flatten kernel (`lib/plugins/chart-family/shared/standalone-svg.js`,
the same one behind "download chart as SVG"), extended to Mermaid diagrams, with
fonts embedded so each `.svg` opens anywhere.

## 6. Video (`feybon video`)

`feybon video` renders a narrated deck to an MP4 and a `.vtt`. It takes a deck or a narrated
HTML export:

```bash
node feybon.js video deck.md                # voiced with Kokoro -> deck.mp4 + deck.vtt
node feybon.js video deck.md --mode light   # the export's mode, over the deck's own
node feybon.js video deck.md --no-guide     # no Guide (on by default; delivery: picks its style)
node feybon.js video deck.md --no-captions  # no caption track and no .vtt (on by default)
node feybon.js video deck.html              # a narrated export (the Studio's)
node feybon.js video deck.html out.mp4 --fps 30 --lead-in 1000 --outro 1000
```

**A deck is voiced first, through the Studio's clip steps.** `feybon video deck.md` runs the
CLI's own player export with `--narrate` (`feybon deck.md x.html --player --narrate`): the
narration the `--captions` sidecars carry (inline caption, front-matter caption, then the slide's
content projected to speech) is spoken sentence by sentence with Kokoro, the Studio's on-device voice
(`onnx-community/Kokoro-82M-v1.0-ONNX`, q8, `af_heart`), and each clip goes through the Studio
bake's own steps: `wavBlob` (`lib/core/speech-pcm.mjs`), then `compressClip`
(`lib/core/narration-encode.mjs`, MP3 at 64 kb/s with its `leadMs`). kokoro-js is optional and
its first run downloads the ~80 MB model: `npm i --no-save kokoro-js@1.2.1 @breezystack/lamejs@1.2.7`.
Without it the command stops and prints that line. The Studio runs the same model in a browser
(WebGPU fp32 with a GPU, wasm q8 without), so the voice is the same and the samples are not
guaranteed to be the same bits. **The CLI says the Studio's sentences.** Both resolve the same
ladder over the same layout-aware projection; the CLI indexes it per rendered page and the
Studio per source slide. A `glossary: auto` deck renders one section more than its source, and
`withoutAutoGlossary` (`lib/core/glossary-auto.mjs`) trims that section for every narrator: the
Studio's `projectDeckScript` (which Present and the bake read), the bake's `resolveDeck`, the
Studio's Captions (.vtt) download (`shareCaptions`), and the CLI's `resolveReadAlong`, which leaves
the glossary page silent because Present never shows it and checks the `closing:` line against the
last authored slide. On
the Q3 fixture all 16 narrated slides now say the same words on both paths (8 of 17 differed
before, when the Studio stood its projection down for the extra section). What the two still
cannot share: any OTHER surplus of rendered sections (an autosplit slide) stands
the Studio's projection down to the markdown flatten, while the CLI narrates each rendered page.
A slide that renders several sections, a split `panes` slide or a slide split on headings, is
folded back onto its shown slide by the Studio (`foldPages`, counted by Lente's `pageRuns` in
`lib/core/lente-host.mjs`) and narrated page by page by the CLI. `--player-mode light|dark|system` on the player export (and
`--mode` on `feybon video`) sets the mode the file opens in.

The video is the export's own player, captured (the owner's rule in
[`decisions/2026-09-25-video-export.md`](decisions/2026-09-25-video-export.md) §0), so it shows
what the export shows and nothing `lib/export/video.mjs` decides, the Guide's focus and gestures
included unless the export was made with `--no-guide`
([`decisions/2026-09-27-guide-in-the-exported-player.md`](decisions/2026-09-27-guide-in-the-exported-player.md)):

1. It decodes every clip and writes each length into the export's FTT as `measuredMs`.
2. It opens the export in headless Chromium with the player's render mode on
   (`window.__lpRender`): a voiced cue lasts its clip's measured length minus its `leadMs`, and
   the player logs when each cue starts.
3. A clock the capture owns replaces the page's timers, `Date.now`, `performance.now` and
   `requestAnimationFrame`, and seeks every animation. The capture presses Play and steps that
   clock one frame at a time, taking a screenshot of the stage whenever the stage changed.
4. It mixes each clip at the time the player logged, less its lead, and muxes H.264 video
   (WebCodecs) and AAC audio with `mediabunny`. The MP4 streams to disk.
5. It adds the caption track itself (`lib/export/tx3g.mjs`), because mediabunny muxes only
   WebVTT-in-MP4, which no player the owner tried offered. The track is 3GPP timed text (`tx3g`),
   the subtitle format QuickTime reads, laid out as FFmpeg's `mov_text` lays it out, and it
   suggests the deck's own look: light bold text on an 86% panel of the palette's dark color
   (`brandCaptionStyle`, note §10a). The caption bytes go in a second `mdat` ahead of a
   rewritten `moov`, so no picture or sound byte moves.

The frame's long side is 1920 px at 30 fps: a 1280×720 deck is 1920×1080, a 9:16 deck 1080×1920,
a 4K deck 1920×1080. A silent first slide holds for `--lead-in` before Play (a voiced one gets a
single frame, so its first word is not cut), and the last slide holds for `--outro` after narration
ends. The MP4 is written as `<out>.mp4.partial` and renamed when whole; the output must be a new
`.mp4`, never the export itself. The export is someone else's HTML, so the capture page may load
only its own file and `data:` URLs.

It refuses to write a file, rather than write a wrong one, when the stage moves under the capture,
a slide or a cue lands off the layout, narration has not finished, no clip decodes, or a clip
would lose speech off the front of the video.

The capture's clock keeps the browser's nested-timer rule (a timer armed more than five timers deep
waits at least 4 ms), because a viewer's browser does. The player's transport is one long chain of
timers, so it runs a wait of 0 at once instead of arming a timer for it: a sentence whose clip ran
past its estimate leaves the next one a gap of 0, and as a timer that gap cost 4 ms and moved every
later slide off `timeline()`. That is why the spike's tone-voiced Q3 export used to be refused
(the last two slides 35 ms late, against a bound of one frame plus 0.5 ms);
`test/unit/export/ftt-player-transport.test.js` runs the player on a clock with the same rule.

**Needs a Chromium that encodes H.264 through WebCodecs** (Chrome or Chrome for Testing; a
distribution `chromium` may lack it). A probe runs before any capture and stops with an error
that says so. Chrome for Testing on Linux cannot encode AAC, so `@mediabunny/aac-encoder`
(FFmpeg's LGPL encoder compiled to WebAssembly) encodes it; a Chrome that can encode AAC itself
uses its own. The captions ride as a track and a sidecar: the player's caption band is never in
the frame. The owner played the fixture MP4 in QuickTime and on a phone / browser (2026-09-26);
**PowerPoint and Keynote are UNVERIFIED**. FFmpeg 7.0 reads the `tx3g` track back with every cue
at its time (2026-09-27); whether QuickTime's Subtitles menu offers it is the owner's check, and
the `.vtt` sidecar remains the caption path for a player that ignores embedded tracks. The integration test is `test/integration/export/video-export.test.js`, and the measured
numbers are in the decision note's §9.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `render watchdog … wedged` / `Chrome disconnected` | Chrome's renderer crashed mid-render — the emulator fails fast (after one hardened retry with `--disable-gpu --disable-dev-shm-usage`) instead of hanging. Usually environmental; a fresh sandbox renders cleanly. Bump `FEYBON_RENDER_WATCHDOG_MS` (default 90000) only for genuinely huge decks on slow hardware. See `lib/engine/render-guard.js` (#502). |
| `error: unknown size: <name>` | The `size:` directive isn't a registered `@size` — the error lists the valid names. Fix the typo; the deck no longer renders silently at the wrong geometry (#502). |
| "no browser" / Puppeteer launch failure | No Chromium resolved. The renderer tries `PUPPETEER_EXECUTABLE_PATH` (explicit, unconditional), then `CHROME_PATH` (when it names a file this process may execute), then puppeteer's cache — `$HOME/.cache/puppeteer` **and every `/home/<user>/.cache/puppeteer`, newest build first, regardless of `HOME`** — then `which`. Overriding `HOME` therefore does not hide the cache. The cloud sandbox's SessionStart hook exports `CHROME_PATH` automatically — if you see this, re-export it (see `engineering/development.md` § "Cloud sandbox"). Setting `PUPPETEER_EXECUTABLE_PATH` pins the browser *unconditionally*: a stale value there fails the render rather than falling back, which is deliberate. |
| Studio toast "Webpage failed: the step “…” did not finish within 60 s" | One of the waits at the start of the Studio's Webpage export never answered: loading the engine, the palette (the whole `feybon.css`, which the preview never needs), the math fonts, the Library photos, the render, the exporter's import or the player tools. `shareHtmlPlayer` (`docs/src/components/studio/share-export.ts`) runs each one through `exportStep`, which bounds it at `EXPORT_STEP_MS` (60 s) and logs `feybon export +<ms> ms: <step>: started / done / failed`, plus every progress line, to `console.info`. A Playwright trace keeps those lines, so a stalled run names its step. For a deck with math, a stalled `feybon.css` is reported as "load the math fonts", the step that asks for it first (`ensurePluginFaces` shares the palette step's fetch). A retry in the same tab waits on the same stalled fetch, so reload the page. Before the bound, such a stall stayed on "Rendering the deck…" forever (followups.d/3457; the error is pinned by `e2e/share-export-step-bound.spec.ts`). |
| PDF renders but images/Mermaid are missing | Almost always a stale `dist/` — `npm run build` regenerates every artifact; HARD RULE #2 bars hand-editing `dist/` directly. |
| Editable `.pptx` on an iPhone shows shapes from other slides (an icon, a pill or a rule where none belongs; a slide's own shape missing) | Apple's viewer, not the file: iPhone Preview and Quick Look keep a cache of each drawn shape that a later slide's shape can reuse, and it changes from one opening to the next. No rewrite of the file stopped it in five variants; the first slide and pictures never bleed. Send the PDF or the plain `.pptx` to a phone. Evidence: `engineering/decisions/2026-11-01-icon-font.md` § 3.6. |
| PPTX text isn't selectable/editable | By design for the plain `.pptx`: one picture per slide (`lib/export/pptx-export.js`), so it matches the PDF and needs no `soffice`/LibreOffice. For real text boxes, export with `--editable` (the Studio's Editable text switch runs the same capture); Calco writes each paragraph as a text box and keeps charts, diagrams and equations in the picture. See **`.odp` and `--editable` go through Calco** above. Don't work around it in Markdown. |

For anything not covered here, check `engineering/gotchas.md` first (the
living symptom index) before assuming it's a new bug.
