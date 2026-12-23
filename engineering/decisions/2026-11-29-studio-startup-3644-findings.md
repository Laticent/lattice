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
- **Build-prepared base font URLs.** Removed per-visit tokenization of first-party palette font URLs on the experiment path. Saved phone medians were 10.88→10.72 s cold and 9.06→7.63 s warm, with three pairs. Desktop was 4.14→4.05 s cold and 3.28→2.71 s warm, with two pairs.
- **Persistent Cache Storage for a rendered preview stylesheet.** Phone cold regressed from 9.71 to 10.74 s and warm moved from 8.09 to 7.80 s. Desktop cold and warm improved from 4.31 to 4.12 s and 2.95 to 2.54 s. A corrupt digest recovered through regeneration. Archived because of the phone cold regression. This cache is separate from the one-versioned-file experiment.
- **Group the Studio as independently packaged surfaces.** An explicit client build emitted base, shell, preview, Source and Compose entry bundles at about 301, 268, 17, 257 and 221 KiB gzip respectively. These are individual JavaScript file sizes. Preview still needed the engine, iframe runtime, CSS and fonts. In two saved Compose pairs, phone cold was 10.83→9.94 s and warm 9.64→7.49 s. Desktop was 4.37→4.16 s cold and 3.05→3.05 s warm. Early preload of both editor entries reached 3.81 s on desktop cold and 7.38 s on phone reload. Both early-preloaded desktop reloads first reached the saved slide in the DOM, then changed to slide 1 and failed the readiness predicate. The broad grouping also changed strict CSP scope elsewhere in the site. Archived the broad packaging rule and early preload.
- **Hold the network profile constant and remove phone CPU throttling.** On the grouped build, cold workspace reached 11.03→4.59 s with two attempts per arm. The two 1× warm attempts showed the saved slide and then reverted to slide 1. The two 4× warm attempts completed at a median 8.30 s, with 52 KiB transferred and 5.68–6.16 s in long tasks before readiness. The 1× warm failures are correctness failures, with no readiness latency assigned. The corrected final experiment preserved the saved selection in a separate 1× smoke. That sampled configuration does not establish a general fix for the selection race.
- **Precompose a scoped default preview stylesheet at build time.** While still fetching raw palette files for exact registration checks, phone cold was 9.96→10.16 s and warm 8.86→7.12 s. Desktop cold went 4.35→3.52 s and warm 3.27→2.33 s. A separate desktop warm verification measured engine CSS work at 294→8 ms, with byte-identical linked CSS and screenshots. The extra artifact was approximately 154 KiB gzip. Warm phone longest post-ready task moved from 166 to 233 ms. The next experiment removed the redundant raw fetches on its supported path.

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

- The one-sheet arm changed three relevant stylesheet requests to one and saved 152 KiB of cold transfer in the supported case. The scoped first-party fast path covers default HD Cuoio light without panes, math, overlays, or extra styles. CSS and preview metadata matched the canonical render. A forced stylesheet 404 completed via ordinary palette registration before revealing the correct slide. An earlier sample with dropped palette metadata was discarded.
- The initial lazy gallery UI left the gallery in the emitted graph. The empty-deck starter imported its tile from the gallery, and small shared search imports traveled in the larger chunk with Fuse, stemming and intent search. The corrected build uses a shared tile, separates common search dependencies, and starts the gallery load at the first New slide click. The final emitted startup graph excludes the gallery and its intent search. Against the control, shell plus Compose went from 825,725 to 773,927 gzip bytes, about 51 KiB less. The corrected split contributed about 6 KiB of that reduction against the initial cleanup. The Compose closure contains ProseMirror and one site-side Markdown-it installation. The Source closure contains CodeMirror. The separate preview engine and iframe runtime are additional resources.
- The desktop gallery click-to-insert-control time was approximately 1.04–1.10 s in the initial cleanup and 0.34–0.40 s after the corrected split plus click-time warmup, over three paired verification runs. Each inserted a new slide. Both builds showed four starter tiles in a genuinely empty deck and inserted the title tile. New deck seeds a starter slide, so the test cleared it in Source before verifying the empty state.
- The final desktop fixture retained slide 10 and matched rendered preview screenshots pixel for pixel on cold and reload. Its iframe CSS also matched byte for byte after normalizing the local origins. Next, typing, editor switching, the blank-deck flow and first gallery insertion worked in the exercised cases. The follow-up phone pair still recorded a 368 ms long task in the first second after cold readiness and 122 ms on reload. These results leave responsiveness work open even where geometry stayed fixed.
- 292 focused Vitest tests passed across palette preparation, rendering, boot and Studio controls, Architect, search, and the gallery and empty-start controls. Site CSP verification completed. The route-budget gate flagged a stale Studio eager-JS threshold (256.6 KiB actual vs 558.4 KiB soft) and the home route at 330.5 KiB versus a 325.5 KiB ceiling. Both warnings appeared in the comparison artifacts. Route budgets were left as configured. The publication checkpoint also ran the engine microbenchmark. Its inline dispatch tier reported an invalid JSON result despite a zero process exit status. The engine benchmark baseline was left as configured.

