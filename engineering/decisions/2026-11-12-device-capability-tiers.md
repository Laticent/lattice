---
status: in-progress
summary: >
  Feybon has no idea what machine it runs on. About a dozen features each check one API on their own, nothing
  reads memory or GPU, and there is no minimum browser and no "unsupported" message. The design: one kernel reads
  the device once, before first paint, and puts it in one of three tiers. FULL is today's app. LITE keeps every
  feature but swaps the GPU-heavy visuals (the Nacre loader becomes the landing hero's pulse skeleton, backdrop
  blur becomes a solid fill), sizes worker pools from cores and memory, and keeps the local AI models off.
  UNSUPPORTED declines, out loud, naming the failed check. A System diagnostic panel in Workspace settings shows
  every signal and the reason for the tier. Declines are driven by facts the browser cannot misreport (missing
  features) or by two hardware signals that agree, using a short CPU micro-benchmark and the detect-gpu library to
  cover what Safari and Firefox do not report.
---

# Device capability tiers: detect the machine, degrade on purpose, decline out loud

## 1. What exists today (the audit)

There is **no central capability module and no degraded mode.** What exists is local and per feature:

| Area | Today | Gap |
|---|---|---|
| Worker pools | `docs/src/lib/worker-pool.js` falls back to the main thread on the first failure. Sizes are fixed or `hardwareConcurrency − 1` clamped: narration 1–4, picture encoder 1–2, PDF worker 1 with 2 slides in flight | Nothing reads memory. A 2 GB laptop gets the same pools as a 32 GB one |
| Preview iframes | `preview-pool.tsx` keeps 10 to 28 live slide iframes | No device cap; each iframe is a full document |
| GPU visuals | Nacre loader (`nacre-loader.css`, inlined again in `studio.astro`): three oversized `mix-blend-mode: screen` layers rotating forever. `backdrop-filter: blur` in the site header, chart interact, playground and one base modifier | Only `prefers-reduced-motion` is honored. On a software renderer Nacre measured 18 fps at 4K even after the 2026-10-19 fix (`2026-07-20-nacre-preview-loader.md`) |
| Local AI models | Kokoro TTS 80–330 MB, Transformers.js ~350 MB, WebLLM ~1 GB, downloaded on demand. `voice-model.js` probes a real WebGPU adapter; `architect-model.js` only checks `'gpu' in navigator` | Download decision ignores memory and disk; the two GPU checks disagree |
| Storage | IndexedDB in six stores; `storage-metrics.ts` estimates quota | Diagnostics only; nothing acts on low quota |
| Export | Capture drops to `pixelRatio 1` above 2048 px wide (`deck-export.js:1524`) | The only size-based downgrade in the app |
| Browser version | No browserslist, no build target, no "unsupported browser" UI. The app relies on `:has()` in about 45 engine CSS files with no check | An old browser gets a broken page with no explanation |
| Adaptive policy | `prefetch-engine.ts` reads Save-Data and connection type; the bake gates in `studio.astro` and `playground.astro` copy that logic inline | The only adaptive policy, and it is about the network, not the device |
| Diagnostics | Perf, Storage, Viz, Viewport and Preview-fidelity overlays on the shared `DiagnosticPanel` chassis | None reports the device itself |

Off-path defect found on the way: `ConceptGraph.astro` runs its `requestAnimationFrame` loop every frame forever, even when nothing moves. Logged in `followups.d/` with this PR, not fixed here.

## 2. What the browser will and will not tell us

The design has to start here, because the signals are uneven across browsers, and a decline built on a bad signal
turns away a capable user.

| Signal | API | Chromium | Safari | Firefox | Trust (browser columns are from vendor docs, not measured here; only Chromium was measured, below) |
|---|---|---|---|---|---|
| Memory | `navigator.deviceMemory` | Rounded to 0.25, 0.5, 1, 2, 4, 8 (capped at 8). Secure contexts only | **Absent** | **Absent** | Low: missing on two of three engines |
| CPU cores | `navigator.hardwareConcurrency` | Real count | May be clamped (privacy) | Real count, may be clamped under resist-fingerprinting | Medium |
| GPU present | WebGL `UNMASKED_RENDERER_WEBGL` | Full string | `"Apple GPU"` (masked, but always a real GPU) | Full or generalized string | **High for one fact:** a software renderer names itself (`SwiftShader`, `llvmpipe`, `Microsoft Basic Render Driver`) |
| GPU class | WebGPU `requestAdapter()` | Adapter + `isFallbackAdapter` | Recent Safari only | Behind flags on some platforms | Medium; absence means little |
| Storage | `navigator.storage.estimate()` | Quota from disk | Approximate | Approximate | Medium; enough for a "you have < N MB" warning |
| Browser features | `CSS.supports`, `typeof X` | — | — | — | **High:** a feature test cannot lie |
| Browser version | User-Agent string | Frozen / reduced | — | — | Low; never gate on it, gate on features |
| Actual speed | Long-task observer, frame timing during boot | Yes | Partial (no long-task API) | Partial | **High for what it measures**, and it is the one signal that sees thermal throttling and a busy machine |

**Measured here (2026-11-12, cloud sandbox, Playwright Chromium 153 headless):** `hardwareConcurrency` 4,
`deviceMemory` undefined (the probe page was not a secure context), WebGL renderer
`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) ...))`, no WebGPU adapter, `:has()`, relative
colors and CSS nesting all supported. Two consequences:

1. **The software-renderer test works,** and it is exactly the "no GPU" case the owner named.
2. **Our own CI and e2e browsers are software-rendered.** An automatic tier would put every e2e run in LITE and change
   the screenshots. The tier must be pinnable (`?tier=full`, and a Playwright init script that pins it), and the tests
   must cover each tier on purpose, not by accident of the runner.

**Measured on the other engines (2026-11-13, the System panel on the built Studio):**

