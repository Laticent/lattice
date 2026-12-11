# `docs/patches/` — fixes to installed dependencies

`patch-package` applies every file here on `npm install` (`postinstall` in `docs/package.json`, with
`--error-on-fail`). Each file is named for the exact version it was made against. After a version bump, patch-package
re-applies the patch and **fails the install** if it no longer applies, so a stale patch cannot slip through silently.
When the bumped package already contains the fix, delete the patch file.

| Patch | What it fixes | Drop it when |
|---|---|---|
| `@codemirror+view+6.44.2.patch` | In Source, a selection that runs to the end of the deck, then a letter, left the letter and a stray newline: select all and type `x` gave `"x\n"` in Chromium and WebKit, and a selection from mid-line to the end did the same in Firefox too. The browser's own edit leaves the last line holding the letter, and 6.44's rewritten `DOMReader.readRange` reads that line's stale `breakAfter` (it used to be followed by other lines) as a newline. 6.43 never put a break after the last line it read. The patch skips that break only for a line left last in the document, in both places the reader emits it (`latticeLastLine`); a range that ends before another line keeps it. Covered by `editor-select-all-replace.spec.ts` (all three tests) and the fixture's `setEditorContent` on `webkit-phone`. | A `@codemirror/view` release after 6.44.2 reads that case right: `editor-select-all-replace.spec.ts` passes unpatched on `desktop`, `webkit-phone` and `gecko`. |
| `@codemirror+view+6.44.2.patch` (second fix, `latticeDOMWaiting`) | Typed text that reached the editor's DOM was erased before CodeMirror read it. On iOS, CodeMirror defers reading an inserted paragraph to the next frame. A layout read in that frame (`readMeasured`, here the hover tooltip's `posAtCoords`) ran a measure with `flush` off while the first measure was still scheduled, and the measure's redraw dropped the waiting changes. The patch flushes first when DOM changes are waiting; any other read still measures without a flush. Seen as `setCodeEditorContent` on `webkit-phone` holding the welcome deck after typing a new one (3 in 120 runs unpatched). Covered by the fixture's `setEditorContent` on `webkit-phone`. | A `@codemirror/view` release after 6.44.2 flushes waiting DOM changes before `readMeasured` measures: `setEditorContent` right after boot holds 120 of 120 on `webkit-phone` at 4 workers, unpatched. |
| `@trystero-p2p+core+0.26.0.patch` | A live session's offer that fails leaves its relay marked "offer pending" for good (`handleAnnouncement` in `signal-handler.mjs`), so the peer's later announcements on that relay are ignored. When all five relays meet the failure, the guest never reaches the host ("Nobody answered"; nightly 47274639830). The patch clears the mark on a failed offer, as 0.27.0 does. Covered by `filo-live.spec.ts` "a guest still joins when the first offers fail, on the next announcement". | Tavola moves to Trystero 0.27, which has the fix (held in #3787 for its API and wire changes). Only the docs install is patched: the Studio bundle is built from it. |

**Retired:** `sonner+2.0.7.patch` (2026-12-05, #3787). sonner 2.0.8 removes its `visibilitychange` listener from
`document`, the fix the patch made, in both `dist/index.js` and `dist/index.mjs`.

**Retired:** `playwright-core+1.56.1.patch` (2026-11-20). It guarded `FrameManager.frameCommittedNewDocumentNavigation`
against a frame Firefox 142 reported after Playwright had dropped it. Playwright 1.65.1 still lacks the guard in source,
but its Firefox 159 no longer sends that navigation: `studio-warm-offline` on gecko failed 5 of 10 unpatched on 1.56.1
and passed 60 of 60 unpatched on 1.65.1. If the `reading 'childFrames'` crash comes back, re-add the guard against the
installed version (`lib/coreBundle.js` now) and see `engineering/gotchas/browser-engine.md`.
