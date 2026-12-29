---
status: in-progress
summary: Load six Studio panels on first open instead of at startup — Share, Workspace, Chat, Library, slide settings and Lenses — for a measured −139KB gz (−18.8%) of the Studio's startup JavaScript. Most of the win (−117KB) comes from splitting Share and Workspace TOGETHER, because they are now the last two holders of the narration/TTS stack; either alone recovers only ~25KB. Coach, the deck-settings body and the views stay as they are. Revises the "leave the rest alone" call in 2026-08-23-studio-shell-decomposition.md §7.
---

# Studio panels: load on first open, not at startup

**Owner decisions (2026-09-26):** scope is all six panels; load timing is option B (on
first open, plus an idle warm-up). Both were the recommended options below. **2026-09-27:**
while a panel loads, it shows a shell that looks like the panel (§"While a panel loads").

## The short version

The Studio downloads and parses **741.7KB gz** of JavaScript before it becomes usable
(`eagerJsGz` for `studio/index.html`, the number `docs/route-budget.json` gates). Every
panel in the activity bar starts closed (`StudioShell.tsx:544`), yet their code is all in
that startup set, because `StudioShell.tsx` imports them directly.

I prototyped each split in a real build and measured it with the route-budget gate's own
method. **Six panels recover 139.4KB gz, 18.8% of the startup JavaScript:**

Each row adds one split on top of the rows above it:

| Split added | Startup JS after (gz bytes) | Saves |
|---|---:|---:|
| baseline (`a325105`) | 741,713 | — |
| Chat (`ArchitectChat`) | 735,242 | −6.5KB |
| Library | 729,855 | −5.4KB |
| Slide settings (`SlideContext`) | 722,161 | −7.7KB |
| Lenses (`LensesPanel`) | 718,965 | −3.2KB |
| **Share + Workspace, together** | **602,330** | **−116.6KB** |
| **all six** | | **−139.4KB** |

On top of the Lenses row, Share alone measured 693,788 (−25.2KB) and Workspace alone
694,499 (−24.5KB). The prototype patch that produced these numbers is not committed; the
implementation redoes each split properly.

**Why Share and Workspace must go together.** About 67KB of the startup set is the
narration/text-to-speech stack. `2026-08-23-studio-shell-decomposition.md` §3 found it was
held by three panels at once — Present, Share and Workspace — and so recovered nothing
until all three were split. Present went lazy in that same PR. Share and Workspace are now
the last two holders, so splitting both releases the whole stack. That is why the Aug 23
recommendation ("leave the other 16 imports alone, single-digit-KB wins") no longer holds:
its biggest joint block has only two holders left.

**This corrects my first estimate in chat.** I first attributed ~39KB to Chat, ~35KB to
Library and ~52KB to the two settings panels by adding up each feature's files. Those files
are mostly shared with code that stays in the startup set, so splitting the panel does not
remove them. The measured numbers above replace those estimates.

## What stays as it is

- **Coach.** About 3KB, and `StudioShell` runs `coach-core` at startup to score the deck
  (`StudioShell.tsx:53`). A loading state would cost more than it saves.
- **The deck-settings panel body.** Its markup lives inside `StudioShell.tsx` itself, and
  the shell's own logic reads the catalogs it uses. Splitting it means extracting the panel
  from the shell first — a refactor, not a lazy boundary. Lenses (step 5) is the part of
  deck settings that splits cleanly.
- **The views.** Fabricate, Editor, Compose, Present and the reading view already load on
  demand (`StudioShell.tsx:128–169`).
- **`architect.ts`** (~37KB minified) stays in the startup set after step 2, because
  `StudioShell`, `SlideContext` and `governance.ts` all import it. Moving it out means
  separating `useArchitectStatus` and the other startup-path helpers from the chat engine.
  Not measured; out of scope here.
- **`authoring-core.generated.js`** (the lint engine, ~108KB gz) stays eager on purpose,
  under the exception in `2026-08-17-studio-dynamic-loading-audit.md` §2.

## Two shared pieces have to move first

A lazy panel saves nothing while another startup module still imports it. Two do:

- `coach/FindingCard.tsx:4` imports `DiffCard` from `ArchitectChat.tsx`. Move `DiffCard`
  and its `collapseContext` helper to their own file (`diff-card.tsx`).
- `WorkspaceSheet.tsx:29` imports `DeleteBtn` from `Library.tsx`. Move `DeleteBtn` to its
  own file (`delete-btn.tsx`). HARD RULE #15 still holds: it stays one shared button.

Both are pure moves of one exported layout; no behavior changes.

## When each panel's code loads

A panel's code can load at one of three moments. The choice decides whether the first click
lags and whether the panel works offline.

| Option | First click | Works offline if never opened? | Startup cost |
|---|---|---|---|
| **A. On first open** | short lag while the chunk downloads | **No** | lowest |
| **B. On first open, plus a warm-up once the Studio is idle** | usually instant | Yes, once the warm-up ran online | low: the download and parse happen after the Studio is usable |
| **C. On mount, like `Editor`** | instant | Yes | parse still runs right after startup, which is what we are trying to move |

**Recommendation: B.** The service worker caches `/_astro/` chunks only after they are
first fetched (`docs/public/sw.js` has no precache list). Offline is a supported state
(`2026-07-02-docs-pwa.md`), and Share (export) and Workspace (backup) are exactly the
panels someone might open offline. A warm-up with `requestIdleCallback` after first paint
puts the chunks in the cache without touching the startup path. `StudioShell.tsx:1254`
already warms `Editor` this way; B reuses that idiom.

Present, Fabricate and the reading view behaved like option A when this plan was written.
Offline, a user who never opened them could not load them. The follow-up PR warms them too,
with a different rule for each; see § Warming Present, Fabricate and the reading view.

## How each panel mounts

Follow the Present split (`StudioShell.tsx:166`): render the lazy panel only once it has
been opened (`xOpen || xEverOpened`), so a closed panel costs nothing and a re-opened one
keeps its state. The compact Library sheet (`StudioShell.tsx:6087`) is always mounted
today and needs that gate added.

### While a panel loads: a shell that looks like the panel

**Owner decision (2026-09-27): while a panel's code loads, show a shell that looks like the
panel that is about to appear, not a generic spinner or gray box.**

