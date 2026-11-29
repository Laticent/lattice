---
status: in-progress
summary: Integrated Studio startup measurements, bundle experiments, and remaining main-thread costs for issue 3644.
---

# Studio startup findings for #3644

This is a draft record of the integrated Chromium baseline and the startup experiments. The usable workspace remains above 1 second in the measured cohorts, and the 500 ms goal remains open. The experiment branch preserves the code and the negative results so the next change can be evaluated against the same milestones. [Umbrella issue](https://github.com/Laticent/lattice/issues/3644)

## Method

- The baseline is a production build from `231c6685dad187a67a96731679e1d92a34aa39b1`. The experiment builds used Node 24.22.3, Chromium 156.0.8078.79, local HTTP/2 with SPKI-pinned certificates, gzip, and production cache headers. The Linux runner had a two-CPU quota. Desktop was 1440×900 without throttling. Phone emulation was 390×844, 4× CPU slowdown, 80 ms of latency, and 768 KiB/s in each direction.
- A cold visit used a fresh Chromium context. Reload used the same tab and cache. The baseline tested HTTP cache and service-worker-controlled sessions separately. Most comparisons blocked service workers. Runs alternated the variant order. The saved fixture was a 40-slide Cuoio light deck on slide 10.
- Baseline **preview clear** required the expected title in a near-opaque, fitted iframe with loaded fonts and no hit-test obstruction or overlaid loader, for two animation frames. The comparison's **usable workspace** also required the active editor, live chrome, and hit-testable Next, Present, and Share controls. Mobile included working editor and preview tabs. These are separate milestones. The probes observed one additional second for movement, interruptions, and long tasks. Next, editor input, and switching editors were exercised after the timing window.
- The phase telemetry is a combination of DOM, visibility, input, and resource timing observations. Representative CSS bytes and screenshots validate what the desktop probes see. The small samples describe these comparisons and support no p95 or p99 claim. Timeouts remain incomplete and appear separately. Instrumented CPU captures are for attribution, with overlapping work excluded from exclusive-time claims.

## Baseline at the pinned main revision

Preview-clear medians, with completed visits over attempts. An HTTP-cache warm sample required a completed first visit. A service-worker warm sample required a controlled initial visit. Reloads following an incomplete cold visit were reported separately in the lab.

| Fixture and profile | Cold HTTP | HTTP-cache reload | Service-worker cold | Service-worker reload |
| --- | ---: | ---: | ---: | ---: |
| Welcome, desktop | 4.30 s (8/8) | 2.95 s (8/8) | 4.56 s (4/4) | 5.49 s (4/4) |
| Welcome, phone | 8.98 s (4/8) | 5.42 s (4/4) | 9.23 s (3/4) | 9.43 s (3/3) |
| Saved slide 10, desktop | 4.37 s (4/4) | 3.37 s (4/4) | — | — |
| Saved slide 10, phone | 8.78 s (4/4) | 5.84 s (4/4) | — | — |

On the saved phone baseline, the cold medians were 5.15 s to host, 7.34 s to iframe, 7.66 s to correct DOM, 8.53 s to the font gate, and 8.78 s to clear. On reload they were 2.52, 4.39, 4.69, 5.55, and 5.84 s. The slower service-worker welcome reloads transferred approximately zero bytes after priming. Desktop still took about 1.97 s from host to iframe on those reloads, compared with an already present frame in the baked cold welcome visits. This comparison establishes a different boot path and substantial CPU time. It does not establish a per-request service-worker penalty. None of these completed baseline samples reached 1 second.

## Experiments and dispositions

- **Early welcome preview and handoff.** The baked welcome frame reached clear in 1.80 s versus 4.17 s on desktop cold and 4.69 s versus 8.44 s on phone cold, two pairs per profile. Desktop reload regressed from 2.63 to 2.92 s. The early handoff retained the iframe document and moved it at most 0.19 px, yet obstruction probes detected a subsequent interruption and phone long tasks reached 1.08 s. The correct slide appearing earlier did not make the entire workspace usable earlier by the same amount. The draft preserves this spike for comparison. The PR checkpoint requires the explicit concurrency experiment flag for this handoff. The figures above describe the original spike.
- **Concurrent shell, active editor, and preview work.** On the welcome deck desktop workspace readiness moved from 4.80 to 4.03 s cold and 2.78 to 2.56 s warm. The phone candidate completed two cold attempts at a median 8.65 s. One of two original cold attempts completed, at 9.80 s. The completed phone warm samples were approximately 6.83 and 6.82 s. The one-pair saved-deck probe was mixed. Desktop cold improved from 4.56 to 4.16 s and reload regressed from 2.73 to 2.99 s. Phone cold and warm regressed from 9.62 to 10.97 and from 7.19 to 9.29 s. Parallel discovery can move work earlier and increase main-thread contention.
- **Build-prepared base font URLs.** Removed per-visit tokenization of first-party theme font URLs on the experiment path. Saved phone medians were 10.88→10.72 s cold and 9.06→7.63 s warm, with three pairs. Desktop was 4.14→4.05 s cold and 3.28→2.71 s warm, with two pairs.
- **Persistent Cache Storage for a rendered preview stylesheet.** Phone cold regressed from 9.71 to 10.74 s and warm moved from 8.09 to 7.80 s. Desktop cold and warm improved from 4.31 to 4.12 s and 2.95 to 2.54 s. A corrupt digest recovered through regeneration. Archived because of the phone cold regression. This cache is separate from the one-versioned-file experiment.
- **Group the Studio as independently packaged surfaces.** An explicit client build emitted base, shell, preview, Source and Compose entry bundles at about 301, 268, 17, 257 and 221 KiB gzip respectively. These are individual JavaScript file sizes. Preview still needed the engine, iframe runtime, CSS and fonts. In two saved Compose pairs, phone cold was 10.83→9.94 s and warm 9.64→7.49 s. Desktop was 4.37→4.16 s cold and 3.05→3.05 s warm. Early preload of both editor entries reached 3.81 s on desktop cold and 7.38 s on phone reload. Both early-preloaded desktop reloads first reached the saved slide in the DOM, then changed to slide 1 and failed the readiness predicate. The broad grouping also changed strict CSP scope elsewhere in the site. Archived the broad packaging rule and early preload.
- **Hold the network profile constant and remove phone CPU throttling.** On the grouped build, cold workspace reached 11.03→4.59 s with two attempts per arm. The two 1× warm attempts showed the saved slide and then reverted to slide 1. The two 4× warm attempts completed at a median 8.30 s, with 52 KiB transferred and 5.68–6.16 s in long tasks before readiness. The 1× warm failures are correctness failures, with no readiness latency assigned. The corrected final experiment preserved the saved selection in a separate 1× smoke. That sampled configuration does not establish a general fix for the selection race.
- **Precompose a scoped default preview stylesheet at build time.** While still fetching raw theme files for exact registration checks, phone cold was 9.96→10.16 s and warm 8.86→7.12 s. Desktop cold went 4.35→3.52 s and warm 3.27→2.33 s. A separate desktop warm verification measured engine CSS work at 294→8 ms, with byte-identical linked CSS and screenshots. The extra artifact was approximately 154 KiB gzip. Warm phone longest post-ready task moved from 166 to 233 ms. The next experiment removed the redundant raw fetches on its supported path.

## Latest controlled comparison

The three comparable builds shared the concurrent startup and precomposed-sheet work. The control still fetched the raw base and raw Cuoio CSS alongside the precomposed artifact. The one-sheet variant selected the versioned artifact directly. The cleanup variant added site-side Markdown-it deduplication, conditional Architect status loading, and initial gallery and settings search changes.

| Usable workspace | Control | One preview stylesheet | Plus startup cleanup |
| --- | ---: | ---: | ---: |
| Phone cold | 9.95 s | 8.66 s | 8.88 s |
| Phone reload | 6.97 s | 7.13 s | 5.88 s |
| Desktop cold | 3.43 s | 3.69 s | 3.89 s |
| Desktop reload | 2.19 s | 2.09 s | 2.21 s |

Each profile has two matched rounds. Every reload in these rounds finished faster than its initial visit. The desktop cold regressions remain part of the result. A single later phone pair compared the initial cleanup with the fully isolated gallery. Cold was 10.30→9.76 s and reload 7.47→5.60 s. This is a follow-up sample excluded from those medians. [Individual navigation samples](2026-11-29-studio-startup-3644-samples.csv)

### Lifecycle in the startup cleanup variant

Times are milliseconds from navigation. Long-task rows are durations measured through readiness or during the stated observation window. The milestones are independently aggregated and may overlap.

| Milestone | Phone cold | Phone reload | Desktop cold | Desktop reload |
| --- | ---: | ---: | ---: | ---: |
| Editor editable | 6,090 | 3,149 | 2,358 | 1,141 |
| Preview iframe present | 7,127 | 4,143 | 2,901 | 1,415 |
| Expected saved slide in DOM | 7,668 | 4,544 | 3,096 | 1,594 |
| Font gate open | 8,532 | 5,385 | 3,449 | 1,853 |
| Preview unobstructed | 8,823 | 5,766 | 3,806 | 2,176 |
| Workspace ready | 8,879 | 5,884 | 3,893 | 2,211 |
| Long-task time before readiness | 4,669 | 3,340 | 1,737 | 936 |
| Longest task in the first second after readiness | 450 | 122 | 45 | 34 |
| Wire transfer through readiness | 2,266 KiB | 52 KiB | 2,465 KiB | 52 KiB |

A warm profile with cached preview font requests completing within 0–3 ms still waited about 0.8 s between the correct title and the font gate. That interval included approximately 439 ms of sampled iframe runtime stacks and 236 ms of sampled Compose/layout stacks. The iframe reached DOMContentLoaded after the title was already present. The profile anchors the cost to runtime execution and main-thread contention. The sample counts overlap other attribution views and cannot be added to the separately measured stylesheet costs. The earlier grouped trace measured roughly 1.04 s of CSS composition and separate work in stylesheet URL normalization and Blob preparation.

### Final dependency and interaction checks

- The one-sheet arm changed three relevant stylesheet requests to one and saved 152 KiB of cold transfer in the supported case. The scoped first-party fast path covers default HD Cuoio light without panes, math, overlays, or extra styles. CSS and preview metadata matched the canonical render. A forced stylesheet 404 completed via ordinary theme registration before revealing the correct slide. An earlier sample with dropped theme metadata was discarded.
- The initial lazy gallery UI left the gallery in the emitted graph. The empty-deck starter imported its tile from the gallery, and small shared search imports traveled in the larger chunk with Fuse, stemming and intent search. The corrected build uses a shared tile, separates common search dependencies, and starts the gallery load at the first New slide click. The final emitted startup graph excludes the gallery and its intent search. Against the control, shell plus Compose went from 825,725 to 773,927 gzip bytes, about 51 KiB less. The corrected split contributed about 6 KiB of that reduction against the initial cleanup. The Compose closure contains ProseMirror and one site-side Markdown-it installation. The Source closure contains CodeMirror. The separate preview engine and iframe runtime are additional resources.
- The desktop gallery click-to-insert-control time was approximately 1.04–1.10 s in the initial cleanup and 0.34–0.40 s after the corrected split plus click-time warmup, over three paired verification runs. Each inserted a new slide. Both builds showed four starter tiles in a genuinely empty deck and inserted the title tile. New deck seeds a starter slide, so the test cleared it in Source before verifying the empty state.
- The final desktop fixture retained slide 10 and matched rendered preview screenshots pixel for pixel on cold and reload. Its iframe CSS also matched byte for byte after normalizing the local origins. Next, typing, editor switching, the blank-deck flow and first gallery insertion worked in the exercised cases. The follow-up phone pair still recorded a 368 ms long task in the first second after cold readiness and 122 ms on reload. These results leave responsiveness work open even where geometry stayed fixed.
- 292 focused Vitest tests passed across theme preparation, rendering, boot and Studio controls, Architect, search, and the gallery and empty-start controls. Site CSP verification completed. The route-budget gate flagged a stale Studio eager-JS threshold (256.6 KiB actual vs 558.4 KiB soft) and the home route at 330.5 KiB versus a 325.5 KiB ceiling. Both warnings appeared in the comparison artifacts. Route budgets were left as configured. The publication checkpoint also ran the engine microbenchmark. Its inline dispatch tier reported an invalid JSON result despite a zero process exit status. The engine benchmark baseline was left as configured.

## Remaining work

A smaller first-slide preview runtime should load every required capability before reveal. The current frame still has a 311 KiB gzipped runtime that executes during startup even on the simple saved slide. Separately, Compose needs less synchronous mount/layout work. Use the same correct-visible, editable, and first-input milestones to price each change. Preserve the canonical theme and runtime fallback, correct slide selection, and stable in-flow geometry. The draft does not adopt the historical page-owned preview architecture or change the umbrella issue's acceptance contract.

Before a merge, resolve the route checks, split reviewable changes from the experimental handoff, and measure production-default behavior against current main. Exercise richer layout and plugin cases, offline/PWA and service-worker variants, rapid input and failure paths, Gecko, WebKit and a physical iOS device. Collect a sufficient sample for both cold and reload latency tails and require independent review. This report's results describe local Chromium and include a CSS fault injection, rather than a comprehensive browser and lifecycle acceptance matrix.

## Compose checkpoint

The draft branch now also saves three changes that remove work from Compose. The comparisons in this section use the prior local candidate as their baseline. The original main baseline and the earlier startup cleanup comparison remain above.

- **Inline-editor bundle.** Compose and code-block options load an inline-editor entry shared with the staged Engine build. The pill crowding rule is shared with lint. The Engine plus Compose inline-editor dependency graph shrank from 503.5 to 338.0 KiB gzip. Phone cold transfer fell by 87–169 KiB, and both phone cold readiness samples were slower. Reload results went in different directions across the two pairs. Separately, limiting Compose CSS serialization to groups that contain relevant rules reduced observed CSS serialization calls from 1,578 to 717. The final inline styles and preview pixels matched the baseline.
- **Layout batching and directive scans.** Reset natural toolbar widths together, read them together, then apply the existing rounding and width caps. Compose also skips directive processing on prose with no HTML comment opener. The 40-slide fixture required 40 comment scans instead of 80. All 419 example decks produced identical ProseMirror documents before and after the parser change.
- **Independent first-paint prototype.** A Chromium experiment served a 7.4 KiB gzip scoped stylesheet captured from the exact saved deck, ahead of preview startup. On the phone profile, the median gap between an editable Compose and the styled pill fell from 2.26 to 0.87 s cold and from 1.88 to 0.75 s on reload over two pairs. Starting the inline-editor import early still left a gap when its result reached Compose through an effect. Using the loaded module during mount put the styled pill on the first observed editable frame in four desktop samples and one phone pair. A separate browser check changed the pill's label with preview engine requests blocked. Final pill styles and preview pixels matched. This is fixture evidence. The production path still needs theme-, mode-, and deck-correct style data with a verified fallback.

### Final paired layout and parser comparison

Both production builds used the same concurrent startup and prepared theme flags, without the independent-style fixture. The 40-slide results are medians of two pairs per profile. Layout counts cover navigation and the first second after readiness. The comparison retained the saved slide, stable title and preview geometry, and working first edit, Next, and editor switching.

| Profile and navigation | Layout passes | Compose editable | Workspace ready |
| --- | ---: | ---: | ---: |
| Phone cold | 113.5 → 34 | 6.46 → 6.88 s | 9.51 → 9.72 s |
| Phone reload | 110.5 → 30.5 | 3.84 → 4.29 s | 6.71 → 7.07 s |
| Desktop cold | 110.5 → 31 | 2.57 → 2.00 s | 4.19 → 3.22 s |
| Desktop reload | 107 → 30 | 1.30 → 1.04 s | 2.52 → 2.14 s |

One additional 100-slide desktop pair went from 232 to 31 cold layout passes. The phone cold candidate still recorded a 500 ms task in the first second after readiness. The compressed static shell and Compose JavaScript closure is about 756 KiB across 159 modules. The separately staged Engine, iframe runtime, CSS, and fonts add work. The 1-second target and the 500 ms goal remain open.

The checkpoint production build passed CSP and all five absolute route ceilings and per-PR allowances against rebuilt main. 800 focused tests and 11 Chromium browser tests passed, including desktop and phone-width toolbar stillness, layout menu behavior, and saved slide and caret restoration. Physical iOS, Gecko, WebKit, offline and service-worker coverage, and tail latency remain unverified for this checkpoint. [Follow-up navigation samples](2026-11-29-studio-startup-3644-checkpoint-samples.csv)

### Continuation plan

1. **Start with a small shared boot layer.** Restore the saved deck, slide, editor mode, and theme once. Give Preview, Compose, and Markdown Source independent entries that start together and share common dependencies. Price both transfer and module evaluation. Avoid initializing unrelated Studio features on the startup path. Keep the current in-flow preview host and measure any proposed handoff separately.
2. **Give each surface only the resources it needs.** Produce Compose inline styles and kernels from the same deck and theme inputs as Preview, so each surface can finish its first paint independently. A build prototype moved 62 KiB gzip of graph-chart code behind a separate preview entry. Measure its startup effect and verify graph navigation and first insertion before adopting the split. Preview should wait for any capabilities needed for the correct slide.
3. **Use the same readiness and input checks at each step.** Compare cold and reload on the same saved and rich decks. Require the correct unobstructed slide, final fonts, stable geometry, responsive first input, and no readiness interruption. Exercise both editor modes and measure switching. Record regressions and failures along with improvements. Treat the 1-second target and 500 ms goal as open until the supported browser and device matrix supports them.
