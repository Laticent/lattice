# How the audit's numbers were measured

These are the scripts behind `2026-12-04-docs-reader-audit.md`. They are working tools, kept so that every
number in the note can be re-derived. They are not product code and no gate runs them.

## What they need

- A checkout of `main` with both installs done: `npm install`, then `cd docs && npm install`.
- A production build: `cd docs && npm run build`.
- The built site served on port 4321: `node docs/scripts/preview-e2e.mjs`.
- The docs package's own Playwright, with Chromium and WebKit installed.
- Python 3 with Pillow, for `sheet.py` only.

**Two paths are written into the scripts.** `/workspace/lattice` is the checkout and `/workspace/audit` is where
data and screenshots are written (`data/`, `shots/`, `out/`). Change both at the top of each script, or link
them, before a run.

The raw crawl data is not kept here (about 5.5 MB of JSON). `crawl.mjs` writes it again.

## The order to run them

| Step | Command | Produces |
|---|---|---|
| 1 | `node pages.mjs` | `data/pages.json`: every built page, with redirects and utility pages marked |
| 2 | `node crawl.mjs chromium d1440,m390 data/crawl-a.json fold` | The census at 1440 and 390 px, with a screenshot of each first screen |
| 3 | `node crawl.mjs chromium d1920,d1280,t1024,t820,m320 data/crawl-b.json none` | The census at the other five widths |
| 4 | `node crawl.mjs webkit t820,m390 data/crawl-wk.json none` | The WebKit census |
| 5 | `python3 showtell.py`, `python3 handoffs.py`, `python3 readability.py` | Appendix B7, B6 and B5 |
| 6 | `node probes.mjs` | Text size inside slide frames (B3), the sidebar's fold, the flip stills |
| 7 | `node shift.mjs` | Appendix B4 |
| 8 | `node font-first-visit.mjs`, `node font-cross-engine.mjs` | §5.9 |
| 9 | `node search.mjs` | §5.3: what the search box returns |
| 10 | `node census.mjs`, `node appendix.mjs` | `page-census.csv`, Appendix A, and the tables in Appendix B |

## The rest

| Script | What it is for |
|---|---|
| `summ.mjs`, `anatomy.mjs`, `detail.mjs` | Per-group summaries of a census file: overflow, text sizes, headings, closing sections |
| `flip.mjs` | Figure 8: the flip, caught mid-turn |
| `concept.mjs` | Figure 9: the concept page at six scroll positions |
| `menu.mjs` | Figure 5: the phone menu in three shells |
| `search-shot.mjs` | Figure 4: three searches |
| `full.mjs` | Figures 11 and 12: full pages at 820 and 390 px |
| `targets.mjs` | Breadcrumb and link heights on a phone (§5.6) |
| `reset.mjs` | The Specimen's Reset button and tab roles (§5.4) |
| `sheet.py` | Lays screenshots out as one labeled sheet |

## The figures and the reading copy

| File | What it is for |
|---|---|
| `diagrams/fig-*.html`, `diagrams/base.css` | The sources of the eight drawn figures (1, 3, 7, 14 and 16 to 19), named as the figures are. Edit the HTML, then run `node diagrams/render.mjs <absolute path to the .html>` to write the PNG beside it. |
| `reading-copy.mjs`, `reading-copy.css` | Builds the self-contained HTML copy of the note, with fonts and figures embedded: `node reading-copy.mjs <note.md> <out.html>`. It needs `marked`. |

The drawn figures and the reading copy load Lattice's own fonts from `docs/src/playground/fonts/`.

## What to know before trusting a number

- **Fonts.** `crawl.mjs` and the screenshot scripts rewrite `font-display: optional` to `swap` in flight, so they
  measure the designed page. `font-first-visit.mjs` does not, on purpose: it measures what a first visit paints.
- **Service worker.** Every script blocks it, so a second page never comes from its cache.
- **"Phone" and "tablet"** mean a browser window of that size with touch turned on. No script ran on a device.
- **Text size inside a slide** is the size after the frame's scale, read from the slide's own document.
- **Counts of words** are of each page's main content with code and tables removed.