- **The shell reuses the panel's real frame.** Every one of the six is built from the shared
  primitives in `docs/src/components/ui/` — `PanelSheet`, `PanelHeader`, `PillTabs`,
  `PanelSearch`, the settings tier switch. Each shell renders the same primitives with the
  same props: the same title, icon, width, tabs and search box. Only the parts that depend on
  data (cards, messages, settings rows) are gray blocks, laid out like the loaded content.
- **Shared text lives in one place.** Titles, tab lists and section labels that a shell and
  its panel both show move into a small module that loads at startup (`panel-shells.tsx`).
  The panel imports them from there, so the shell cannot drift from the panel. The module
  must not import anything heavy, or the split recovers nothing.
- **Accessibility** follows `ComposeSkeleton`: the gray blocks are `aria-hidden`, and one
  `role="status"` line announces "Loading Share…".

**A warmed panel shows no shell at all.** A small loader (`lazy-panel.tsx`) keeps each
panel's load state in a tiny store and reads it with `useSyncExternalStore`. Once the idle
warm-up has loaded a panel, it renders on its first frame. `React.lazy` would not do: it
suspends on its first render even when the module is already in memory, so a warmed panel
would still flash its fallback. The shell therefore appears only on a click before the
warm-up finishes, on a slow first visit, or after a failed load.

**A cold sheet must slide in once, not twice.** `PanelSheet` animates in over 500 ms when it
mounts (`ui/sheet.tsx`). If the real sheet replaced the shell's sheet, the slide-in would
play a second time, or cut short mid-slide. So the loader for Share, Workspace and the
compact Library keeps the shell up until its slide-in has finished. The real sheet then
mounts in place with its enter animation switched off, through a context flag that
`PanelSheet` reads. The flag clears when the sheet next closes, so later opens animate
normally. The docked panels have no enter animation and swap straight away.

**The shell is a real sheet.** Escape, a click outside and the close button all close it,
the same as the loaded panel. The August split shipped a loading screen with no way out
(`2026-08-23-studio-shell-decomposition.md` §4.1.2).

**A failed load shows the existing chunk-load card inside the shell's frame**, through the
shared `ErrorBoundary` (`src/components/ErrorBoundary.tsx`). That card offers Reload and
not Retry, deliberately: the browser caches a failed `import()` for the life of the page, so
a retry can't succeed (#1242). Because the card sits inside the frame, a sheet stays
closable.

### How the shells are vetted

A shell that claims to look like its panel has to be checked against the panel. For each of
the six panels, at 1440, 820 and 390px:

1. **Side by side.** Screenshot the shell (hold the panel's chunk with a Playwright route
   delay) and the loaded panel at the same viewport. Both go in the PR, paired.
2. **No layout shift.** Measure the header, tabs and search box in both states with
   `getBoundingClientRect()`. They must match exactly. A frame that moves when the content
   arrives is the jank this design exists to avoid.
3. **One slide-in.** For each sheet, record a cold open with the chunk delayed past 500 ms
   and past 100 ms, and confirm the sheet slides in once in both cases.
4. **Escape works** while the shell is showing, and focus lands inside the loaded panel
   afterwards.

None of the six panels exposes an imperative handle, and every command-palette and tour
action that opens one is a plain state setter (Aug 23 §6). The effects inside
`WorkspaceSheet` and `ShareSheet` only mirror state into the sheet's own controls, so
deferring them changes nothing outside the panel. The Aug 23 spike's one real regression
was an **import-time** side effect in a module that left the startup set. §"Checked before
building" audits every module that leaves the startup set for exactly that, and finds none.

## Checked before building (2026-09-26)

These checks ran against the uncommitted prototype of all six splits, built as the production site.

