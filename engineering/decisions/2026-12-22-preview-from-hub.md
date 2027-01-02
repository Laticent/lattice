---
status: in-progress
summary: >
  Slice S3 of the typing-latency plan (#4459). The Studio's live preview now starts its render on the focus hub's frame
  lane, from the text the editor already gave the hub, instead of waiting for the shell's transition to commit. This
  is a narrow form of design B in the 2026-10-23 note: the hub schedules nothing and knows nothing about documents. The
  preview subscribes to it and renders the hub's text only when every input it reads is provably the one the shell
  would hand it for that text. Otherwise it waits for the commit, as before.
---

# The preview renders from the hub, not from the commit

**Asked.** The typing census (`2026-12-21-typing-latency-census.md`, §"The three biggest costs", item 1, candidate
fix (a)) measured the preview waiting **13 / 21 / 44 ms** at 50 / 300 / 1,000 slides for the shell to re-render
before it could start. The owner approved fixing it as slice S3 of the `typing-latency` plan (#4459, comment
7934785714). Measured results: §Results.

## How a keystroke reached the preview before

1. CodeMirror applies the key and feeds the hub the new text at once (`Editor.tsx`, `hub.update(text, { span })`).
2. The shell takes the text in a transition (`StudioShell.tsx`, `React.startTransition(() => setSourceRaw(text))`).
3. React re-renders the shell in slices. Every whole-deck memo keyed on `source` runs, then the rail, then the commit.
4. Only then does `DeckPreview`'s change-trigger effect schedule a frame, and the render runs on that frame.

Step 3 is the wait. The hub already held the text at step 1.

## The design

**The preview subscribes to the hub's frame lane** (`FocusedPreview.tsx`). On each new hub revision whose text differs
from the text of the props it last committed, it computes the render's text inputs from the hub's outline and starts
a render at once (`DeckPreview`'s scheduler, `flush()`). *(Since 2026-12-30 that render is a high-priority task queued in the
frame, so the letter paints first: `2026-12-27-compose-typing-transition.md`.)* The shell's transition still runs and commits. When it does,
its props equal what was already drawn, and the render is skipped.

**One hub change, opt-in.** The hub refreshes its focus silently when an edit leaves the caret in the same part, so a
subscriber never heard ordinary typing. `subscribe(…, { edits: true })` now also hears those revisions. No existing
subscriber passes it, so none of them changes behavior. The hub still knows nothing about documents or rendering.

### Which inputs come from where

| Input | Lead render (the hub's text) | Why it equals the shell's for the same text |
|---|---|---|
| `sample` | front matter + `unitText` of every unit, joined by `SLIDE_SEP` | The same expression the shell uses (`slides`, `useLensEditorSample`) under the full lens |
| `slideMarkdown` | front matter + `unitText` of the shown unit | The same as `editorSlideAlone` |
| `drawn` | `hasDrawnFence(sample)` | The same function as `editorDrawn` |
| `slideIndex`, `slideCount` | the props | Gate: the hub's focus is on the props' slide, and the unit count is the props' |
| `panePage`, `pageIndex`, `caretText` | the props, which `FocusedPreview` reads from the hub on the sync lane | Already current |
| theme, palette, mode, `extraCss`, `deckId`, origins | the props | Not derived from the slide text (gates below cover what is) |

### The gates (all must hold, or there is no lead render)

1. **Full lens, no live session, no local layouts, no saved finishes.** A reader lens reshapes the deck
   (`lente-cut`). A live session takes the editor's text on another path. Local-component and saved-finish CSS is
   chosen by what the text names (a `finish-<name>` class can sit in any slide), so a key could change `extraCss`.
2. **The editor's newest text.** The hub's text must equal the editor's newest emission, the text the shell's
   transition is about to commit (`editorNewest`). A hub text from another writer waits for the shell.
3. **The front matter is unchanged** (`frontMatterBlock(text) === fm`), so `previewFm` and the theme still hold.
4. **The same units, the same parts.** The unit count and every unit's heading-part count match the shell's
   outline. A key that makes or removes a slide (`---`) or a heading split takes the commit path. This is the stale
   slide index the plan warned of: a lead render never pairs the new text with an old index.
5. **The hub's focus is on the props' slide** (`focus.unitIndex === viewChunks[viewIndex]`).
6. **No pane slides** before or after (`mayHavePaneSlides(text)` false, `paneCounts` unset), so `paneCounts` stays
   unset for that text.

### No rollback, no double render

- **A lead render's text is always the hub's newest.** The shell may then commit an older text. The editor's
  transition trails the keyboard, and `StudioShell`'s `paired` already says when. While the props are not paired, the
  preview keeps rendering the lead text, never the older props. Once a paired commit lands, the props win again.
- **When a lead gate fails, the last lead text stays in force** until a paired commit, so an older trailing commit
  cannot draw over a newer lead render. A trailing commit of another shape draws nothing: in such a render the shell's
  `deckIndex` already reads the hub's newer outline, and pairing it with the lead's text would draw the wrong slide.
- **It always catches up.** The transition carrying the newest text always commits, and that commit is paired.
  Clearing the lead then draws the props, unless the frame already shows them. A trailing commit may already have
  carried every input the paired one has, so the change trigger alone would not fire.
  So a burst that ends on a gated key still ends on the final text. A writer that is not typing (a deck switch, a load,
  an undo, a settings write) clears the editor's echoes first, so its commit is paired and wins at once.
- **The catch-up commit draws nothing new.** `DeckPreview` keeps the inputs of the last render it issued. Only its
  change trigger (a props change) and the lead's clear compare against them, and they report a paint instead of
  drawing again, so the shell's saved slide still re-arms. Every other trigger renders as before: Retry, images ready,
  a measured split, plugin defaults, a palette or mode flip, the `active` edge. A failed render forgets the inputs.

## Against the 2026-10-23 recommendation

The 2026-10-23 note (`2026-10-23-fuoco-owns-preview-state.md`) recommended "A, then C; not B". It guessed B would save
0-20 ms on an 8-slide deck and saw no second renderer to coalesce. The census measured the shell's wait at 13 / 21 /
44 ms, growing with the deck. This change is **a narrow form of B**: the trigger moves to the hub's frame lane, but
the scheduler, its heavy-render rules and the watchdog stay in `DeckPreview`. The hub learns no document facts. It
does not replace the per-host schedulers or the Playground's version bump. The 2026-10-23 note keeps its
recommendation; it gains a dated pointer here.

## Results

Measured with `tools/typing-latency-census.mjs` on this repo's own build (`npm run build`, then
`cd docs && npm run build:e2e`), quiet machine, isolated keys, 48 keys per run.

Key → patch, in ms, p50 / p95. Two runs each; before is `main` at d28a1be.

| Engine | Slides | Before run 1 | Before run 2 | After run 1 | After run 2 |
|---|---:|---:|---:|---:|---:|
| Chromium | 50 | 50.9 / 68.8 | 48.8 / 64.0 | 41.7 / 63.0 | 46.2 / 59.7 |
| Chromium | 300 | 84.7 / 110.1 | 80.8 / 103.5 | 74.9 / 102.1 | 70.3 / 89.1 |
| Chromium | 1,000 | 182.7 / 236.1 | 171.4 / 279.2 | 160.1 / 210.9 | 140.7 / 197.7 |
| Firefox | 300 | 107 / 160 | | 86 / 129 | |
| WebKit | 300 | 99 / 160 | | 84 / 134 | |

The p50 falls about 6 / 10 / 27 ms at 50 / 300 / 1,000 slides on Chromium. Each drop is larger than the spread
between two before runs (2.1 / 3.9 / 11.3 ms). It is about half the wait the census measured (13 / 21 / 44 ms).

Why only half: the stage split shows the shell's memo work inside key → patch fell (7.5 → 5.6, 19.5 → 16.8,
48 → 38.7 ms) but did not leave. The hub's frame lane fires on the next animation frame, and by then React has
already run some transition slices. A sync or microtask lane would take more of the wait off, at a cost to
key → editor. That is a separate decision, not made here.

Studio eager JS grew 678 B gzipped, 261 B under the ceiling (`docs/route-budget.d/preview-from-hub.md`).

## Not verified

- The desktop app's own webviews (WKWebView, WebView2) and phones: UNVERIFIED, as in the census. Firefox and WebKit
  here are Playwright's Linux builds.
- A reader lens, a live session, a deck with local layouts or pane slides: these keep the commit path by design.
  Their latency is unchanged, and this note does not measure them.