| Engine | Graphics reads | Memory | Cores | Tier the panel showed |
|---|---|---|---|---|
| Playwright WebKit 26.0 (Linux, iPhone 15 Pro profile and a 1180 × 820 box) | `Apple GPU` | not reported | discarded as clamped (Safari UA) | Full |
| Playwright Firefox 142 (headless, 1440 × 900) | no WebGL context at all | not reported | 4 | Lite (no WebGL counts as one floor signal; 4 cores is weak) |
| Playwright Chromium (from §2's first probe) | `SwiftShader` | reported on a secure page | 4 | Lite |

**On a real iPhone (2026-11-13, the owner, Safari 26.4, the PR's preview deploy):** the System panel read Full;
graphics `Apple GPU`; memory, cores and network not reported; storage 23.5 MB used of 38.4 GB; speed test 392 units.
That confirms the WebKit row above on the real device, and gives the first real-device point for the CPU cut-offs:
a current iPhone scores 392 against the provisional LITE cut-off of 60 (the cloud sandbox scored about 250).

Three consequences for the slices still to build:

1. **WebKit always names its renderer `Apple GPU`**, even this Linux build with no GPU at all, so on WebKit the
   software-renderer test sees nothing. Harmless on a real Apple device, which always has a GPU; on WebKit the
   tier rests on the CPU probe and the boot probe.
2. **"No WebGL" is not proof of no GPU.** Headless Firefox has none, and a real Firefox user can turn WebGL off for
   privacy. As first built it was a floor signal, so such a user on a machine reporting ≤ 2 cores would have been
   DECLINED. **Fixed the same day:** no WebGL is now weak (LITE) only, and detect-gpu's tier 0 counts as a floor
   only when a WebGL context exists, because detect-gpu also returns 0 when it cannot make one.
3. The memory and core columns of §2 are now measured on all three engines, not only taken from vendor docs.

## 3. The model: three tiers, decided once, before first paint

| Tier | Who | What they get |
|---|---|---|
| **FULL** | A real GPU, enough cores and memory (or no evidence against them) | Today's app, unchanged |
| **LITE** | Software GPU, or ≤ 4 GB / ≤ 4 cores where reported, or the boot probe measured sustained long tasks | Every feature works; the costly *presentation* is swapped (§4) |
| **UNSUPPORTED** | Missing a feature the app cannot run without, or below the hardware floor in §3.1 | A full-page decline that names the failed check and what to use instead, with a small "continue anyway" link that runs the session as LITE |

**Rules that keep it honest:**

- **Absent signal is not a weak signal.** Safari reports no memory; that is "unknown", and unknown never pushes a user down a tier.
- **Hardware declines only on agreeing evidence.** A missing `:has()` is a fact and declines alone. A hardware number is a guess, so the hardware floor (§3.1) needs two independent signals to agree before it declines; one weak signal only makes LITE.
- **Measured beats guessed.** A boot probe (long tasks over the first few seconds of the Studio) can drop FULL to LITE mid-session, never the other way, and says so in a toast.
- **The user can override** (Workspace settings → Auto / Full / Lite). Auto is the default. The override never lifts UNSUPPORTED past a missing feature.
- **One place decides.** `docs/src/lib/device-profile.ts`: a pure `classify(signals) → { tier, reasons[] }` plus a `readSignals()` that touches the browser. `classify` is unit-tested over a signal table; nothing else in the app reads `deviceMemory` or the renderer string. `prefetch-engine.ts`'s network signals fold in as inputs, and the inline copies in `studio.astro` / `playground.astro` go.
- **Before first paint.** A small inline script in the page head runs the same feature list and the renderer test (the renderer string is cached after the first visit, §3.2), and sets `data-device-tier` on `<html>`. CSS reads the attribute, so the Studio shell's inline Nacre never paints on a LITE machine at all.

### 3.1 Quick, cross-browser hardware detection (the owner asked for one)

The owner wants hardware to count toward a decline, "best effort but somewhat accurate". The browser's own numbers
cannot do that alone (memory is missing on Safari and Firefox), so the profile adds two signals that work on every
engine:

1. **A CPU micro-benchmark** (about 140 ms of work, run in a Web Worker after the first slide paints and cached for a day; see §3.2): a fixed unit of typed-array
   math, a JSON round trip and string building, counted in seven 20 ms windows, median taken. It measures the thing
   we care about (how fast this browser runs our kind of JavaScript right now) and it sees what the spec numbers
   cannot: thermal throttling, battery saver, a busy machine.
   **Measured here** (Playwright Chromium 153, sandbox, CDP CPU throttling): unthrottled median 178 units, 4x
   throttle 24, 6x throttle 28. It separates a fast machine from a slow one by about 7x, and it does **not**
   separate 4x from 6x. It is a coarse gate, good for "clearly slow", useless for fine grading. The first window
   reads low (76) because the JIT is still warming, which is why it takes the median. The cut-off is calibrated in
   slice 1 against the macOS and Windows runners, and the PR records the numbers.
2. **`detect-gpu`** (pmndrs, MIT, v5.0.70): looks the WebGL renderer string up in a table of measured GPU frame
   rates and returns tier 0–3. Tier 0 means no WebGL, a blocklisted GPU, or under 15 fps. It ranks real GPUs (an
   old integrated chip versus a discrete card), which our own software-renderer test cannot. Two costs: its
   benchmark tables must be **self-hosted** (it defaults to unpkg, and the app has no CDN dependency), and they were
   last published 2025-02, so a GPU newer than that is unknown and the library falls back to a guess. It loads
   lazily after first paint; the pre-paint script uses only our renderer-string test.

No library is needed for browser version: feature tests are exact, and a UA parser (`bowser`, `ua-parser-js`) would
only add a less reliable second answer. The System panel shows the UA-derived name for humans; nothing decides on it.

**The floor.** Decline when the browser lacks a required feature (§6), **or** when two hardware signals agree:

| Signal | Weak (counts toward LITE) | Floor (counts toward decline) |
|---|---|---|
| GPU | no WebGL, a software renderer, or `detect-gpu` tier 1 | `detect-gpu` tier 0 for a real (not software) chip that has a WebGL context |
| Memory (Chromium only) | ≤ 4 GB | ≤ 1 GB |
| Cores (not Safari) | ≤ 4 | ≤ 2 |
| Micro-benchmark | below the LITE cut-off | below the floor cut-off (calibrated in slice 1) |

One weak signal makes LITE (the owner's threshold, 2026-11-12). Two floor signals make UNSUPPORTED, with the
"continue anyway" link. The floor column is a proposal; the owner sets the final numbers on the PR.

### 3.2 What detection costs at load (measured 2026-11-12)

Playwright Chromium 153 in the cloud sandbox, fresh page per run, median of 5:

| Step | CPU x1 | CPU x4 (CDP throttle) | Where it runs |
|---|---|---|---|
| Feature tests (`CSS.supports`, `typeof`) | 0.2 ms | 0.7 ms | Pre-paint, main thread |
| WebGL renderer read (make a context, read, release) | 7.4 ms (first run 19.9) | 21.4 ms (first run 27.9) | Pre-paint on the FIRST visit only; later visits read the cached string |
| CPU probe (7 × 20 ms windows) | 140.5 ms | 142.8 ms | A Web Worker, after the first slide paints, at most once a day |
| `detect-gpu` | 3.3 KB gzipped code + one vendor table, 2–14 KB gzipped | — | After first paint, async fetch from our own origin |

The probe takes a fixed ~140 ms on every machine by design (it counts work in fixed windows), so it can never go on
the main thread at boot. In a worker it measures the same JavaScript engine without blocking a frame. Until its first
result lands, the CPU signal is `null` (unknown), which by the rules in §3 never lowers the tier. A slow result found
later drops FULL to LITE with a toast, the same path the boot probe uses.

**Load cost after this change:** under 1 ms on a returning visit (feature tests plus a cached renderer string), and
about 7–28 ms once, on the first visit, for the WebGL read. A real GPU's first context can cost more than SwiftShader's
(driver start-up); that is **UNVERIFIED** until the macOS and Windows runners measure it.

### 3.3 Slice 1b, as built (2026-11-13): saved before paint, decided after the first slide

§3's "before first paint" detector does not fit: the Studio's HTML sat about 254 bytes under its route-budget ceiling
(249,037 of 249,291), and the feature tests plus the WebGL read are several hundred bytes even minified. Raising the
ceiling is the owner's call, so the slice splits the work instead:

- **Before paint, a saved value.** One line in the Studio's inline boot script applies a `?tier=` pin or the tier the
  PREVIOUS visit decided (`feybon-device-tier` in localStorage), and ignores anything that is not a known tier. It ships
  compressed; its explanation, and one existing comment block from the same script, moved to an Astro comment that does
  not ship. Net Studio HTML: **−320 bytes** (240,268 → 239,948 in the e2e build).
- **After the first slide, the decision.** `lib/device-tier.ts`, started from `studio-warm.ts` (a chunk that already
  loads after the first slide and a quiet moment, so it adds no eager JS), reads the signals, classifies, sets the
  attribute, and saves the tier for the next visit. A pin is shown but never saved. The CPU probe runs in a module
  worker (`cpu-probe.worker.ts`) at most once a day; its score is cached in `feybon-device-cpu`, and the System panel
  reads the same cached score.
- **When the probe does not run.** Under Save-Data there is no probe at all: the worker's chunk is never fetched,
  the CPU stays unknown, and unknown never lowers the tier. In a hidden tab the probe waits until the page is shown,
  and a run during which the page was hidden at ANY point is thrown away, because a throttled background tab would
  read the machine as slow and that low score would be saved for a day (raised by the card grader, 2026-11-13). Until
  the probe answers, the page shows the lower of the saved tier and the tier the other signals give, and saves nothing
  (found by the independent review): a device LITE only by its CPU never flashes or saves FULL while re-measuring.
- **The cost:** a device's FIRST visit paints FULL until the tier is decided, then switches if it is LITE. Every later
  visit paints the right tier from the first frame. One thing does not wait for that switch, because it cannot be undone
  cheaply: the baked finish glows, about 60 MB on the welcome slide (#4590). The slide frame asks the page before its first bake
  (`hostAllows` in `lib/runtime/glow-bake-lazy.mjs`, the preview runtime only, answered by `device-gate.ts` in the Studio and the
  Playground). With no tier yet, the question starts the decision right after the first slide, before `studio-warm.ts`
  would, and the bake waits for the signals and the GPU rank. The CPU probe still waits for the pause and the boot probe for
  its window, so a device that only one of those two finds LITE bakes on its first visit. If the owner raises the Studio's HTML ceiling, a pre-paint WebGL read
  can close the first-visit gap.

### 3.4 The GPU rank and the boot probe, as built (2026-11-13)

Both feed `classify()` through `startDeviceTier` (`lib/device-tier.ts`), which now takes three late measurements, the CPU
probe, the GPU rank and the boot probe, and applies again as each lands. Each only adds evidence. A drop from FULL to
LITE after the first paint shows a toast ("Feybon switched to Lite mode to stay smooth." plus the reason); a `?tier=` pin
is never dropped or toasted.

- **GPU rank** (`docs/src/lib/gpu-rank.ts`). detect-gpu 5.0.70 gets the renderer string we already read, so it makes no
  second WebGL context. Safari's masked "Apple GPU" is the exception: on an iPhone or iPad detect-gpu reads it with its own
  context to tell Apple chips apart; on a Mac it is not asked at all, because that path makes a high-performance context
  (which may wake a discrete GPU) only to answer FALLBACK (found by the independent review).
  BENCHMARK and BLOCKLISTED give the tier; FALLBACK (a GPU the 2025-02 tables do not know) and no WebGL give null, and
  null never lowers the tier.
- **Self-hosted tables** (`docs/src/lib/gpu-rank-tables.ts`). `import.meta.glob(…, { query: '?url' })` copies the 12
  tables into the build as hashed assets; detect-gpu's `loadBenchmarks` fetches the one its vendor needs from our
  origin. The library and its loader are a lazy chunk that loads only when there is a renderer and no Save-Data.
  The library and the table URLs sit in that one chunk, because a first visit's glow waits for the rank: as three scripts
  they cost two more round trips before the table (measured on a slow line for #4598, 2026-12-27).
  `e2e/gpu-rank.spec.ts` stubs the renderer (an NVIDIA chip on Chromium, "Apple GPU" on WebKit), waits for the table
  request, checks its origin and the panel's "GPU rank" row, and checks that nothing goes to unpkg. With WebGL off, the
  library does not load at all.
- **Boot probe** (`docs/src/lib/boot-probe.ts`). It sums the blocking time of long tasks (each task's time past 50 ms)
  that start in the first 10 s after navigation, buffered from navigation start, and calls the boot slow at 2 s or more.
  It always waits at least one task before answering: a buffered observer delivers its backlog in a later task, so a probe
  started after the window used to read every boot as fast (the review measured it in Chromium).
  Measured on the Studio (Chromium 153, sandbox, 3 runs each): 461 to 606 ms at CPU x1, 3.3 to 3.6 s at x4, about 5.0 s
  at x6. Driven on the built Studio, the System panel lists "Feybon fell behind while starting up." at x6 and not at
  x1. Safari and Firefox have no long-task API, so the probe answers null there.
- **System panel.** It merges the app's GPU rank and boot result into its own reading and follows later changes. The
  "GPU rank" row (§5.1) always shows: `Tier N of 3`, or why there is no rank: "Not measured yet", "Unknown: detect-gpu couldn't rank
  this chip", "Not ranked: software renderer" or "Not ranked: no WebGL" (`gpuRank` on the tier state). It used to
  appear only once a rank existed. On the owner's iPhone (Safari 26.4, 2026-11-13) the panel showed Full, every required
  feature supported and a 515-unit speed test, but no GPU rank row, and the screenshot could not say whether detect-gpu
  had answered.
- **Real device, after the row change** (the owner's iPhone, iOS Chrome and iOS Firefox, both WebKit, 2026-11-13): Tier
  Full, **GPU rank Tier 3 of 3**, every required feature supported, speed tests of 522 and 526 units. So detect-gpu does
  rank a real Apple GPU through its own-context path, from our self-hosted tables. The same screens read "Unknown
  browser": iOS browsers carry `CriOS/`, `FxiOS/` or `EdgiOS/` and no `Version/`, so `browserName` now matches those
  tokens first ("Chrome 141 (iOS)").
- **Not verified here.** The toast needs a FULL device that boots slowly; the sandbox is LITE before the probe runs (a
  software renderer). Unit tests drive it with injected results. A real GPU's rank from the real tables is
  **UNVERIFIED** on a desktop GPU; a real Apple GPU ranked Tier 3 of 3 on the owner's iPhone (below).


## 4. What LITE changes

Ordered by how much each saves on a weak machine.

| Surface | FULL | LITE | Why |
|---|---|---|---|
| Studio preview loader (`DeckPreview`, the `studio.astro` shell) | Nacre | The landing hero's skeleton: `.live-host:not(.is-live)::after`, one gradient pulse (`landing.css`) | Nacre is three blended full-box layers composited every frame; the pulse is one layer. This is the owner's example |
| Underpainting (image-loading brushwork, `lib/core/image-painting.js`) | Animated band | Static | Same reason |
| `backdrop-filter: blur` (header, chart interact, playground) | Blur | Opaque surface token | Backdrop blur re-samples what is behind it every frame it scrolls |
| Preview iframe pool (`preview-pool.tsx`) | 10–28 slots | 6–12 | Each slot is a full document in memory |
| Worker pools (encoder, narration, PDF in-flight) | cores − 1, current caps | 1 worker, 1 PDF slide in flight | Memory more than CPU: one 4K bitmap is about 33 MB |
| Local AI models (Kokoro, Transformers.js, WebLLM) | Offered | Hidden; hosted voice only | 80 MB to 1 GB downloads on a machine that cannot hold them |
| Idle prefetch (`studio-warm.ts`) | Compose, Present, reading view, Fabricate | Off; panels load on first open | Prefetch is CPU and memory spent on a guess |
| Anima / motion | Author's tier | `legible` tier, the same floor `prefers-reduced-motion` uses | The kernel already has the tier |

LITE is a change to what the app shows and how fast it works, **never to what it exports.** A deck exported on a
LITE machine is byte-for-byte the one a FULL machine exports. Export work may run slower on LITE (one worker, one
slide in flight), but capture resolution, fonts and encoders do not change, so no tier ever needs the QUALITY BAR's
export sign-off.

### 4.1 Slice 3, as built (2026-11-13): LITE visuals

Everything keys on `html[data-device-tier="lite"]`, which the Studio's boot script sets before paint from the saved
tier (or a `?tier=` pin) and `lib/device-tier.ts` sets again once it decides (§3.3). CSS alone does the swap, so the
markup, the hand-off and the tests that drive them are the same in both tiers.

- **Loader.** `nacre-loader.css` and the shell copy in `studio.astro` (`SHELL_NACRE_CSS`) both paint the loader box with
  the landing skeleton's gradient (`landing.css`, `.live-host:not(.is-live)::after`) and pulse it with the same 1.4 s
  keyframes, renamed `nacre-lite-pulse` so the island's chunk carries its own. The core, the three layers, the vignette
  and the grain get `display: none`, so their compositor layers are never made. The pulse stops under
  `prefers-reduced-motion`, and on `is-done` the box fades as before. `nacre-loader.test.ts` holds the two copies
  together. The shell copy adds 773 bytes of raw Studio HTML.
- **Underpainting.** The two Studio live builders (`single-slide-render.ts`, the Present stage window) write
  `data-feybon-live-media="still"` on LITE, through `docs/src/lib/live-media-attr.ts`. The runtime
  (`holdsStill` in `lib/core/image-painting.js`) then lays the canvas down at once (the `"again"` state, no sweep)
  and adds no brush span, so nothing drifts. It is not the muted failed-picture "still" state, because the picture
  is still coming, and it fades away on load as before. This lives in the runtime and not in `base.modifiers.css`,
  because the engine's CSS packer scopes every selector to the slide, and a rule keyed on the frame's `<html>` packs
  to a selector that never matches (`css-scope.test.js` caught the first attempt). Exports never set the attribute.
- **Backdrop blur.** Two rules in `landing.css` turn `backdrop-filter` and `-webkit-backdrop-filter` off for every
  element in the app under LITE (`!important`, because the Vetrina tour stage sets its blur inline). They are two rules
  with different selectors on purpose: written together, the CSS minifier kept only the prefixed property, and written
  alone it dropped the prefix Safari before 18 reads. The site header and the chart popover turn opaque
  (`var(--bg)`) in their own stylesheets. The Tailwind `backdrop-blur` pills and overlays keep their fills, which
  are 85% to 96% opaque and read cleanly without the blur.
- **Not changed.** The docs and landing pages carry no tier, so they keep their blur on every device. The Playground
  gets the tier from slice 5's gate (§6.1), and with it the LITE backdrop rule. The `logo-plate` base modifier's blur is slide
  CSS inside the frame and reaches exports, so it stays (§4: no tier changes an exported file).
- **Verified.** `e2e/lite-visuals.spec.ts` pins each tier on all six Playwright projects and reads the computed loader,
  the probe element's backdrop filter and the slide frame's attribute. The screenshots at 1440, 820 and 390 px in both
  tiers are in the PR.


### 4.2 Slice 4, as built (2026-11-13): LITE resources

`docs/src/lib/device-lite.js` reads `html[data-device-tier]` at the moment of use (`isLiteDevice`) and holds §4's
numbers (`LITE`). It is plain JS because Node-run unit tests import the export pools directly. Each site takes the tier
as an argument with that read as the default, so its tests pass the tier in and never read the runner's machine.

| Site | FULL | LITE | Where |
|---|---|---|---|
| Picture encoders (every export) | cores − 1, at most 2 | 1 | `poolSize` in `picture-encoder-pool.js` |
| Narration packers | cores − 1, at most 4 | 1 | `packPoolSize` in `narration-pack-pool.js` |
| PDF and PowerPoint photo lanes | 2 slides queued on the worker | 1 | `exportInFlight` in `device-lite.js`, read by `deck-export.js` |
| Slide pictures held while one is photographed (PowerPoint, LibreOffice, image set; printing holds 3 everywhere) | 3; 1 where the browser does not report its memory (Safari, Firefox) | 1 | `picturesHeld` in `photograph-ahead.js` (`LITE.exportInFlight`) |
| Preview iframe pool | floor 10, ceiling 28 | floor 6, ceiling 12 (a host's lower numbers win), plus one spare frame in a grid that mixes tile shapes | `tierSlotCaps`, `slotRoom` in `preview-pool.tsx` |
| Idle prefetch | Compose, Present, reading view, KaTeX, diagrams, Fabricate, fonts, a Library restore | the clip notice, Hide/Show and backup only | `startStudioWarmUp` in `studio-warm.ts` |
| On-device voice (Kokoro) | offered on a desktop | unsupported, as on a phone; never filled as the default voice; hosted voices only | `kokoroSupported` in `voice-model.js`, `canRunKokoro` in `model-selection.js` |
| On-device chat (WebLLM, Transformers.js) | offered | shown, disabled, with the reason | `OnDeviceTier.tsx` |

- **Shown, not hidden.** §4 said "hidden" for the local models. The chat models stay listed and disabled with
  "Off in Lite mode", so a person sees why and can switch the tier in the setting slice 5 adds. The browser's built-in
  model downloads nothing and stays available.
- **The preview ceiling of 12** still covers the biggest grid measured (12 tiles at 1920×1200), so tiles on screen keep
  their frames there. A bigger grid on a LITE device starves its least-recently-seen tiles; that is the trade. A pool
  watches the attribute, so a drop to LITE mid-session re-renders it and its next pass gives back the free frames above
  12 (13 while its grid mixes tile shapes, below), from the end of its list (a slot's place is its React identity), as tiles leave.
- **One spare frame past the ceiling, in a mixed grid (owner, 2026-11-22).** A pool holds one frame more than its
  ceiling (`SHAPE_SPARE` in `preview-pool.tsx`) while it holds tiles of more than one shape: a Mermaid tile needs a
  document with the diagram runtime, a plain tile does not, and moving a frame between the two is a full `srcdoc` write.
  The Add slide gallery puts 12 plain tiles on screen at 1440×900 and holds one Mermaid tile. At a ceiling of exactly 12
  the twelfth plain tile took the Mermaid frame, and the Mermaid tile rewrote a plain one, on every reopen, with no bound
  (MR-3 under `?tier=lite`: 31 steals in 12 runs, about two documents per reopen, each permanent on WebKit). With the
  spare: 0 steals, and the document count flat across reopens in 12 of 12 runs. The spare is not one more tile on
  screen: the pool's reported `capacity` stays the ceiling. A frame is STALE when no tile has its LOOK (palette, mode,
  palette, and the host's deck-wide CSS, as the overview's) any more: a look change leaves every free frame stale, and the pool reuses stale frames before it grows
  (growing past them doubled a one-shape grid on FULL, 10 frames to 20). Staleness is never read from which tiles are
  registered, because a filter or a remounted panel unregisters the Mermaid tile for a while, and calling its frame
  stale then cost a new frame on every round trip (both found by the checker). With NO tile registered (a search that
  matches nothing renders an empty state), staleness is judged by the last looks the grid had: the empty set called
  every frame stale and trimmed the spare on every empty-search bounce (found by #3441's card grader). Whether a tile's CSS is the deck's or its
  own is the HOST's word too (`PreviewPool tileCss`, passed only by the Add slide gallery), not inferred from the tiles:
  inferring it turned the gallery's CSS deck-wide whenever a filter hid its local layout, and its frame was made and
  destroyed on every round trip (found by #3441's card grader). So a one-shape grid never uses the
  spare, and a grid that once mixed shapes keeps it until a look change retires it. It applies on every tier and to a
  host's own `maxSlots` too, and never passes `HARD_MAX_SLOTS`.
- **A pass when the surface stops moving (2026-11-27, #3441).** Which tiles hold a frame is decided by what is on screen,
  measured against the viewport. The Add slide gallery slides up from the bottom on a phone and zooms from 95% on a
  desktop, both with a transform, so no scroll, resize or observer reports the move. A reopen's pass landed mid-slide,
  saw the lower tiles as off screen and gave their frames away, and no pass ran once the sheet stopped: at 390×844 on
  LITE, 2 of the 6 tiles on screen stayed blank after every reopen (1 before the spare frame above). The pool now runs a
  pass when an animation or transition ends on an ancestor of its frame layer. Held by MR-8
  (`gallery-preview-metamorphic.spec.ts`), which plays the page's animations at a fifth of their speed so the slide
  always outlasts the pass: without the fix, 3 of 3 runs red at LITE on the phone width.
- **A voice picked before.** The independent review found that `canRunKokoro`, which fills an unset voice, still said
  yes on a LITE desktop, so read-aloud got a Kokoro voice it could not run. It now says no, and a Kokoro voice picked on an
  earlier FULL visit reads as unavailable with "On-device voice is off in Lite mode" in the voice settings, never a
  silent fallback to another voice (the model spine's rule).
- **A running pool keeps its size.** The shared export pools end 10 s after their last job, so the next export after a
  mid-session drop to LITE starts at the LITE size.
- **Same bytes.** Fewer workers and a shorter queue change when work runs, not what it writes: the PDF worker writes
  slides in index order, and each picture's bytes come from the same writer. `e2e/export-tier-bytes.spec.ts` exports
  one deck from `?tier=full` and `?tier=lite`, through the default writer and the photo lane, and compares the files
  byte for byte with only the clock-stamped dates and file ID masked. The PowerPoint is compared too: every zip entry by
  its uncompressed CRC and size, except `docProps/core.xml`, which holds the export dates.
- **No speed claim.** On FULL nothing changes; on LITE the work is slower by design and uses less memory. So HARD RULE
  #19's bench does not apply, and no path is claimed faster.


## 5. The System diagnostic panel

A sixth overlay on the existing `DiagnosticPanel` chassis, toggled under Workspace settings → Diagnostics as
"System", with `?system` as its URL parameter like the others. It shows:

- **Tier** and the reasons, in plain words ("Lite, because the browser draws with a software renderer (SwiftShader)").
- **Browser:** engine and version, from feature tests and `userAgentData` where present.
- **CPU:** cores as reported, and "clamped by the browser" on Safari.
- **Memory:** as reported, or "not reported by this browser".
- **GPU:** renderer string, software or hardware, WebGPU adapter yes/no.
- **Storage:** used and quota, persistent or not (reuses `storage-metrics.ts`).
- **Network:** connection type, Save-Data.
- **Preferences:** reduced motion, reduced data, the user's tier override.
- **Feature checklist:** each required feature, pass or fail.
- **Copy report** button: the whole panel as text, for a bug report.

### 5.1 As built (2026-11-13, slice 2)

`docs/src/components/site/SystemOverlayPanel.tsx` draws the rows that `docs/src/lib/system-report.ts` builds; the wording
and the status rules (green / amber / red, gray for a value the browser does not report) live in that pure module
under unit tests. The panel shows a short graphics name (`SwiftShader (software)`) and the copied report keeps the
full renderer string. The speed test runs only on a click, because it pauses the page for about 140 ms (§3.2). The
"GPU rank" row appears once `detect-gpu` has ranked the GPU (§3.4). Until slice 5, the panel shows the tier the device
WOULD get; nothing in the app acts on it yet.

**Bytes.** The first cut mounted the panel as its own eager island and CI's route budget failed it (home eager JS
315.8 KB over a 313.2 KB ceiling, Studio HTML 243.5 KB over 243.4 KB). It now follows `PerfOverlay.tsx`: the eager
gate (`SystemOverlay.tsx`) only reads the pref, and the panel with the profile and report code is a lazy chunk that
loads on the first switch-on. The gate shares the Storage overlay's island (`SiteDiagnostics.tsx`), so no page
carries an extra island tag. Local production build after the fix: home eager JS 311.2 KB, Studio HTML 243.2 KB,
every route under its ceiling; with the panel off the Studio requests no `SystemOverlayPanel` chunk, and `?system`
requests exactly one.

**Opaque panel (2026-11-13).** On Playwright WebKit with the iPhone 15 Pro profile (Linux, not a real iPhone) the slide's text read through every diagnostic
panel: the shared chassis (`diagnostic-overlay.tsx`) was `bg-popover/95` with `backdrop-blur-sm`, and WebKit does
not apply a backdrop filter to an iframe beneath it, so the 5% of slide that showed through stayed sharp. The
Storage overlay had the same bleed on `main`. The chassis is now opaque with no backdrop filter, on all six overlays;
`system-panel.spec.ts` asserts the computed background is an alpha-free `rgb()`.

Driven on the real Studio (`npm run dev`, Playwright Chromium 153, 390 and 1440 px): the sandbox reads as Lite
(software renderer, 4 cores), "Run speed test" turned "Not run yet" into "248 units", "Copy report" put the full report
on the clipboard, and both buttons stay on screen at 390 × 844.

## 6. The decline screen

Full page, in the site's own chrome, no app behind it. It says what failed and what to do, without apology
padding:

> **Feybon can't run well in this browser.**
> It needs CSS `:has()`, which this browser doesn't support. Use a current Chrome, Edge, Safari or Firefox.
> [Copy system report]

The required-feature list (the decline set) is short and comes from what actually breaks, verified by disabling each
one in a real browser before it joins the list: module workers, IndexedDB, CSS `:has()`, container queries,
`structuredClone`, and the ES level the build emits. Anything with a working fallback today (OffscreenCanvas,
CompressionStream, relative colors, `requestIdleCallback`) is **not** on it.

### 6.1 Slice 5, as built (2026-11-13): the decline screen, "continue anyway" and the setting

- **The gate** (`docs/src/lib/device-gate.ts`) is the eager half: it watches `html[data-device-tier]`, loads the screen
  (`decline-screen.ts`, a lazy chunk) when the tier reads "unsupported", and removes it when the tier moves off. On the
  Studio it starts from the island's module, so the Studio's HTML gains nothing; on the Playground it is a page script that
  also applies a pin or the saved tier and starts the decision once the page is idle. Present runs inside the Studio.
  `ensureDeviceTier()` starts the runtime once per page, whoever asks first (the Studio's warm-up, the Playground's gate,
  the screen when a saved decline paints before either, or the Performance mode setting).
- **Focus and `inert`.** The screen makes inert only what was not inert already, makes anything added to `<body>` while it
  shows inert too (a toast, a portal), gives back only what it set, and returns focus to where it was.
- **The screen** is plain DOM in the site's tokens and fonts, over everything (`z-index` at the top of the range), with
  the app beneath made `inert` and focus on its heading. It names the failed checks ("It needs CSS :has(), which this
  browser doesn't support."), or the hardware floors that agreed, and says what to do. "Copy system report" copies the
  System panel's report.
- **"Continue anyway"** writes `feybon-device-continue` to sessionStorage, so the rest of this tab's session runs as
  LITE, a reload included, under a one-line banner that stays up (§7.2). sessionStorage is per tab, so a second tab
  declines again. The saved tier stays "unsupported", so the next visit declines from its first paint. It also gets past
  a pinned `?tier=unsupported`, which is how the screen is tested. The runtime clears the flag once the browser is no longer
  declined, and the banner goes with it.
- **When a decline is decided** (`apply` in `device-tier.ts`, reworked after the independent review of this slice):
  - Until the CPU score and the GPU rank have both answered, the page shows the lower of the saved tier and the signal
    tier, and saves nothing, except a missing feature, which is a fact and is saved at once.
  - A probe that cannot run keeps a saved LITE but not a saved decline. A decline the signals alone do not support lifts;
    before the fix it stayed up for good under Save-Data.
  - A decline that is new when the measurements land (the page was already in use) holds this visit at LITE and is saved,
    so the next visit declines from its first paint. A screen never appears over live work.
- **The setting** (Workspace settings, General, "Performance mode": Auto, Full, Lite) writes
  `feybon-device-tier-override`, and `setTierOverride` applies it at once with the signals already measured, with no
  toast. It picks FULL or LITE; a missing feature still declines (classify's rule), and the notice says so.
- **The required-feature list is the one from slice 1** (module workers, IndexedDB, `:has()`, container queries,
  `structuredClone`). Verifying each by switching it off in a real browser to see what breaks (§6) is still open; the e2e
  switches `:has()` off in the page's `CSS.supports` and checks the screen names it.
- **Verified.** `e2e/decline-screen.spec.ts` on all six projects (the tablet width from the WebKit tablet profile): a
  pinned decline, continue anyway, the banner across a reload, `:has()` switched off unpinned, no decline unpinned on a
  supported browser, the Playground, and the setting. Screenshots at 1440, 820 and 390 px, dark and light, are in the PR.

### 6.2 The landing page's old-browser notice (2026-11-15)

The owner widened §7.3 for the landing page: "Old browsers just don't have the features we need and they are inherently
insecure. We are not able to serve people with these browsers faithfully, so we just need to let them know, be honest with
them and ask them to upgrade." Docs pages still carry nothing. Two follow-up decisions the same day: the notice states
versions and how to update, and it looks like the site, not like an error page.

- **The floor (owner's pick).** Chrome and Edge 111, Safari 16.4 (iOS 16.4 for every iPhone and iPad browser), Firefox
  128, Samsung Internet 22, Opera 97, all from 2023 or later (Firefox 128 is July 2024 and an extended-support release). It
  is the site's CSS framework's floor: Tailwind 4 needs `color-mix()` (Chrome 111) and `@property` (Safari 16.4, Firefox 128).
  Feybon's own needs (`:has()` at Chrome 105 / Safari 15.4 / Firefox 121, container queries at Safari 16.0, `structuredClone`)
  sit below it. The rejected option kept that lower floor and let readers into a gap where the site's styling breaks. The
  versions are vendor and Tailwind documentation, not measured here: no engine older than the current Playwright builds was run.
- **Features decide, versions only speak.** Two probes joined `FEATURE_PROBES`, `colorMix` and `registerProperty`, so the
  tests line up with the table. `OLD_BROWSER_FEATURES` is every required feature but Workers and IndexedDB, which a current
  browser can have switched off for privacy; the Studio declines on all seven. The versions live in `browser-floor.ts` with
  each browser's update steps and its vendor's update page (every link checked on 2026-11-15). The notice reads the user agent
  only to word its advice: "You have Safari 15.6. Feybon needs Safari 16.4 or newer", then the steps. A user agent it can't
  read, or one that claims a new enough version, gets the general advice instead of a contradiction. Windows 7 and 8 get
  their own line: Chrome and Edge stopped at 109 there and Firefox at 115, so no browser on them reaches the floor.
- **One list, four readers.** The landing page's inline check, the notice, the Studio's decline screen (`declineWords` now
  names the versions) and the docs' "Supported browsers" table in `getting-started.md` all read `device-profile.ts` and
  `browser-floor.ts`; a unit test holds the docs table to the list.
- **The look (owner's pick, "B").** The landing page stays visible behind the notice, blurred (`filter: blur`, with its
  `-webkit-` twin) under a veil in the palette's background and a faint accent glow. A card in the site's own type (the
  display face for the headline and the version strip, the mono face for the eyebrow and caption, the accent for the
  button) holds one real slide, the landing page's hero waterfall rendered by the engine to a 32 KB JPEG per mode
  (`docs/public/old-browser/hero-{light,dark}.jpg`), with "Feybon turns a few lines of plain text into slides like this
  one." On screens 980 px and wider the slide sits beside the words, so the card fits 1440 x 900 without scrolling.
  Rejected: A (the same card without the slide), which shows less of what the reader is missing, and C (a full editorial
  page with a slideshow), which costs the most and has the most to break in an old browser. To re-render the slide after
  the hero changes: `feybon <deck>.md <out>.png` on the hero source with `palette: cuoio` and `color-mode: light|dark`, then
  `convert <png> -resize 1120x -strip -interlace JPEG -quality 82 <jpg>`.
- **Semantic and readable (owner's ask, same day).** The notice is an `alertdialog` (`aria-modal`), named by its `h1`
  and described by its lead, so a screen reader announces both as it opens. Inside, an `article` holds a `header` (eyebrow,
  heading, lead), a `figure` (the slide, with alt text that says what the chart shows), a `section` titled by an `h2` "How
  to update" (the versions as a `dl` of "You have" / "Feybon needs", a one-line note, the steps as an `ol`, one action per
  step, and the links), and a `footer` (the security line; the feature names behind a collapsed `details` "Technical
  details", so the jargon is there for whoever wants it; and "Continue anyway" after the sentence that says what it costs:
  "parts of the site may not work"). The `article` keeps the header and footer from reading as the page's own banner and
  footer landmarks. A link that opens a new tab says so to a screen reader. Every control has a visible accent focus
  ring. The page beneath gets `inert` where the browser knows it, and for browsers that don't, focus that leaves the notice
  is brought back to its heading, so a keyboard reader never lands on a link they can't see (the first build let Tab walk
  into the blurred page; axe does not catch that, a keyboard walk did). axe (WCAG 2.0 to 2.2 A and AA plus best practices)
  finds nothing on the notice in either mode, and `axe-site.spec.ts` stays clean on `/getting-started/` with the new
  table at 1440, 820 and 390 px.
- **Built so the browsers it is for can run it.** The inline check in `index.astro` is a classic ES5 script (about 1 KB;
  `old-browser-check.es5.js`, inlined by `old-browser-check.ts` with its data as JSON literals: Astro's `define:vars` would
  declare the data with `const`, which the first build shipped while calling itself ES5, until the card's checker caught it;
  the home route's `htmlRaw` ends at 118.6 KB of its 119.1 KB ceiling). When a feature is missing it sets
  `data-old-browser` on `<html>` and loads `/old-browser.js`, which `src/pages/old-browser.js.ts` builds from
  `old-browser-notice.es5.js` with the floor table in front. The notice is ES5 (a unit test parses the served file with
  `ecmaVersion: 5`) and its CSS uses only what these browsers have: flexbox, grid with a stacked fallback, custom
  properties with a plain fallback, `filter`. It hides the page from assistive technology with `aria-hidden` (`inert` is too
  new for them), turns off pointer events beneath, puts focus on the heading, and gives every touched style and attribute
  back exactly on "Continue anyway", which lasts for the tab. A current browser never downloads the notice or the images.
- **Verified.** `old-browser-notice.test.ts` runs the served file in jsdom for ten user agents (Safari, iOS, Chrome on iOS,
  Chrome on Android and Windows, Edge, Firefox, Samsung Internet, Opera, Windows 7), the contradiction and unknown cases,
  the restore, and the docs table. `docs/e2e/old-browser.spec.ts` runs on Chromium (1440 and 390 px), WebKit (phone and
  tablet) and Firefox. Screenshots at 1440, 820 and 390 px, light and dark, are in the PR. **A real old engine**, not a
  stand-in: Chromium 101 (installed by Playwright 1.21 into a scratch folder) on the built site, with no feature override
  and no faked user agent, lacks `:has()`, container queries and `color-mix()`, shows the notice ("Chrome 101 / Chrome 111
  or newer", three steps), keeps Tab inside it through the `focusin` fallback (Chromium 101 predates `inert`), and restores
  the page on "Continue anyway", across a reload, with no page errors, at 1440 and 390 px in both modes. Firefox 115 ESR
  was downloaded but could not be launched in the sandbox, and real Safari 15 / iOS 15 was not reachable: both
  **UNVERIFIED**.
- **Site-wide, as one build-time interceptor (owner, same day: "should this be a global filter/interceptor"; every
  page).** The check is no longer in `index.astro`: `src/plugins/old-browser-check.mjs` is an Astro integration that
  puts it in the `<head>` of every page the build emits, through `injectScript('head-inline', …)`. No route can forget
  it or opt out, and a new route gets it with nothing to wire (203 of 203 built pages carry it; the other HTML files in
  `dist/` are one-line redirect stubs to checked pages, plus the service worker's static `offline/` page). Rejected: a
  server-side interceptor reading the user agent (Cloudflare middleware). It would gate on versions a browser can
  misreport, need `Vary: User-Agent` and so a cache entry per browser, and turn a static site into one that runs code on
  every request.
  - **One screen per browser.** A missing feature is the notice's to say on every route, because it runs in browsers
    too old to parse the Studio's bundled gate (measured: on real Chromium 101 the Studio's own screen did show, but
    Edge 15 has no ES modules). `device-gate.ts` shows no screen of its own when `<html data-old-browser>` is set, and
    keeps its screen for the hardware floor. The notice's "Continue anyway" also sets the device tier's own
    `feybon-device-continue` and fires `feybon-old-browser-continue`, so the Studio and the Playground then run as
    Lite under their banner, as their own "Continue anyway" did.
  - **No flash of the broken page (owner: "during load i notice the broken site momentarily").** The notice comes in a
    second download and shows once the page is parsed, so the page used to paint first, broken. The `<head>` check now
    adds `body{visibility:hidden}` before the first paint when a feature is missing, and the notice removes it as it
    shows, with the page already blurred. Two exits keep a reader from a blank page: the check lifts it when
    `/old-browser.js` fails to load, and after 8 s if the notice never appears; both also mark the page `failed`, so the
    Studio's own gate shows its screen (the 8 s case was the follow-up review's D1). Real Chromium 101, with the notice's
    download held 2 s: before, the unblurred page showed mid-gap; after, only the background, then the notice.
    **A notice that arrives after the 8 s give-up** (a slow connection) still shows, and takes the page back: it resets
    the `failed` mark to `''`, and `device-gate.ts` takes down the decline it showed meanwhile, so the reader ends on one
    screen, never two stacked (the round-8 checker's finding). Real Chromium 101, `/old-browser.js` held 10 s on
    `/studio/`: at 8.5 s the Studio's decline showed, at the end only the notice; with the reset removed from the served
    file, both screens stayed stacked.
  - **The page beneath is not drawn while the notice is up (owner, Edge 15: "the mustard background is still there and
    flickers momentarily").** A solid veil was not enough there. Without `color-mix()`, Tailwind's fallback for every faint
    accent tint (`bg-[color-mix(…var(--accent) 4%…)]`) is the plain `--accent`, so the broken page beneath is full of
    solid mustard, and whatever let it through for a frame showed it. The notice's stylesheet now hides every child of
    `<body>` but itself, with `!important` and the ID so a page's own `visible` utility can't win. Its veil also takes the
    body's computed color as a literal, in case an engine drops the `var(--bg,Canvas)` form. Real Chromium 101, the veil
    forced clear and the card held at opacity 0: with the rule, only the background; without it, the broken landing page
    and its mustard button.
  - **Then the whole window, on every refresh (owner, Edge 15: whole screen, before any text, light mode, F5 and
    Ctrl+F5 alike; never on a first visit).** That is the `<head>` check's own background, the only thing painting the
    window then. It painted `var(--bg,Canvas)`; it now reads `--bg` once and paints the literal hex (white or near-black
    by mode when none is readable), leaving legacy Edge no variable or `Canvas` keyword to resolve. Not reproducible
    in Chromium 101 or Firefox 115, so a temporary `?lob-debug` mode made the notice print what the engine computed: the
    hider rule, the html, body and veil backgrounds at show, +50 ms and +600 ms, and the same three saved at the previous
    page's `pagehide`, for a screenshot from the engine we cannot run.
  - **The cause, found in Edge 15 itself: `::selection { background: var(--accent) }`.** The owner's `?lob-debug`
    traces read `<html>`'s background as `rgb(122, 90, 16)`, cuoio's `--accent`, with no rule on `<html>` setting a
    background. A first guess blamed the `:root` widget colors (`accent-color`, `caret-color`, the tap tint) and put
    them behind `@supports`; the flash stayed, same color and length, because the hider's `!important` had only masked
    `<html>` in the trace. So `?lob-debug` learned to search by elimination in the engine: each stylesheet off in turn,
    then each rule deleted and put back. In Edge 15 it named one rule on both `/` and `/getting-started/`: with the
    plain `::selection { background: var(--accent) }` gone, `<html>` was clear. That rule is the build's fallback for
    `::selection { background: color-mix(…) }`. EdgeHTML evidently applies a `var()` selection background to the
    elements themselves: `<html>`, and on a docs page `<body>`, whose own `var(--sl-color-bg)` Edge 15 cannot resolve.
    Fixes: `::selection` and `::target-text` sit behind `@supports (color: color-mix(…))`, so no fallback is emitted
    and an engine below the floor keeps its own selection color; the notice's veil reads `--bg` as a literal, as the
    hider does, rather than copying `<body>`'s color (which on docs pages was the accent). The widget-color guards are
    undone, since they rested on the wrong guess; the tap tint stays behind `color-mix()`, since a full-accent tap
    flash is wrong in any engine. This is probably also the "solid brown selection" the owner met first in Edge 15.
    The `?lob-debug` mode was removed before merge at the owner's ask ("ship it after cleaning up"); it lives in this
    PR's history (`14ef8ce`, `722a614`) if an engine we cannot run ever needs the same search again.
  - **No color shift on the handoff (owner).** The page-hider paints `html` in `--bg`, the color the notice's veil
    starts in, and the veil and glow fade in with the card (0.5 s) instead of arriving in one frame. Real Chromium 101,
    transitions paused with `getAnimations()` at 0/250/500 ms: the notice's first frame equals the hidden page (light
    250,247,242 both), then eases to its end state; before, it jumped at once (to 244,239,230).
  - **No burnt-orange flicker (owner, after the color-shift fix).** The veil had thinned to 0.9 over a blurred page,
    with an accent glow: in legacy Edge the page beneath is the broken rendering, full of orange chart bars, and both let
    it bleed through. The veil is now solid site background from the first frame, with no glow, and the page beneath is
    no longer blurred (nothing shows through to blur; it only cost old devices GPU work). It stays hidden from assistive
    technology, the pointer and selection, as before. Real Chromium 101, transitions paused at 0/100/250/400/500 ms:
    the margins outside the card are one flat color in every frame, 250,247,242 light and 21,17,13 dark. This retires
    the "blurred page behind" glimpse of design B; matching the site's look had already reduced it to a hint, and in
    the browsers that see this notice it was showing a broken page.
  - **Weight 400 throughout (owner: "formatting is off with bolding", legacy Edge).** The site loads Outfit one static
    weight at a time (`fonts.css`), and the notice's bold lead-ins and button asked for 500 and 600, which the page had
    not loaded: legacy Edge drew them in the light 300 it had and never swapped, so the "bold" text came out thinnest.
    The notice now sets 400 on its root and every Outfit element, and carries emphasis in the heading color instead.
    A unit test holds every element that sets a weight to 400 (red with a 600 put back).
  - **"Can't update?" as a labeled block (owner).** A bold question, then "On a work device: ask your IT team. They
    manage its updates." and "On your own device: use any browser in the Supported browsers list below.", in place of
    one long sentence.
  - **The site's own look (owner: "the color palette and styling should match the real website").** Measured on the
    landing page, then matched: the site's 61 px top bar with the mark and wordmark over a hairline; cards with 12 px
    corners, a 1 px `--border` hairline and no shadow; the primary button at 40 px, 6 px corners, 14 px weight 500; mono
    eyebrows at weight 500 with 0.16em tracking; a square-framed slide like the landing page's "After" panel. The veil
    now ends at 0.9, the site's flat background with the blurred page only a hint behind it: an old browser draws that
    page broken, and at the earlier 0.62 it averaged to a muddy tan in the owner's legacy Edge.
  - **Written for readers who aren't technical (owner; a `prose-checker` pass, applied in full but one point).** The
    owner renamed "Technical details" to "Capability requirements" and asked for bullets like the supported browsers:
    each capability now reads in plain words first (`FEATURE_PLAIN` in `device-profile.ts`, "Arranging each slide
    around what is on it"), its technical name small beside it, and its state as a word, Missing or Supported. The
    pass found that a reader who CAN'T update had no way forward. Its first fix told them to open the site on another
    device; **the owner struck that, for their infosec team: telling someone on a managed work laptop to use their phone or
    home computer, or to install a browser of their choosing, steers them around their organization's controls.** A first fix
    sent every reader who could not update to IT or called the device too old, which the owner then judged too
    extreme: still actionable, just never what infosec would object to. The rule now (header of `browser-floor.ts`,
    and a unit test across six kinds of reader): every fallback speaks to two readers. On a work device, ask the IT
    team, and nothing that works around them. On the reader's own device, the real options, which may include
    installing a supported browser. Never moving to another device. The test fails on any mention of another device,
    on a reader with no "On a work …" sentence pointing to IT, and on an offer to install a browser outside a sentence
    addressed to the reader's own device. Example: "Can't update? On a work device, your IT team manages updates: ask
    them. On your own device, any browser under Supported browsers works."
    - the Mac steps named System Settings first, though any Mac on Safari 15 or older has System Preferences;
    - the iPhone and Android steps dead-ended on devices too old to update (each now says what to do then);
    - old Windows sat under a heading promising an update that cannot happen; it now reads "What you can do", says
      Windows 10 or later is needed and to ask IT about upgrading, with no dead-end button;
    - the security line called the reader's browser "unsafe" and then offered Continue anyway; it now says updating
      also brings security fixes, and that nothing is wrong with their device or files;
    - Edge and Opera on Android were taken for Chrome or given desktop steps.
    Kept against the pass: it would have named the section "Details for your IT team"; the owner chose
    "Capability requirements", and the section's lead now tells a work-computer reader to show the list to IT.
  - **Minified at build time.** The integration runs the check through esbuild (`target: 'es5'`) before injecting it:
    1,268 bytes on every page, so the home page stays at 118.7 of its 119.1 KB ceiling with the flash fix included.
    esbuild refuses to emit anything newer than ES5, so a `const` slipped into the source fails the build, and
    `old-browser-check.node.test.ts` parses the shipped form with `ecmaVersion: 5`. The minifier runs in the Astro
    integration (Node), not in the check module, because esbuild will not run in jsdom.
  - **What the app adds after the notice shows** (the Studio mounts toasts and portals into `<body>`) joins the page
    beneath through a `MutationObserver`, and is given back on "Continue anyway".
  - **Measured:** real Chromium 101 shows the same notice on `/`, `/studio/`, `/playground/`, `/getting-started/` and
    `/components/`, focus on the heading, no second screen; on the Studio, "Continue anyway" brings the Lite banner.
    Route budgets: every route stays under its `htmlRaw` ceiling (Studio 245.8 of 247.5 KB, Getting started 89.3 of
    91.7, home 118.6 of 119.1).
- **Self-contained (owner, same day).** The notice links to no other page of this site: a browser too old for the landing
  page is too old for Getting started too, so a "Supported browsers" link sent the reader to a second broken page. The
  supported list (`supportedList()` in `browser-floor.ts`) travels inside the notice instead, collapsed in the footer as
  "Supported browsers" beside "Capability requirements", for every reader (the owner asked for both to collapse alike). Both
  are one button disclosure in every engine (`collapsible()`: a real `<button>` with `aria-expanded` and `aria-controls`
  that shows and hides its section, under a drawn triangle), never `<details>`. The first build used `<details>` with a
  button fallback chosen by a feature test; in the owner's browser the test guessed wrong, so the engine drew its own
  arrow beside ours and kept the content shut. Browsers disagree about `<details>`, and the notice exists for the ones
  that disagree most. The one
  link left goes off the site, to the browser maker's own update page. A unit test fails on any link that is not
  `https://`.
- **The owner's real legacy Edge (EdgeHTML 15, Windows 10, 2026-11-15).** The check fired and the notice showed, but it
  looked broken, for three reasons, each fixed and each pinned by a test:
  1. **Solid brown over the text.** The site sets `::selection { background: var(--accent) }`, a tint where `color-mix()`
     works. An engine without `color-mix()` paints it solid, and a selection on the page beneath, smeared by the blur,
     read as a solid block. The notice now sets its own selection colors (`Highlight` / `HighlightText`, the system's
     readable pair) and makes the page beneath unselectable while it shows. Reproduced on real Chromium 101, which also
     lacks `color-mix()`: select-all before the fix took 10,214 characters, mostly from the page beneath, all in solid
     accent; after, it takes the notice's 700, in the system highlight.
  2. **A card far too wide.** EdgeHTML 15 has no CSS grid, but the wide-screen rules still widened the card. They now sit
     inside `@supports (display: grid)`, so an engine without grid keeps the narrow stacked card.
  3. **Wrong steps.** The original Edge (`Edge/12` to `Edge/18`) updates only with Windows and was retired in 2021. It now
     gets its own entry: "the original Edge, which Microsoft stopped updating in 2021", the steps to install the current
     Edge, and a link to microsoft.com/edge. The current Edge (`Edg/`) keeps its own steps.

## 7. Decisions (owner, 2026-11-12)

1. **Decline on features and hardware**, best effort: the floor in §3.1, two agreeing signals, with the
   micro-benchmark and `detect-gpu` filling the gaps the browser's own numbers leave.
2. **The decline screen keeps a "continue anyway" link.** The session then runs as LITE with a banner that stays up.
3. **The gate covers the Studio, the Playground and Present.** Since 2026-11-15 a browser too old for the site, on any
   page including the docs, gets the site-wide old-browser notice (§6.2); the device gate's own screen is for the
   hardware floor. Every machine that can run the site is still served.
4. **LITE triggers as proposed:** a software GPU, or ≤ 4 GB reported, or ≤ 4 cores reported outside Safari, or the
   boot probe. Any one is enough.

## 8. Delivery

One branch, one PR, one commit per slice (HARD RULE #17):

1. `device-profile.ts` kernel + unit table + the pre-paint inline script + tier pinning for tests.
2. System diagnostic panel.
3. LITE visuals: Nacre → skeleton, Underpainting static, backdrop blur → solid. Owes a demo deck only if a slide surface changes (it does not; these are app chrome), and owes `tools/screenshot.js` at three widths in both tiers.
4. LITE resources: pool sizes, preview slots, prefetch, model visibility.
5. Decline screen, "continue anyway", and the override setting.

**Verification:** Playwright Chromium is a natural LITE machine (SwiftShader); a GPU-backed FULL run and real Safari
need the macOS suite by dispatch. A real low-memory Android phone is **UNVERIFIED** from here (HARD RULE #23), and the
PR will say so.

## 9. Test plan (HARD RULES #32–#34)

This feature's job is to read the machine and the clock. Those are exactly the inputs a test must never depend on
(F8 and F1 in `2026-11-06-flaky-tests.md`). So every test feeds the profile its inputs and never lets it read the
runner.

| What | How it is tested | Never |
|---|---|---|
| `classify(signals)` | A table of signal objects in, `{ tier, reasons }` out. Pure, no browser | Reading `navigator` or the runner's cores, memory or GPU (F8) |
| `readSignals()` | Takes `navigator`, `document` and `CSS` as arguments; tests pass fakes. Each field has a case where the API is absent | A real WebGL context in a unit test |
| CPU micro-benchmark | Takes a `now()` function. Tests pass a fake clock that advances by a fixed step per call, then assert the **count of units** the probe ran and the median it picked | Asserting how long it took, or comparing two runs (F1) |
| `detect-gpu` | Its benchmark fetch is stubbed with a recorded table (`page.route` in e2e, an injected loader in unit tests) | Fetching unpkg or our own CDN from a test (F6) |
| Boot probe (FULL → LITE) | The long-task source is injected; the test feeds it entries and asserts the transition | Making the page slow and hoping it trips (F4) |
| e2e, every surface | Each spec pins its tier with an init script (`?tier=full` / `lite` / `unsupported`), because the CI browser is software-rendered and would otherwise land in LITE by accident. It waits on `html[data-device-tier]` and on the element under test, never a duration | `waitForTimeout`, hand-made sleeps, relying on the runner's GPU (F2, F8) |
| Visual evidence | `tools/screenshot.js` at 390, 820 and 1440 px, each tier pinned | A pixel golden from another machine (F8) |

Every new test carries in the PR body:
- its **failing arm**: break the product, watch the test go red, then restore it byte for byte;
- **repeat green alone**: five runs for a unit file, `--repeat-each=10` for e2e;
- **green under load**: `--workers=4 --repeat-each=5`.

Playwright `retries` stays at 0. The flaky-test baseline (`tools/flaky-test-baseline.json`) does not grow.
