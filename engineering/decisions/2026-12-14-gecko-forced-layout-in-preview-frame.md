---
status: in-progress
summary: Firefox's "Layout was forced before the page was fully loaded" line on the Studio's preview frame is a Gecko bug, not our code. When a page has a ResizeObserver, Gecko's "update the rendering" step flushes layout for every document in the frame tree, and up to Firefox 161 that flush force-starts layout in a subframe that is still loading. Mozilla fixed it in Firefox 162 (Bug 2087325, landed 2026-11-05). Cost on Firefox 159: 2.2 ms once per full preview write, nothing visible. Playwright 1.65.2 ships Firefox 159; 1.66.0 ships Firefox 162, which logs no such line. The owner chose to let the line through on Firefox 161 and earlier only, so it fails #4194's console test on 162 or later (§5).
---

# Firefox: the preview frame's "Layout was forced" line is Gecko Bug 2087325

**Date:** 2026-12-14 · **Status:** in progress (§5: the owner chose option B; ships with #4201) · **Scope:** the Studio's `iframe.live`
preview frame on Firefox 161 and earlier. No product code changes. Follows #4194 and
`followups.d/4194-p2-gecko-forced-layout-in-preview-frame.md`.

## 1. The answer

Two conditions together produce the line:

1. **The parent page has a ResizeObserver.** The Studio has many (`mountLiveFrame` in
   `docs/src/playground/single-slide-render.ts` is one). Gecko's `Document::DetermineProximityToViewportAndNotifyResizeObservers`
   then runs a non-interruptible layout flush over the whole frame tree (`FlushLayoutForWholeBrowsingContextTree`).
2. **The preview frame has a document whose layout has not started yet.** Every srcdoc write makes one. The parser is
   still in `<head>`, held there by the font-gate `<script src>`, the blob stylesheet, or just because srcdoc parsing runs
   in later tasks.

Up to Firefox 161, that tree walk called `Document::FlushPendingNotifications` on each subdocument. On a document whose
pres shell has not initialized, that flushes the HTML parser's sink, and the sink calls `StartLayout(true)`, which logs
`ForcedLayoutStart` (`dom/base/nsContentSink.cpp`) with no script on the stack. That is why the line has `line: 0`, why
no recorder inside the frame ever saw a read, and why the same srcdoc on a blank page stayed quiet: a blank page has no
ResizeObserver.

Mozilla fixed it in [Bug 2087325](https://bugzilla.mozilla.org/show_bug.cgi?id=2087325), "Don't force layout
initialization of subdocuments" (changeset `2bf13d31e55e`, landed 2026-11-05). It ships in Firefox 162: the `FIREFOX_161_0_RELEASE` tag of `mozilla-release` still has the unguarded walk, and `FIREFOX_162_0_RELEASE` has the guard (#4194's session found this; I checked both tags). The walk now flushes a
subdocument's pres shell only `if (ps->DidInitialize())`.

## 2. How it was found

The Firefox profiler on Playwright's Firefox 159 (`MOZ_PROFILER_STARTUP=1`, features `js,stackwalk,markersallthreads`),
one Studio session that writes a prose deck. In the preview frame's window (`about:srcdoc`), the first flush after the
navigation is a `DoFlushPendingNotifications Layout` marker whose cause is the refresh driver's label
**"Update the rendering: Layout, content-visibility and resize observers"**. It lands while the parser is blocked on the
head's `lattice-frame-agents.js`, which runs 35 ms later. No page script is on that stack.

## 3. A/B evidence

All runs use this repo's Playwright 1.65.2 test runner, the `gecko` project and the `build:e2e` site from `main` at
`5396f13`. Its own Firefox is 159; the Firefox 162 rows drive Playwright 1.66.0's build 1586 through
`launchOptions.executablePath` (§6).

**In the Studio** (a prose deck, then four edits; "forced" is the number of `Layout was forced` lines in one run):

| Arm | Firefox | forced |
|---|---|---|
| control | 159 | 1, 3 runs in 3 |
| `window.ResizeObserver` replaced with a no-op before the app loads | 159 | **0**, 2 runs in 2 |
| engine sheet inlined (no blob `<link>`) | 159 | 1, 2 runs in 2 |
| control | **162** (Playwright 1.66.0's build 1586) | **0**, 3 runs in 3 |

**On a bare page** (one `div`, a rAF loop that dirties layout, three srcdoc writes each):

| Frame content | ResizeObserver on the parent | forced |
|---|---|---|
| blob `<link>` + slow head `<script src>` | yes | 3 of 3 |
| blob `<link>` only | yes | 3 of 3 |
| slow head script only | yes | 3 of 3 |
| neither (an inline `<style>`, two body elements) | yes | 2 of 3 |
| blob `<link>` + slow head script | **no** | **0 of 3** |

So inlining the sheet does not close the window, and a frame kept `display: none` until it loads would hide it from
the runtime's own layout reads. Moving the head's sheet and scripts to the top of `<body>` narrows it: #4194 (head
`5f77a60`) measured 9 of 9 writes forced before and 0 of 9 after on its own Firefox 159 harness, and about 1 write in 3
in the real Studio. My bare-page arm with no head script still saw 2 of 3, so the window narrows but does not close.

## 4. Was there a real cost?

Yes, but a small one. On Firefox 159 the forced start is a 2.18 ms flush (2 elements styled, an empty body laid out)
once per **full** write. The patch and restyle fast paths make no new document and pay nothing. The frame is still at
`opacity: 0` with its body unparsed, so nothing unstyled ever paints. On Firefox 162 the same window has one 0.16 ms
style-only flush and no reflow, and layout starts when the parser reaches `<body>`, as intended.

| Firefox | flush in the load window | reflow before `<body>` | console |
|---|---|---|---|
| 159 | 2.18 ms | yes (`StartLayout(true)`) | 1 line per full write |
| 162 | 0.16 ms | no | clean |

The full Firefox 162 console of the same session on `main`'s build holds only the lines #4194 already removes (the CSP
`'strict-dynamic'` note and the runtime bootstrap log) and the harness's own service-worker line. With #4194 merged and
Firefox 162 or later, the console is fully clean.

## 5. The decision: how #4194's allowance goes

#4194's `docs/e2e/console-quiet.spec.ts` lets the line through because the suite's Firefox is 159. The options:

| Option | What changes | For | Against |
|---|---|---|---|
| **A. Move the suite to Playwright 1.66.0, then delete the allowance** | `docs/package.json` and the lockfile; the `mcr.microsoft.com/playwright:v1.65.1-noble` image pins in `studio-e2e-nightly.yml` and `apt-cache-warm.yml`; Chromium 1255→1259 and WebKit 2388→2405 too | The test then pins a fully clean console with no exceptions | It touches CI jobs and moves all three browsers, so it re-baselines the whole e2e tier. That is the deps desk's line of work, not this one |
| **B. Gate the allowance on Firefox ≤ 161, and fail on 162+** | One spec file, after #4194 merges | Ships now. The line becomes a test failure the moment the suite's Firefox carries the fix, so the entry cannot outlive the bug | Until the suite moves, the `gecko` run still lets one line through |
| C. Work around it in the Studio | Product code | Quiet on Firefox 159 to 161 (and ESR users without an uplift) | #4194's head reorder already narrows the window to about 1 write in 3, and nothing closes it (§3). More would add a workaround for 2 ms and one console line on old Firefox, against a bug Mozilla has already fixed |

**Recommendation: B now, with A as the deps desk's Playwright 1.66 bump, which then deletes the gated entry.**

**Decided (owner, 2026-12-14, relayed by the command center): B.** `docs/e2e/console-quiet.spec.ts` lets the line
through only when the browser is Firefox at major version `LAST_UNFIXED_FIREFOX` (161) or lower. Measured on the
`build:e2e` site from `main` at `f33d63f`: the spec passes 5 of 5 on Firefox 159 and 5 of 5 on Firefox 162 (build 1586,
where the entry is off). With the bound lowered to 158, Firefox 159 fails the spec on the line in 2 runs of 5, so the
entry is what keeps 159 green, and 162 needs none.

## 6. Reproduce

Run the Firefox profiler on a Playwright `gecko` test with `launchOptions.env`:
`MOZ_PROFILER_STARTUP=1`, `MOZ_PROFILER_SHUTDOWN=<file>.json`,
`MOZ_PROFILER_STARTUP_FEATURES=js,stackwalk,cpu,markersallthreads,nostacksampling`, `MOZ_PROFILER_STARTUP_FILTERS=GeckoMain`.
Find the `about:srcdoc` page's `innerWindowID` in the profile's `pages`, then read that window's
`DoFlushPendingNotifications` markers and their `stack` cause in the content process's `GeckoMain` thread. To try
another Firefox, set `launchOptions.executablePath` to that build. Firefox 162 is Playwright 1.66.0's build 1586
(`npx playwright-core@1.66.0 install firefox`), and this repo's 1.65.2 test runner drives it that way
(`browser.version()` reports `162.0`).
