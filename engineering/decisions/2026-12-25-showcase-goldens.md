---
status: shipped
summary: "The showcase galleries (examples/<id>-gallery.{light,dark}.pdf) are gallery goldens: the gate scores them, golden-diff shows them, and the nightly bless re-records them when they drift, so an engine or writer change reaches them"
---

# The showcase galleries are goldens

**Status:** asked for by the owner through the Feybon desk, 2026-12-25, under the owner's
"this should be part of our workflow" (event `d8cd98d4-2a06-8363-9b5b-89ff88be9615`).

## The gap

`examples/data-viz-gallery.{light,dark}.pdf` is the one showcase today: every chart layout in one
deck, composed by `tools/build-showcase-galleries.js` from the layout manifests. A pull request may
not commit a PDF (`check-no-pdf-in-pr`), so the nightly bless is the only writer. Before this change
the bless re-rendered a showcase only when its deck or a layout in one of its buckets was **committed
after** its PDFs. A change to the engine, the CSS or the PDF writer touches none of those files, so it
never reached the showcase, and no gate compared the showcase against a fresh render. A rename's new
Creator and Producer would have stayed off these two PDFs for good.

## The decision

A showcase is a gallery to every tool that reads the golden corpus, because it renders exactly as a
gallery does: the emulator, `dist/lattice.css`, `indaco`, dark through `build-galleries`'
`injectDark`, and `--size deck` (`tools/build-showcase-galleries.js` `buildOne` against
`tools/lib/golden-render.mjs` `renderGallery`).

- `tools/lib/golden-set.mjs` holds the rule once: `GALLERY_GOLDEN_RE` matches
  `examples/<id>-gallery.{light,dark}.pdf`, and `galleryGoldenFor` / `galleryMdFor` map a gallery
  deck to its golden and back for both shapes. Six tools had their own copy of the
  `.gallery.(light|dark).pdf` regex; each now calls these helpers.
- `galleryDecks` returns the showcase decks after the `lib/` galleries, so the gate's gallery scope
  checks them, and `--promote` re-records a drifted mood.
- A showcase takes the per-page floor of the buckets it surveys. `data-viz` is the chart bucket, so it
  gets the chart floor (1%), as `chart.gallery` does. At the 0.05% floor it would re-bless on
  cross-machine noise every night.
- `golden-bless.mjs` no longer has a showcase path of its own. Its showcase PDFs are partitioned like
  every other golden: a drifted one is re-recorded, and one that added or removed a page is held
  unless its deck gained or lost as many slides (`slidesExplainPages`, through `galleryMdFor`). A new
  chart layout adds one slide to the showcase deck and one page to each PDF, so it is re-recorded:
  that is what made the removed history path redundant.
- `golden-affected` sends a change in a bucket to every showcase that surveys it, so `golden-diff`
  shows the showcase on the pull request.
- `regression-gate.mjs --bless --only data-viz-gallery` re-records a showcase locally from the gate's
  own render; the showcase builder has no `--only`.

Whatever rule the gate uses to call drift applies to the showcases: pixels today, and also content
(metadata, fonts, words) once the content-drift change (#4535) is in.

## What it does not change

- The bless is still the one writer. `build-showcase-galleries.js` still writes the deck, and the
  render-free unit gate (`test/unit/tools/showcase-galleries.test.js`) still keeps the deck in step
  with the manifests.
- The first-render path is the same: a showcase with no PDF is rendered by `buildFor`, as before.
- The `chart-theme-gallery/` set stays a frozen record; the rule matches only the top of `examples/`.

## Measured

- On this branch's own build, `regression-gate.mjs --only data-viz-gallery`: light ok, dark ok. The
  committed showcase PDFs match a fresh render, so the first night after merge does not re-record them
  for noise.
- Combined with #4535 and a simulated rename (Creator changed in `write-pdf.mjs`, bundle rebuilt): both
  moods DRIFT on content, the bless partitions them into the commit, and nothing is held.
