---
status: in-progress
summary: >
  A key typed in Compose no longer waits for the whole Studio to redraw. An edit typed in its text now reaches the shell as a
  React transition, through the same function and echo list as Source, and the live preview draws right after the letter is
  painted, ahead of React's render of the shell. At 4x CPU the wait for the letter falls from 180 to 72 ms at 40 slides and
  from 276 to 128 at 120; in Source from 84 to 40 and from 108 to 40. The price is in Source in Chrome: the slide is done
  changing 14 to 42 ms later at 4x. Live sessions, and every write made while the text does not have the focus, still render at
  once. Taking the deck text out of the shell's render is a separate step, sized here.
---

# Compose typing is a transition

**Asked.** The owner wants the Studio much faster with the same results for the user. The optimization desk measured Compose,
the default editor, at about twice Source's time per key (item 3 of its plan, 2026-12-27).

## Where a Compose key's time went

Measured with `EDITOR=compose CPU=4 node tools/typing-latency-census.mjs 40 chromium` on `main` at 2b990f84. The profile
splits the time from the key to the preview's change (median about 104 ms while profiled):

| Stage | Before | After |
|---|---:|---:|
| React | 27.1 | 1.2 |
| Browser style, layout, paint | 17.3 | 16.8 |
| ProseMirror and Compose's emit | 14.4 | 14.2 |
| Preview render bridge | 12.7 | 13.0 |
| Studio shell and slide rail | 13.9 | 0.7 |
| Autosave | 3.8 | 0 |
| Sanitizer | 3.3 | 3.3 |

Compose called `setSourceRaw(text)` synchronously, so React rendered the whole shell before the browser could paint
the letter. Source stopped doing that on 2026-10-29 (`2026-10-29-studio-activity-audit.md` §2).

This table's window ends when the preview changes. The wait the author feels is longer: it ends when the letter is on
screen, and is the clock used below.

## Result

Measured 2026-12-30: `main` at 4266d11c9 against this branch, four rounds, builds alternated, one machine, 20 keys a run.
Each cell is the median of the rounds' medians, `main` → this branch, in ms. "4x" is Chrome with its CPU slowed four times;
the other rows are unthrottled.

- **Letter shows**: the key to the frame that shows it (Event Timing, 8 ms steps).
- **Slide starts**, **on screen**, **done**: the key to the preview's first change, to the next frame after it, and to its last
  change before the next key. Keys come 400 ms apart, and 110 ms apart in the last column.

| Editor, browser, slides | Letter shows | Slide starts | Slide on screen | Slide done, one key at a time | Slide done, fast typing |
|---|---|---|---|---|---|
| Compose, Chrome, 4x, 40 | 180 → 72 | 136 → 103 | 193 → 145 | 306 → 295 | 142 → 150 |
| Compose, Chrome, 4x, 120 | 276 → 128 | 216 → 176 | 318 → 251 | 392 → 387 | 384 → 238 |
| Compose, Chrome at iPhone size, 4x, 40 | 200 → 176 | not measured | not measured | not measured | not measured |
| Compose, Chrome at iPhone size, 4x, 120 | 504 → 420 | not measured | not measured | not measured | not measured |
| Compose, Chrome, 40 | 40 → 24 | 28 → 28 | 40 → 40 | 182 → 183 | 31 → 46 |
| Compose, Chrome, 120 | 60 → 32 | 46 → 42 | 66 → 58 | 201 → 197 | 50 → 60 |
| Compose, Firefox, 40 | 16 → 24 | 58 → 26 | 68 → 34 | 215 → 184 | 70 → 33 |
| Compose, Firefox, 120 | 24 → 24 | 82 → 38 | 92 → 46 | 238 → 198 | 90 → 45 |
| Compose, WebKit, 40 | 48 → 24 | 44 → 38 | 91 → 74 | 198 → 191 | 48 → 68 |
| Compose, WebKit, 120 | 80 → 40 | 75 → 65 | 146 → 107 | 228 → 219 | 78 → 97 |
| Markdown, Chrome, 4x, 40 | 84 → 40 | 48 → 62 | 87 → 97 | 230 → 247 | 71 → 103 |
| Markdown, Chrome, 4x, 120 | 108 → 40 | 65 → 72 | 108 → 122 | 260 → 274 | 93 → 135 |
| Markdown, Chrome, 40 | 28 → 16 | 16 → 24 | 28 → 37 | 170 → 179 | 18 → 36 |
| Markdown, Chrome, 120 | 32 → 16 | 20 → 26 | 31 → 39 | 175 → 182 | 22 → 38 |
| Markdown, Firefox, 40 | 24 → 20 | 20 → 22 | 38 → 28 | 176 → 178 | 40 → 28 |
| Markdown, Firefox, 120 | 32 → 24 | 22 → 28 | 42 → 34 | 180 → 185 | 40 → 32 |
| Markdown, WebKit, 40 | 32 → 16 | 26 → 29 | 82 → 57 | 180 → 183 | 31 → 52 |
| Markdown, WebKit, 120 | 40 → 16 | 29 → 32 | 90 → 57 | 183 → 187 | 33 → 56 |

- **The letter** shows sooner everywhere but Firefox in Compose, where it moves by one 8 ms step or not at all. At iPhone size
  the tool saw no slide change while typing, so only the letter is measured. The gain there is smaller, and its p90s overlap.
- **The slide in Compose** starts sooner or at the same time. With keys 400 ms apart it is done no later. With fast typing
  it is done 8 to 20 ms later in five cases, and sooner in the other three.
