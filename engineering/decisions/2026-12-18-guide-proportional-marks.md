---
status: in-progress
summary: >
  The owner (2026-12-18) reported Guide marks off target in the exported player and asked that they
  scale with what they name, at any slide size or screen. Reproduced in the player at four sizes;
  the suspect bar PRs (#4238, #4255) moved no mark (bisected, same boxes within 1px). Two older
  defects did it, both in the shared kernel: the resolver mixed painted px (boxes) with layout px
  (computed style), which agree only at scale 1, so on a phone a numbered item's ring became an
  underline and on 4K a one-line heading counted as two lines; and Vetrina drew every stroke, gap,
  pad, radius, glow and the hand in fixed screen px (an underline was 8.6‰ of the slide on a phone
  and 1.3‰ at 2560). Fix: `slideScale` converts computed style into painted px, every cue carries
  the slide's `unit`, and the stage draws ink and hand at that unit (hand floored at 0.6). Present
  shares the conductor and stage, so it gets the same fix. A CI test drives the export's own Guide
  at six sizes and densities, bar on and off: 175 misses on the old code, 0 on the new.
---

# The Guide's marks, in proportion at any size

> **Asked by** the owner, 2026-12-18, via the command center: "the gesture/guide alignment and
> placement is off in the html player … the guide should be proportional to what it is
> highlighting … Size of the slide and the resolution of the screen should not matter."

## 1. Reproduced, then bisected

A narrated export of `test/fixtures/q3-board-review.md` (delivery `expressive`, tone clips),
played in Chromium at 390×844 @3x, 560×340, 1440×900 and 2560×1440. Each ink node was read at the
moment it showed and normalized to the painted slide.

| Mark | Phone | 2560 |
|---|---|---|
| Heading underline, stroke as ‰ of slide width | 14.3 | 2.2 |
| Agenda item 02 | underline | ring |
| Ring on "Section 01", width as % of slide | 24.9 | 12.9 |
| Hero box on "$48.6M", width as % of slide | 43.4 | 31.2 |

**The bar did not do it.** The same export built with the player shell from before #4238 (and so
before #4255), with the same Guide bundle (the Guide's sources have not changed since), puts every
mark at 1440 within 1px of today's. A mid-play resize also tracks: the live re-measure works. What
the owner saw is size-dependence, which was always there ("this has always been broken").

## 2. Two causes, both in the shared kernel

**Mixed coordinate spaces.** The player and Present's Stage fit the slide with a `transform`, so
`getBoundingClientRect()` reports PAINTED px while `getComputedStyle()` reports LAYOUT px. The
resolver mixed them in three places:

- `markerBox` compared a `::before` marker's computed width to a painted gap, and returned the
  computed width as the painted one. At scale 0.27 (phone) the gap test failed, the marker was
  lost, and the gesture fell through to `underline`. At 1.78 (2560) the ring was drawn on a box
  half the marker's painted size.
- `lineHeightOf` divided a painted height by a layout line height. At scale 2 or more a one-line
  target counts as two lines, which makes it a `bracket`.
- `elBox` widened a zero-thickness mark to 4 layout px in a painted box.

`slideScale(el)` is the one conversion: the shown section's painted width over its `offsetWidth`
(a layout width no ancestor transform changes). Each of the three reads now converts.

**Fixed pixels.** Vetrina was built for tours over a 1:1 app, where screen px are right. The Guide
hands it targets on a scaled slide. Every stroke (`weight`, `bw`), gap (`INK_GAP`), outset
(`INK_OUT`, `ENCIRCLE_PAD`), radius, glow and the 28px hand were screen px.

## 3. The model: one unit, set by the host

`GestureOptions.unit` is screen px per content px. Every mark is designed at unit 1 and multiplied
by it, and a host that passes none gets unit 1, so every docs-site tour is byte-identical (pinned in
`deictic.test.ts`). The Guide's resolvers compute it per cue (`GuideCue.unit`): the slide's scale
in the player and on the Stage, the frame's scale times the slide's on the iframe path. The
conductor, which Present and the player share (#1), passes it to the stage with a clearance
derived from it (`guideClearance`). The host's fixed `clearance` field is gone: it was the kind of
constant that caused this.

**The hand has a floor.** It scales with the slide, but never below `HAND_MIN` (0.6) of its 28px
design size: at a phone's 0.27 a proportional arrow is 7.6px and stops reading as a hand. The
resolver's keep-out and the stage's hand use the same `handScale(unit)`, so they agree. A ring
inflates by the proportional share of the clearance only (`clearance × unit / handScale(unit)`),
so the floor never makes the ink bigger than its target warrants. *This floor is my call, not
the owner's; 0.6 is a judgment, and it is one constant to change.*

## 4. Verification

**The CI guard** is `test/integration/export/guide-proportion.test.js`. It builds one narrated
export of `test/fixtures/guide-proportion.md`, opens it in Chromium at 1440 (the reference), 1440
with the bar hidden, a 480×300 embed, a 390×844 phone at 3x, 3840×2160 and 1920×1080 at 2x with the
bar hidden. It drives the export's own Guide one sentence at a time, waits for the ink node (a
signal, not a sleep), and reads the node's layout box from its style, which the draw animation does
not move. It waits on the old focus clearing and the new one applying, also signals. Every cue
must draw the same gesture as at 1440, sit within 0.4% of the slide's width of the 1440 box, carry
a readable stroke within 0.1%, meet what the conductor focused, and show a hand of
`28 × max(unit, 0.6)` px.

| Arm | Result |
|---|---|
| Old code (bundle built from `main`'s sources) | fails: 175 misses (46 phone, 46 embed, 34 4K, 25 1080p@2x, 24 at 1440 itself), 6 of them a changed gesture and 54 a wrong-size hand |
| New code, repeated | 10 of 10 green |
| New code, all 4 cores saturated by busy loops | 3 of 3 green |

Unit tier: `deictic.test.ts` pins that every mark at unit 2 is exactly twice the mark at unit 1
and that unit 1 draws the old values; `present-guide.test.ts` pins the half-size marker and the hand
footprint at 1:1, 3:4 and below the floor. The mutation battery (`npm run mutate:guide`) gains
four mutants for this mechanism and retargets the five that named lines this change rewrote. It
also had seven mutants that no longer applied on `main` (their code had been renamed or
reordered); those are retargeted too. The checker then showed one of the new mutants SURVIVED (a
fixed ring stroke): a `border:` shorthand holding `var()` reads back an empty `borderTopWidth`, so
neither test could see a ring's stroke. The Guide's ring, box and tap now write border longhands,
both tests read them, and three more mutants cover the box stroke, the hand's glyph and the
resting ladder. That "107 mutants, each killed" result did not hold: see §5a. The battery counted
every mutant as killed whatever the tests did.

**Present, on the Studio's own surface.** `docs/e2e/present-guide-proportion.spec.ts` reads an
agenda and a bar chart in Present's console (the iframe path, unit = frame scale × slide scale) at
1440×900, 960×600 and 2560×1440 on the fake clock, records every ink node as it is added, and
holds each to the 1440 mark (gesture, box, stroke as shares of the slide card) and the hand to
`28 × max(unit, 0.6)`. Failing arm on `main`'s Guide sources: 96 misses. Green twice, and green
with every core busy-looping.

**Present's Stage window, the surface the room sees.** `docs/e2e/stage-guide-proportion.spec.ts`
opens the Stage beside a 1440×900 console and sizes it like a laptop (1280×720), a projector
(2560×1440) and a phone (390×844). While a Stage is open the Guide draws there, on the Stage
document's own fitted section (the root path, unit = the section's painted width over its layout
width). The oracle is the console's, moved into `docs/e2e/guide-marks.ts` so both specs share it,
and the no-crossing check runs on every ring, box and tap. Failing arm on `main`'s Guide sources:
96 misses. Green three times in a row, with every core busy-looping (owner, 2026-12-18, "Raise it").

**Surfaces.** Verified: the exported player in Chromium and in real WebKit (the integration
measurement ported to Playwright WebKit: green here, 175 misses on `main`'s bundle), Present's
console and Present's Stage window in Chromium. Not driven: a real phone: UNVERIFIED (#23).

## 4a. What the independent checker found, and what changed

- The ring and box strokes were unguarded (above). Fixed.
- At unit 1 the default arrow glyph shrank from 28 to 26px (a percentage size on the glyph). The
  glyph now scales from its own declared size and nothing is written at unit 1; pinned.
- The "lands on target" check read focus while the last focus was still fading, and passed when
  nothing was focused. It now waits for both as signals and requires a focus.
- Neither test covered the hand. The integration test now checks its size at every configuration.
- `pointerAnchor`'s resting ladder (gaps of 5, 20 and 44 px, a 5px margin) was in root px, so on
  the player it was a different share of the slide at 4K. It now takes the root's unit.
- Logged, not fixed: the resolver models the hand as hanging down-right of its tip, while the
  stage centers the hand's box on the point, so the occupancy check is offset by half the hand
  (older than this change; it now grows with the hand). Also, the iframe path reads the first
  section's scale, not the shown one's; the preview holds one slide, so this does not bite today.
- A stated trade-off: below a slide scale of about 0.34 the floored hand is wider than the
  proportional ring's outset, so the orbiting hand can touch a small target.

## 5. No edge crosses a word (the owner, 2026-12-18)

On the sign-off renders the owner saw the box on a kpi hero ("0.23%") cut through the label under
it, at every size, and asked that a box's edge never cross text in its target (command center
event of 2026-12-18, "Fix the box first"). The cause was the ring's outset: it stood off its
handle by the hand's clearance with no regard for what was beside it, which also put the agenda
ring into its item's first word and the divider ring into the heading under "Section 01".

- **The room.** `roomAround` (present-guide.ts) measures, from the same painted-word obstacles
  the hand's rest uses, how far each side of the handle may go before it meets a word that is not
  the handle's own. `restFor` returns it; each `GuideCue` carries it in screen px (scaled by the
  frame on the iframe path); the conductor passes it as `GestureOptions.room`.