## Remaining work

A smaller first-slide preview runtime should load every required capability before reveal. The current frame still has a 311 KiB gzipped runtime that executes during startup even on the simple saved slide. Separately, Compose needs less synchronous mount/layout work. Use the same correct-visible, editable, and first-input milestones to price each change. Preserve the canonical palette and runtime fallback, correct slide selection, and stable in-flow geometry. The draft does not adopt the historical page-owned preview architecture or change the umbrella issue's acceptance contract.

Before a merge, resolve the route checks, split reviewable changes from the experimental handoff, and measure production-default behavior against current main. Exercise richer layout and plugin cases, offline/PWA and service-worker variants, rapid input and failure paths, Gecko, WebKit and a physical iOS device. Collect a sufficient sample for both cold and reload latency tails and require independent review. This report's results describe local Chromium and include a CSS fault injection, rather than a comprehensive browser and lifecycle acceptance matrix.

## Compose checkpoint

The draft branch now also saves three changes that remove work from Compose. The comparisons in this section use the prior local candidate as their baseline. The original main baseline and the earlier startup cleanup comparison remain above.

- **Inline-editor bundle.** Compose and code-block options load an inline-editor entry shared with the staged Engine build. The pill crowding rule is shared with lint. The Engine plus Compose inline-editor dependency graph shrank from 503.5 to 338.0 KiB gzip. Phone cold transfer fell by 87–169 KiB, and both phone cold readiness samples were slower. Reload results went in different directions across the two pairs. Separately, limiting Compose CSS serialization to groups that contain relevant rules reduced observed CSS serialization calls from 1,578 to 717. The final inline styles and preview pixels matched the baseline.
- **Layout batching and directive scans.** Reset natural toolbar widths together, read them together, then apply the existing rounding and width caps. Compose also skips directive processing on prose with no HTML comment opener. The 40-slide fixture required 40 comment scans instead of 80. All 419 example decks produced identical ProseMirror documents before and after the parser change.
- **Independent first-paint prototype.** A Chromium experiment served a 7.4 KiB gzip scoped stylesheet captured from the exact saved deck, ahead of preview startup. On the phone profile, the median gap between an editable Compose and the styled pill fell from 2.26 to 0.87 s cold and from 1.88 to 0.75 s on reload over two pairs. Starting the inline-editor import early still left a gap when its result reached Compose through an effect. Using the loaded module during mount put the styled pill on the first observed editable frame in four desktop samples and one phone pair. A separate browser check changed the pill's label with preview engine requests blocked. Final pill styles and preview pixels matched. This is fixture evidence. The production path still needs theme-, mode-, and deck-correct style data with a verified fallback.

### Final paired layout and parser comparison

Both production builds used the same concurrent startup and prepared palette flags, without the independent-style fixture. The 40-slide results are medians of two pairs per profile. Layout counts cover navigation and the first second after readiness. The comparison retained the saved slide, stable title and preview geometry, and working first edit, Next, and editor switching.

| Profile and navigation | Layout passes | Compose editable | Workspace ready |
| --- | ---: | ---: | ---: |
| Phone cold | 113.5 → 34 | 6.46 → 6.88 s | 9.51 → 9.72 s |
| Phone reload | 110.5 → 30.5 | 3.84 → 4.29 s | 6.71 → 7.07 s |
| Desktop cold | 110.5 → 31 | 2.57 → 2.00 s | 4.19 → 3.22 s |
| Desktop reload | 107 → 30 | 1.30 → 1.04 s | 2.52 → 2.14 s |

