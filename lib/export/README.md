# lib/export — the owned office writers

`pptx-export.js` (`writePptx`): builds a PPTX with one full-bleed picture per slide
(PNG, or JPEG for a photographic slide), its notes and its alt text, through Calco's
PPTX writer. The slide keeps the deck's aspect. Marp-free. This is the plain `.pptx`.

`office-export.js` (`captureSlides`, `writeOffice`): the Lattice host for **Calco**
(`@laticent/calco`, `docs/src/lib/calco/`), which writes every `.odp` and the
`--editable` `.pptx`. It hands Calco JSZip, the deck's fonts (from
`lib/fonts/text-faces.js`) and a pinner built on `lib/core/pdf-compose/font-subset.mjs`.

So every `.pptx` Lattice writes, plain or editable, from the CLI or the Studio, comes
out of one writer: Calco's `writePptx` (`docs/src/lib/calco/pptx.ts`), which builds the
OOXML package itself with JSZip. No third-party PPTX writer is in the path
(`engineering/decisions/2026-11-13-native-pptx-writer.md`).

Both are consumed by `lattice.js`. The browser sibling of the plain PPTX is
`docs/src/components/studio/export/deck-export.js` (and its worker,
`pptx-assemble-worker.js`), which calls the same writer.

**Gotcha:** `@laticent/calco` is a workspace library, so `tools/build-cli.js`
INLINES it (`INLINE_PACKAGES`), or a published install could not resolve it.

## The `--lenses` hand-over

`lens-handover.js` (`handOverHtml`) wraps one player per reader view in one `.html`. The page has no bar of its own:
a frame fills it and holds one player at a time, sandboxed to `allow-scripts`. The View menu lives in the player's
own bar (`player-core.mjs`, #4063), and the two talk by `postMessage`:

| Message | From → to | When | Fields |
|---|---|---|---|
| `lattice:lens-views` | page → frame | after each load the page started | `views` (labels, in order), `ids` (each view's id: `full` draws the full deck's icon), `current` (index), `scheme` (`light`, `dark` or `null`), `focus` (true after a pick) |
| `lattice:lens-pick` | frame → page | the reader picks a view | `index`, `scheme` (the viewer's light/dark choice, or `null` while the player follows the device) |

Each side checks `event.source`: the page reads a pick only from `frame.contentWindow`, and the player reads the
list only from `window.parent`. The player also checks the shape (2 to 64 string labels, `current` an index in
range), so it draws no View button for one view or a malformed list. Both sides post to `'*'`, because the sandboxed
frame's origin is opaque.

`frame.contentWindow` stays the same window when the frame navigates, and a link the reader follows in the player
(Read · Article does not redirect links to a new tab, and the sandbox allows no popups) takes the frame to another
site. So the page talks only to a document it loaded: `show()` marks the next load as its own, and after any other
load it posts no list and takes no pick until the reader picks again. Labels can name an audience ("For the
board"), so they must not reach a site the reader merely followed.

Any page that frames a player can post it a list and get a View menu drawn. The labels are set as text, never markup,
and a pick only goes back to that page, so the player gives it nothing it did not have.

If the player's script fails, it draws no View button, and the reader stays on the first view. The outer `<select>`
this replaced worked without the player's script; that is the trade for one bar instead of two.

A pick swaps the frame's `srcdoc`. The page keeps the last `scheme` it was sent and passes it with the next list, so
the viewer's light/dark choice carries across views; with `focus`, the new player puts focus on its View button, so a
keyboard reader stays where they were.
