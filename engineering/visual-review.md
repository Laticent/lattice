# Visual QA — capture it, look at it, score it, fix it

The QUALITY BAR (`CLAUDE.md`) says: rebuild and **actually look at it**. This page is the whole
process: how to turn a deck, a PDF or a web page into images, which skill scores them, and how to
fan a large sweep out across agents.

## Start here — one command

```sh
npm run look -- examples/a11y.md               # a deck: every slide, light and dark, as PDF pages
npm run look -- out/deck.pdf --pages 1-3       # a PDF you already have
npm run look -- http://127.0.0.1:4321/studio/  # a page: 1440, 820, 390px × light, dark
npm run look -- http://127.0.0.1:4321/ --zoom 1,2 --storage lattice-docs-palette=onyx
```

`npm run look` (`tools/look.mjs`) writes PNGs to `.scratch/look/<name>/`, each at most 1920px on its
long side, and prints one `wrote <path> <w>x<h>` line per image. Open every one at full size with
`Read`, or send it with `SendUserFile`. A deck renders through this repo's own engine (#1); a page
needs a server already running (`engineering/development/docs-site.md` § Previewing the docs site).

`look` is a thin layer over **the design kit's capture script**,
`design/kit/src/review-screen/scripts/capture.mjs` (and its Python twin, `capture.py`). It is the
script the published `review-screen` skill ships to everyone outside Lattice, so what we run and
what we publish are one tool. Its flags (`--pages`, `--max-edge`, `--engine`, `--widths`, `--modes`,
`--zoom`, `--full`, `--wait`, `--delay`, `--storage`, `--chrome`) pass straight through; run it with
`--help` for the list. Pin `--engine` when you diff two runs of a PDF.

**Then score with the skill for the surface:**

| Surface | Skill | What it adds |
|---|---|---|
| A deck | `lattice-review-slides` (`design/skills/review-slides.md`) | the six-axis slide score, light and dark, the review table |
| What a change moved | `lattice-before-after` (`design/skills/before-after.md`) | old and new renders, only the slides that changed |
| Any screen, page or PDF | `review-screen` (`design/kit/src/review-screen.md`) | the seven-axis rubric, capture recipes, what to do when an agent cannot run code |
| Accessibility | `lattice-accessibility-review`, `review-a11y` | contrast, alt text, reading order |

The rubric behind all of them is `engineering/decisions/2026-06-06-layout-audit/`.

## At scale — parallel agent fan-out

For a single slide or screen, one agent is enough. A **large visual sweep** is not:
every gallery, a whole-bucket layout audit, a theme rolled across all
components, a responsive pass over many pages — too much for one agent to review
carefully in sequence. Fan it out.

