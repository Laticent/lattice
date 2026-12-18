---
status: shipped
summary: >
  The owner asked whether Fuoco and Lente are the one source of truth for the current slide. They are, for every move a
  pane MAKES. A reader's scroll of Source or Compose was the hole: an editor reported only its caret, so scrolling it moved
  nothing, and the preview stayed where it was. Now a reader's scroll reports the slide at the pane's reading line through
  `hub.reportUnit`. Only the reader's own scroll counts (QuickScroll's intent rule, now shared). The reading line sits 40 px
  under the top, all the way down (both editors let the last slide reach the top). Hysteresis is 16 px around the hub's slide. The caret wins
  again on the author's next move. Measured: 6 of 7 e2e cases red on the old code, green on the new one.
---

# A reader's scroll moves the focus

**Asked** (owner, 2026-12-18, through the 〰️ Jank Desk): "I am also seeing current slide in the preview and the editors not
being kept in sync. are we not using fuoco right? when we swipe or scroll the preview my expectation is that the slide shown
in the preview triggers scrolling to that slide in the source and compose view. and vice versa. We really should be taking
advantage of lente and fuoco right? no jank. no settling."

## The answer: one owner of the current slide

**Yes, Fuoco is the one owner of the current slide, and Lente is the model it counts in.** The hub (`docs/src/lib/fuoco/hub.ts`,
StudioShell's `hub`) holds the focus: the slide (by Lente id), the part, the page, the caret. Every pane reports what it
knows and follows what the hub publishes: the preview, the rail, the counter, Source, Compose and the map. Lente supplies the
outline: which slides exist, their ids, and where a reader lands when a slide is removed
(`2026-12-11-lente-deck-state-machine.md`). No pane keeps a second "current slide" that decides anything. One leftover
remains: Compose's `lastSlideRef`, an edge trigger that decides only *when* Compose reports its caret, never *where* the
deck is. Its removal is phase 3 of `2026-10-15-fuoco-focus-sync.md` §8, and it is not needed for this fix (§4 below).

The hole the owner hit is not a second owner. It is a move nobody reported. An editor reported its **caret**
(`Editor.tsx` `hub.report('markdown', …)`, StudioShell's Compose `reportUnit`). A reader who scrolls an editor moves no
caret, so the hub never heard, and the preview stayed put.

| Direction | Before | After |
|---|---|---|
| Preview → Source, Compose (wheel, swipe, keys, Next) | follows (nav → reveal at the slide's top) | unchanged |
| Source, Compose caret → preview | follows | unchanged |
| Source, Compose **reader's scroll** → preview | **nothing** (preview stuck on 8/14, and on 1/14 after the end jump) | follows the slide at the reading line |

## 1. The rule

A pane under the reader's own scroll reports the slide at its **reading line** with `hub.reportUnit(origin, { unitIndex,
part })`. That is the verb the hub already documents for "a scrolled preview". The preview follows the hub as it follows any
report. The kernel is pure, in `docs/src/lib/fuoco/read.ts`. The glue both editors share is `docs/src/lib/reading-follow.ts`.

## 2. Where the reading line is, and why

- **40 px under the pane's top edge** (`READ_LINE`). A reveal puts a slide's first line 8 px under the top (Source's
  `scrollIntoView({ yMargin: 8 })`, Compose's `revealSlide`). A line one text line below that belongs to the slide just
  revealed. So a reveal and a read agree: preview on 7, Source shows 7 at its top, and the first nudge of the wheel still
  reads 7.
- **The line stays 40 px under the top all the way down.** A last slide shorter than the pane must still reach it, so both
  editors give room past the end: CodeMirror's `scrollPastEnd` in Source, `pastEndRoom` in Compose (#4301). The first cut
  of this change slid the line down to the bottom over the last screen instead, because without that room the last slide
  never reached the line. Once #4301 added the room, a run measured the slide-down as harmful. Wheeled to the end, the
  last slide's top sat 298 px above the pane's top in Source and 1 px above it in Compose, so the fixed line already
  reads it. Meanwhile the slide-down ran the preview a slide ahead of the slide at the top: 4 wheel steps in Source and 7
  in Compose. So it was removed (the Jank Desk asked for that run before keeping it).
  One case has no room: Compose gives none to a deck that nearly fits the pane, so the pane scrolls only through its
  bottom padding and its last slide never reaches the line. At the very end of such a short scroll, the reading is the last
  slide (`readSection`). The second checker found this case. A pane with room reaches the last slide by the line before
  its end, so the rule never fires there.
- **Hysteresis of 16 px** (`READ_HYSTERESIS`), measured around **the slide the hub holds**, not a pane's private memory. A
  boundary sitting on the line, or a trackpad wobbling across it, changes nothing.
- **A read moves the focus only the way the reader scrolls** (`reading-follow.ts`). A reveal does not always leave its slide
  at the reading line. A preview pick in Source centers its element, so the slide's top sits half a pane down and the first
  nudge reads the slide above it. Before the slide-down was removed, a slide revealed in the last screen read lower too:
  nudging up after navigating to the second-to-last slide stepped the preview forward. The checker found that bounce on
  this change. Scrolling down never steps back a slide now, and scrolling up never steps forward. The unit
  test holds a failing arm.

Source measures slides as **parts** (a heading split shows as its own page), from CodeMirror's line heights. Compose measures
slides as **units** (its top-level slide nodes), from their boxes. Compose speaks slides, not parts, as it did before.

## 3. Only the reader's scroll counts

QuickScroll already solved "is this scroll the reader's" (`lib/quick-scroll.ts` INTENT_MS, STREAK_MS, PAGING_KEYS). Its
rule moves into **`docs/src/lib/reader-intent.ts`**, and QuickScroll imports it with no change in behavior (HARD RULE #15). A
wheel, a touch, a press on the scrollbar, or a paging key outside editable text on that pane opens a 1.2 s window. A scroll
that keeps coming extends it. Typing and a click into the text never count. Two additions:

- **A grant per scroller** (`markReaderIntent`): QuickScroll's jump and its forwarded wheel mark the pane, so the end jump
  counts as the reader's scroll for every listener, not only for the control.
- **A jump reports once, where it lands.** Where the browser fires `scrollend` (Chromium, Firefox), a granted jump reads
  once when the scroll ends, rather than walking the preview through every slide it glides past. WebKit has no `scrollend`,
  so there it reads per frame, still once per crossing.
- **No hover path.** QuickScroll also counts a scroll under a resting pointer (a scrollbar drag in an engine that sends no
  event for the press). For the hub that is too loose: a control shown by mistake costs a glance, but a scroll misread as
  the reader's moves every pane.
- **Another pane's navigation ends the window at once** (`reading-follow.ts`, a `sync`-lane subscription to `nav` and
  `pick`). The reveal that follows a preview step is never read back as the reader, so nav → reveal → read cannot loop.
  The unit test `reading-follow.test.ts` holds a failing arm for this. Without the cancel, a backward pick that Source
  centers reads as the reader scrolling up, and moves the hub off the slide the preview chose.

## 4. The caret, and typing after a read

The caret does not move on a scroll. **The author's next caret move or edit wins again**: the hub publishes the caret's
slide and every pane follows it back. The editor scrolls back to the caret as it always does when you type.

- **Source** reports every caret move already, and the hub publishes it when it names another slide.
- **Compose** reports its caret through an edge trigger (`lastSlideRef`), which fires only when the caret crosses a slide.
  After a read moved the hub away, a caret move inside the caret's own slide would cross nothing and report nothing. So a
  read sets `readAwayRef`, and the author's next move (a selection the author set, or a change that is not the silent pill
  pass) clears the edge memory and reports. Compose's caret-text report for a transaction the author did not make is now
  sent `quiet`. The e2e caught the case: a pill pass right after a read pulled the preview 2 → 1 → 2.
- **A resync keeps the caret's own slide while the reader is away.** A resync rebuilds Compose's document after an outside
  change: a co-editor's keystroke in Live, or a parked change applied on blur. It places the caret on the hub's slide,
  which follows slides by identity. During a read the hub names the slide being *read*, so the caret jumped there and the
  author's next words landed on it (the checker's finding). While `readAwayRef` is set, the resync keeps the caret's old
  index. The price: in that window an outside change that inserts a slide above the caret shifts the caret by one slide.
  A reveal from another pane clears `readAwayRef`, because the caret then goes to the hub's slide.
- **The typing veto.** A key or a press in the text after the reader's last input ends the reading window. Without it, an
  arrow key right after a wheel let CodeMirror's scroll back to the caret count as a read. WebKit sent the preview to
  slide 1 that way.
- **Switching editors after a read opens the other editor on the slide being read**, not on the old caret. The preview
  shows that slide, and so does the editor you switch to. The caret's old position is not carried across that switch.
  The hub's caret is the reading position now, and a read carries no offset. This is deliberate: "where am I" has one
  answer.

**Phase 3 is not part of this fix, by evidence.** Deleting `lastSlideRef` would matter if a second Compose-independent pane
could move the hub while Compose holds a stale caret slide. Source and Compose are never mounted together (`Editor.tsx`:
"reaching Compose UNMOUNTS this"). The two rules above close the only two gaps a read opens, and both have tests. Phase 3
stays its own refactor, under the follow-ups `2026-10-15-fuoco-focus-sync.md` §11 names.

## 5. What was measured

- **Failing arm, old code** (Chromium, desktop, 1440x900, `docs/e2e/studio-scroll-sync.spec.ts`, the 14-slide deck): 6 of 7
  red, each on the reported symptom. After a Source or Compose scroll to slide 9 the preview read 1. After the end jump it
  read 1. After a read and a caret move, the read had never happened. The preview-keys case was green on the old code,
  as the desk measured.
- **New code**: desktop, desktop-touch, tablet-touch, mobile-touch, mobile, webkit-tablet and webkit-phone. Each run's
  counts, the repeat (x10) and the run under load (4 workers) are in the PR body.
- **Unit**:
  - `fuoco/read.test.ts`: the line, hysteresis, a reveal read as itself for every slide, a pass that visits each slide once in order, and a failing arm
    without hysteresis that flips on a wobble.
  - `reading-follow.test.ts`: a real hub, the reader's scroll against the app's, the nav cancel, the typing veto, the
    direction guard, the single read when a jump lands, the caret winning and the wobble. The cancel, the veto, the guard
    and the jump read each have a failing arm.

**UNVERIFIED** (HARD RULE #23):
- A real iPhone or iPad. The WebKit projects are emulation: on the phone project the "finger scroll" is a dispatched
  touch event plus a script scroll, because Playwright's mobile WebKit has no wheel and no DevTools touch input.
- A Live session's resync after a read. That path is fixed by code reading, with no browser run.
- The per-frame cost of a read on a 234-slide deck. Compose reads one box per slide on each reader frame; Source reads
  CodeMirror's height map.

Not applicable: a pinch zooms the preview and turns no slide (`2026-08-10-preview-pinch-zoom.md`), so there is nothing to
follow.
