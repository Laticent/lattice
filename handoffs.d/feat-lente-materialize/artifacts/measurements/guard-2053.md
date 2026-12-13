# #2053 guard, measured 2026-12-13 (this container, Node 22, headless Chromium)

Method: a deck with `<style>section:nth-of-type(3) p { display: none }</style>`; the "cut" keeps every
other slide (a stand-in for `materialize`). The guard renders both decks in one browser and compares, for
every element of each kept slide, `display`, `visibility`, `opacity`, the box size, and `::before`/`::after`
content. Script: `guard-2053-prototype.cjs.txt` (rename to .cjs to run) (args: full.html cut.html '<map json>' [nojs]).

| Deck | Full / kept slides | Engine render of the full deck (warm) | Load both + style walk, browser already open | Guard total | The export it guards |
|---|---:|---:|---:|---:|---:|
| examples/semantic-testing.md | 38 / 19 | 90 ms | 460 ms (no JS) to 690 ms | about 0.55 to 0.8 s | 14.8 s (PDF) |
| examples/system-design-foundations.md | 232 / 118 | 210 ms | 1.36 to 1.47 s | about 1.6 s | 65 s (PDF) |

A cold browser adds 0.25 to 0.33 s; the export already holds one, so the guard reuses it.

Finding for the build: the naive diff flags 113 to 1,355 elements, not just slide 3's paragraph, because the
engine itself changes kept slides by position (page numbers, progress bar, agenda list). The real guard
must skip those engine-made differences.

## The built check (lib/export/lens-guard.js), 2026-12-13

Run inside `lattice deck.md out.pdf --lens <id>`, in the export's browser; printed as `lens check: … (render …, compare …)`.

| Deck | Kept / full | Render both decks | Compare | Guard total | Export |
|---|---:|---:|---:|---:|---:|
| semantic-testing + an approved `brief` | 36 / 38 | 0.63 s | 0.50 s | 1.1 s | about 25 s |
| system-design-foundations + `half` | 116 / 232 | 0.81 s | 1.39 s | 2.2 s | 72 s |

Every kept slide pairs once the engine's position marks are removed from the pairing key. No false alarm on either deck
with harmless CSS; `section:nth-of-type(3) p { display: none }` refuses, naming page 3.