- **The clamp.** Vetrina's `circle` and `bracket` clamp each side's outset to the room less a 2-unit
  gap (`sideOutsets`), so an edge stops short of the next word; the ring's orbit follows the
  clamped ring. Absent, nothing changes.
- **A block, not half a word.** Clamping alone left the hero's box pressed against "Stroke
  width" and its "3" touching the edge: a number and its label packed that tight leave no room
  for a ring between them. So before the room is measured, `growToRoom` takes into a ring's or
  box's target every word of the same item (its list item, cell, figure or quote; never another
  item's) that sits closer than 14 slide px, repeatedly: the kpi box now encloses the number, its
  label and its subtitle, the owner's "enclose the whole stat block". The agenda number, 25 px
  from its item's words, keeps its own ring and stops short of them. The live target carries the
  growth (`Grow`) on every path.
- **Even on each axis.** The owner then asked for the small ring on the "Part 01" eyebrow to
  stand off its words like the kpi box ("Fix the Part 01 ring first"). It was a `tap`: a ripple
  centered on "01" that grew to twice its size into "Part" and the heading under it. In a host
  that measures room (the Guide), a tap now draws a pill around its target (taken in to "Part 01"
  by the same rule, scoped to the eyebrow itself when it is in no list item), clamped like a ring,
  pulsing in place; a tour keeps the ripple. And every mark's outsets are now even on each axis,
  the smaller of the two sides (`sideOutsets`): clamping one side alone left the pill 44px off
  the top of its words and pressed against them at the bottom. A text line box carries space
  above and below its glyphs, so an even, tight outset still stands clear of the letters. The
  fixture's divider eyebrow became "Part 01" so the player test exercises the tap; on the head
  before this change it reports the tap crossing the heading at every size.