This is MAKER-CHECKER (`CLAUDE.md`) applied to rendered pixels instead of a diff,
and it is the proven pattern. (It's one of the named fan-out shapes — the
general orchestration discipline, verification tiers, and cost rules live in
`engineering/orchestration.md`, HARD RULE #25.) The 2026-06-06 layout audit reviewed all 58
components this way (`engineering/decisions/2026-06-06-layout-audit/README.md`):
11 maker agents, one per bucket (the two largest buckets each got their own),
then 11 independent checkers that re-rendered and adversarially re-scored. The
checkers overturned several maker claims.

### When to fan out

Reach for it when the surface to *look at* is large and splittable:

- all per-component / per-bucket gallery PDFs (light **and** dark),
- a layout or theme audit spanning many slides,
- a docs-site change to verify across desktop · tablet · mobile (§ below),
- a rubric-scoring pass over any large set of components or pages.

Don't fan out a one-slide tweak or a single screen — just look yourself. This
earns its latency only when parallel eyes beat one agent reading in sequence.

### The unit of parallelism — split by content, never by carving a slide

**Split by independent content unit: one agent per deck, per bucket, or per
breakpoint.** Each agent looks at *whole slides*.

**Do not tile a single slide across agents.** Alignment, balance, type
hierarchy, and dead canvas are properties of the whole slide. Give one agent the
top-left and another the bottom-right and neither can judge the composition. The
layout audit split by *bucket* — whole, independent decks — for exactly this
reason.

The one exception is **4K detail drilling**. When a single 4K slide carries more
detail than the API's 2000px-per-image limit can show, split it into regions
with `tools/rasterize-for-review.sh --region` / `--crop`, one agent per region,
to inspect type and stroke fidelity at full resolution. Always pair this with
one agent on the full-slide `--overview` render, so the composition is still
judged as a whole — regions verify detail, they cannot tell you the layout holds.

### The loop

1. **Maker pass.** Spawn N agents in one message, one per deck/bucket. Each
   rasterizes its PDFs to PNG, **views every page**, reads the source and CSS,
   and scores against the rubric
   (`engineering/decisions/2026-06-06-layout-audit/`).
2. **Checker pass.** Spawn N independent agents that re-render the same
   artifacts and adversarially verify every maker claim —
   CONFIRM / REFUTE / REVISE — catching missed issues and re-scoring. The
   checker-adjudicated scores are authoritative.
3. **Lead verification.** Re-render the highest-severity claims first-hand
   before acting. Pixels, not summaries.

Spawn the makers (then the checkers) **concurrently**: one message, multiple
`Agent` calls.

### What each agent runs (don't reinvent — these already exist)

- **Anything to images:** `npm run look -- <deck | pdf | url>` (§Start here). One agent, one
  `--out` folder.
- **4K detail:** `tools/rasterize-for-review.sh <pdf> --region <name>` or `--crop <WxH+X+Y>` renders
  at full DPI and crops; `--overview` is the whole slide under 2000px. See the script header.
- **One page at one width:** `node tools/screenshot.js <url> <png> --width …` still works, for the
  scripts that call it.
- **Drift:** `tools/pixel-check.js`, to catch unintended changes vs. the last
  commit.

Write all PNGs under `.scratch/` (gitignored, 14-day GC).

**One thing a still render cannot show: the room.** Every render, and every contrast gate, is the
slide as painted. A boardroom sees it through a projector in a lit room and from several
screen-heights away, which lifts the blacks and blurs every edge. When the question is "does status
read at a glance from the back row", run `npm run check:glance -- <deck> --venues=conference,hall`:
it simulates both losses from the venue's own back-row distance (`VENUE_BACK_ROW`), measures every
status mark on what is left (3:1 separation floor; the closest two statuses by OKLab distance), and
writes a contact sheet with the failures boxed. Hand that sheet to a reviewer instead of a blurred
screenshot you made by hand. The model and its numbers are in the header of `tools/check-glance.js`.

**One thing a reviewer agent cannot see, by construction: jank.** A mark that wanders as
the heading wraps, or a box that reaches another box without overflowing anything, looks
correct on every slide you hand an agent — the defect is the *difference between* slides,
and each render is fine on its own. When you suspect a fixed element does not hold
position, run `npm run check:jank` and read the clearance table; do not send more renders
at it. `engineering/jank.md`.

### Responsive sweeps — desktop · tablet · mobile

For a docs-site change, split by breakpoint: one agent per width (~1440 / ~820
/ ~390px). Each screenshots every changed route at its width, then makes the
cross-cutting "familiar across all three" call the QUALITY BAR requires. Same
maker-checker discipline, same whole-screen rule — don't split one viewport
across agents.

## The export surface — review the artifact, not the preview

The browser export pipeline (Studio Share → PDF / PPTX;
`docs/src/components/studio/export/deck-export.js`) is a THIRD renderer, and it
diverges in its own ways: html-to-image inlines computed styles onto
HTMLElements only, so anything styled from the document stylesheet inside an
`<svg>` needs explicit baking (see `engineering/gotchas.md` § "Charts export
black/unstyled"). A change that renders perfectly in the live preview and
through lattice can still export corrupted — the black-chart jargon
export shipped exactly that way.

So for ANY export-pipeline change (the capture frame, the rasterizers, the
worker, html-to-image usage, fonts embedding):

1. Build the docs site, open the real Studio, paste
   `test/fixtures/export-coverage-deck.md` (the capture-sensitive component
   sweep: chart SVGs, Mermaid, ribbon chrome, dark bookend), run Share → PDF,
   and **look at every page** of the downloaded artifact.
2. The `chart-export` e2e journey (`docs/e2e/journeys/chart-export.spec.ts`)
   drives the same fixture headlessly and pins the SVG style-baking mechanism —
   run it locally before pushing; it fails on a regression by probe timeout.
3. "It downloaded and the toast fired" is a presence check, not fidelity —
   never accept it as verification of a rendering change.

## Judging a deck preset

A preset is not reviewed slide by slide like a gallery. It is gated on the fixed 30-slide
corpus deck (`test/fixtures/preset-corpus.md`) by `node tools/preset-gate.js`, which renders own,
flip and house rows as PNG and as the exported PDF and runs overflow, text and mark-fill
contrast, `check-jank` and `pixel-check` before any agent looks. Only a preset that passes goes
to two fresh judges, who score its worst slide beside the Classic and Editorial anchors. The
procedure is "The judge protocol" in
`engineering/decisions/2026-11-20-deck-preset-study.md` §8; follow it there.

## Output

Fold the checker-adjudicated findings into one prioritized list and fix what's
short of excellent (QUALITY BAR). For export-affecting work, STOP and show the
human both dark and light renders for sign-off. Durable audit findings belong in
an `engineering/decisions/` note, as the layout audit did.
