# Self-hosted web fonts — the library's own type (zero network)

These woff2 files are the engine's text faces, self-hosted so **every render
path loads type from the library's own bytes — no CDN, no network**. They are
the *source-of-truth*; `tools/build-css.js` copies them into `dist/fonts/` (which
ships in the npm tarball) and emits a `@font-face` block in `dist/lattice.css`
pointing at `url('fonts/<file>.woff2')`. The emulator base64-inlines the same
files into the PDFs it prints. There is no Google-Fonts `@import` anymore.

`assets/` itself is **not** in the npm tarball — consumers get the woff2 from the
shipped `dist/fonts/` instead. These source copies are what the build vends and
what an in-repo (pre-build) emulator run falls back to.

| Family | Role | Files | License |
|---|---|---|---|
| Playfair Display | display / headings | `playfair-{400,700}.woff2`, `playfair-italic-{400,700}.woff2` | SIL OFL 1.1 |
| Outfit | body | `outfit-{300,400,500,600,700}.woff2` | SIL OFL 1.1 |
| Newsreader | `typography: editorial` headings | `newsreader-{400,700}.woff2`, `newsreader-italic-{400,700}.woff2` | SIL OFL 1.1 |
| Fraunces | `typography: festival` headings | `fraunces-{400,700}.woff2`, `fraunces-italic-{400,700}.woff2` | SIL OFL 1.1 |
| Barlow Condensed | `typography: condensed` headings and data labels | `barlow-condensed-{400,600,700}.woff2`, `barlow-condensed-italic-{400,700}.woff2` | SIL OFL 1.1 |
| Inter | body for `editorial`, `condensed`, `festival` | `inter-{300,400,500,600,700}.woff2` | SIL OFL 1.1 |
| JetBrains Mono | code / mono | `jetbrains-{400,500,600}.woff2` | SIL OFL 1.1 |
| Caveat | `sketch` headings | `caveat-{400,700}.woff2` | SIL OFL 1.1 |
| Shantell Sans | `sketch` body / labels | `shantell-{400,500,700}.woff2` | SIL OFL 1.1 |
| Lattice Symbols, Lattice Symbols Mono | fallback for arrows, math, currency, enclosed numbers and dingbats, after every face | `lattice-symbols-{inter,math,symbols,enclosed,mono}.woff2` | SIL OFL 1.1 (Inter, JetBrains Mono, Noto Sans Math, Noto Sans Symbols 2, Noto Sans Symbols) |
| Lattice Icons | the curated icons as glyphs, one face per line weight (1.5, 2, 2.25) | `lattice-icons-{300,400,500}.woff2` | MIT (drawings: Tabler Icons) |

Latin-subset woff2, pulled from the Google Fonts CSS API (the four `typography:` faces from the same latin
subset as published by Fontsource 5.3.0, `@fontsource/<family>/files/<family>-latin-<weight>-<style>.woff2`). The canonical face list
lives in **`lib/fonts/text-faces.js`** (`TEXT_FACES`) — the single source of truth
shared by the build emitter, the emulator (`SELF_HOSTED_FACES`), and the parity
gate. To bundle another weight/family: drop the woff2 here, add a row there, and
run `npm run build`.

**Lattice Icons is ours, built here** rather than pulled: `npm run icons:font` (tools/build-icon-font.js)
outlines the icons plugin's curated drawings, with each icon at a private-use codepoint that never moves
(`lib/plugins/_icons-source/codepoints.json`). Its manifest is `lib/fonts/icon-faces.js`, and `fonts:check` fails
when the font no longer matches the drawings. Design: `engineering/decisions/2026-11-01-icon-font.md`.

KaTeX's math glyphs are self-hosted too — the build copies the `katex` package's
woff2 into `dist/fonts/` and rewrites its CSS to reference them locally. Math
renders offline like the text.

## Lattice Symbols — the fallback for symbols

Five unicode-range slices: Inter and JetBrains Mono (faces the design ships, cut fuller), then Noto Sans
Math, Noto Sans Symbols 2 and Noto Sans Symbols for what Inter lacks, cut by `npm run fonts:symbols` (tools/build-symbol-font.js), which pins each source by URL and SHA-256. Every
font stack names the family right after the deck's face, so a glyph our Latin subsets lack never comes
from the build machine's fonts. The builder also writes `lib/fonts/glyph-coverage.generated.js`, every
code point a bundled face covers, which the `uncovered-glyph` lint reads; `fonts:check` fails when it is
stale. After adding or changing any face here, run `npm run fonts:symbols -- --coverage`. Design:
`engineering/typography.md` § The symbols fallback.

## The `fonts:check` gate

`tools/check-fonts.js` (run by `build:check` and pre-commit) holds the manifest,
these source woff2, and the web-export supply (`docs/src/playground/font-embed.js`)
to the same face set, and **regression-guards the zero-network property**: any
`fonts.googleapis.com` / `fonts.gstatic.com` URL creeping back into the engine
CSS or the shipped bundle fails the build. `dist/fonts/` freshness is enforced
separately by `css:build --check`.

## Color emoji — self-hosted, in slices

Noto Color Emoji (v47) is self-hosted like every other face. The single font is ~25 MB, so we
ship the 11 woff2 slices Google Fonts cuts it into (`noto-color-emoji-0` to `-10`, about 2 MB
together, each with its own `unicode-range`; the manifest is `lib/fonts/emoji-faces.js`).
`dist/lattice.css` declares all 11, and a browser fetches only the slices a page's emoji use.
An export does the same by hand: `slicesFor(text)` names the slices a deck needs and only
those are inlined, so a deck with no emoji carries none, and the HTML player cuts what is left to the deck's own emoji (about 2 KB each). To refresh, re-download the slices from the Google Fonts
CSS API with a current Chrome user agent and regenerate the rows in `lib/fonts/emoji-faces.js`.
The player then cuts each slice to the deck's own emoji (`font-embedding: exact-emoji`, the default), about 2 KB per emoji, with the
color build of the subsetter in `lib/fonts/hb/`.
The SIL OFL 1.1 that covers the other faces covers this one; `OFL.txt` carries the notice and the build copies it to `dist/fonts/`.

See `engineering/decisions/2026-06-26-local-font-library.md` for the full design,
and `2026-06-12-export-font-embedding.md` for the export-embedding precursor.

> Subset note: `outfit-{300,500,600}` and `shantell-500` were copied from the
> web-export set (`docs/src/playground/fonts/`) and carry its slightly wider
> latin subset, so they are larger than their tighter-subset siblings here.
> Harmless for embedding (a glyph superset).
