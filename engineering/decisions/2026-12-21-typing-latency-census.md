---
status: proposed
summary: >
  Where a keystroke's time goes in the Studio, from the key to the preview changing, measured in real Chromium,
  Firefox and WebKit on this repo's build, typing inside one slide of a 50, 300 and 1,000-slide deck. The preview
  changes 38, 65 and 114 ms after the key (p50, Chromium, quiet), not 24 ms: the 2026-10-23 figure was an 8-slide
  deck. The engine render is about 2 ms at every size. What grows with the deck is whole-deck work done on every
  key: the shell and the slide rail re-render before the preview can start (12, 21 and 41 ms), and the preview's own
  whole-deck checks run before the slice render (4, 10 and 25 ms). Lente's share is 0.4, 1.2 and 3.7 ms. The frame
  then waits the runtime's 150 ms debounce before its last change. Three candidate fixes, with estimated savings;
  nothing is fixed here. Firefox and WebKit at 300 slides land within 15 ms of Chromium.
---

# Typing latency census: key to preview, by stage

**Asked.** The owner picked "measure the whole 24 ms path first" (relayed by the command center, 2026-12-21). The
Studio's edit path was measured once, end to end, at 24 ms from a key to the preview changing
(`2026-10-23-fuoco-owns-preview-state.md`), and Lente's budget must not add to it
(`2026-12-11-lente-deck-state-machine.md` §7). This note splits that path into stages on big decks and names what
to fix. It changes no product code.

## The answer in five lines

1. The preview changes **38 / 65 / 114 ms** after a key at 50 / 300 / 1,000 slides (p50, Chromium, quiet: no background load). The 24 ms
   was an 8-slide deck.
2. The engine render stays near **2 ms** at every size. The time grows with whole-deck work done on every key.
3. Biggest: the **shell and slide rail re-render before the preview can start**: 12 / 21 / 41 ms.
4. Next: the preview's **whole-deck checks before the slice render**: 4 / 10 / 25 ms.
5. Then the frame waits the runtime's **150 ms debounce** before it settles. Lente costs 0.4 / 1.2 / 3.7 ms.

## How it was measured

- **Build.** This repo's own `npm run build`, then `cd docs && npm run build:e2e && npx astro preview`. Naming
  functions needs source maps, which the docs build lacks, so I added `vite.build.sourcemap: 'hidden'` to the config
  for this run only (not committed). It writes the maps beside the chunks and leaves
  the code itself the same. §Source-map build checks it against the plain build.
