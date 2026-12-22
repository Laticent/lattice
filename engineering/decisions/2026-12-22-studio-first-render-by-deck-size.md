---
status: proposed
summary: >
  How long the Studio takes to open a saved deck, at 40, 300 and 1,000 slides, on desktop and the throttled phone,
  on this repo's production build over HTTP/2. On desktop the slide shows clearly in 1.2, 2.0 and 4.1 s on a first
  open (about 1 s plus 3 ms per slide). On the phone it is 5.1, 5.4 and 6.4 s. Three causes grow with the deck: the
  one-time move of a deck into the vault writes it line by line (quadratic: 3.6 s at 1,000 slides on desktop, about
  18 s on the phone, and a reload during it starts it over), Compose lays out every slide even when it is hidden,
  and leaving the page forces that layout again (a phone reload at 1,000 slides shows its shell 9.2 s in). The first
  is fixed by #4467 (open); the others are candidate fixes here.
---

# Time to first render, by deck size

**Asked.** After the typing census (`2026-12-21-typing-latency-census.md`), the owner asked for the time to first
render, and approved it as slice S2 of the `typing-latency` plan (#4459). This note measures how long the Studio
takes to open a saved deck at three sizes, and names what grows with the deck. It changes no product code; the
startup bench gains two deck sizes and a settle wait.

## The answer in five lines

1. A saved deck shows clearly in **1.2 / 2.0 / 4.1 s** on desktop at 40 / 300 / 1,000 slides (first open, p50):
   about 1 s of fixed startup plus 3 ms per slide. The phone takes **5.1 / 5.4 / 6.4 s**.
2. The first time a large deck enters the vault, its history is written **line by line, at quadratic cost**: 9 ms,
   152 ms and 3.6 s on desktop, about 18 s on the phone. A reload before it ends throws the work away, so a phone
   reload at 1,000 slides took **19 s** to show the slide (p50; 7.6 to 32.1 s). #4467 fixes it (open).
3. **Compose lays out every slide**, even when the phone shows only the Preview: about 15 s of forced layout in a
   phone reload at 1,000 slides.
4. **Leaving the page forces that layout too.** The preview-size save on hide measures the page, so a phone reload
   at 1,000 slides shows its shell 9.2 s after the tap.
5. The first click on Next slide takes 0.07 / 0.16 / 0.41 s on desktop and 0.43 / 0.55 / 0.86 s on the phone.

## How it was measured

- **Build.** `npm run build`, then the docs `npm run build` (the production site), served by `npm run preview:h2`
  (HTTP/2, gzip, the certificate trusted so the HTTP cache works), from branch `docs/studio-first-render-by-size`.
- **Tool.** The startup bench (`docs/scripts/startup-bench.mjs`, `2026-11-29-studio-startup-baseline.md`), in
  Chromium 159. Desktop: 1440x900, no throttling. Phone: 390x844, touch, 4x CPU slowdown, 80 ms latency,
  6 Mbit/s. Every iteration starts in a fresh browser context.
- **Decks.** `saved40` (the bench's returning-author deck: five real layouts, Cuoio light, saved at slide 10), and
  this PR's `saved300` and `saved1000`: the same deck at 300 and 1,000 slides, still saved at slide 10.
- **What the numbers stop on.** *clear*: the expected slide visible and uncovered for two frames. *workspace*: the
  editor and controls usable. Both in the page's own clock, from navigation start. Read the probe
  (`docs/scripts/startup-probe.mjs`) for the exact rules.
- **Visits.** *First open*: a fresh context with the deck seeded into localStorage, as a returning author whose deck
  is not yet in the vault. *Reopen, move unfinished*: a reload once the network is quiet. *Reopen, settled*: a
  reload after a further 90 s (`SETTLE=90000`, new in this PR), long enough for the move to finish on the phone.
- **Runs.** 10 iterations for first open and the unfinished reopen; 6 for the settled reopen. Cells are p50s. The
  settled run's first opens read 0.0 to 0.9 s slower than the first run's (desktop 1,000: 4.76 against 4.13 s; the
  container restarted between them), so read a first-open cell as about ±15%. The phone reopens spread much wider;
  their ranges are given under the table.
- **Profiles.** CPU profiles of one phone reload at 1,000 slides, after a 15 s and a 90 s settle, through the CDP
  profiler (1 ms sampling) on the same build, CPU throttled 4x but the network not throttled. A second settled
  profile ran on the same tree built with source maps (`build.sourcemap`, for this check only), and its frames were
  mapped back to source: that is where the file:line pointers below come from.

## Results

Seconds, p50: **clear / workspace**.

### First open

| | 40 slides | 300 slides | 1,000 slides |
|---|---:|---:|---:|
| Desktop | 1.20 / 1.30 | 1.95 / 2.41 | 4.13 / 5.31 |
| Phone | 5.13 / 5.25 | 5.38 / 5.62 | 6.40 / 6.63 |
| Desktop, main-thread long tasks before ready | 0.4 | 1.4 | 4.0 |

### Reopen

| | 40 slides | 300 slides | 1,000 slides |
|---|---:|---:|---:|
| Desktop, move unfinished | 0.93 / 1.16 | 1.86 / 2.79 | 4.38 / 5.57 |
| Desktop, settled | | 2.34 / 3.20 | 5.10 / 6.47 |
| Phone, move unfinished | 3.40 / 3.90 | 6.66 / 9.27 | **18.93 / 21.99** |
| Phone, settled | | 7.96 / 12.36 | **10.79 / 28.87** |
| Phone, settled: shell shown (`host`) | | 4.40 | 9.19 |

Phone reopens vary a lot from run to run. The 95% range of the p50, from the bench: phone 300 unfinished 4.76 to
7.21 s, phone 1,000 unfinished 7.60 to 26.70 s (samples 7.6 to 32.1 s). The settled runs had 6 samples, too few
for a range: phone 300 read 5.4 to 9.3 s, phone 1,000 up to 17.6 s.

The settled phone reopens reach *workspace* later than the unfinished ones (28.87 against 21.99 s at 1,000 slides),
with more long tasks before ready (19.8 against 8.2 s). This run did not trace why.

At 40 slides the move takes 9 ms, so the unfinished and settled reopens are the same visit. The 2026-11-29
baseline read 1.2 to 1.4 s on a desktop reload of `saved40`; this run reads 0.93 / 1.16.

### First click on Next slide

| | 40 slides | 300 slides | 1,000 slides |
|---|---:|---:|---:|
| Desktop | 0.07 | 0.16 | 0.41 |
| Phone | 0.43 | 0.55 | 0.86 |

## What grows with the deck

### 1. The move into the vault writes the deck line by line (#4467 fixes it)

**Measured.** In a phone reload at 1,000 slides, `writeGenesis` held the main thread for 17.9 s. In Node, the same
call took 9 / 152 / 3,624 ms at 563 / 4,203 / 14,003 lines: quadratic.

**Where.** `DeckVault.writeGenesis` (`docs/src/components/studio/deck-vault.ts:451`) builds a deck's first history
with `localSave(doc, '', text)`. That runs `applyLineDiff` (`docs/src/lib/vault/deck-doc.ts:95`), which inserted
each added line on its own, and each insert walked the text already written.

**When it happens.** Once per deck: the first time a deck the vault does not hold is opened (a deck from before the
vault, a restored backup, an import), and when a new deck is first saved. On the phone it outlasts a short visit, and
a reload starts it again; the unfinished-reopen row shows the cost.

**Fix (open).** #4467 inserts each run of added lines at once: a few milliseconds at 1,000 slides, and byte-identical
history, so devices on the old code still merge with it. Its A/B on the phone at 1,000 slides (built from #4467's first
commit, 863408c): without the fix, 7 of 8 reloads during the move could not even start within 30 s; with it, 8 of 8
did, showing the slide in 12.8 s (p50). How badly the old code fails depends on the run: in this note's first
matrix, on a faster container, all 10 such reloads started, and showed the slide at 18.9 s.
The rest of that 12.8 s is causes 2 and 3.

### 2. Compose lays out every slide, even when hidden

**Measured.** In a settled phone reload at 1,000 slides, 15.6 s of the profile was forced layout
(`getBoundingClientRect`) over a page holding Compose's whole document, while the phone showed the Preview pane.
The callers, mapped through source maps (first profile / source-map profile, which totaled 17.1 s):
- the preview-size save on page hide, `persistRect`, measuring at `StudioShell.tsx:1435` (7.4 / 6.3 s);
- Compose's scroll to the saved slide, `frame`, at `ComposeView.tsx:4558` (5.0 / 5.0 s);
- Compose's caret overlay, `place`, at `ComposeView.tsx:1976` (3.2 / 5.7 s).

Each measurement is cheap by itself; the cost is the layout it forces over 1,000 slides of editor.

**Candidate fix.** Do not lay out off-screen slides: give each Compose slide block `content-visibility: auto` with a
reserved size, or mount Compose only when its pane is shown on the phone. Either keeps the forced layouts to what is
on screen. Estimated saving: most of the 15.6 s on the phone at 1,000 slides, and part of desktop's 4.0 s of long
tasks. Not measured.

### 3. Leaving the page forces that layout again

**Measured.** A settled phone reload at 1,000 slides shows the new page's shell 9.19 s after navigation starts,
against 4.31 s on a first open. The old page's hide handler runs first: it saves the preview's size
(`StudioShell.tsx:1435`), and that measurement lays out the whole Compose document (7.4 s on the phone).

**Candidate fix.** Keep the preview's last size from a `ResizeObserver` while the page is live, and on hide write the
stored value without measuring. Estimated saving: about 5 s off a phone reload at 1,000 slides, and the freeze on
closing or leaving the tab. Not measured.

### Also seen

- **Desktop startup work grows about 3 ms per slide** (0.4 / 1.4 / 4.0 s of long tasks before ready). Some of it is
  the same whole-deck derivations the typing census found per key (slide boundaries, slide classes), run once at
  load.
- **The first Next-slide click** grows from 0.07 to 0.41 s on desktop: the per-key whole-deck work from the census,
  paid once on navigation.

## Not verified

- **Real phones, WKWebView and WebView2**: UNVERIFIED. The phone here is Chromium's throttled emulation.
- **Firefox and WebKit**: not run; the bench throttles only in Chromium.
- **The service-worker visit** (`CACHE=sw`): not run at these sizes.
- **Candidate fixes 2 and 3**: estimates from the profile, not measured.

## Reproduce

```sh
npm run build && cd docs && npm run build && npm run preview:h2 &
URL=https://localhost:4430/studio/ PROFILES=desktop,phone DECKS=saved40,saved300,saved1000 CACHE=reload RUNS=10 npm run perf:startup
URL=https://localhost:4430/studio/ PROFILES=desktop,phone DECKS=saved300,saved1000 CACHE=reload SETTLE=90000 RUNS=6 npm run perf:startup
```