- **A target holds its own words.** A bound scene's target was the union of its elements' boxes; a
  display number's glyphs reach past its element, so a ring clamped close to it cut the number.
  The target is now that union widened to the parts' own painted lines (`paintedBox`).
- **The guard.** Both proportion tests now fail any ring or box whose edge crosses a painted line
  (a line wholly inside is the target's own; 1.5px or 0.2% of the slide of rounding at a line
  box's edge is allowed). On the head before this change the player test reports 12 crossings
  ("ARR" under the hero, the heading under "Section 01"); after, none, in Chromium and WebKit.

## 5a. What the second checker found, and what changed

The owner asked for the card to be raised ("Raise it"). A second independent checker then read
the code of §5 (`d44e705..190a969`). Two findings were real:

- **A bullet's dot inked its whole line.** A marker is drawn as a `tap` because it is small, and
  `growToRoom` ran for it too: on a `ul`, the dot sits under 14 px from its words, so it took in
  the line, then each further line, then a nested list's sub-bullets (31x31 became 334x42 in the
  exported player). Now a marker never grows, and a marker's tap hands the stage no room, so it
  keeps its ripple (`inkRoom`). A substantial marker's ring keeps its room clamp. A first fix also
  kept a nested item's words out of the growth; the checker's recheck showed that cut the kpi's
  label off its box, because the kpi's label and plan line are `<li>`s nested in the number's. So
  nested items still count as the item's own, and the marker rule alone stops the bullet case.
