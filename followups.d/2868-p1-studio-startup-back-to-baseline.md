---
origin: 2868
priority: P1
recorded: 2026-10-22
area: website
severity: high
swimlane: engineering/decisions/2026-10-22-studio-startup-regression.md
---

# The Playground and home Lighthouse bars, and whether a startup budget joins CI

status    — narrowed 2026-12-12 (backlog pass 2). The Studio's startup now lives in open issue #3644 (Studio preview
            performance), which cites this note; target (1) was MET on 2026-10-23 (progress below), and the owner
            struck Lighthouse 90 for the Studio and the Playground on 2026-10-26 (decided, below). What #3644 does not
            cover stays here: the Playground's Lighthouse bar, the home page's, and the owner's call on a CI budget.

why now   — the owner: "performance is critical, especially on initial load". The Studio's first slide on a throttled
            phone profile went from 3.25 s (2026-09-22) to 6.46 s (2026-10-22), requests from 146 to 324, main-thread
            work before the slide from 2.4 s to 4.7 s. Lighthouse mobile: production Studio 46-48, Playground 43-44,
            home 66-81; none is green. Typing did not regress.
where     — docs/src/components/studio/StudioShell.tsx and studio-warm.ts (what boots before the slide);
            docs/src/lib/single-slide-render.ts, theme-fetch.ts, load-engine.ts (the preview path); lib/engine (panes and
            other subsystems installed on every render); lib/runtime (1.25 MB, 825 KB unused at first slide); the Nacre
            loader (Lighthouse's largest-contentful-paint element on /studio/).
progress  — 2026-10-23, PR #2877 (engineering/decisions/2026-10-23-studio-boot-order.md and -startup-bake-off.md): target (1) is MET on
            the harness: phone first slide over HTTP/2 3.29 s against 3.86 s for the 09-22 build and 3.97 s for the PR's base, 15 loads each, same
            machine, interleaved (editor built after the slide on a phone; engine, palette and runtime started from the island's first
            module). The icon chunk was dropped (HTTP/1.1 artifact). Lighthouse (2) is NOT met: the loader no longer counts as the largest paint (LCP 13.7 s to
            4.5-5.3 s, score 51-55 to 59-67) but FCP (3.3-3.6 s simulated) and TBT (~400 ms) remain; the cheap levers were measured and
            do not get there (E7). What is left is the script work itself: React ~800 ms, the runtime's chart builders (0.2 s ceiling,
            changes export bytes), ~1.9 s unattributed. Target (3), a CI time budget, is the owner's call; the harness spread (stdev
            ~30-60 ms) supports a same-job comparison.
            2026-10-26, session F (engineering/decisions/2026-10-26-lighthouse-home-runtime-prefetch.md): dropping the home
            page's runtime prefetch moved home 56-61 -> 66-76 on a LOCAL server but was NEUTRAL on the real CDN (73-80 vs
            75-78, note §7): local Lighthouse runs overstate download cost, so measure candidates on a CDN preview. Studio (48-60) and Playground (42-47) unchanged: their paint waits on 750-900 KB of module-preloaded
            JS and TBT is React, the island and the runtime (per-script table in the note §2). None is at 90; the boot-order
            redesign (next 3) is still the route, and TBT is now home's largest remaining weight.
            Deployed (the PR's Cloudflare preview): home 71-76, Studio 66-71, Playground 37-44. The Playground's LCP element is
            the Explore walk caption (`p.pg-walk-caption`), which paints after hydration, so its simulated LCP is 10.1-10.3 s
            (94% render delay): the cheapest Playground lever found, not yet tried (note §6).
            2026-10-26, PR #2913: the Playground walk caption is now in the server HTML. On the CDN preview, 5 runs interleaved
            against #2907's preview: LCP median 8.3 s -> 4.2 s, score median 42 -> 55 (note §8). The under-4 s bar is NOT met (2 of 5).
            Next item 3 now has a design (note §9): lever A (no lint while the editor is hidden) measured -190 ms simulated TBT;
            the owner's call is whether to take A and spike D (time-sliced hydration).
            2026-10-27, PR #2921: lever A built, CDN median TBT 1,686 -> 1,532 ms, score 45 on both (note §11). Lever D
            measured as a no-go: Suspense boundaries gave no gain locally. The real hydration cost is two single calls, the
            picker's search index (now built on first search, about -180 ms blocking at 4x) and the editor mount (2921-p1) (§12).
            2026-11-08 (engineering/decisions/2026-11-08-docs-perf-nightly-diagnosis.md): mobile Studio LCP had gone back up,
            4.7-5.3 s -> 13.6-14.2 s at #2940 (the phone header's Undo/Redo shrank the shell's deck title, so the app's
            late status caption became the largest paint). The pre-paint shell now draws that caption: LCP median
            14.1 s -> 5.6 s, score 0.38 -> 0.41, 7 interleaved local runs per arm. TBT (~1.5 s) and FCP are unchanged and
            are still what this item is about.
            2026-11-08, later (engineering/decisions/2026-11-08-studio-phone-editor-after-pause.md): blocking time
            attributed (React hydration ~930 ms scripting, the preview runtime ~305 ms in one task, unattributed ~620 ms;
            FCP is mostly Lantern counting ~145 modulepreloaded requests). One lever tried and NOT shipped: building the
            phone's hidden editor after a 3 s pause took ~240 ms of React work out of Lighthouse's window, but TBT moved
            -27 ms (noise), an Edit tap 1.5 s after the slide went 213 -> 733 ms, and Coach's Fix all did nothing until the
            editor mounted. Next by size: React hydration (profile what mounts before the slide), then the runtime split.
            2026-11-09 (engineering/decisions/2026-11-09-studio-react-mount-profile.md): React hydration profiled with
            a React profiling build (docs/scripts/react-mount-profile.mjs). React is ~0.9 s of the 4.0 s busy before the
            slide; half its render phase is StudioShell's own body (~270 ms, with a boot deck list indexing every saved
            deck), and ~110 ms more is first-call compilation (a production trace: V8 compile is ~145 ms of
            the hydration task and ~1.04 s before the slide). Off-screen mounts ~70 ms, tooltip wrappers
            ~25-40 ms, a forced layout ~45 ms (likely moved, not saved). Five levers ranked in the note's §4, none
            built; each needs its own A/B.
            2026-11-09, later: levers 1 and 2 built and measured (the same note §5-§7). Closed surfaces now mount on
            first open: −47 to −66 ms of render before the slide, profiled. The deck list no longer parses every saved
            deck at boot: −140 ms of CPU before the slide for an author with sixteen saved decks, nothing measurable on
            a first visit (most of the profiled 32 ms was the open deck's own first parse). Levers 3-5 remain.
decided   — 2026-10-26 (owner, PR #2913, Q1): Lighthouse 90 is NOT the goal for the Studio or the Playground. The Studio's bar stays first slide
            at or below the 2026-09-22 build (met); the Playground's bar is Lighthouse mobile 60 or better (44-57 on the CDN today); 90 stays the aim
            for the home page only, where TBT is the remaining gap. The React-free first paint is not planned. The lint gate (2913-p1) is still next.
            Earlier: the owner sets both targets. PR #2870 (warm-ups after the first slide, no false KaTeX load, the web-image
            import started early) is a first slice: 6.50 s -> 6.15 s median, and 30% less main-thread work after the
            slide. How to reach the targets is not decided: it is a "rethink startup" design, so it needs a design note
            and one question round first (CLAUDE.md, design before code).
            Preloading the engine from the HTML was tried and made the first slide later (5.97 s -> 6.38-6.52 s); the
            note's §6 has the table. Re-measure it only after a preview-first boot. Hosting (Cloudflare in front of, or
            instead of, GitHub Pages: Brotli, Early Hints, immutable caching) is the owner's call; §6 item 8.
done when — (1) Lighthouse mobile performance >= 60 on /playground/ and >= 90 on / against the deployed site, three
            runs each (the owner's 2026-10-26 bars); (2) the owner has decided whether a time budget (first slide,
            Lighthouse) joins CI. Studio startup work goes to #3644, not here.
evidence  — the note's tables re-run on the new build: first slide, requests, main-thread work before the slide by
            script, typing latency, and Lighthouse score, FCP, LCP, TBT per page.
verify    — tier 2 trio for the boot-order change; it touches every Studio load.

next (owner order, 2026-10-23) — (1) a startup time budget in CI: same-job comparison of head against base with `serve-h2.mjs` and
            `perf:startup` (adds a CI step: bring the owner the options first); (2) the preview runtime's chart-builder split (needs the
            export sign-off, dark and light renders); (3) a Lighthouse 90 boot-order redesign: start with a design note.