One additional 100-slide desktop pair went from 232 to 31 cold layout passes. The phone cold candidate still recorded a 500 ms task in the first second after readiness. The compressed static shell and Compose JavaScript closure is about 756 KiB across 159 modules. The separately staged Engine, iframe runtime, CSS, and fonts add work. The 1-second target and the 500 ms goal remain open.

The checkpoint production build passed CSP and all five absolute route ceilings and per-PR allowances against rebuilt main. 800 focused tests and 11 Chromium browser tests passed, including desktop and phone-width toolbar stillness, layout menu behavior, and saved slide and caret restoration. Physical iOS, Gecko, WebKit, offline and service-worker coverage, and tail latency remain unverified for this checkpoint. [Follow-up navigation samples](2026-11-29-studio-startup-3644-checkpoint-samples.csv)

### Continuation plan

1. **Start with a small shared boot layer.** Restore the saved deck, slide, editor mode, and palette once. Give Preview, Compose, and Markdown Source independent entries that start together and share common dependencies. Price both transfer and module evaluation. Avoid initializing unrelated Studio features on the startup path. Keep the current in-flow preview host and measure any proposed handoff separately.
2. **Give each surface only the resources it needs.** Produce Compose inline styles and kernels from the same deck and palette inputs as Preview, so each surface can finish its first paint independently. A build prototype moved 62 KiB gzip of graph-chart code behind a separate preview entry. Measure its startup effect and verify graph navigation and first insertion before adopting the split. Preview should wait for any capabilities needed for the correct slide.
3. **Use the same readiness and input checks at each step.** Compare cold and reload on the same saved and rich decks. Require the correct unobstructed slide, final fonts, stable geometry, responsive first input, and no readiness interruption. Exercise both editor modes and measure switching. Record regressions and failures along with improvements. Treat the 1-second target and 500 ms goal as open until the supported browser and device matrix supports them.

## Handoff evidence and reproduction

The evidence archive (36.5 MB, `2026-11-29-studio-startup-3644-evidence.zip`, SHA-256 `c04a0eba7ca0282fbca723070b34f1cbd53a36d5c8ac31543baf6ee274f8eb6c`) lives outside git: binaries do not belong in the repository. The owner chose to let it go with the branch (2026-11-29, relayed by the command center); this record and the E0 baseline harness (PR 3662) replace it. While PR 3645's branch exists, `git show e3a281c2:engineering/decisions/2026-11-29-studio-startup-3644-evidence.zip > evidence.zip` recovers it. It contains the underlying captures, including 64 JSONL files with 235 records. A record can contain a cold visit and its reload. The two CSVs provide 40 earlier navigation rows and [80 Compose follow-up rows](2026-11-29-studio-startup-3644-checkpoint-samples.csv). The archive includes the probe source, patches, build and payload audits, per-case screenshots, filmstrips, traces, V8 profiles, timing summaries and test logs. `JSONL-COUNTS.txt` indexes the raw streams. `SHA256SUMS.txt` verifies the unpacked files. Retain timeouts, discarded runs and instrumentation as recorded and use the cohort methods below to select matched comparisons.

### Build and run

Use Node 24.22.3, npm 11.19.1, the lockfiles and Linux Chromium 156.0.8078.79 for comparisons with the historical benchmark. The benchmark used a two-CPU quota, local HTTP/2 with gzip and production cache headers, and Chromium launched with the repository server's SPKI pin. The desktop profile used 1440×900 with no throttling. The phone profile used 390×844, 4× CPU slowdown, 80 ms latency and 768 KiB/s in each direction. Use `CHROME_PATH` to select the benchmark browser. The hook recovery later used Chrome for Testing 159.0.8154.6 for file-based unit tests.

Use separate build directories for the source arms. From each prepared checkout, install the root and docs lockfiles and build the Engine and production site. Save each completed `docs/dist` under its arm name before building another arm. The historical route checks on some variants can fail after Astro writes the site. Keep those build log statuses with the measurements. The accepted checkpoint build passed all five route ceilings and allowances.

