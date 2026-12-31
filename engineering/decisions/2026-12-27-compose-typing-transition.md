---
status: in-progress
summary: >
  A key typed in Compose no longer waits for the whole Studio to redraw. An edit typed in its text now reaches the shell as a
  React transition, through the same function and echo list as Source, and the live preview draws right after the letter is
  painted, ahead of React's render of the shell. At 4x CPU the wait for the letter falls from 168 to 56 ms at 40 slides and
  from 252 to 104 at 120; in Source from 80 to 32 and from 96 to 32. The price shows with fast typing: in Source in Chrome and
  WebKit the slide is done changing 13 to 23 ms later, and in Compose 5 to 15 ms later in four of eight cases. Live sessions, and every write made while the text does not have the focus, still render at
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

Measured 2026-12-31: `main` at 4266d11c9 against this branch, four rounds, builds alternated, one machine, 20 keys a run.
(A three-round run the night before is not used: other work ran on the machine, and its figures jumped between rounds.)
Each cell is the median of the rounds' medians, `main` → this branch, in ms. "4x" is Chrome with its CPU slowed four times;
the other rows are unthrottled.

- **Letter shows**: the key to the frame that shows it (Event Timing, 8 ms steps). The browser reports only keys that took
  16 ms or more, so where it reported fewer than half of the keys the cell says "under 16".
- **Slide starts**, **on screen**, **done**: the key to the preview's first change, to the next frame after it, and to its last
  change before the next key. Keys come 400 ms apart, and 110 ms apart in the last column.

| Editor, browser, slides | Letter shows | Slide starts | Slide on screen | Slide done, one key at a time | Slide done, fast typing |
|---|---|---|---|---|---|
| Compose, Chrome, 4x, 40 | 168 → 56 | 124 → 83 | 180 → 117 | 291 → 260 | 135 → 128 |
| Compose, Chrome, 4x, 120 | 252 → 104 | 196 → 146 | 292 → 210 | 367 → 337 | 365 → 212 |
| Compose, Chrome at iPhone size, 4x, 40 | 180 → 152 | not measured | not measured | not measured | not measured |
| Compose, Chrome at iPhone size, 4x, 120 | 468 → 392 | not measured | not measured | not measured | not measured |
| Compose, Chrome, 40 | 36 → 16 | 24 → 25 | 36 → 45 | 178 → 179 | 28 → 36 |
| Compose, Chrome, 120 | 56 → 24 | 42 → 36 | 62 → 49 | 197 → 190 | 46 → 51 |
| Compose, Firefox, 40 | under 16 → under 16 | 51 → 21 | 60 → 26 | 208 → 178 | 58 → 30 |
| Compose, Firefox, 120 | 24 → 24 | 76 → 34 | 84 → 41 | 232 → 192 | 80 → 41 |
| Compose, WebKit, 40 | 48 → 20 | 41 → 34 | 87 → 68 | 194 → 187 | 45 → 60 |
| Compose, WebKit, 120 | 72 → 40 | 64 → 56 | 114 → 85 | 218 → 209 | 69 → 79 |
| Markdown, Chrome, 4x, 40 | 80 → 32 | 45 → 51 | 80 → 80 | 218 → 219 | 67 → 90 |
| Markdown, Chrome, 4x, 120 | 96 → 32 | 55 → 62 | 94 → 109 | 249 → 247 | 86 → 106 |
| Markdown, Chrome, 40 | 24 → 16 | 15 → 22 | 28 → 36 | 169 → 176 | 17 → 34 |
| Markdown, Chrome, 120 | 32 → 16 | 18 → 24 | 35 → 35 | 173 → 178 | 20 → 36 |
| Markdown, Firefox, 40 | 24 → under 16 | 14 → 20 | 27 → 26 | 171 → 177 | 30 → 26 |
| Markdown, Firefox, 120 | 24 → under 16 | 20 → 22 | 40 → 29 | 175 → 180 | 39 → 32 |
| Markdown, WebKit, 40 | 32 → 16 | 25 → 26 | 76 → 50 | 178 → 180 | 27 → 48 |
| Markdown, WebKit, 120 | 32 → 16 | 27 → 30 | 82 → 46 | 180 → 184 | 30 → 43 |

- **The letter** shows sooner everywhere but Firefox in Compose, where it was already quick and does not change. At iPhone size
  the tool saw no slide change while typing, so only the letter is measured, and the gain is smaller.
- **The slide in Compose**, one key at a time, is done 7 to 40 ms sooner, and 1 ms later in Chrome at 40 slides. With fast typing it
  is done sooner in four cases (7 to 153 ms) and later in the other four: Chrome 5 and 8 ms, WebKit 10 and 15 ms.
- **The slide in Source** pays for the letter. One key at a time it is done at most 7 ms later. With fast typing it is
  done 16 to 23 ms later in Chrome and 13 to 21 ms later in WebKit, and 4 to 7 ms sooner in Firefox.
- **The slowest keys** (p90) follow the same pattern. The largest delays, all with fast typing: Source in Chrome at 4x and 120
  slides 99 → 132 ms, Source in WebKit at 40 slides 31 → 56, Compose in WebKit at 120 slides 74 → 95.
- **Bringing the end back.** The first version left the draw behind React's render of the shell, and Source at 4x and 120 slides
  began to change at 123 ms against 69 on `main`, in a run of its own. Giving the draw priority brought that to 73. In the table
  above it is 55 → 62. The rest is the order itself: the letter is painted first, and the slide lands in the next frame.

| Held key, 120 slides | Longest standstill of the slide, `main` → this branch |
|---|---|
| Markdown, Chrome, 4x | 0.2 to 0.6 s → 0.2 s |
| Compose, Chrome, 4x | 7.4 to 11.8 s → 2.2 to 3.2 s |
| Compose, Chrome | the slide moves 9 to 13 times in 60 keys → 32 to 37 times |
| Compose, WebKit | 0.16 to 0.24 s → 0.19 to 0.30 s |

In Compose in WebKit the slide moves less often while the key is held, but catches up sooner after it is let go: 0.9 to 2.2 s against
2.6 to 4.0 s. Markdown pays a little here too: in WebKit it catches up 31 to 97 ms after the key is let go, against 9 to 33, and in Chrome
at full speed the slide follows each key by 24 to 27 ms, against 16 to 18. The other cases are equal or better. Two rounds, 60 keys, one every 33 ms.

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
  again: at 4x and 120 slides in Source the slide stood still for 1.5 to 1.9 s, until the key was let go.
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
- **A click with no press before it, in a live session** (assistive tech). Elsewhere such a click renders typing in flight first.
  In a session that also drew a co-editor's change under the click, and Hide on a slide they had just deleted did nothing and
  said nothing. The session's own handling says so (`filo-live.spec.ts`, "hides no other slide").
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
Chat's refusal of a stale Auto edit, and text in flight as a live session begins, are held by `studio.live-copy.test.tsx`. The others hold what the change must not cost: fast typing, a paste then typing, two edits in one render as two
undo steps, a note saved as a press takes its focus, switching editors, undo, leaving the page, and an IME composition
(Chromium only). `FocusedPreview.lead.test.tsx` covers the draw after the frame, its priority and its timer. `ComposeView.commit-sync.test.tsx` covers the trailing render, what counts as typing, and the fallback.
