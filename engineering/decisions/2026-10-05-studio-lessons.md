---
status: shipped
summary: The Studio teaches through search — type "pdf" and get the action AND a short lesson that points at each control, waits for your click, and does it for you if you wait. Replaces the five watch-only tours (first-look stays).
---

# Studio lessons — search is the help, and every answer is a lesson (2026-10-05)

**Branch:** `claude/feybon-walkthrough-training-pehuqc` · **Builds on:**
`2026-07-07-studio-show-me-tours.md`, `2026-07-05-vetrina-walkthrough-library.md`,
`2026-06-14-read-aloud-kokoro.md`.

## The ask

Feedback: Feybon is too complicated and hard to learn. The owner agrees, and points out that nobody
starts out knowing PowerPoint either — a whole training industry exists for it. The Studio should do
that training itself: narrated walkthroughs that teach, and that **do common actions for the user**
to cut the hassle. Today's walkthroughs feel out of date, don't teach, can't be found from search,
don't use Vetrina's newer abilities or a voice, and have jank.

## What is wrong today (measured 2026-10-05)

- **Five tours, all "watch me".** `first-look` (10 steps), `walkthrough` (24), `board-deck` (16),
  `just-markdown` (12), `quiet` (13). Not one step asks the viewer to do anything: Vetrina's
  cooperative step, `awaitUser`, is unused. A 24-step show is a demo, not a lesson.
- **Not findable.** The Studio palette has one entry, "Watch demo", and it plays only the default
  tour. The site search's "Start walkthrough" opens the Playground's Explore walk, which is a
  different feature.
- **Half of Vetrina is unused.** No narrator, no word cues, no `awaitUser`, no recorder, and one
  gesture out of twelve.
- **No voice.** The voice ladder (`playground/voice-model.js`), Suono playback and Vetrina's
  `Narrator` port all exist; nothing connects them to a tour.
- **Jank.** On a phone the "change theme" step points at nothing (the palette sheet is portalled
  outside the Studio root, `tour-kit.ts` `SEL.theme`). The Share step's caption says "export a PDF"
  and only opens and closes the sheet. Present opens for two seconds.
- **No shared action list.** The palette's props, `StudioActions` (13 setters) and
  `StudioDemoBindings` each list Studio verbs separately. "Export PDF" is in none of them.

## The axes

1. **Unit of teaching** — a long tour vs. a short lesson that answers one question.
2. **Who acts** — the Studio (watch), the user (guided), or either.
3. **Where help is found** — a menu, search, or contextual prompts.
4. **When it loads** — bundled with the Studio vs. fetched on first use.
5. **Voice** — live synthesis vs. clips recorded ahead of time vs. browser speech.

## Decision

**Owner rulings, 2026-10-05** (one round, all on the recommendation):

| Question | Ruling |
|---|---|
| Voice source | **Pre-recorded clips.** Generate each lesson's lines offline with Kokoro and ship them with the lesson. One voice on every device, no key, no 80 MB model download. The `speechSynthesis` ban (2026-06-14) stands. |
| The five tours | **Keep `first-look` as the showcase; fold the other four into lessons.** |
| Where lessons are searchable | **The Studio palette first.** The site search deep-links (`?lesson=id`) in a later slice. |
| First slice | **The action list, the lesson kit and six Basics lessons, without voice.** |
| Modes (second round) | **Two rows, one adaptive lesson** — not three explicit modes per row. |

### Two rows, one adaptive lesson

Typing `pdf` in the palette shows two rows:

- **Actions → Export as PDF…** does the thing now. This is "do it for me" for someone who already
  knows what they want.
- **Learn → How do I export a PDF?** starts a lesson.

A lesson is three to six beats. A beat that needs the user's move points at the real control, says
what to do, and **waits seven seconds, counted from when the cursor arrives, for the user's click**. If the user clicks it, the real
control does its real job and the lesson moves on. If the user waits, the lesson says so, clicks it
for them through the same action, and moves on. So "show me" and "walk me through" are one lesson,
not two modes to choose between, and every palette row is plain Enter.

The first proposal had three explicit modes per row ("Do it / Walk me through / Show me"). It was
dropped on the second round: it needed trailing buttons inside palette rows plus `⌘↵`/`⇧↵`
bindings across all three palette layouts, and it asked a learner to pick a mode before they had
learned anything.