- **What the guard does not cover.** A bullet dot's ripple still crosses its own words, exactly
  as on `main`; the player fixture has no bullet tap. Changing it changes exported output the
  owner has not seen, so it is logged for the owner's call
  (`followups.d/4303-p3-guide-ink-room-edges.md`, item 4).
- **The mutation battery proved nothing.** Vitest 5 writes `--reporter=json` to a file, not to
  stdout; the tool parsed stdout, every parse threw, and the catch counted a kill. The tool now
  reads vitest's report file, runs every suite unmutated first, and stops when a file does not
  load. The honest run: 115 mutations, 113 killed, 2 survived. Both survivors are older ranking
  rules this change does not touch (`followups.d/4303-p3-guide-ranking-mutant-survivors.md`). One
  of §5's own mutants was EQUIVALENT (`sideGaps` already finds an overlapping word beyond no
  side), so that redundant skip is gone from `roomAround`. New mutants cover the marker growth,
  the marker's room, the growth wiring and `paintedBox`.

The README and the changeset now say that with room a tap draws a pill.

## 5b. A declared handle never grows (2026-12-19)

`growToRoom` brought back the defect the declared handle (#2251) exists to stop. On a
team-profile card the Guide names `.person-name`, a `part` handle, with a `tap`. The growth took in
the role and the note, which sit in the same `<li class="person">` under 14 px away, and the pill
wrapped the whole card and crossed the monogram. `docs/e2e/present-guide-handles.spec.ts` went red
on `main` (no stroke on a name; each pill was 295x105 around an 89x25 name).

A declared handle is the layout's own word for which token stands for the part, so its mark
stays on that token: `guideCueIn` passes no growth scope for a `part`, like §5a's
marker rule (a marker skips growth by its own argument). The room still clamps the pill, so it stops short of the role under the name. No kpi or
eyebrow is a declared handle, so the stat block and "Part 01" keep their growth. Neither §6
follow-up is this defect: one is the hand's footprint, the other the clamp's edges.

## 5c. The check's box is the drawn hand's (2026-12-31, #4853)

On an upright phone the hand stopped on the last agenda line it had read. The resolver checked a box
hanging down and to the right of the hand's point; the stage centers the hand on that point. Every
check was off by half a hand, about 2% of a phone slide's width. `boxAt` now centers the box, and each position
`pointerAnchor` tries moved by the same half, so the gaps are the ones it was written for.

With only that fixed, a dot in a quadrant chart with a label on every side sent the hand to the slide's
margin, up to 700 px away. So `pointerAnchor` tries the four corners too.

The hand's box, worked out by the Guide's own functions on rendered slides, over 20 decks and 1,471
gestures at each width (a sample, not the whole corpus; text hidden for screen readers is not counted):

| Slide width | Covers words, before | After | Partly off the slide, before | After | Over 60 px from its target, before | After |
|---|---|---|---|---|---|---|
| 361 px (phone) | 283 | 1 | 326 | 0 | 42 | 27 |
| 760 px | 83 | 0 | 7 | 0 | 6 | 2 |
| 1100 px | 71 | 0 | 1 | 0 | 5 | 1 |

No gesture changed, and no hand that was clear now covers a word. The one left, on a small line set close
above a heading (`examples/coda-everywhere.md` slide 3), covered words before too. Of the 30 hands still far
from their target, 29 already were; one covered its label and now stands at the slide's edge (the 760 px "Per-team weighting UI" dot in the gallery's quadrant).
The unit tests had the same wrong box, so they passed. One now reads the hand's size and centering off
the stage, and `docs/e2e/present-guide-hand.spec.ts` watches the drawn hand in Present.

## 6. Not changed here, logged

Four edges of the ink room the second checker found, one of them the bullet ripple, are in
`followups.d/4303-p3-guide-ink-room-edges.md`.