```sh
npm ci
npm run build
npm ci --prefix docs
ASTRO_TELEMETRY_DISABLED=1 npm run build --prefix docs

unzip -q evidence.zip -d /tmp/studio-3644-evidence
(cd /tmp/studio-3644-evidence && sha256sum --check SHA256SUMS.txt)
```

For each benchmark, run `node scripts/serve-h2.mjs <dist-path> <port>` from `docs/` for each arm. Use separate terminals and wait for the HTTP/2 server to print its listening address. The probes read the pin files from `os.tmpdir()` and include their port maps. Set `REPO` to the checkout with the installed docs Playwright package. Run the commands from the relevant extracted folder and write new output under fresh names. The historical shell wrappers contain their original workspace paths. The table gives the equivalent entry points and inputs for a new workspace.

| Recorded cohort | Build, fixture and command |
| --- | --- |
| Pinned baseline | Build `231c6685dad187a67a96731679e1d92a34aa39b1`, port 4430. Run `RUNS=8 node measure.mjs` for default Welcome HTTP and service-worker cohorts, then `RUNS=4 MODE=http DECK=saved node measure.mjs` for saved slide 10. `manifest.txt` lists the visual, tracing, CPU-only and per-rule commands. The primary baseline used legacy network throttling. |
| Baked welcome and handoff | Baseline plus `experiment/prototype.patch`, ports 4430 and 4431. Run `RUNS=2 node compare.mjs` from `experiment/`. `run-meta.txt` records the original build hashes, `CAPTURE=1` visual run and `early-action.mjs` command. The prototype renders the eligible built-in Welcome slide before the live host mounts. |
| Concurrent startup | Baseline plus `concurrent/prototype.patch`, ports 4430 and 4431. From `concurrent/`, run `RUNS=2 node compare-workspace.mjs` for Welcome and `RUNS=1 DECK=saved node compare-workspace.mjs` for the saved deck. The script sets the concurrent flag before page code. |
| Prepared font URLs and persistent Cache Storage | From `workload/`, `compare-css.mjs` toggles prepared URLs on the production-packaged concurrent build. From `sheet-cache/`, `compare-sheet-cache.mjs` toggles persistent CSS on the corresponding `prototype.patch` build. Each uses saved Compose, `RUNS=3 PROFILE=phone DECK=saved` and `RUNS=2 PROFILE=desktop DECK=saved`. `sheet-cache/method.txt` lists cache-repair and repeated-reload commands and which phone attempts were interrupted. |
| Grouped surface bundles and CPU counterfactual | Apply `sheet-cache/retained-prototype.patch` and `surface-bundles/bundle-prototype.patch` to the pinned source. See `surface-bundles/build-grouped.sh`, `prepare-parallel.mjs` and `run-bundles.sh` for the three builds, saved Compose and Source commands. `startup-invariant/method.txt` gives `compare-cpu.mjs` commands for the same grouped build at phone 4× and 1× and a separate 4× profile. |
| Build-precomposed CSS | Use `precomposed-preview/prototype.patch` and `method.txt`. Both ports serve the same production build. The harness toggles the precomposed preview flag on saved Compose. `compare-precomposed.mjs` takes `RUNS=3 PROFILE=phone DECK=saved` or `RUNS=2 PROFILE=desktop DECK=saved`. The desktop `VERIFY_SHEET=1` run records CSS and pixels. |
| One-sheet and startup cleanup | Use `startup-cleanup/measured-cleanup.patch` and `rebuild-parity.sh`. Run `run-cleanup.sh` for the original, one-sheet and cleanup arms on saved Compose, both profiles. `run-source-smoke.sh` covers Source, phone 1× and a separate 4× profile. `run-search-isolation.sh`, `run-isolation-browser-smoke.sh`, and `method.txt` identify the gallery, empty-deck, 404 fallback and true emitted-graph checks. The final narrow graph ran with the source in `startup-cleanup/prototype.patch`. |
| Compose CSS filtering and inline-editor bundle | `pill-sheet/run-comparison.sh` runs the CSS-only arm. `inline-split/run-comparison.sh` uses the earlier comparison build and the Compose bundle candidate. Both use two saved Compose pairs per profile. The `RICH=1 VERIFY_SHEET=1` desktop case includes `{SHIPPED, c2}` on slide 10 and checks actual pill color and preview pixels. The package-graph audits include the staged Engine, lint and inline-editor closures. |
| Independent Compose style, early kernels and mount | The `early-inline/` harnesses use rich saved Compose. `prepare-prototype.cjs` adopts the exact deck's captured `baseline-cold-pill.json` stylesheet in a copy of the measured build, and `prepare-mount-prototype.cjs` feeds loaded kernels into the first Compose render. Use `run.sh` with two pairs per profile for the independent sheet, `run-kernels.sh` with `HARNESS=compare-early-kernels.mjs` and two pairs per profile for the early import, then `run-mount.sh` with `HARNESS=compare-mount.mjs`, two desktop pairs and one phone pair. `prove.sh` checks editing while preview is blocked. These helpers expect the captured build's minified module shape. |
| Final Compose layout and parser | Candidate source at `585e94f4bee5764bdf1a9efeb2340c169c0a769d`. `reproduction/combined-control.patch` reconstructs the control source from `bb1d160e3ee06dd2948f4bc7a21a48d27c948664` with the inline-editor split and CSS filtering. Apply it to the separate control checkout. Both arms use concurrent startup and prepared palette flags, served on ports 4440 and 4441. Run `pre-mount/compare.mjs` as shown below. |

