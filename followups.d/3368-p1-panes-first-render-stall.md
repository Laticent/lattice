---
origin: 3368
priority: P1
recorded: 2026-11-21
area: website
severity: medium
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
deferred: blocked — which gate the first render stalls at is unknown: the three failures carry no evidence of it, and the instrumentation that will name it lands in #3615; the flake desk ruled no first-render timeout without that evidence (2026-11-21)
source: https://github.com/Laticent/lattice/pull/3368
---

# The Studio's first preview render can stall with no frame, no sample and no failure card

why now   — the iPad Studio suite's panes probe waited 150 s for the first render twice (runs 44598041791 and 44850293408,
            about 2 in 10): the preview box was on the page, but it had no iframe and no render sample, its alert was empty,
            and a service worker controlled the page. The iPhone's studio probe stalled once more, earlier still (44880480869,
            see evidence). A person sees the loader spin for good. The Compose probe after the panes probe then inherited
            the wrong deck (fixed in #3368).
where     — the gates between load and the first `iframe.live` (mapped 2026-11-21): the engine's ESM import
            (docs/src/lib/load-engine.ts:79, no timeout), the page-lifetime shared palette fetch (docs/src/lib/theme-fetch.ts:70),
            and the lazy chunks in docs/src/playground/single-slide-render.ts:115-131 and docs/src/lib/render-engine.ts:165-171.
            Every one is a same-origin request through docs/public/sw.js `cacheFirst`, which has no timeout either. An inactive
            host (docs/src/components/DeckPreview.tsx:607) fits the state too, and is less likely at 1032 px.
done when — a failure's message names the gate (panes-probe.js `previewState`, studio-probe.js's first wait: engine loaded, bake, engine.js and
            lattice.css finished, worker state), the stall is fixed at that gate, and the iPad Studio suite runs 10 times
            without it.