- **What leaves the startup set.** I compared the startup module lists from the build before
  and after (the static-import closure from `StudioIsland`, read from each chunk's module list).
  617 → 522 modules: 97 leave (60 first-party, 37 single lucide icons). The largest are
  `read-along-core.generated.js` (204KB minified), `WorkspaceSheet.tsx` (101KB),
  `SlideContext.tsx`, `Library.tsx`, `lib/cadenza` and `lib/suono`. Two ids appear only in the
  "after" list. One is the new `diff-card.tsx`. The other, `docs/src/lib/resolve-captions.js`,
  is a re-export of `lib/core/resolve-captions.mjs`, which was already in the startup set.
- **Code that runs on import.** I parsed each of the 60 first-party modules with the
  TypeScript compiler API and listed every top-level statement that is not an import, an
  export or a declaration of a constant or function. The only hits are constant `cn(...)`
  class strings, one `Promise.resolve()` seed and the bundler's own `__commonJS` wrappers.
  None of them registers a listener, reads a URL parameter or writes storage. This rules
  out the failure the Aug 23 split shipped.
- **Effects in closed panels.** `ShareSheet` and `WorkspaceSheet` are mounted while closed
  today, so their effects run at startup. Each one either mirrors a preference into the
  sheet's own controls or runs only while the sheet is open. The one that looked risky, the
  install-app listener (`WorkspaceSheet.tsx:323`), is safe: `PwaHead.astro:42` captures
  `beforeinstallprompt` in an inline script before any island loads, and the sheet reads it
  back when it mounts. Under the `xOpen || xEverOpened` gate, a sheet stays mounted after its
  first open, so `ShareSheet`'s "abort the export when closed" effect still fires.
- **Real browser.** I served the prototype build and drove it in Chromium at 1440px, in the
  Craft layout. Chat, Library, Views (Lenses), Slide settings, Share and Workspace each opened
  and rendered completely, with no page errors. The rail panels fetched their own chunk on
  first click. Share and Workspace fetched theirs on mount, because the prototype does not
  gate them yet. The only failed request was Workspace's AI tab fetching the OpenRouter
  model list: this sandbox's proxy certificate isn't trusted by Chromium, and the split
  doesn't touch that request.

Still open, because the checks above could not reach them: the idle warm-up and the
first-open gates (not written yet), 820px and 390px widths, offline behavior, and the tours.

## What shipped, measured (2026-09-27)

**Bytes.** Measured as a pair on one tree: this branch's changes stashed for the `main` reading,
and the docs build rerun for each reading.

| | origin/main `f38d7c9` | this branch | change |
|---|---:|---:|---:|
| Studio startup JS, gz | 750,218 | 617,033 | **−133,185 (−17.8%)** |
| startup chunks | 93 | 95 | +2 |
| `studio/index.html` | 204,385 | 204,488 | +103 (one `modulepreload` tag per new chunk) |

`main` moved twice while this was in review, and each time the pairing was rerun on the rebased
tree before the budget was set. The readings were:
- against `133ac54`: 747,844 → 613,650 (−134,194);
- against `91cf5e1`: 747,912 → 614,689 (−133,223);
- against `f38d7c9`: the table above.

The saving held within 1KB across all three.

That is about 6KB short of the 139.4KB the prototype measured. The shells, the shared menu module and
the loader now load at startup instead.

**Shells against the loaded panels.** A Playwright harness drove the real built site in Chromium,
at 1440, 820 and 390px, for all six panels: 18 runs. For each run it turned off the warm-up
(Save-Data), held the panel's chunk, and screenshotted and measured the shell. It then released
the chunk and did the same for the loaded panel.

- **Frame position:** identical in all 18. The header, title, tabs, search box and composer
  are within 0.5px in both states. The first run found the Chat composer 36px short at 1440px,
  and 4.9px short at 390px, where a touch screen forces fields to 16px. The shell now renders the
  same `Textarea` with the same props.
- **One slide-in:** 0 second slide-ins across the 8 sheet runs, where the chunk arrived after
  800 ms, and 4 more runs (Share and Workspace at 1440 and 390px) where it arrived during the
  slide-in: released at 150 ms, the swap waited until 483–518 ms.
- **Escape** did the same in the shell as in the loaded sheet in every sheet run. On a phone,
  the Library opens from the Menu drawer, and Escape steps back to the drawer in both.
- **Focus** was inside the loaded sheet after every swap.
- **Warmed:** in all 18 runs, a panel opened after the idle warm-up never showed its shell.
- **Offline:** after the warm-up, with the network cut, all six panels rendered fully.
- **Failed load:** with the chunk blocked, Share shows the chunk-load card inside its sheet,
  still closable with Escape, and Chat shows it inside its column.

Changes the vetting made to the shells: the Chat shell shows the real first-run card (shared as
`ChatEmptyCard`), or message blocks when the deck has a saved thread. Workspace shows its real
headings (shared `WorkspaceGroupLabel`) and the tier switch's labels. The Library shell leaves
its body blank rather than drawing cards: the Library reads its shelf from storage after it
mounts, so nothing can know whether it opens on cards or on "No saved assets yet".

**Tests.** 10 unit tests for the loader (`lazy-panel.test.tsx`). Two rules were checked by
breaking them on purpose: "no shell once warmed" and "hold the shell for the whole slide-in".
The hold test first passed against a broken loader, because fake timers never fire a 0 ms
timeout. It now also fakes `performance` and checks the shell is still up at 499 ms. Five
existing jsdom tests opened a panel and read it immediately; they now `await waitForPanels()`
(`src/test/panels.ts`). Docs unit suite: 5,162 passed. Playwright, on this branch's build:
113 of 114 desktop tests passed across 17 panel and tour specs, and 12 of 12 on the tablet and
mobile projects.

**Independent checker.** It found nothing blocking. It raised two timing gaps in the loader, and
both were real:
- The hold was timed from the shell's FIRST open. A reopen while the load was still pending
  could therefore swap mid-slide.
- A shell closed mid-load could vanish before its close animation finished.

The loader now restarts the hold on every open and close (`motionEnds`), and waits out the 300 ms
close too. Two tests cover these cases, and both fail when the reset is removed.
On the built site, a sheet reopened 600 ms after being closed, with its chunk released mid-slide,
swapped 497 ms (Share) and 520 ms (Workspace) after the reopen, with no second slide-in.

**A tradeoff the warm-up adds, accepted.** If the network drops during the background warm-up,
that panel's `import()` rejects. The browser caches that rejection for the life of the page, so
the panel shows the chunk-load card, with Reload, the first time it is opened, even though the
user never opened it offline. Eager loading could not fail this way: the same drop would have
failed the whole Studio load instead. A retry cannot help, because the module map re-throws
without a request (#1242). The warm-up runs after the Studio is usable and fetches only six
chunks, so the window is small, and Reload recovers.

**Adversarial trio (2026-09-27).** The owner asked for very high confidence, so the red team and
the Munger inversion ran as well as the checker. Neither found anything blocking. Together they
found three regressions against `main`, all fixed:
- **Save-Data.** The warm-up skipped Save-Data users, so Share and Workspace stopped working for
  them offline and after a deploy. On `main` they downloaded every panel at startup, so the skip
  saved them nothing. The warm-up now runs for everyone.
- **The Safari warm-up window.** Without `requestIdleCallback`, the warm-up waited 1.5 s between
  panels. That left a ~9 s window in which a tab restored after a deploy could not open a panel it
  had never opened. It now waits for idle once, then loads each panel as soon as the one before it
  has loaded.
- **Reset slide.** A cold open moved Slide settings' Reset baseline from the moment the panel
  opened to the moment its code arrived. The shell now records the slide as it was when opened,
  and the loaded panel takes that over once.

The review also led to three guards:
- A visible pending cue on the Share shell's rows: the arrow is a spinner, at the same size.
- A build failure when a lazy panel or the narration stack re-enters the Studio's startup closure,
  naming the module (`lazyOnlySuffixes` in `docs/scripts/inject-modulepreload.mjs`). A deliberate
  static import of `ShareSheet` made it fail and name both `ShareSheet.tsx` and `read-along-core`.
- The vetting harness's checks committed as `docs/e2e/panel-shells.spec.ts`. It covers frame
  parity, one slide-in, Escape and the failed load. The sheet tests are tagged `@crosswidth
  @webkit-phone`, so the nightly runs them on mobile and on real WebKit.

**The full end-to-end suite, run locally on desktop, tablet and mobile:** 669 of 692 passed. Of the
12 that failed:
- 3 were the panel-shells spec's own races, since fixed. Two had the chunk hold installed after
  the warm-up had fetched the chunk. One read the Chat composer a frame before it autosized.
  The spec now passes 70/70 across desktop and mobile, 5 repeats.
- 8 fail the same way on `main` `91cf5e1`, in all 16 runs (2 each):
  - `inline-grammar-marp-mirror`
  - `playground-stress` search
  - `split` auto-expand
  - `status-pill` exit window
  - `theme-import-style-sink` ×2
  - `webpage-export` ×2
- 1 is the `studio-instant-shell` flake below, measured separately on `main`.

**WebKit and Gecko.** The nightly Studio workflow was dispatched on the branch with the
panel-touching specs. Its WebKit phone, WebKit tablet and Gecko projects passed all 25 of their
runs, including crash-sentinel, back-gesture, and workspace backup and restore.

**Main-thread cost of the warm-up.** 4× CPU throttle, typing from 2 s after load, first 15 s,
medians of 5 runs each:

| | `main` | this branch |
|---|---:|---:|
| blocking time, all long tasks | 3,961 ms | 3,560 ms |
| blocking time while typing | 1,724 ms | 1,468 ms |
| longest task while typing | 172 ms | 164 ms |

The warm-up moves the panels' evaluation later, but it adds no jank: the branch reads slightly
better, within run-to-run noise.

**Accepted and not changed.** The inversion argued that splitting only Share and Workspace would
have taken 88% of the win without four of the shells. The owner chose all six, and this record
keeps that choice. The narration stack alone was not measured as a split of its own.

**One pre-existing flake, not this PR's.** `studio-instant-shell.spec.ts` › "a rect from another
orientation › is not replayed in portrait" fails intermittently against the FULL production build
(`npm run build`, which adds `inject-modulepreload` and `hoist-stylesheets`). It failed 6 of 8 runs
on `main`'s full build and 4 of 8 on this branch's. It passed on both under `build:e2e`, which is
what CI runs. `followups.d/2336-p3-packages-trio-followups.md` already tracks it, with older rates (1 of 2, 1 of 4). This PR adds a follow-up with the rates above.

**Resolved in the follow-up PR (2026-09-27): a harness artifact, not the shell.** Instrumented on
a failing run: viewport 390x844, `data-ssr-bp` mobile, cinema off, and the stored rect
`{"l":0,"t":0.37,"w":1,"h":0.2599}`, a 16:9 box at portrait fractions. That is not the landscape
rect the test stored. The test resized the live landscape page and reloaded at once, and the
reload's `pagehide` ran `persistRect` (`StudioShell.tsx`) before React had re-rendered out of
the cinema morph. It measured the full-bleed cinema box in the portrait viewport and overwrote
the landscape rect. Being portrait-shaped, that rect passed the aspect gate, and the seed replayed
it exactly as designed. When the app won the race, it stored a correct portrait rect, so even
the passing runs never tested the gate. The full build only shifts the timing. The spec now
loads portrait in a new page of the same context, and asserts the landscape rect is still in
storage. Measured: 20 of 20 on `npm run build` and 20 of 20 on `build:e2e`. With the aspect gate
forced open in the built HTML it fails 3 of 3 (`shell 45 vs app 16`), so it can still catch the
defect it names. The app-side window, a rotation followed within one frame by leaving the page, is
logged as a follow-up and closed in the paragraph below.

**Closed (2026-09-27): `persistRect` drops a rect measured while the layout lags the viewport.**
The media queries flip the moment the viewport rotates; `useBreakpoint` and `useLandscapePhone`
render the change only after a `change` event and a commit. StudioShell now records the
breakpoint and cinema state it last rendered, and at `pagehide` or `visibilitychange`,
`persistRect` compares them with `readBreakpoint()` and `readLandscapePhone()`
(`docs/src/lib/use-breakpoint.ts`), which read the media queries directly. When they disagree
it removes the stored rect, the same drop a layout that is not boot-shaped already takes, so the
next load's shell falls back to its compute path, which models cinema and portrait both. It
removes rather than keeps the prior rect because the prior one was measured in a session that has
since changed orientation, and the compute path models both cinema and portrait. Evidence: the "preview rect
persistence" block in `StudioShell.test.tsx` flips the media queries without firing `change`,
then fires `pagehide` or `visibilitychange`. Both cases fail with the check removed and pass
with it; a control case shows an un-rotated departure still stores a rect. In real Chromium,
`studio-instant-shell.spec.ts` › "a rotation and a pagehide in the same tick store no rect" rotates
the cinema phone to portrait with a `change` listener that fires `pagehide`. The listener is
registered from an init script, ahead of the app's own, because React commits the re-render in a
microtask after each listener and a later probe would see portrait already rendered. On a build
with the check disabled it stores `{"l":0,"t":0.37,"w":1,"h":0.2599}`, the same rect the flake
above left behind; with the check it stores nothing, 10 of 10. "Is not replayed in portrait" stays
20 of 20 on `npm run build`. On a real iPhone (2026-09-28, the owner, against feybon.com after
#2432 deployed): rotating out of landscape and leaving at once, then reloading, showed no jump at
hand-off. That check was reported, not recorded, so it carries no artifact.

## Warming Present, Fabricate and the reading view (2026-09-27)

The follow-up to this PR (`followups.d/2402-p3-warm-present-fabricate-read-for-offline.md`).
All three are `React.lazy` in `StudioShell.tsx`, and nothing fetched them until someone opened
them, so a user who went offline first got the chunk-load card. The idle warm-up now fetches
them after the six panels (`startStudioWarmUp` in `studio-warm.ts`, a module StudioShell loads
after mount so the queue adds almost nothing to startup: about 230 bytes gz, the effect that loads
it). A first cut that imported `studio-panels` from that module split it into a startup chunk of its
own, +3.2KB gz to save 1.9KB, so the module imports nothing the startup bundle has and StudioShell
passes those pieces in. The six panels stay out of that module: StudioShell still schedules
their warm-up at mount, as #2402 shipped it, so their offline guarantee never waits on an extra
download. If `studio-warm.ts` itself fails to load, only the new surfaces go unwarmed that
session.

**Warming a surface's chunk is not enough.** A first cut warmed the three chunks alone. On the
built site, Present opened offline but the reading view showed "This deck could not be turned
into an article": once open, it `import()`s `player-core` and `player-prune`, and the KaTeX
provider loads for a deck with math. Present's narration does the same. So each surface now
warms its whole on-demand path. `article-projection.ts` and `narration-projection.ts` name
their dynamic imports once, as module-level loaders, and export a `warm…Projection()` that
calls the same loaders. Both also call `loadDeckRenderFonts`, the one `import()` inside the
shared `buildDeckRender` (`share-export.ts`). A new `import()` on either path has to join its
list; the e2e spec below is what notices when one does not.

**What each costs.** A Playwright probe on the full production build loaded the Studio, let the
existing warm-up finish, opened one surface, and summed the gz size of every file it fetched
that had not been fetched already. Starter deck, 1440px Chromium:

| Surface | Fetched on first open, after the six-panel warm-up | Warmed for |
|---|---|---|
| Compose | ComposeView 105KB (ProseMirror); no further imports | everyone, unless Save-Data |
| Present | PresentOverlay 35KB, narration 1KB, `player-core` 99KB, voice model 6KB | everyone, unless Save-Data |
| Reading view | ReadArticle 6KB, `player-prune` 61KB, `deck-export` 13KB (used for a chart or diagram bake), font sheet 1KB (+ `player-core`, shared) | everyone, unless Save-Data |
| KaTeX provider | 77KB, loaded by both projections for a deck with math | the same, and only when the deck on screen has math |
| Fabricate | ~145KB of JS, plus the 856KB Mermaid bundle its Diagram specimen renders | only a browser that has opened Fabricate before |
| Mermaid bundle | 856KB, `export/mermaid-v11.min.js` | only a browser that has shown a diagram or opened Fabricate, and never under Save-Data |

With everything warmed, the same probe finds 0 bytes left to fetch when the reading view opens,
and only the 6KB voice model when Present opens.

**Why the rules differ.**
- *Save-Data.* The six panels warm under Save-Data because every visitor downloaded them at
  startup before #2402, so skipping the warm-up would save those users nothing. These three
  were never downloaded unless opened. Warming them (Compose, Present, the reading view) is ~320KB of new bytes per deploy (~400KB
  when the deck has math), so Save-Data skips them.
- *Fabricate.* Fabricate's JS alone is as large as Present and the reading view together, and
  most Studio visitors never open it. The first open sets `feybon-studio-fabricate-used`, and
  from then on the warm-up fetches it. That covers the case that matters: a deploy renames
  every chunk, so a returning author who goes offline after a deploy still has Fabricate.
- *Not warmed: the voice model* (`read-aloud.ts`). Neural read-aloud also needs its model
  weights, which are far larger and not warmed, so the module alone buys nothing offline.
- *The trade the six panels already make.* A browser caches a failed module fetch for the life
  of the document (#1242), so a warm-up that fails on a network blip leaves Present or the
  reading view showing the chunk-load card until a reload, where before it would have fetched on
  the click. The warm-up runs once, after startup, on a connection that has just loaded the
  Studio, so the blip window is small, and Reload recovers.
- *Mermaid: warmed only for a browser that draws diagrams.* See the next section.

**Compose, found on a real phone.** The owner ran the PR preview on an iPhone in airplane mode.
The Studio loaded, but the Compose tab stuck on its skeleton and then the chunk-load card replaced
the whole Studio: `ComposeView` is `React.lazy` too, and nothing warmed it. A phone-width
Playwright pass then tapped every tab offline; Compose was the only one that failed. It warms with
Present now, on the same Save-Data rule, since it is an editing surface people use offline.

**Evidence.** `docs/e2e/studio-warm-offline.spec.ts` serves the built site from a server it
then closes, which is a real network cut. It checks that Present and the reading view open
after an offline reload, that the Compose tab opens at phone size, that Fabricate opens for a browser flagged as having used it, and that
Save-Data warms none of them. Two SWEEP cases then open every on-demand surface offline in one
session: all eleven (`React.lazy` and `lazyPanel`) on desktop, and every tab at phone size. The
single-surface cases never covered Compose, which is how it reached a real phone; with the
Compose warm-up removed, both sweeps fail at "Compose did not load offline". A new on-demand
surface belongs in the sweep's list. The first one arrived with #2410 while this PR was open:
the venue clip notice renders inside a `Suspense` with no error boundary of its own, so offline its
failed load would have replaced the whole Studio. It is 1.7KB gz and warms for everyone, Save-Data
included. Against a build without this change, the first two tests fail
at the warm-up step ("the warm-up never cached PresentOverlay, ReadArticle, …").

### Backup and restore (2026-12-28, #4712)

Backup and restore load their code on the click, so with no network the first of each failed: "Backup failed" or
"Restore failed", then "Failed to fetch dynamically imported module". From the Library, whose dialog is a file of its own,
the whole Studio was replaced by the Reload card. A page left open while a new version was published failed the same way. The warm-up
now fetches that code (the lists in `workspace-backup-warm.ts` and `workspace-restore-warm.ts`).

It fetches the files and does not import them, unlike the panels above. Measured on the built site (2026-12-29), with the
connection cut during the warm-up and back before the click: every browser asks again for a file that only an `import()`
names, but WebKit never asks again for one that another module imports. Warmed by import, a lost `json-guard` broke the next
backup of a Library until a reload, where a page that warms nothing works. A failed `fetch` leaves nothing behind. The file
names come from the module's own built file (`warmFilesOf` in `studio-warm.ts`), because only the build knows them.

It comes last in the queue, after the theme and the fonts, so nothing the warm-up already stored arrives later. An earlier
cut ran it before Compose and Present: on slow 4G (1.6 Mbps) Present's files were then complete 1 to 4 s later than on
`main`, and a connection that dropped in that gap lost Present offline. The price is that a first backup is ready for
offline use later: the fonts wait for a pause in the typing, and on slow 4G they take until about 50 s after the page opens.

| Part | Fetched in the background | Warmed for |
|---|---|---|
| A backup (your Library packed in it), and restoring decks from it | 47 KB gzip in 12 files | everyone, Save-Data and LITE included |
| What a restore adds for Library items | 91 KB gzip in 8 files (174 KB on a LITE device, which has not loaded the layout core) | everyone, unless Save-Data or LITE |

The first part goes to everyone because the Settings and Library panels that offer it do. On a LITE device or under
Save-Data, restoring Library items offline still fails unless that browser has done it before. It stops before it writes.

Two limits remain on every device. A layout whose sample slide draws a chart needs that chart's kernel, and only the
kernels the deck on screen names are warmed; without it the restore keeps the decks and names the layout under "Not
restored". And if the connection drops during the warm-up and stays down, a backup still fails offline; back online it
works. A file the panels above import as well keeps their accepted tradeoff: in WebKit its loss lasts until a reload. A backup or restore whose own code did not load now says part of the app
did not load and to reload, in place of the file's address.

`workspace-backup.ts` no longer re-exports `workspace-backup-meta.ts`. With the re-export, the new `import()` split an
icon into a startup file of its own (+63 B gzip and one request); without it, the startup files match `main`'s.

### The chart kernels of the deck on screen (2026-12-11)

The docs site's ESM engine carries no chart kernels; `render-engine.ts` loads the ones a deck names before it renders
(`ensure-charts.ts`). The preview renders only the slide on screen, so a chart further on is never fetched online. The
reading view renders the whole deck in the Studio's own page, and offline it threw a ChunkLoadError on that kernel:
"This deck could not be turned into an article". #3893 put a bar chart on the Welcome deck's third slide, and the
nightly sweep went red (run 48636639299).

The warm-up now loads the kernels the deck on screen names, and the callout layer when it writes a callout, through the
same loader the render uses (`chartKernelWarmFor` in `studio-warm.ts`). It runs after the first slide, which has loaded the
engine, and on the same rules as the reading view: never under Save-Data or on a LITE device. Like the plugin libraries,
it covers the deck on screen only; a deck opened later loads its own kernels online. A bar chart costs 43KB gz beyond
the engine's own chunks (`chart-bar.js` and the 13 static chunks it does not share with `engine.js`).

The desktop sweep now runs on its own deck, with a bar chart on slide 6, and waits for `esm/chart-bar.js` in the cache.
Against a build without the warm step it fails at "the warm-up never cached … chart-bar.js".

## Warming Mermaid for diagrams met offline (2026-09-27)

The follow-up logged by the section above. The Mermaid bundle
(`/playground/v/<hash>/export/mermaid-v11.min.js`, 876,604 bytes gz at level 6, the route budget's
measure: 856KB, which the follow-up's "877KB" counted in decimal kB) loads only when something first
needs it, and the service worker caches it only then. Offline, a diagram this browser has not
rendered since the last deploy renders as `data-mermaid-state="unavailable"` and shows its source.

**Where the gap actually is.** A deck on screen with a diagram already loads the bundle at startup:
StudioShell's diagram check (`mermaid-check.ts` › `checkDiagrams`) parses every fence 900ms after
mount, and the preview frame loads the same URL. So the KaTeX rule, "warm when the deck on screen
needs it", would warm nothing that is not already on its way. The gap is a diagram met LATER in an
offline session: another deck opened, a diagram typed, or Fabricate's Diagram specimen. None of
the built-in decks has a diagram, so a new visitor never needs the bundle.

**The rule.** The warm-up fetches the bundle, without running it, for a browser that has shown a
diagram (`feybon-studio-diagrams-used`, set by the diagram check whenever the deck on screen has
one) or opened Fabricate (`feybon-studio-fabricate-used`, since its gallery carries the Diagram
specimen), and never under Save-Data. It queues after KaTeX and before Fabricate.

**The bytes.** 856KB gz is more than Compose, Present and the reading view together (~320KB), so
warming it for everyone would nearly quadruple what the warm-up costs a visitor per deploy, for a
feature most Studio visitors never touch. A browser that has shown a diagram pays the same 856KB
the first time it renders one after each deploy anyway; the warm-up moves that fetch to idle time
at startup. The price is a session where that browser shows no diagram at all: it downloads the
bundle for nothing, once per deploy. That is the trade Fabricate's rule already makes, for the same
population: people who have used the feature. Save-Data opts out, as it does for every surface
that no visitor downloaded before.

One more cost, accepted: when a diagram user's deck on screen has a diagram, the diagram check
starts the same download 900ms after mount. If that download is still in flight when the warm-up
reaches Mermaid (a slow link), the service worker misses its cache and fetches a second copy. Not
queueing Mermaid for such a deck would need the diagram detector in the warm-up's input, and the
Studio's startup budget has 7 bytes of headroom after this PR; the preview frame and the diagram
check already race each other for the same file.

**Startup cost.** The flag, the key and the extra warm-up input add bytes to StudioShell's startup
chunk; the bundle fetch itself lives in `studio-warm.ts`. Measured with the route-budget rule on
`npm run build`, this PR's two items together take Studio startup JS from 621,965 to 622,143 bytes
gz (+178), inside the 622,150 budget.

**Evidence.** `studio-warm-offline.spec.ts` › "a diagram never rendered online draws offline, for a
browser that has shown one before": flagged as a diagram user, the online session shows the starter
deck (no diagram), so only the warm-up can fetch Mermaid; offline, the test types a flowchart into
the editor and requires `data-mermaid-state="rendered"`. On a build with the warm-up disabled it
fails at "the warm-up never cached … mermaid-v11.min.js", and with the wait removed the diagram
reads `unavailable` offline. With the warm-up it passes 10 of 10. The first test now also asserts a
browser with neither flag never fetches Mermaid, the Fabricate test that opening Fabricate alone
warms it, and the Save-Data test, flagged as a diagram user, that Save-Data skips it.

**On the live site (2026-09-28).** Two surfaces beyond the built-site spec:
- *Chromium against feybon.com*, with a throwaway script. It shows a diagram, deletes the
  cached bundle (the state a new `/playground/v/<hash>/` leaves), reloads with a diagram-free
  deck, and waits for the warm-up to cache it again. It then cuts the network and types a
  diagram, which draws. Without the flag, the warm-up does not fetch the bundle. With nothing
  cached, the same cut leaves a diagram `unavailable`, which shows the cut is real. 9 of 9 checks
  passed, twice. One trap in doing this: Playwright's `context.route` and `setOffline` do not stop
  a service worker's own fetches unless `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1` is set,
  so without it an "offline" run proves nothing. The script caught this through its own
  negative case.
- *A real iPhone*, by the owner: in airplane mode, a diagram met offline drew. This covers iOS
  Safari's service worker, where the Compose gap above was found. It was reported, not recorded,
  so it carries no artifact.

## When the warm-up starts (2026-10-22)

The warm-up ran at **mount**: `StudioShell` scheduled `warmPanels` and the `studio-warm` queue as soon as the island
hydrated, and `requestIdleCallback` (or Safari's 1 s timer) fires during network waits, which at startup are the
engine's. "After first paint" above meant the page's first paint, not the first slide's. On a throttled phone profile
the queue landed in the seconds around the first slide and kept the main thread 75-83% busy for 3 s after it
(the Studio performance audit, PR #2868).

Both queues now start from `first-slide.ts` › `afterFirstSlideAndPause`: once the live preview has painted its first
slide (`markFirstSlideShown`, called from `onPreviewFirstRender`) **and** the user has made no pointer or key input
for 3 s. Each keystroke restarts the pause, so the warm-up never lands on someone typing. A preview that never paints
releases it after a 6 s backstop, and a Studio that opens with the preview hidden releases it at once. The idle scheduling inside `warmPanels` is unchanged.

The Editor's first lint pass and the Coach's first assessment wait for the first slide too: both load the lint core
(256 KB), which ran about a second before the slide.

Measured on the same phone profile, three cold loads each:

| | Before | After |
|---|---|---|
| Lint core requested | 6.0 s, before the slide | 7.6 s, after it |
| First warm-up chunk requested | about 1-3 s after the slide | about 4.7 s after the slide |
| Main thread busy in the 3 s after the slide | 2.2-2.5 s | 1.26-1.62 s |
| First slide | 6.2-7.7 s | 5.8-6.4 s |

**The trade.** The offline guarantee above now needs the user to have stayed online until a few seconds after the first
slide and one pause, rather than until the first idle callback after mount. A user who loads the Studio and goes
offline within those seconds, without opening a panel, gets the chunk-load card for the panels they never opened. That
window was already about 1-3 s; it is now about 3-5 s longer.

## Warming the fonts the first slide skipped (2026-11-08, #3076)

Since #3074 the live preview frame waits only for the faces its visible slide uses. The rest arrived on the edit that
first needed them: the first emoji, the first code block, `finish: sketch`, a new weight. Until then the text showed
in a fallback face and swapped once.

`studio-warm.ts` now ends its queue with one step per face the base sheet declares: 17 text faces, 3 icon faces and
the 11 emoji slices, about 2.7 MB. KaTeX's 20 faces are left out, because the sheet carries them only once a deck has
math. Each step runs `fetch(<themeBase>fonts/<file>.woff2, { priority: 'low' })` and reads the body to the end.
`warmPanels` waits for one step to finish and yields to the idle scheduler before the next. The steps run after every
other warm-up in the queue, behind the same gate (`afterFirstSlideAndPause`), and each also waits for
`firstSlideShown` itself. Save-Data skips them all.

**The cache match is the point, so it was checked in a real browser.** The URL is the one `theme-fetch.ts` writes into
the frame's sheet, and a page `fetch` has the same mode (`cors`) and credentials (`same-origin`) as the srcdoc frame's
font request. Chromium, a production-like HTTP/2 server (`serve-h2.mjs`, `max-age=600`), service worker blocked:

| Arm | Frame font requests after adding an emoji, a code block and `finish: sketch` |
|---|---|
| After the warm-up (31 fetches done) | 7, all from the disk cache, 0 bytes over the network |
| Same edit before the warm-up (control) | 10, all from the network |

Across engines, counting the font requests that reach a plain HTTP/1.1 server (`max-age=600`) after the same edit:

| Engine | After the warm-up | Before it (control) |
|---|---|---|
| Firefox (Playwright) | 0 | 9 |
| WebKit (Playwright, Linux, persistent profile) | 0 | 11 |

Run WebKit with a persistent profile (`launchPersistentContext`). In Playwright's default ephemeral context WebKit has
no disk cache across preview documents: it re-requested even the faces its own frame had loaded at startup, 8 with the
warm-up and 8 without, which is a property of that harness and not of the change. Safari on macOS and iOS was not
reached; it is UNVERIFIED.

**Each file waits for a quiet moment.** The first cut ran the font steps back to back once the queue reached them. A
full e2e run then caught `demo-mobile.spec.ts` "the editor follows the typing on real WebKit too" failing: 1 of 3 runs
passed on this change against 4 of 4 on `main`, and with only the warm-up's font fetches aborted it passed 3 of 3. The
tour types through the source, not through key events, so the pause gate read it as an idle user, and the downloads
landed mid-tour and starved its frames. A person typing after the queue starts would meet the same thing on a slow
phone. Now every font step also awaits `first-slide.ts` › `whenQuiet`: 2 s with no pointer or key input and no source
change (StudioShell marks each change with `noteActivity`). After the fix the WebKit case passed 3 of 3, and the whole
`demo-mobile.spec.ts` file passed on `webkit-phone` and `mobile` twice over. The cache check above gave the same result
on the fixed build.

**With the service worker in control** (most visits after the first), the warm-up's fetches go through `sw.js`, which
serves `/playground/v/<hash>/` cache-first and stores each response in its assets cache. The frame's later request is
then answered from Cache Storage rather than the HTTP cache, and the 31 files (about 2.7 MB) stay on the device until a
deploy renames the folder. That is a deliberate trade: the fonts also work offline. The worker's network fetch on a
miss drops the page's `priority: 'low'` hint, so the idle, one-at-a-time queue is what keeps the download off the
startup path.

**Startup cost, measured.** `npm run perf:startup` on the phone profile, `main` and this change served side by side
over HTTP/2, cold loads alternated:

| | `main` | this change |
|---|---|---|
| Visible, median, round 1 (7 loads each) | 5.03 s (4.61-6.80) | 5.13 s (4.66-5.97) |
| Visible, median, round 2 (7 loads each) | 4.87 s (4.72-5.58) | 4.88 s (4.58-6.06) |
| Main thread busy in the 3 s after the slide, round 1 / round 2 | 0.91 s / 0.84 s | 0.95 s / 0.88 s |
| Main thread busy in the 15 s after the slide (`AFTER_MS=15000`, 4 loads each) | 1.87 s (1.61-2.12) | 2.08 s (1.73-2.48) |

Again on the build with the quiet gate (below), the same day, 7 loads each and then 4 with `AFTER_MS=15000`:

| | `main` | this change, quiet gate |
|---|---|---|
| Visible, median | 5.40 s (5.20-6.52) | 5.15 s (4.92-5.87) |
| Main thread busy in the 3 s after the slide | 1.09 s (0.99-1.42) | 1.20 s (0.92-1.45) |
| Main thread busy in the 15 s after the slide | 1.87 s (1.83-2.05) | 2.01 s (1.81-2.13) |

The first slide does not move, and the 3 s window cannot move: the queue starts only after 3 s without input. The
15 s window holds the warm-up itself. It costs about 0.2 s of main-thread work, spread over idle callbacks, with
overlapping ranges on four loads. The worst long task across all runs was 395 ms on this change and 372 ms on `main`;
round 2 had 287 ms against 294 ms, so the difference is run-to-run noise. The download is the same as before #3074; it has moved off the startup path.

## Foreground work holds the warm-up (2026-11-17)

**The quiet gate read a click as the end of the work it started.** The chat's `render_slide` look and its draft fit
(`draft-fit.ts`) build a capture frame and shoot a slide on the main thread, under a 15 s budget
(`DRAFT_FIT_TIMEOUT_MS`). They start from a click, so the gate's 2 s with no input ran out about 2 s into the render.
On a Full device the warm-up then loaded the Compose, Present and Read chunks and fetched font after font beside it.
A Lite device runs neither (`saveData` is true on Lite), which is why the look's flake lived on the Full path.

Measured on `webkit-phone`, 4 workers ×50, video and trace recording on, `?tier=full`. Across the 50 looks, 651 font
warm-up steps started inside a render, and in about a third of them the panel chunks did too. In the one render that
overran (18.5 s), the queue loaded ClipNotice, hide-ops, ComposeView, PresentOverlay (3.2 s) and ReadArticle (1.5 s)
in turn, then fourteen fonts, while the capture frame took 3.6 s to load and the camera 5.9 s to inline its fonts.

**The fix is a hold.** `first-slide.ts` › `holdWarmUps()` returns a release. While any hold is out, no warm-up starts
its next step. `whenQuiet` waits for it, `afterFirstSlideAndPause` does not start the queue under it, and the Studio
schedules both of its queues through `heldWarmPanels(warmPanels)`, which makes each item wait for the release before it
loads. The wrapper sits in `first-slide.ts` rather than in `warmPanels` because the Playground imports `lazy-panel.tsx`
at startup and runs no draft render: inside `warmPanels`, the hold cost the Playground 443 bytes of eager JavaScript. A release counts as activity, so the queue resumes only after a fresh 2 s pause. A step
already loading runs on. Both draft-fit renders hold it from the start until they settle, or until their budget runs out, so a render that
never settles cannot stop the warm-up for good. The chat (`ArchitectChat.tsx`) also holds it for the whole turn, from
Send until the reply lands or fails: an item that started while the model was answering was still loading when
`render_slide` began (the one red of 200 in the second measurement below), and with a real model that wait is seconds.

Measured with the slide camera's font fix (`engineering/gotchas/fonts.md` › "A one-slide capture fetches fonts its
slide never draws") in the same branch, webkit-phone, Full forced, 4 workers ×200, recording on, one machine:

| | over budget | median | p90 | p99 | renders with a warm-up step inside |
|---|---|---|---|---|---|
| before | 11 / 200 | 10.89 s | 14.28 s | 18.33 s | 200 |
| render hold + camera fix | 1 / 200 | 8.84 s | 11.78 s | 13.73 s | 1, started 65 ms before the hold |
| + turn hold | 2 / 200 | 9.34 s | 11.58 s | 13.57 s | 1, started after the budget released the hold |

The two that still ran over had no warm-up beside them and 9.9 s and 13.6 s of main-thread lag: a 4-core runner with
four recording WebKit workers starving the page. The turn hold does not show in this harness, whose mocked model
answers at once; it closes a gap that a real model's latency opens. Unit tests count the items loaded under a hold
(`first-slide.test.ts`, `lazy-panel.test.tsx`, `draft-fit.test.ts`, `studio.chat-warm-hold.test.tsx`). Exports do not
take the hold today. An export competes with the same queue, but it has no hard budget and shows its own progress.

## Delivery

One branch, one PR, one commit per split. Share + Workspace goes first, because it is the
largest win and the only one that needs two panels to land together; then Chat, Library,
slide settings and Lenses. The per-commit savings will differ slightly from the table,
which was measured in a different order. Each commit:

1. makes the split, following the pattern above;
2. ratchets `docs/route-budget.json` `studio.eagerJsGz` down to the new measurement, which
   the gate requires anyway (it fails when a route falls more than 5% under budget);
3. runs `npm run lint`, the docs unit tests and `cd docs && npm run build` (which runs the
   budget gate).

Before the PR opens:

- **Real-surface checks (HARD RULE #23).** In the built site, open each panel at 1440, 820
  and 390px widths and capture `tools/screenshot.js` evidence. Load the Studio online, wait
  for the warm-up, go offline (Playwright `setOffline`), and open Share and Workspace.
  Run the self-driving tours, which open these panels.
- **Maker-checker.** One `checker` agent on the diff: the list of modules that left the
  startup set, their import-time side effects, and the mount gates.
- **Performance evidence (HARD RULE #19).** The PR's `## Performance` section carries the
  before/after table from the gate. `npm run bench` measures the engine, not the site, so the
  `route-budget.json` diff is the durable before→after record.
- **Changelog.** One `changelog.d/` fragment: the Studio starts with ~139KB less JavaScript.

## What this plan does not cover

- The ~67KB narration/TTS stack itself. After this change it loads when someone opens Share,
  Workspace or Present, rather than being slimmed.
- The deferred bytes. The route-budget gate counts only the startup set; nothing watches the
  total a session downloads (`check-route-budget.mjs` header).