```sh
cd /tmp/studio-3644-evidence/pre-mount
export REPO=/workspace/lattice
export CHROME_PATH=/usr/bin/chromium
DECK=saved RICH=0 PROFILE=phone RUNS=2 MEASURE_LAYOUT=1 VERIFY_SHEET=0 node compare.mjs > resume-phone.jsonl
DECK=saved RICH=0 PROFILE=desktop RUNS=2 MEASURE_LAYOUT=1 VERIFY_SHEET=0 node compare.mjs > resume-desktop.jsonl
DECK=saved RICH=0 PROFILE=desktop SLIDES=100 RUNS=1 MEASURE_LAYOUT=1 VERIFY_SHEET=0 node compare.mjs > resume-large-deck.jsonl
DECK=saved PROFILE=phone RUNS=1 PROFILE_WARM=1 STUDIO_BENCH_ARM=baseline node compare.mjs > resume-profile.jsonl
python3 summarize.py
```

`pre-mount/summarize.py` reads the original `combined-*.jsonl` names. In a separate extracted copy, use those names for new captures when comparing with its output. `parse-work.cjs` and `parse-work.log` record the 419-deck parser comparison. The earlier layout-only harness had a stale styles request and subtracted counters that reset on navigation. Use the `combined-*` files for layout and parser conclusions. The older build logs and recorded hashes identify the actual artifacts. Several intermediate dist directories were reclaimed after testing. The archive preserves the available patch and harness evidence for those variants, and the reconstructed Compose control patch was checked against its base. Byte-for-byte rebuilds of the historical prototypes remain unverified.

### Regressions and failed approaches to retain

