# `docs/patches/` — fixes to installed dependencies

`patch-package` applies every file here on `npm install` (`postinstall` in `docs/package.json`, with
`--error-on-fail`). Each file is named for the exact version it was made against. After a version bump, patch-package
re-applies the patch and **fails the install** if it no longer applies, so a stale patch cannot slip through silently.
When the bumped package already contains the fix, delete the patch file.

| Patch | What it fixes | Drop it when |
|---|---|---|
| `@codemirror+view+6.44.3.patch` (`latticeDOMWaiting`) | Typed text that reached the editor's DOM was erased before CodeMirror read it. On iOS, CodeMirror defers reading an inserted paragraph to the next frame. A layout read in that frame (`readMeasured`, here the hover tooltip's `posAtCoords`) ran a measure with `flush` off while the first measure was still scheduled, and the measure's redraw dropped the waiting changes. The patch flushes first when DOM changes are waiting; any other read still measures without a flush. Seen as `setCodeEditorContent` on `webkit-phone` holding the welcome deck after typing a new one (3 in 120 runs unpatched, 6.44.2). 6.44.3 still runs `readMeasured` as `this.measure(false)`, so the fix was ported unchanged. Covered by the fixture's `setEditorContent` on `webkit-phone`, in the full suite only: an isolated spec (boot, open Source, `setEditorContent`) passed 240 of 240 on 6.44.2 unpatched at 4 workers, so it cannot show the fix is no longer needed. | A `@codemirror/view` release flushes waiting DOM changes before `readMeasured` measures, shown by a reproduction that fails on 6.44.2 unpatched (the hover's `posAtCoords` during iOS's deferred read) and passes unpatched on the new release. A plain boot-then-`setEditorContent` run is not that reproduction: it passes on 6.44.2 too. |
| `@trystero-p2p+core+0.26.0.patch` | A live session's offer that fails leaves its relay marked "offer pending" for good (`handleAnnouncement` in `signal-handler.mjs`), so the peer's later announcements on that relay are ignored. When all five relays meet the failure, the guest never reaches the host ("Nobody answered"; nightly 47274639830). The patch clears the mark on a failed offer, as 0.27.0 does. Covered by `filo-live.spec.ts` "a guest still joins when the first offers fail, on the next announcement". | Tavola moves to Trystero 0.27, which has the fix (held in #3787 for its API and wire changes). Only the docs install is patched: the Studio bundle is built from it. |
| `vitest+5.1.2.patch` | Every docs test that makes an object URL from a `Blob` threw `Vitest cannot read the bytes of a jsdom Blob` (23 Studio tests in #4092: photo tiles, slide posters, the backup download). Vitest 5's jsdom `URL.createObjectURL` reads the blob's bytes through jsdom's `implForWrapper`, which it requires by bare id, newest layout first (`jsdom/lib/generated/idl/utils.js`, jsdom ≥ 28.1). The docs run jsdom 25, which lacks that file, so Node climbed to the repository root's jsdom 29 and returned ITS `implForWrapper`, which knows none of the docs window's blobs. The patch resolves both ids from the jsdom copy `import('jsdom')` loaded (`createBlobImplGetter`). Covered by `MediaDetailDialog`, `StudioMap`, `FinishStudio`, `WorkspaceSheet` and `studio.controls` tests. | A vitest release resolves the bindings from the loaded jsdom (`createBlobImplGetter` in `dist/chunks/index.*.js`), or the docs move to jsdom ≥ 28.1. Moving the docs to jsdom 29 was tried here: it fixes the 23 but breaks 27 others on jsdom 29's style engine (it drops `cqw` widths, `!important` priority and `@font-face` `src`), work for its own branch. |

**Retired:** `latticeLastLine`, the first of the two fixes in `@codemirror+view+6.44.2.patch` (2026-12-18). It stopped
select all, then a letter, from leaving a stray newline. 6.44.3 fixes "a spurious trailing newline" at the end of the
document upstream, and `editor-select-all-replace.spec.ts` passed 45 of 45 unpatched (5 repeats of its 3 tests on
`desktop`, `webkit-phone` and `gecko`). If it comes back, re-add the fix against the installed version; the old hunks
are in this file's history.

**Retired:** `sonner+2.0.7.patch` (2026-12-05, #3787). sonner 2.0.8 removes its `visibilitychange` listener from
`document`, the fix the patch made, in both `dist/index.js` and `dist/index.mjs`.

**Retired:** `playwright-core+1.56.1.patch` (2026-11-20). It guarded `FrameManager.frameCommittedNewDocumentNavigation`
against a frame Firefox 142 reported after Playwright had dropped it. Playwright 1.65.1 still lacks the guard in source,
but its Firefox 159 no longer sends that navigation: `studio-warm-offline` on gecko failed 5 of 10 unpatched on 1.56.1
and passed 60 of 60 unpatched on 1.65.1. If the `reading 'childFrames'` crash comes back, re-add the guard against the
installed version (`lib/coreBundle.js` now) and see `engineering/gotchas/browser-engine.md`.
