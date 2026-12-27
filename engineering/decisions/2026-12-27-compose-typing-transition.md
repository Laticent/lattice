---
status: in-progress
summary: >
  A key typed in Compose no longer waits for the whole Studio to redraw. An edit typed in its text now reaches the shell as a
  React transition, through the same function and echo list as Source. At 4x CPU the wait for the letter falls
  from 160 to 104 ms at 40 slides and from 232 to 176 at 120, and from 64 to 40 ms at 120 slides unthrottled. Live sessions,
  and every write made while the text does not have the focus, still render at once. Taking the deck text out of the shell's render is
  a separate step, sized here.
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

Key to the frame that shows it, from the browser's Event Timing (8 ms steps). One machine, arms alternated, 30 keys per
run, one key per 400 ms. Each cell gives every round's median, then every round's p90, in ms.

| Editor, deck, CPU | Before: median | After: median | Before: p90 | After: p90 |
|---|---|---|---|---|
| Compose, 120 slides, 4x | 232 / 232 / 240 | 176 / 152 / 176 | 272 / 264 / 496 | 288 / 240 / 304 |
| Compose, 40 slides, 4x | 160 / 160 / 152 | 104 / 96 / 104 | 208 / 192 / 168 | 160 / 120 / 160 |
| Compose, 120 slides, 1x | 64 / 64 | 40 / 40 | 88 / 72 | 48 / 48 |
| Compose, 40 slides, 1x | 32 / 32 | 32 / 32 | 48 / 40 | 32 / 32 |
| Source, 120 slides, 4x | 88 / 104 | 112 / 88 | 152 / 240 | 152 / 144 |
| Source, 40 slides, 4x | 88 / 80 | 80 / 88 | 120 / 104 | 112 / 120 |
| Source, 120 slides, 1x | 32 / 32 | 32 / 32 | 40 / 40 | 40 / 40 |
| Source, 40 slides, 1x | 32 / 24 | 24 / 24 | 32 / 32 | 32 / 32 |

The medians in the first three rows never overlap. The p90 at 120 slides and 4x does: one round before was much worse, and
one after was slightly worse. At a typing pace (one key per 110 ms) the same holds, except one round at 40 slides and 4x that
went the other way (136 before, 152 after). Source is unchanged within its noise. The target of 100 ms at 4x and 40 slides is
met or missed by one 8 ms step.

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

- **Size.** 196 lines of `StudioShell.tsx` read `source`, 28 hooks depend on it, and 11 child components take it as a prop.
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
(Chromium only). `ComposeView.commit-sync.test.tsx` covers the trailing render, what counts as typing, and the fallback.