- **The slide in Source** pays for the letter. In Chrome it is on screen 8 to 14 ms later, and done 7 to 17 ms later with keys
  400 ms apart, 16 to 42 ms later with fast typing. In Firefox and WebKit it is on screen 8 to 33 ms
  sooner, and WebKit's last change under fast typing comes about 22 ms later.
- **Bringing the end back.** The first version left the draw behind React's render of the shell, and Source at 4x and 120 slides
  began to change at 123 ms, against 69 on `main`. Giving the draw priority brought that to 73. The rest is the order itself:
  the letter is painted first, and the slide lands in the next frame.

## What changed

- **`takeTyping` (`StudioShell.tsx`)** is the one way an author's edit becomes a transition, for Source and Compose: the text
  joins the echo list, the undo history takes it at once, and the shell renders it when it can.
- **ComposeView says which change is typing** (`ComposeChangeMeta.typing`): an edit made while the text surface has the
  focus. The shell never infers it.
- **`catchUpEditor`** counts Compose's own surface as typing. Without that, every key would force the render of the key
  before it. A press, a click, a shortcut, and a key in a note field still catch up first.
- **`ComposeView.tsx` takes `latestValue`**, as the Markdown editor does. A render that trails the typing is not an outside
  change, so it is skipped. A view built while `source` trails starts from the newest text.
- **The live preview's lead** (`2026-12-22-preview-from-hub.md`) now serves Compose too, because it reads the same echo list.
- **The lead draws after the letter's frame, not inside it** (`afterPaint`, `FocusedPreview.tsx`). It drew in that frame and
  held the letter back, in both editors. It now runs as a `scheduler.postTask` task of `user-blocking` priority, ahead of React's
  slices. Without `postTask` it is a timer, which React's slices can get ahead of.
  **A key that comes while the last draw still waits draws inside its own frame.** Without that, a held key put the draw off again and
  again: at 4x and 120 slides in Source the slide stood still for 1.8 s, until the key was let go.
- **While typing is in flight, any render of an older text is skipped** by the undo history and the focus hub
  (`isStaleSource`), whoever wrote it.
  They used to skip only the editor's own earlier texts. A note's save rendered alone, just before a key typed after it, was
  then recorded as an outside change, and the first undo did nothing. Source had this gap already.
- **Chat's Auto edit** carries the text it was made on, and is refused if the deck has moved. It read the rendered `source`, so
  keys still in flight could be overwritten. Source had this gap already.

## What stays synchronous, and why

- **A live session.** Compose's text reaches the shared text from a render, not at the key as Source's does. A
  co-editor's change landing before that render would replace the author's last letters. Typing in Compose in a live
  session is as fast as before, no faster.
- **A step of its own** (a slide delete, a pane pick, a panel's write). Its Undo notice compares itself with the rendered
  `source`, so a trailing `source` would dismiss the notice as it appeared.
- **A note or title saved as its field loses the focus.** That save lands after the press has caught up and before the click,
  so the click's handler would read text without it.
- **The plain-text fallback**, shown when the editor cannot be built. React puts a controlled field back to its value after
  each input, so a trailing value would undo the letter and move the caret.

## The next step: the deck text out of the shell's render

Not built here. The shell's new structure is designed first, so it is reworked once (issue 4591).

After this change the shell, its React render and the slide rail cost about 37 ms of main-thread work per key at 120 slides
and 4x, all of it after the letter is on screen and in slices that yield. So step two would shorten the wait for the letter
very little for one author. It would free the thread sooner, which matters when keys arrive faster than the thread clears.

- **Size.** 196 lines of `StudioShell.tsx` read `source`, 28 hooks depend on it, and 11 of its children take it as a prop.
- **Risk.** Undo notices, autosave, the live session, checkpoints and lint all take their moment from a render of `source`.
- **Live sessions do not need it.** `LiveController.update` could offer its rebase as a call. Compose would hand its text to the
  shared text at the key, as Source does, and could then take the transition. That is a small change of its own.
- **What grows with the deck** is the page that holds every slide, not React. Per key at 4x, 40 slides then 120: hit-testing
  under a still mouse pointer 10 then 33 ms, compositor commits 19 then 30, paint 9 then 19, layout 5 then 12. Drawing only
  the slides near the screen is the fix for that, and is Perf 4's (issue 4591).
- **Larger costs before the letter shows**, same run as above: the browser's style, layout and paint (45 ms), ProseMirror and
  Compose (39 ms), the preview bridge (23 ms). Reading style rules in `pill-sheet.ts` averaged 18 ms a
  key, but removing it (#4592) did not move the median beyond noise, so a few keys pay it, not each one.

## How to time a letter

Use the browser's Event Timing (`event timing` in the census). A task posted after the frame is not a paint clock: on a
saturated thread the browser runs input and frames first. At 120 slides and 4x CPU such a task read 2,953 ms for keys the
browser had shown within 520. The census's own `event timing` row had never shown a number (its maximum started at `NaN`);
that is fixed here.

## The guard

`docs/e2e/compose-typing-transition.spec.ts` asserts the cause, not a time: when the letter is in the editor, the
shell's copy of the text is still pending, and the next plain key does not force it. Those two tests fail on the build before
this change, and the undo and note tests fail when their protection is removed.
Two fixes have no test of their own: Chat's refusal of a stale Auto edit, and text in flight as a live session begins. The others hold what the change must not cost: fast typing, a paste then typing, two edits in one render as two
undo steps, a note saved as a press takes its focus, switching editors, undo, leaving the page, and an IME composition
(Chromium only). `FocusedPreview.lead.test.tsx` covers the draw after the frame, its priority and its timer. `ComposeView.commit-sync.test.tsx` covers the trailing render, what counts as typing, and the fallback.
