---
title: Ship your palette
description: The full color contract, the commands that check it, and the list that says when a palette is done.
---

A palette is finished when it defines every color the engine can ask for,
clears both contrast floors on both canvases, and looks right when you
render a real deck and look at it. This page is that list.

## The full contract

The tour covered about twenty colors. A shipping palette defines **98**.

Skipping a color has a cost, and it comes in two sizes. Most omitted tokens
fall back to an engine default, so a palette that stops at the surfaces, the
ink and the accent renders its code blocks and its diagrams in *somebody
else's colors*, quietly. It will look almost right, which is worse than
looking wrong.

The twelve categorical pairs are the exception: **there is no engine default
for them.** Omit them and they resolve to nothing, so a chart or a flowchart
draws every category in the same surface color with unreadable labels. That
is the one skipped group that fails loudly rather than quietly.

Beyond the groups on [the token tour](/craft/themes/tokens/), define:

| Also required | Count | Notes |
|---|---|---|
| `--syntax-*` code syntax colors | 12 | each readable on `--code-bg` |
| `--cat-N-pale` / `--cat-N-edge` | 12 pairs | the [categorical cycle](/craft/themes/categorical/) |
| `--cat-N-text` | 12 | generated, not hand-picked |
| `--cat-1…8`, `--cat-neutral` | 9 | the chart family's own palette |
| `--info`, `--mute`, `--on-mark`, `--on-cat` | 4 | the status colors beyond pass/warn/fail, the ink on every status fill, and the ink on every category fill |
| `--pass-mark` … `--mute-mark`, their `-vivid` twins, `--warn-signal`, `--fail-signal` | 11 | the deep status fills in both intensities, and the two exceptions' signal rings (run `node tools/curate-chart-solids.js` rather than picking them) |
| `--pass-bg` / `--warn-bg` / `--fail-bg` | 3 | tinted signal grounds |
| `--seq-1…9`, `--div-1…9` (each with its `--on-` ink), `--seq-text-1…4` | 40 | the ramps maps, heatmaps and word clouds paint: built, not typed |
| `--text-label`, `--code-text` | 2 | the accent-hued label tier, and code text |

The exact list is the `CONTRACT` array in
`test/unit/palette/token-parity.test.js`. The twelve `--cat-N-text` values
sit outside it and have their own gate.

### Three worth reading twice

**The ramps** are built for you. Once your chart colors are in, run:

```bash
node tools/curate-chart-solids.js --ramps
```

It writes nine sequential steps, nine diverging steps (each with the ink that reads on it) and four text tiers into
your palette, in your ramp's hue, evenly spaced from near the page to deep. Do not edit them by hand; re-run it after a
color change. `node --test test/unit/palette/ramps.test.js` checks them.

**`--on-accent`** you pick yourself, by eye, for both canvases. Nothing
computes it for you. Do not fade it to a quieter shade for small text
either: you tuned it to clear the contrast floor with nothing to spare, and
fading it spends exactly that.

**Diagram colors are not on the list.** Mermaid draws from the roles you
already set: box outlines from `--muted-mark`, lines from `--text-heading`,
the boxes it draws around related nodes from a faint wash of your heading
ink, edged with `--muted-mark`. You may declare a `--mermaid-*` token to tune your
diagrams, but you never have to.

## The checklist

- [ ] `/* @theme <name> */` matches the filename and the manifest's `name`.
- [ ] The file declares no `@size` — the page box belongs to the engine.
- [ ] All eleven core tokens set directly: `--bg`, `--bg-alt`, `--border`,
      `--text-heading`, `--text-body`, `--text-secondary`, `--text-muted`,
      `--muted-mark`, `--accent`, `--accent-soft`, `--bg-inverse`.
- [ ] Every surface, ink and accent token is a `light-dark()` pair.
- [ ] `--on-cat-pale` and `--on-cat-edge` flip with the canvas.
- [ ] The categorical three-layer contract holds in both canvases.
- [ ] `node tools/derive-cat-ink.js` run and its output committed.
- [ ] Ramps built with `node tools/curate-chart-solids.js --ramps`.
- [ ] `<name>-dark.css` is the wrapper and nothing more — the `@theme` line,
      `@import`, and `:root { color-scheme: dark; }`.
- [ ] All 122 tokens defined directly, not inherited.
- [ ] `palettes/<name>/<name>.manifest.json` declares `role: "base"` — that is what
      puts the palette in the token-contract suite's scope. `npm run
      new:theme` writes it for you; a palette without it is never tested.
- [ ] The palette added to `.vscode/settings.json` under
      `markdown.marp.themes`, if you preview decks in VS Code. Nothing
      checks this; it only affects that editor's preview.
- [ ] `swatch` in the manifest replaced — the scaffold stamps `#FF00FF`, and
      nothing fails if you leave it.
- [ ] `npm run build` run once, so the generated palette catalog and the docs
      site's landing tokens pick up the new palette. `build:check` fails
      until you do.
- [ ] `node tools/bless-palette-baselines.js` run and its diff committed
      (`--dry-run` first, to see what it would write) —
      this adds your palette's frozen contrast and color-blindness
      measurements. Until it exists, the palette suite has nothing to compare
      your palette against and reports it as new.
- [ ] `npm run test:palette` green.
- [ ] `npm run build:check` green.
- [ ] The layout gallery rendered in **both** canvases and looked at.

## The commands

```bash
npm run new:theme evergreen        # scaffold
node tools/derive-cat-ink.js       # generate the twelve categorical inks
node tools/contrast-audit.js       # every text token vs its surface
node tools/cvd-audit.js            # how it reads to color-blind viewers
node tools/composed-contrast.js evergreen
npm run test:palette               # the palette suite
npm run build:check                # the blocking gates

npx @laticent/feybon test/integration/baseline-decks/gallery.md \
  /tmp/gallery.pdf -p evergreen    # render the gallery and LOOK at it
```

## The step with no command

Every item above is checkable, which means every item above can pass while
the palette is merely acceptable. The gap between "clears the floors" and
"reads like a designed document" is taste, and the only way through it is
to render a real deck, look at every page, and fix what falls short.

## Where to go next

- Build the layouts to go with it: [Layout anatomy](/craft/components/anatomy/).
- Add atmosphere behind the words: [Finish anatomy](/craft/finishes/anatomy/).
- Pick colors visually instead: the [Studio](https://feybon.studio/) derives a full palette
  from ten choices and reports every contrast pair as you go.
