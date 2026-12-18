# math

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

Typeset math on any slide. `$…$` renders inline, and a paragraph that is exactly `$$…$$`
renders as a centered display equation. [KaTeX](https://katex.org/) draws both, synchronously,
at parse time — the same call on every surface, so the CLI's PDF, the HTML player, the Studio
and the Playground agree. In Node (the CLI, the library API, the docs build) KaTeX runs behind a
**wall**: QuickJS compiled to WebAssembly, in the same process, with no browser, no file system,
no network and hard limits on memory and time (`lib/plugins/host-katex-wall.js`; owner decision 14 and
the 2026-10-20 speed rule). Every result is checked against what KaTeX emits before it leaves,
and is byte for byte what KaTeX gives in Node (`test/unit/plugins/katex-wall.test.js`).

This is a **plugin** (`engineering/decisions/2026-09-27-plugin-system.md`). It contributes the
`$` syntax to every slide — `$$…$$` on a plain content slide typesets exactly as it does on a
`math` slide. The `math` slide class (`../components/math.md`) is a layout built
around it, whose variants arrange an equation with its legend, its derivation, a theorem card or a
figure; that component declares `"plugins": { "requires": ["math"] }`, not the other way round.

## Authoring

```markdown
<!-- @meta{math} -->

## The energy-mass equivalence.

$$
E = mc^2
$$

- `E` — energy (joules)
- `m` — mass (kilograms)
- `c` — speed of light (m/s)
```

- **Inline:** `$\pi r^2$`. An opening `$` must not be followed by a space, and a closing `$`
  must not follow a space or precede a digit, so currency prose (`$400M, up 28%, ahead by $18M`)
  stays text.
- **Display:** a block that opens with `$$` and closes on a line ending `$$`. Its body is opaque
  to Markdown: a lone `=` line inside a matrix is TeX, never a heading or a slide break.
- **Display, as a fence:** ` ```math ` … ` ``` ` is the same display equation as a `$$` block —
  the spelling GitHub, GitLab and most Markdown editors use, so math written elsewhere typesets
  here unchanged. With the plugin off it is an ordinary code block showing the TeX.
- **Not supported:** `\(…\)` and `\[…\]`. A new delimiter goes in `math.syntax.mjs` (the rule
  *and* `detect`), and the plugin's fixtures prove the two agree.
- The supported TeX is KaTeX's: <https://katex.org/docs/supported.html>.

## What the plugin contributes

| Role file | What it holds |
|---|---|
| `math.manifest.json` | the two syntax rules (`math_inline`, `math_block`), their `$` trigger and host anchors, and the `math` fence |
| `math.syntax.mjs` | the grammar — both markdown-it rules and `detect(source)`, which also finds a ` ```math ` fence. Pure and KaTeX-free, so the boundary parser and the docs site's pre-scan import it without KaTeX's 76 KB gzip |
| `math.render.js` | the renderers — `katex.renderToString` behind a bounded memo, and the display-equation reflow for non-16:9 decks (`lib/plugins/math/shared/tex-linebreak.js`) — and the `math` fence renderer, which is the display renderer. Its KaTeX is the wall (`lib/plugins/host-katex-wall.js`), which the Playground build swaps for `lib/engine/katex-browser-stub.js` |
| `math.fixtures.md` | the conformance cases the plugin harness runs |

**Options** (`createEngine`): `math: false` disables the plugin (the `$` stays text);
`mathOutput` picks KaTeX's output mode (default `htmlAndMathml` — `lib/core/relationship.js`
reads the MathML annotation to label a split page's pointer, so `html` degrades that).

## Failure behavior

A malformed formula never aborts a deck. KaTeX runs with `throwOnError: false`, so a parse error
renders KaTeX's own error markup — the source in `var(--warn)`, the theme's error ink, rather
than KaTeX's built-in `#cc0000`, set in mono on a tinted surface wherever it appears, including
the player's Read · Article and the Studio's Read pane, which show slide content outside a slide —
and a missing KaTeX module, a thrown error or a non-string
result renders the escaped source text. A display reflow that KaTeX cannot parse falls back to the
author's original TeX.

## Limits

Every math typeset carries the same limits: on the command line, in the browser, and in the
Studio's compose preview. They are the host's. The plugin declares that it draws typeset math
(`render.output: "mathml"`), and the host's profile for that kind holds a ceiling for each bound
(`lib/core/output-profiles.js`, `OUTPUT_PROFILES.mathml.limits`). The manifest's `limits` may only
lower a ceiling. The host passes the result to KaTeX last on every `renderToString` call, so no
caller can widen them, and the browser's KaTeX bundle applies them again. Math inside a Mermaid diagram label is drawn by
Mermaid's own KaTeX, which these limits do not reach yet.

| Option | Value | What a formula past it gets |
|---|---|---|
| `maxSize` | 20 em | A size set by hand (`\rule`, `\kern`, `\hspace`) is clamped to 20em. |
| `maxExpand` | 500 | KaTeX's own error: "Too many expansions". An expansion bomb stops there. |
| `trust` | off | `\href`, `\url`, `\includegraphics` and the like draw as error text, never a link or image. |

Every formula the repository ships needs at most 1.5em and 6 expansions. On the command line KaTeX
also runs behind a WebAssembly wall that caps memory, stack and time per formula
(`lib/plugins/host-katex-wall.js`); a browser has no wall and no time budget, so these limits are
its only bound. The hostile cases in `math.fixtures.md` hold the command line;
`test/unit/plugins/katex-browser-limits.test.js` holds the browser bundle.

## Styling

**KaTeX is the plugin's own copy.** `vendor/katex/` holds KaTeX 0.18.2's `katex.min.js`, its
`katex.min.css`, its 20 woff2 faces and its `LICENSE`, each recorded with its version and SHA-256 in the manifest's
`vendor` (a directory is hashed as a tree). Every surface reads that copy: the engine typesets with it
on the CLI, the docs site's on-demand `lattice-katex.js` bundles it, and the stylesheet and faces below
come from it. `package.json` pins the exact version and `node_modules` is only the source of
`npm run vendor:plugins`. To upgrade: bump the pin, `npm install`, `npm run vendor:plugins`, look at
the math gallery, commit.

KaTeX ships its own ~720-selector layout sheet. `tools/build-css.js` copies the plugin's
`vendor/katex/katex.min.css` into `dist/lattice.css`, before the components, so
Lattice's rules win on source order. The CLI's export page carries the sheet INLINE when the deck
renders math — its rules in `#lattice-katex` and its 20 faces as woff2 `data:` URIs in the page's
font block (`katexInlineSheet`, `lib/export/cli-deck-sheet.js`) — so an `--html`, `--fluid`, `--read`
or `--player` export opened on another machine still sets its math in KaTeX; a deck without math
carries none of it. (It used to link the sheet by its `file://` path in node_modules, which a copy
opened elsewhere could not reach: the math fell back to Times.) The HTML player keeps that inline
sheet, prunes the faces the deck never paints and subsets the rest, and inlines the sheet itself
only for a page that still links it (the Studio's). Math takes its color from the
slide: `section.math` sets `var(--text-heading)`, and outside math slides
`lib/base/base.modifiers.css` sets `color: inherit` and scales inline math to the prose around it.

## See also

- `../components/math.md` — the `math` slide class and its variants.
- `engineering/decisions/2026-07-10-landing-perf-katex-defer.md` — why the browser loads KaTeX
  only when `detect` finds math.