evidence  — the two runs above, and a third, earlier stall on the iPhone (dispatch 44880480869, studio-probe.js): 150 s
            without `window.__latticeRenderMetrics`, which its module sets when it loads, so the page's own scripts had not
            got that far. Its timeout now reports the same state (page readyState, preview, engine, finished resources,
            worker). The engine-import rejection that shows no failure card (frame-scheduler.ts:111 swallows it
            before DeckPreview's setFailed) is a separate product defect, fixed on its own branch after #3368.
verify    — the iPad and iPhone ios-safari-studio suites, dispatched ten times; the timeout message on any failure.
update    — 2026-11-28 (🧪 fix session for #3588's reds). The fourth stall, iPad run 46081960658 (claude/library-slice-4),
            stopped AFTER the engine loaded: engine loaded, bake none, engine.js and lattice.css finished, controlled, no
            iframe, no alert, no sample. So the engine's import is not this one's gate. The same job was starved: loopback
            fetches of 12.6–18 s in its engine-retry trace, 1–3 s taps. It passed in 4 iPad runs since, the main control
            46085213157 and dispatch 46099447530 included. No product cause shown; no app change made for it.
            Now covered (#3615, claude/panes-probe-post-load-gates): the preview host carries `data-lattice-gate`, the
            step the newest render waits on (palette, engine render, split, image chunks, frame load, sheet load, then done,
            stood down or failed; single-slide-render.ts `markGate`), and panes-probe.js `previewState` names it, with the
            post-load chunks' resource timing. Desktop WebKit with a held image-size-memo chunk, and with lattice.css held,
            FAILS naming "image chunks" and "theme". Not covered: the frame scheduler's own state (cut to keep the Studio's
            eager bundle under its ceiling; a gate short of done after the 4 s watchdog says the same), and which await
            inside a merged step stalled.
            Seen in that arm: a render that hangs leaves the frame scheduler's watchdog to clear its guard, nothing renders
            again, and no failure card shows. The engine-import rejection is already handled on main (DeckPreview's
            runRender catches `whenReady()` and shows the card with Retry). The hang is not: the 32 s never-paint ceiling
            skips loader hosts on purpose (#1164), and the Studio's preview is one. Showing a card for a hung render
            changes that contract; the owner decided it (D4, 2026-11-28: card + Retry at 30 s), and it ships on its own
            branch as #3617.
update    — 2026-12-12 (🧪 fix session for the iOS notes). Two notes named this same stall and are folded in here:
            `3004-p2-ios-live-preview-frame-never-mounts` (the photo probe's first preview render: "preview box present;
            iframes none" at deca0cb and 3c72050 on the iPhone, 1b3b32b on the iPad; last seen in nightly 42367507014,
            2026-11-07) and `3304-p2-ios-sim-flakes`'s panes item (run 45033643193, "iframes none"). Read across every
            iOS Studio and photo job from 11-20 to 11-28: the engine-loaded shape (box present, engine loaded, no
            iframe, no render) failed 4 of 256 Studio jobs (44850293408, 44978598831, 45033643193, 46081960658),
            all on branches; the earlier engine-NOT-loaded shape 4 more (44880480869, 45514047286, 45944358843,
            46108750060). None
            ran after #3615, so no failure has named its gate yet. No iOS suite has run since 11-28 (the nightly is
            paused), and main has changed since (#4009 moves the layout catalog fetch after the first slide).
            Next: dispatch the iPad and iPhone Studio suites on main until one stalls with `data-lattice-gate` in its
            message, or 10 pass per device.
            A lead to test first, from a code read the same day (not yet shown on a run): with `active` false,
            `DeckPreview.tsx:717` returns before any gate, so no frame, no sample, no gate attribute and no 30 s
            card, which is exactly the engine-loaded shape. `active` is `editorSlotVisible` (`StudioShell.tsx:5996`):
            on a phone it needs the preview pane, which boots from the pane remembered per deck
            (`readPhonePane`, `StudioShell.tsx:1481`); on the iPad, `split.collapsed !== 'b'`. An earlier probe in the
            same Safari session can leave either set. A failure that also prints those two stored values settles it.
            If it is not that, a palette or sheet fetch that hangs is cached forever (`single-slide-render.ts:2171`,
            `preview-sheet.ts:32-44`, `theme-fetch.ts:69-91`); on current code #3617's card would then show.
update    — 2026-12-12, later (same session). One cause that fits the iPhone stall is reproduced and fixed; whether a real run hit it is not shown. On Playwright WebKit at
            iPhone size, in run.mjs's page order, a probe page that inherits `{"pane":"edit"}` for its deck boots on the
            editor and never renders: the panes probe timed out at its first render with the iOS stall's exact fields
            (box present, no iframe, controlled, engine loaded, bake none, gate none, alert none, last render none). Those fields
            do not identify the cause on their own: the iPad stalls print the same ones with no inherited pane. The
            fix: `seed-settings.js` forgets the remembered phone pane before every probe page, and panes-probe.js
            `previewState` now prints `shown:` (the Preview button, the stored pane, the split's collapsed side). With
            main's seed: fails. With the fix: 5/5 alone, 4/4 four at once. Not shown: how a real run came to store
            "edit" (on desktop, studio-probe leaves "preview" every time). Not explained: the iPad stalls (44598041791,
            44850293408, 46081960658); a collapsed split does not reproduce them. The next iPad stall prints its gate
            (#3615) and `shown:`, and a hung render now shows #3617's card after 30 s.
            Dispatch 48927411458 (fa755690): the first render passed on both devices (all 22 preview and panes steps
            green on the iPhone and the iPad). Its compose red is #4074's (that branch predates it); its iPad
            sheet-focus red is a separate cause (the opener's tooltip takes the Escape), fixed on its own branch. Left
            for done: the iPad Studio suite 10 times without this stall.
            Repeat dispatches 48938388320 and 48938394291 (owner's yes, event 2048848e; throwaway branch
            diag/first-render-repeat on this fix): the iPhone looped the leak's two pages for 12 minutes each, 31 pairs
            in all, 0 stalls. The page that switches to the editor and back left "preview" stored all 31 times, so no
            real run was seen storing "edit": the inherited pane stays a reproduced cause, not an observed one, and on
            this evidence an uncommon one. (Their "booted" field read the store after the Studio had booted and written
            it again, so it cannot show what the seed cleared.)