| Attempt | Outcome |
| --- | --- |
| Baked Welcome handoff | Desktop preview-clear cold 4.17→1.80 s, reload 2.63→2.92 s. Phone cold 8.44→4.69 s, with a readiness interruption and a 1.08 s long task. A first correct picture with an intact iframe and 0.19 px movement still failed the whole-workspace stability requirement. |
| Starting everything earlier with the old graph | The single saved pair went from 9.62→10.97 s phone cold and 7.19→9.29 s on reload. The desktop reload went 2.73→2.99 s. Welcome had gains, but transfer overlap alone was insufficient. |
| Keeping persistent composed CSS | Phone cold 9.71→10.74 s, reload 8.09→7.80 s. The corrupt cache recovered via normal regeneration. A separate third navigation reset slide 10 to slide 1 in both arms, including the one without persistent CSS. Keep the timing loss and selection failure distinct. |
| Grouping the entire site graph and preloading both editors | Grouped phone cold 10.83→9.94 s, then 10.59 s with early parallel hints. Desktop early-preloaded Compose reloads both reset to slide 1 and missed 25 s. Desktop Source reload was 2.29 s control, 2.62 s grouped and 2.56 s early preload in one pair. Broad grouping also failed the strict CSP check. |
| Removing CPU throttling as a counterfactual | Identical grouped artifacts and network, 11.03→4.59 s phone cold. Two 1× reloads reset to slide 1 and timed out at 25 s. The 4× reload median was 8.30 s with about 52 KiB transferred and 5.68–6.16 s in pre-ready long tasks. |
| Fetching precomposed CSS plus the raw registrations | Phone cold 9.96→10.16 s, reload 8.86→7.12 s. The artifact added about 154 KiB gzip, and the longest reported phone warm post-ready task grew from 166 to 233 ms. An early one-sheet variant dropped palette metadata, so its samples were excluded. The corrected scoped variant saved 152 KiB of cold transfer while keeping a verified 404 fallback. |
| Lazy gallery import alone | The static tile and search-helper imports still pulled the gallery into startup. The later emitted-graph check confirmed removal after extracting the shared tile and isolating intent search. A first gallery open took 1.04–1.10 s before click-time loading and 0.34–0.40 s afterward. |
| Filtering Compose sheet rules and reducing transfer | The CSS-only phone medians went from 9.92→11.97 s cold and 7.11→8.73 s reload in two pairs. Treat the lower CSSOM calls as less work. In the separate inline-editor bundle comparison, phone cold worsened from 8.88→10.19 s despite lower transfer. The final paired layout/parser comparison still went 9.51→9.72 s cold and 6.71→7.07 s reload on phone, with a 500 ms task after readiness. |
| Fetching kernels early | With the independent stylesheet, the early-kernel arm phone medians moved from 9.16→10.10 s cold and 6.70→6.85 s reload. Effect delivery still left the first editable frame without fully styled pills. Feeding the loaded kernel into mount fixed that visible gap in the sampled fixture. It remains a prototype. |
| Engine microbenchmark | `npm run bench` reported invalid JSON in the inline-dispatch tier even though the process exited zero. `startup-cleanup/pr-engine-bench.log` records the failure. No Engine performance baseline was updated. |

### Ranked bottlenecks and next edit

1. **Main-thread boot and evaluation through the shared Studio shell.** Fixed-network CPU scaling had the largest effect. In the pre-mount profile, the phone editor was editable at 6.62 s cold and 3.77 s reload. The shell request started at 1.73 s and 1.02 s. The warm dependency chain continued into persistence, menu, gestures and authoring code. Shell plus Compose still reaches about 756 KiB gzip before the separate preview resources. Measure module evaluation and `mount` alongside requests. Determine which dependencies are needed for the first frame or first input.
2. **Preview document construction and runtime execution.** The sampled font gate remained about 0.8 s behind the correct title with 0–3 ms font fetches. The same interval contained sampled iframe runtime and Compose work. The iframe runtime is about 311 KiB gzip and still initializes on a simple title slide. Test the 62 KiB gzip chart split on the simple and first-chart paths. Keep canonical render and style fallbacks and check the actual in-flow iframe before reveal.
3. **Compose synchronous mount and the source of first-frame inline styles.** Width batching removed most layout passes, and the parser skipped half the directive work on the 40-slide fixture. The phone readiness result still regressed. Profile the remaining pre-editable work and use the mount-time kernel experiment to test style correctness without requiring Preview to finish first. The dependency must resolve from the active deck, palette, geometry and mode.
4. **Correctness and cache-path differences on reload.** Service-worker-controlled Welcome and saved-deck title resets are separate phenomena. The near-zero-transfer reloads implicate work on the selected boot path. Instrument restoration of slide and editor selection across repeat reloads, check requests served by the worker and compare identical fixture paths before attributing latency to interception. Physical iOS, WebKit, Gecko, offline and service-worker fallbacks and latency tails remain open.

Resume at the draft PR head. First reproduce the saved 40-slide control using `pre-mount/compare.mjs` and collect a paired build with the normal production flags as a second control. Start the next edit in `docs/src/pages/studio.astro`, `docs/src/components/studio/StudioIsland.tsx`, and `docs/src/components/studio/studio-boot.ts`. Trace one saved deck, slide, edit-mode and palette restore, then start Preview, Compose and Markdown Source from independent entries with shared dependencies initialized once. Keep the Studio preview host in flow. Record both interactive correctness for the active mode and time to first switch into the other editor. Keep all existing milestones, observe one second for jank, and run two matched cold/reload pairs on both profiles before expanding to physical devices and tails. Test smaller shared boot separately from a preview capability split so the results identify which change moved readiness.
