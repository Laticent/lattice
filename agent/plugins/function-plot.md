# function-plot

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

Plot y = f(x), parametric, polar and implicit curves on any slide. A ` ```functionplot ` fence
holds a [function-plot](https://mauriciopoppe.github.io/function-plot/) config as JSON; the
browser draws it as an SVG in the deck's own palette. On a `math canvas` slide the plot sits
beside its equation, but the fence works on any slide.

This is a **plugin** (`engineering/decisions/2026-09-27-plugin-system.md`), the first with a
browser half. The `math` slide class lists it as `optional`: its `canvas` variant is designed to
hold a figure, and works with an image instead.

## Authoring

````markdown
<!-- @meta{math, class=canvas} -->

## The logistic curve.

$$ \sigma(x) = \frac{1}{1 + e^{-x}} $$

S-shaped, with asymptotes at 0 and 1.

```functionplot
{
  "data": [{ "fn": "1 / (1 + exp(-x))" }],
  "xAxis": { "domain": [-6, 6] },
  "yAxis": { "domain": [-0.1, 1.1] }
}
```
````

- The body is **function-plot's own config**, not a Lattice grammar: `data[].fn` in its
  calculator notation (`exp(x)`, `sin(x)`, `x^2`), `fnType: "parametric" | "polar" | "implicit"`,
  axis `domain` and `label`, `annotations`. Leave `width`, `height` and `target` out — the host
  sets them from the box the layout gives the plot.
- The first three traces take the palette's accent, then two categorical inks; more traces fall
  back to muted, so they read as context.

## Where it draws

| Surface | What it shows |
|---|---|
| Engine HTML | a placeholder, `data-lattice-settle="pending"` |
| Studio preview, Playground | the plot — the runtime loads `function-plot.js` from beside itself, only for a deck that has a plot |
| CLI PDF / PNG / PPTX | the plot, drawn in the locked page (`lib/export/locked-figures.js`: no network, the OS sandbox where the machine allows it), sanitized and written into the capture page, which loads no copy of the library |
| HTML player (`--player`) | the plot, drawn the same way and baked to static SVG |
| `--read` article | **not carried** — the article re-hosts equations, tables and charts, not plots (this predates the plugin) |
| `--fluid`, plain `--html` | the plot, drawn by the export page's own copy of the host; the library is inlined into the page, so a copy opened elsewhere draws too |
| Export to Marp | a code block showing the config (no Marp tool runs Lattice's plugins) |

**It draws once the page's fonts have loaded.** The plot takes its size from its box, and the box
moves by a pixel or more when the slide's text swaps from the fallback font to the deck's own. So the
plugin host draws no plot while a font is still loading, on every surface above that draws one: the
same deck gives the same plot on every machine. One exception: if a font is still loading after 2
seconds, the host draws anyway and stops waiting on fonts for that page, so a font that never
arrives costs a slightly misplaced plot, never a missing one. The CLI loads fonts in well under
that (about 130ms measured), so an export never reaches it.

**On a small slide the plot scales with its labels.** The axis numbers take the chart's text face (`--chart-text-face`, tabular figures) at the slide's `--fs-meta`,
which reads larger on a phone or tablet. When they are larger for the plot's width than on a 16:9
slide, the hydrate draws the plot that much smaller, lets its viewBox scale it back to the box and
asks for fewer ticks, so the numbers stay whole and apart. A config with its own `width` or `height`
is drawn at that size, unscaled.

## Failure behavior

- **A formula that is not math:** every formula (`fn`, `r`, `x`, `y`, a derivative's `fn`) may
  use numbers, operators, the variables `x`, `y`, `t`, `theta`, `r` and `n`, the names in its own
  `scope` (numbers only), and the math functions and constants: `sin`, `exp`, `sqrt`, `abs`,
  `max`, `PI`, `E` and the rest of JavaScript's `Math`, plus `ln`, `fmod`, `mod`, `nthRoot` and
  `factorial`. Anything else (another name, an assignment `=`, a `;`, a `.` outside a number,
  brackets, braces, quotes) shows `functionplot error: the formula "…" is not math` or names the
  word it refused, and settles `error`. The check runs before the library, on every surface.
- **The config is not JSON, or function-plot rejects it:** the slide shows
  `functionplot error: <message>` in the error ink, and the placeholder settles `error`.
- **The library never arrives** (offline, blocked): the slide shows the config itself, settled
  `unavailable`. If the library turns up later, the next pass draws.
- **Offline, on a docs-site page:** the plot's sandboxed frame cannot load there (Chrome never
  opens it offline; Firefox does once the page was seen online), so the slide shows, in the error
  ink: `functionplot error: Offline, this browser can't open this diagram. Reconnect to draw it.`
  Decks you export are unaffected. On a network that is connected but reaches nothing (a captive
  Wi-Fi) the browser does not know it is offline: the plot shows its config after the 4 s budget,
  then, about 30 s in, `functionplot error: the function-plot draw frame did not open within 30000 ms`.
- **A capture runs out of time** — 4 s for one plot's draw (`hydrate.budgetMs`), and the CLI
  waits up to 5 s in all (the longest draw plus a second for the library): the plot is closed
  `final` with its config shown, and the CLI says so. Nothing draws over a closed plot afterwards.
- **The library is missing** (a damaged install): the CLI warns once, and every plot shows its
  config. The library is the plugin's own copy, `vendor/function-plot.js` (function-plot 1.25.4,
  recorded with its SHA-256 in the manifest's `payload.vendored`), so `npm install` neither
  provides nor changes it: `package.json` pins the exact version and `node_modules` is only the
  source of `npm run vendor:plugins`.

## What the plugin contributes

| Role file | What it holds |
|---|---|
| `function-plot.manifest.json` | the fence and its alias, the hydrate, the library payload, the tokens, the per-surface products |
| `function-plot.render.js` | the fence renderer: the placeholder, from `ctx.hydrateAttrs` |
| `function-plot.hydrate.js` | the browser half — one self-contained function every browser surface runs |
| `lib/export/locked-figures.js` | the CLI's capture half: the same `hydrate`, run in the locked page for every export that captures a page (owner decisions 14 and 16) |
| `function-plot.styles.css` | the palette overrides for function-plot's inline strokes, and the error surface |
| `function-plot.fixtures.md` | the conformance cases |

## See also

- `../components/math.md` — the `canvas` variant that places a plot beside its
  equation.
- `lib/plugins/README.md` — the plugin host, the settle state and the fence table.