- **Browsers.** Playwright 1.65.2 on Linux, headless: Chromium 159, Firefox 159, WebKit 27.2 (Playwright's builds).
  Viewport 1440 × 900. Container: 4 cores, 16 GB.
- **Deck.** The gallery deck (`test/integration/baseline-decks/gallery.md`) tiled to N slides, with a plain prose
  slide in the middle. The caret sits at the end of its paragraph, so that slide is the one previewed.
- **Typing.** The words "and the margin held ", one key at a time. Two scenarios, 60 keys each, after a warm-up of
  60:
  - **isolated keys**: one key every 400 ms, so each key's work finishes before the next;
  - **typing pace**: one key every 110 ms, about 90 words a minute.

  Space keys are left out of the latency rows, since a space adds no letter to match on (48 of 60 keys count).
- **What each number stops on.**
  - *key → editor*: from the key event's own timestamp (input queueing counts) to CodeMirror's DOM write.
  - *key → patch*: to the preview frame's first DOM change that shows that key's letter. The harness counts the
    frame's visible letters, so a late patch is never credited to the wrong key. This is the 24 ms point.
  - *key → next frame*: to the first animation frame after the patch. The browser paints in that frame, so this is
    an upper bound on "visible".
  - *key → runtime pass*: to the frame's last change within 250 ms of the patch: the runtime's 150 ms debounce, then
    its pass.
  - *renderer total* and *engine*: the renderer's own timings (`window.__latticeRenderMetrics`), read each frame
    without subscribing.
- **Stages.** A separate run with the Chromium CPU profiler on (100 µs sampling). Each sample inside a key's
  [key, patch] window goes to the stage of the innermost stack frame that matches a stage rule; shared helpers in `lib/core`
  count for their caller. The profiler slows the page by about 10% (patch p50 126 ms profiled against 114 ms at
  1,000 slides), so read stage times as shares of the latency rows.
- **Load.** Two busy-loop processes beside the browser (`LOAD=2`), so two of the four cores stay busy. `top` showed
  51-83% total CPU use during those runs.
- **Spread.** Three quiet runs at 300 slides gave a patch p50 of 65.0, 58.9 and 57.7 ms (isolated) and 55.8, 56.5
  and 59.2 ms (typing pace). Read a single cell as ±6 ms.
- **The harness can fail.** Three failing arms, at 300 slides:
  - 100 ms of extra main-thread work on every key (`SELFTEST=slow100`): key → patch read 157.6 ms against 66.3 ms.
  - A frame that never reports (`SELFTEST=frozen`): the patch rows came back empty, never fast.
  - A frame that changes every 50 ms but never shows the typed letter (`SELFTEST=busy`): empty again, so the
    matcher never credits a key with a change that is not its own.

  The busy arm caught one gap, fixed after the matrix ran: the starting letter count is now read from the frame when
  each scenario begins, not guessed from the first change after the first key. A run after the fix read 66.3 ms at
  300 slides, inside the matrix's spread, so the tables stand.
- **Clock.** The profile is lined up with the page clock through a named 20 ms busy loop. That is accurate to one
  sampling interval, about 0.1 ms.

## Results, Chromium

All numbers are ms, p50 / p95, over 48 keys.

### Latency

| | 50 slides | 300 slides | 1,000 slides |
|---|---:|---:|---:|
| key → editor | 4.0 / 4.8 | 5.4 / 6.5 | 9.0 / 13.3 |
| **key → patch**, isolated keys | **37.6 / 46.3** | **65.0 / 71.8** | **114.3 / 133.9** |
| key → patch, typing pace | 38.6 / 40.6 | 55.8 / 66.6 | 94.1 / 115.4 |
| key → next frame | 46.3 / 55.1 | 69.9 / 76.0 | 120.3 / 152.0 |
| key → runtime pass | 191.3 / 200.0 | 219.2 / 225.3 | 268.1 / 289.3 |
| renderer total (of key → patch) | 5.5 / 6.9 | 12.9 / 15.2 | 31.8 / 40.9 |
| engine render (of renderer total) | 1.9 / 2.3 | 1.8 / 2.2 | 1.9 / 2.4 |
| **Loaded:** key → patch, isolated keys | 36.8 / 46.9 | 63.9 / 82.3 | 154.3 / 259.8 |
| **Loaded:** key → patch, typing pace | 35.9 / 39.3 | 57.6 / 70.4 | 104.0 / 253.2 |
| **Loaded:** long tasks over 50 ms, isolated | 0 | 0 | 10 (565 ms in all) |

Typing pace reads lower than isolated keys at 300 and 1,000 slides. Autosave runs 400 ms after an edit: at 400 ms
spacing it lands on the next key, at 110 ms it never does. Event Timing reports only events over 16 ms, and it
reported none, so every letter reached the editor within one frame. The preview is what lags.

### CPU by stage, in the key → patch window

| Stage | 50 slides | 300 slides | 1,000 slides |
|---|---:|---:|---:|
| Preview render bridge: whole-deck checks, patch, fit (`single-slide-render.ts`, `DeckPreview.tsx`) | 3.7 / 5.0 | 10.3 / 13.1 | **25.4 / 32.9** |
| Studio shell memos (`StudioShell.tsx`) | 3.5 / 4.4 | 8.0 / 9.5 | **19.7 / 24.5** |
| React itself (reconcile, commit) | 7.6 / 9.1 | 10.0 / 12.5 | 12.4 / 14.9 |
| Slide rail (`SlideRail.tsx`, `deck-lint.ts`) | 0.9 / 1.1 | 3.5 / 3.9 | 9.2 / 10.6 |
| Deck model re-derive, shared by many readers (Segno's `updateDeckModel`, `diffSpan`) | 1.4 / 2.0 | 6.2 / 7.4 | 14.5 / 18.9 |
| CodeMirror | 1.9 / 2.8 | 3.4 / 4.7 | 5.7 / 11.6 |
| Lente re-index (`type()`, outline) | 0.4 / 0.7 | 1.2 / 1.8 | 3.7 / 6.4 |
| Filo undo commit | 0.2 / 0.4 | 0.4 / 1.0 | 1.3 / 1.9 |
| Autosave, when it lands on a key (`studio-store.ts`) | 0.6 / 3.1 | 7.7 / 10.4 | 8.1 / 27.4 |
| Browser: style, layout, paint, parse | 4.0 / 5.2 | 5.2 / 6.9 | 6.3 / 9.5 |
| Idle: waiting for a frame or a timer | 9.2 / 15.7 | 9.1 / 15.0 | 6.9 / 14.0 |
| Sanitize (DOMPurify) | 0.6 / 0.9 | 0.7 / 1.0 | 0.7 / 0.9 |
| Engine render | 0.2 / 0.2 | 0.4 / 0.6 | under 0.5 |
| Garbage collection | 0 / 6.6 | 0.2 / 3.2 | 3.4 / 7.2 |

Under load the shares hold; at 1,000 slides each row grows by a quarter to a half (render bridge 36.9, shell 24.7,
and autosave doubles to 16.9 ms p50).

**Lente is not the problem.** (Lente is the deck state machine from the 2026-12-11 note.) Its `type()` and outline cost 0.4 / 1.2 / 3.7 ms here, in line with §7's Node bench
(2.4 to 3.8 ms at 1,000 slides). That is 3% of the path at 1,000 slides.

## Results, Firefox and WebKit at 300 slides

Firefox and WebKit timers round to 1 ms. No CPU profile: CDP is Chromium-only.

| | Chromium | Firefox | WebKit |
|---|---:|---:|---:|
| key → editor | 5.4 / 6.5 | 6 / 10 | 12 / 14 |
| key → patch, isolated keys | 65.0 / 71.8 | 78 / 94 | 71 / 83 |
| key → patch, typing pace | 55.8 / 66.6 | 66 / 74 | 53 / 65 |
| key → runtime pass | 219.2 / 225.3 | 234 / 249 | 223 / 243 |
| renderer total | 12.9 / 15.2 | 17 / 24 | 14 / 16 |
| Loaded: key → patch, isolated keys | 63.9 / 82.3 | 84 / 131 | 80 / 107 |

The same story in all three. WebKit's editor echo is twice Chromium's (12 ms), still inside a frame.

## The three biggest costs, and what to do about each

Savings are estimates from the stage shares above. Each fix earns its own before/after with this harness.

### 1. The preview waits for the whole shell to re-render

**Measured.** 12 / 21 / 41 ms at 50 / 300 / 1,000 slides: shell memos, slide rail and React together.

**Where.**
- The editor's change goes into a React transition: `StudioShell.tsx:764`, `React.startTransition(() => setSourceRaw(text))`.
- The preview schedules its render only in an effect after the shell's re-render commits: `DeckPreview.tsx:1041-1053`.
- So every whole-deck memo keyed on `source` runs first. Measured inside the shell render at 1,000 slides:

| Memo | What it reads | ms per key (whole profiled run) |
|---|---|---:|
| `StudioShell.tsx:2056` | motion targets (`readTargets`) | 5.2 |
| `StudioShell.tsx:2567` | unknown components (`unknownComponents`) | 5.2 |
| `StudioShell.tsx:5850` | saved-slide signature (`deckSignature`) | 4.5 |
| `StudioShell.tsx:4697` | checked plugin blocks (`checkedBlocks`) | 2.7 |
| `StudioShell.tsx:2694`, and `:5167`, which is not memoized | deck title (`titleFromSource`), twice | 4.9 |

  Plus the rail's `slideClasses` (`SlideRail.tsx:73` → `deck-lint.ts:176`) at 8.0 ms, and one pill per slide with no
  virtualization.

**Candidate fixes.**
- **(a) Start the preview from the hub, not from the commit.** The frame scheduler subscribes to the Fuoco hub (the shared focus and
  source store) on its once-per-frame lane, so the preview no longer waits for the transition. This is design B in the 2026-10-23 note, which
  guessed 0-20 ms for it. Estimated saving: **~12 / 21 / 41 ms**, the whole row, off key → patch.
- **(b) Make the memos per slide.** Keep each slide's facts (components, motion targets, plugin blocks, class
  directive) keyed by its Lente slide record and fold them. Read the title from the front matter and the first slide
  only. Virtualize the rail. Estimated saving: **~20-25 ms at 1,000 slides**, and it also frees the main thread
  for the next key.

(a) is the bigger cut on the measured path. (b) still helps after (a): it keeps the work from growing with the deck and frees the main thread for the next key.

### 2. The preview's whole-deck checks before the slice render

**Measured.** The render bridge costs 4 / 10 / 25 ms. Renderer total is 5.5 / 12.9 / 31.8 ms, of which the engine is
1.9.

**Where.**
- `single-slide-render.ts:2219` calls `needsDeckContext(scan)` on every key. That runs every test for a fact that depends on the
  whole deck (`:829-834`, 16.7 ms at 1,000 slides).
- Most of that is the "ambiguous divider count" test (`:754`). On any deck with a divider it calls
  `deckSectionFor(deck, 0)` (`lib/diagnostics/slice-equivalence-core.mjs:571`), a whole-deck derivation: 10.0 ms
  at 1,000 slides.

**Candidate fix.** Answer the deck-derived facts per slide. Cache each fact's answer by Lente slide record, re-test
only the slide the key touched, and keep one divider-count answer per revision, which `supplyablePosition` (`:2267`)
can reuse. Estimated saving: **~3 / 8 / 20 ms**, the bridge's checks minus one slide's re-test.

### 3. The frame waits 150 ms before it settles

**Measured.** The runtime's pass lands about 150 ms after the patch at every size: 191 / 219 / 268 ms after the key.

**Where.** `lib/runtime/index.js:591`, `DEBOUNCE_MS = 150`, a trailing debounce on the frame's mutation observer.

**Candidate fix.** Design C of the 2026-10-23 note. The host already knows when it patched the frame, so it signals
the runtime to run its pass then instead of waiting. Estimated saving: **~130-150 ms** off "settled", not off the
patch. The runtime ships in exports, so this needs the owner's export sign-off.

## Also seen, smaller

- **Autosave lands on the next key.** `saveToShelf` (`studio-store.ts:846`) runs 400 ms after an edit. It costs 8 ms
  p50 and 27 ms p95 at 1,000 slides: a whole-deck title scan plus the write. Moving it to an idle callback would keep
  it off a key that arrives at the wrong moment.
- **Readers re-derive the deck model one at a time.** On a key, the boundary memo (`lib/core/slide-boundaries.mjs:250`)
  re-derives the model for each new caller: the meta scan, the divider derivation, the rail, the motion targets. That
  is 13.4 ms inclusive at 1,000 slides, already counted inside rows 1 and 2. Fixes 1(b) and 2 remove most of its
  callers. A shared per-revision model would remove the rest.
- **The input task stays small.** CodeMirror, Segno (the editor's Markdown language), the Fuoco hub, Lente and Filo (undo) together keep key → editor at 4 / 5
  / 9 ms. Not worth fixing first.

## Source-map build

The stage split needs the source-map build, and the latency rows come from it too. The plain `build:e2e` (no maps,
0 `.map` files), measured twice at 300 slides quiet, read a key → patch p50 of 59.8 and 64.0 ms (isolated) and 60.1
and 55.9 ms (typing pace). The source-map build's three runs read 57.7 to 65.0 and 55.8 to 59.2 ms. That is the same
within the ±6 ms run-to-run spread. After the run, `git status` showed `docs/astro.config.mjs` unchanged.

## Not verified

- **The desktop app's own webviews** (WKWebView on macOS, WebView2 on Windows) and phones: UNVERIFIED. WebKit and
  Firefox here are Playwright's Linux builds.
- **Other slide kinds.** A chart, a diagram, a slide that needs the whole deck rendered, and Compose mode: not
  measured; this note covers a prose slide in Source mode.
- **Bursts and paste.** Real typing comes in bursts, and a paste inserts many letters at once. This run measured
  neither, only the two fixed paces.

## Reproduce

```sh
npm run build && cd docs && npm run build:e2e && npx astro preview --port 4321 &
node tools/typing-latency-census.mjs 300 chromium        # also: firefox, webkit; 50, 1000
LOAD=2 node tools/typing-latency-census.mjs 1000 chromium
```

It writes `.scratch/typing-census/<label>.json`, with the raw per-key records and, in Chromium, the CPU profile.
Name functions with the source-map build described above.