A control that is not on screen never gets skipped: the lesson first takes the user to it, or says
why it stops and is not marked done (§Every device, which replaced the first version's quiet skip).

### Why this shape is honest

Vetrina's rule is that the cursor is theater and every real effect comes from an `act` the host
supplies. A lesson keeps that rule. Its "do it for you" path calls a command from the shared action
list, or `press(target)`, which calls the real control's `click()`. A programmatic `click()` sends
no `pointerdown`, so Vetrina's take-over guard does not mistake it for the user. Any other real
input still ends the lesson at once, exactly as it ends a tour.

A lesson **never resets the Studio**. A tour clears the shell and builds "My First Deck"; a lesson
runs on the deck the user has open, because the point is to learn on your own work.

### The action list

`studio-commands.ts` defines a `StudioCommand` (`id`, `label`, `keywords`, `icon`, `run`). The
Studio builds the list once; the palette's Actions group renders from it, and lessons call
`run(id)` from it. This replaces the palette's eleven one-callback-per-action props. `StudioActions`
stays for now, because `first-look` still drives it. It retires with the tours (below).

### Loading on demand

The Studio bundle carries only the catalog (`lessons/catalog.ts`): each lesson's id, question,
track and search keywords — the part search needs. Lesson scripts load through `import()` on first
use. Vetrina's engine is still in the Studio chunk, because `first-look` imports it statically;
making the engine itself lazy is a later slice (see below), measured then.

## Voice (slice 2)

> **Superseded 2026-10-20.** The lessons were recorded in Kokoro. They now speak in the tour voice (`TOUR_VOICE` in `tours/lines.ts`), so the whole Studio has one voice; see `2026-10-20-first-run-onboarding.md` §The course. The mechanism below (clips recorded ahead, found by exact text, silent fallback) is unchanged.

Lessons speak. Every line is a clip recorded ahead of time with Kokoro, the Studio's own voice, and
shipped under `docs/public/lesson-voice/<lesson-id>/`. The caption still shows every line, for anyone
with sound off.

**Where the clips come from.** `tools/record-lesson-voice.mjs` reads every line from
`lessons/lines.ts` and records the missing ones. It reuses `lib/export/narrate-kokoro.mjs`, the
Kokoro loader `feybon video` already runs in Node (same model, voice and q8 weights as the Studio
without a GPU), and the bake's encoder, `compressClip`, at 48 kbps. The handoff for this slice
proposed driving the Studio's browser rung in headless Chromium; the Node path already existed, so
the tool uses it (HARD RULE #15). Each folder's `voice.json` maps a line's text to its clip, its
measured speech length and its word track: the Cadenza estimate scaled to the clip, so a word cue
lands on the clip rather than on the estimate.

**Why lines live in one table.** A clip has to exist before anyone runs the lesson, so the set of
lines must be knowable without running it: a branch the recorder never took would be a line with
no clip. Lessons say only what `lines.ts` holds, and `lesson-voice.test.ts` fails when a track
writes a line inline, when a line has no clip, when a clip was recorded for other words or another
voice (its key hashes both), or when a clip is left over.

**Never stale, never stuck.** The narrator (`lessons/lesson-voice.ts`, a `Narrator` on Vetrina's
port) finds a clip by the line's exact text. A reworded line has no entry and plays as the silent
caption, with the word clock still running; a clip that fails to fetch or decode does the same
inside `voicedNarrator`. Either way the storyboard holds the caption for its reading time.

**One narrator per page, and the iOS unlock.** The narrator is built once and disposed on
`pagehide`. It opens its own `AudioContext`, and iOS plays only from a context unlocked inside a
user gesture. An `import()` resolves after the gesture is gone, so the Studio fetches the voice
module when search opens; by the time the user picks a lesson row the module is ready, and the
narrator is built inside that click or Enter. If the module is not ready yet, the narrator is built
after the import and unlocks on the user's next press. The clips load with the lesson: its folder's
`voice.json` and clips are fetched when it starts, and the lesson waits at most 1.5 s for the list
before starting on captions.

**Its own context, not read-aloud's.** Read-aloud keeps a page-wide Suono stage that it never
disposes, because closing it would leave a page restored from the back/forward cache without sound.
The lesson narrator owns a separate stage so it can be disposed on `pagehide` as the Vetrina
contract asks. A page that uses both has two contexts, well under Chromium's per-document cap.

## The curriculum

| Track | Lessons |
|---|---|
| **Basics** (slice 1) | Start a new deck · Write a slide · Add a slide · Change the palette · Present · Export a PDF |
| **Building** (slice 3) | Charts · Tables · Comparisons · Images · Speaker notes |
| **Polish** (slice 3) | Coach · Fix all · Reshape · Light and dark |
| **Sharing** (slice 5) | The HTML player · PowerPoint |

## Caption: `bar` at every width (owner ruling 2026-10-06)

Lessons used `bar` on desktop and `scrim` on a phone, inherited from the tours. On review the owner
asked which caption container fits best, so every Vetrina style was measured on the built Studio:
7 options (`bar`, `bar` as a pill, `split`, `scrim`, `progress`, `cursor`, `bar` at the top) × 1440,
820 and 390 × 3 lesson beats aimed at different parts of the screen (Share in the header, Add slide in
the phone's slide strip, a gallery card). Rubric fixed before the data: occlusion 35% (the target
hidden zeroes the beat), legibility 25% (WCAG contrast against the backdrop sampled from pixels with
the glyphs hidden), correct as shipped 15%, distance to the target 15%, Exit size 10%.

| | 1440 | 820 | 390 |
|---|---|---|---|
| `bar` (and the pill, identical on every axis) | 7.8 | 7.6 | **7.5** |
| `split` (`cursor` is `split` once voiced) | **8.1** | **7.9** | 7.1 |
| `progress` (reads "1/1": lessons report no beat count) | 7.2 | 7.0 | 5.9 |
| `bar`, top placement | 6.5 | 6.5 | 5.5 |
| `scrim` | 5.2 | 4.8 | 5.1 |

On a phone `scrim` painted 34% of the screen and covered the control the lesson pointed at in two of
three beats; `bar` covered none. `split` led desktop by 0.3, inside the method's noise, and its
corner Exit chip sits on the header's More controls. **Ruling: `bar` everywhere**, one caption at
every width. Two gaps every style shares were left for Vetrina: the Exit control is 27–32 px on a
phone (under the 44 px touch target) and the caption text is 13.5 px.

**The phone floor (2026-10-06).** Both gaps are closed in Vetrina's default sheet, at ≤699px only.
The caption's type size is a token, `--vt-caption-size` (13.5px, 15px on a phone), so every boxed
style reads it and a host can still set its own. Exit keeps its drawn circle, so the bar does not
grow, and takes a press anywhere in a 44px square through an invisible `::before`. Measured on the
built Studio during the two Sharing lessons, nine beats per lesson across 1440, 820 and 390: at 390
the hit area is 44×44, corners included, and the text 15px, with the one-line bar still 45px tall
and 0% of each pointed-at control covered; at 1440 and 820 Exit is 27px and the text 13.5px, as
before. One beat covers part of its target at 1440: the bar sits over the left 8% of Download
webpage, with the label and icon clear.

**Exit works over a sheet.** Measuring the Sharing lessons found that Exit took no clicks while the
Share sheet was open: the sheet (`PersistentSurface`) inerts the rest of the page but keeps live
regions reachable, and to do that it walked into Vetrina's stage and inerted the narration's sibling,
Exit. A click on the drawn ✕ fell through to the share row underneath. The PDF lesson had the same
defect, as does any beat that runs over a `PersistentSurface`. The stage now carries
`data-modal-exempt`, which that walk skips whole; see Vetrina's README §Theming.

## Building, Polish, and the end of the long tours (slice 3)

**Nine lessons, two tracks.** `lessons/building.ts` and `lessons/polish.ts` load on demand like
Basics, and every line is recorded (§Voice). The four "add a …" lessons share one shape: open the
gallery, type the kind into its search box, pick the card. The lesson types the search itself
(the `type` action) rather than asking the user to, because a keystroke the lesson did not ask for
reads as "the user took over" and ends it.

**A lesson checks before it points.** These lessons run on whatever deck is open, so each first
asks whether its control can act: Fix all with nothing to fix and a slide with one look each say so
and stop, rather than pointing at a disabled button. And the Coach lesson skips its "click Coach" turn when Coach is already
open, because that button is a toggle.

**Four new commands.** Coach, Fix all, light/dark and slide settings each had a button and no
palette row, so a learner who searched "check", "fix", "dark" or "notes" found nothing, and their
lessons had no verb for "I'll do it for you". They are now in the action list (`coach`, `fix-all`,
`toggle-mode`, `slide-settings`). Fix all is listed only while there is something to fix, the same
rule the bar button follows by disabling.

**The long tours are gone.** `walkthrough`, `board-deck`, `just-markdown` and `quiet` are deleted;
`first-look` is the default and only tour. Their beats that nothing else used (`reskin`, `coach`,
`present`, `share`) and nine of the thirteen `StudioActions` setters went with them. The four
setters left (`openDeckMenu`, `createFirstDeck`, `gotoSlide`, `setMobilePane`) are `first-look`'s
staging verbs, not things a user asks for, so they stay out of the action list.

**Vetrina loads on first use.** `useLazyWalkthrough` (Vetrina's React adapter) fetches the engine on
the first `start()`, and the tour scripts moved behind `tours/build.ts`. Measured against `main` at
78eaf0d with `measure-route-base.sh`, the Studio's eager JS is **18,500 B gzip smaller**, with this
whole PR (voice wiring, fifteen catalog rows, four commands) included. The voice still unlocks inside
the user's gesture, because the narrator is built before `start()` awaits anything.

**The e2e fixtures moved.** `demo.spec.ts` and `demo-mobile.spec.ts` run `first-look` (three slides,
not four). The reskin regression test left with the beat it tested. `vetrina-geometry.spec.ts` drove
`quiet`'s reskin beat to reflow a pane under a live spotlight ring; no lesson closes a panel that
way, so the spec now runs the light/dark lesson and presses Collapse editor from inside the page the
frame the ring appears. With the ring's tracking patched out of the built engine, the spec fails
(ring 571/609 against a pane at 99/1081), so it still measures the defect it was written for.

## Reach (slice 4)

**Site search finds lessons.** The site-wide ⌘K (`site/CommandMenu.tsx`) shows a "Learn in the
Studio" group on a query, matched against each lesson's question and search words, at most four
rows. Picking one opens `/studio/?lesson=<id>`. The Studio reads the param 600 ms after mount,
removes it as the lesson starts (so a reload does not replay it), and ignores an unknown id. There
is no gesture on that path, so the first lines can be silent until the first tap unlocks audio; the
captions carry them.

**Progress is remembered.** `lessons/progress.ts` keeps finished lessons in browser storage — a
per-viewer convenience, guarded so a private window or blocked storage costs only the memory. A
finished lesson's palette row says "Done", and the completion toast offers the curriculum's next
unfinished lesson with a Start button (a click, so that lesson's voice unlocks in it).

**The Learn group waits for a query.** With fifteen lessons, an unfiltered Learn group buried the
actions, so past ten it appears on the first keystroke.

**Show me lists them.** Search finds a lesson only for someone who knows to look, and the owner, on a real iPhone,
opened the menu and saw tours and no lessons (2027-01-02: "lessons are not available on mobile"). So ☰ › Show me ends
in a **Lessons** row, at every width, that says how many are done and opens its own page: the questions in the four
groups of `lesson-catalog.ts` (`LESSON_TRACKS`), a check on each finished one. Its own page, because 18 more rows under
the tours would start below the fold on a phone, and fill the dropdown on a desktop.

**First-open offers.** Opening Coach or Slide settings for the first time offers its lesson in a
toast, once ever, and never while a lesson or tour runs or after the lesson is done. Two rules
keep this quiet: it fires on an *opening* (a panel restored open on load does not count), and only
for panels whose lesson copes with the panel already being open. Share and the slide gallery are
left out for that reason: their lessons start by pointing at the button that opens them, which the
open sheet covers.

## Sharing (slice 5)

**Two lessons, one shape.** `lessons/sharing.ts` answers "How do I share a deck that plays in a
browser?" (the Webpage player) and "How do I get a PowerPoint file?". Each takes the PDF lesson's
path: Share, the format's row, its options step, and a turn at the Download button that has no
`perform`. So a learner who waits sees the lesson open Share and the format for them, and then stop:
the file is theirs to make, and the e2e test fails if a download fires while either lesson runs.

**The lines say what the file is.** The webpage lesson says the file plays offline and needs no
Feybon to open. The PowerPoint lesson names the Editable text switch: without it each slide arrives
as a picture. A learner who expected editable PowerPoint text finds out before sending the file, not
after.

**New anchors.** The PowerPoint step shares the PDF step's panel, so its Download button now reads
`data-demo="pptx-download"` (PDF keeps `pdf-download`), and the webpage step's button is
`html-download`. The rows already carried `share-pptx` and `share-html`.

## Every device (slice 6, 2027-01-01)

**What was wrong.** A walk of all 17 lessons on five screens (a phone upright and sideways, a tablet
both ways, a desktop), pressing where the cursor pointed, found lessons that said "Lesson done"
without the step they teach. The palette lesson aimed at an icon that had left the header. Light and
dark had moved into the menu. "Write a slide" on a phone said "Choose Write", a control phones do not
have, and ended. Reshape said phones cannot change a layout, which they can. On a phone held
sideways every lesson pointed at nothing and some changed a deck nobody could see.

**One cause.** Every helper gave up quietly. A missing control returned `'nobody'`, a panel that never
opened returned `false`, the script returned, and a script that returns is a finished lesson. So a
control could move and no test or person was told.

**The rule now: every step happened, or the lesson says why it stops and is not marked done.**
`lessons/steps.ts` holds it. `step` waits for its control, scrolls it into view, gives the user the
turn, and then checks the effect the beat names (the menu opened, the mode changed). A missing control
or a press that changed nothing says one line and throws `LessonStopped`; Vetrina ends the run with
`error`, and the host marks nothing. Nothing to fix, and a slide with one look, end the same way.

**A lesson takes the route its screen has.** It looks at the live layout, not at the width it started
with. Getting to the text is one helper (`openEditor`): Compose or Source on a phone, Edit this slide
at the Read stop, the opened fold elsewhere. Coach is a button on a phone, a menu row on a tablet and
behind Craft on a desktop. A slide's layout is changed from Compose's own layout button, which every
screen has. A phone on its side has no controls at all, so the lesson asks for it to be turned,
waits 20 seconds and goes on.

**The words.** They say "press", so one recording is true for a finger and a mouse. Only Present needs
two lines: arrow keys and Esc, or swipe and the X.

**The test.** `docs/e2e/lessons-every-device.spec.ts` runs all 17 on a phone, both tablet ways and a
desktop, as a new visitor (Compose, the Write stop). It presses where the cursor points and nowhere
else, so a control that is covered, off screen or missing fails it. Each lesson must reach "Lesson
done", must never have to take a step for the user, and must have had its effect on the Studio. It also
runs on WebKit at phone and tablet size and on Firefox, from other starting points (Source, the Read
and Craft stops, the text folded away), and with a control removed or dead. `PROBE=lessons`
(`docs/scripts/ios-safari/lessons.mjs`) takes every lesson on the iOS Simulator the same way.

**A control looked up by a loose fallback is the wrong control.** Reshape fell back from the active
slide's layout button to any layout button. Compose hides the active one while the page moves, so the
lesson sometimes changed the next slide. A step names the one control it means and waits for it.

**The 18th lesson: "How do I bring in a deck I already have?"** The owner asked for it before 1.0.0
(2027-01-01). It points at Import deck and does not press it, because a press opens the device's file
chooser and a newcomer has no file ready. It hands a small sample to the Studio's own file input, so
the real importer runs and the sample opens as a new deck. It says what opens: Markdown, a `.feybon`
file, a webpage saved from Feybon, and a PDF or PowerPoint only when Feybon exported it re-openable.

**Every line is checked against the Studio (2027-01-02).** The owner found that the palette lesson changed
the Studio's palette while its words promised the deck's. All 138 lines were then checked against the code
and a running Studio, and 24 were wrong or misleading. Two rules came out of it:

- **Say whose setting it is.** The Studio and a deck each have a palette and a light-or-dark setting. A
  lesson names the one its press changes, and says where the other one is. The palette lesson sets the
  deck's; light and dark switches the Studio, and ends by saying whether this deck followed.
- **The test asserts the sentence, not the press.** The old test checked that the Studio's palette changed,
  so it agreed with the mistake. `PROMISE` in `lessons-every-device.spec.ts` now holds each lesson that
  changes something to what its words say: the palette is written in the deck, the Studio keeps its own,
  the slide's colors change and Undo takes it back; Fix all's Undo works; a new look keeps every word; the
  table's button adds a row; a note is saved and the slide never shows it; the keys move through Present.

## Slices

1. **This PR.** The action list, the lesson kit, the Learn group in the palette, six Basics lessons,
   the Share sheet opening straight to its PDF step, the "Export as PDF…" action.
2. **Voice.** Shipped: see §Voice above.
3. **Retire the long tours.** Shipped: see §Building, Polish, and the end of the long tours.
4. **Reach.** Shipped: see §Reach.
5. **Sharing.** Shipped: see §Sharing.
6. **Every device.** See §Every device.

Slices 2–4 shipped together in one PR, one commit each.

## Open questions

- None blocking. Still to come, recorded in `followups.d/`: a listen on a real iPhone. The Studio's
  route budget is settled: §Building's "18,500 B gzip smaller" was a delta against `main`, not a
  position under the budget (the Studio sat 17,452 B over its soft target at 281e9e0), and the owner
  approved a raise on 2026-10-06, soft targets only, ceilings unchanged (`docs/route-budget.history.md`).
