---
status: proposed
summary: >
  How the Guide should find what it marks: declared, not guessed. Today it matches spoken text
  against the slide and infers blocks from tags and distances, which caused the defects the owner
  flagged on #4303 (a kpi box cutting its label, an eyebrow ring cutting its words). Proposal: the
  engine declares each unit the Guide can name (`data-guide-unit`, `data-guide-part`), the speech
  projection records where each spoken word came from on the slide, and the Guide addresses words
  with DOM Ranges, never by wrapping them in elements. Inference stays only as the fallback for
  speech the slide does not print. A spike on three real decks measured it: a Range lookup costs
  2 to 10 µs, a declared block 1 to 3 µs, today's whole resolve 1.4 ms per cue (median); wrapping
  every word in a span quadruples a large deck's DOM (18,794 to 76,052 nodes), makes relayout 3.5x
  slower, and changes what the slide paints (word spacing on 2 to 6 of 8 slides, against a control
  of 0 changed pixels). Vetrina needs no change: Element and Range already satisfy its RectSource.
---

# How the Guide addresses what it marks

> **Asked by** the owner, 2026-12-18, during #4303: *"we have dimensions. we have the elements, we
> can measure. we can do this the right way without guessing? would this be performant? words are
> tricky … should each word become its own element or should we have some smarts there … so we
> don't saturate the dom?"* and *"do we need to update vetrina too?"*

## 1. What happens today

**Finding the target.**

- **Text** (headings, bullets, a kpi number, a label): the resolver (`present-guide.ts`,
  `findCueTarget`) searches the slide's text for the spoken sentence, then picks a handle inside the
  element it found: a list marker, a card's header, or the sentence's own words (`anchorFor`). No
  attribute names any of these. #4303's "take in the item's close words" rule infers the item from
  tag names (`li, td, th, figure, blockquote`) and from distances.
- **Charts and bound scenes**: the engine already declares parts. `data-mark`, `data-mark-for`,
  `data-series`, `data-label`, `data-value` and `data-scene-spec` are emitted by the chart family and
  `imagery/scene`, and chart narration records which span of the spoken text names which mark
  (`chart-narration.js`, `compose`). No text layout declares anything: of 95 component folders, only
  those two emit parts.

**Where a spoken word lives.** The caption track's `charOffset` (`cadenza/track.ts`) points into the
*spoken* text, not into the slide. Nothing maps a spoken word back to a text node and offset on the
slide, so the resolver has to search.

**Drawing.** Vetrina draws every mark on an overlay above the page and places it each frame from
the target's `getBoundingClientRect()` and `getClientRects()`. The focus (dimming the rest) acts on
the elements themselves, through classes, and the read-along paints through the CSS Custom
Highlight API, which adds no nodes.

## 2. The defects come from guessing, not measuring

Every mark #4303 had to fix lands where the resolver *inferred* a block: the kpi box cut its label
because nothing said "0.23%", "Stroke width" and "AT EVERY SIZE" are one stat; the eyebrow ring cut
"Part" because nothing said "Part 01" is one label; the marker ring missed on a phone because the
marker's size was read from computed style. We already measure exactly. What we lack is the
*address*: which element, or which characters, a sentence names.

## 3. The proposal: declare the blocks, address the words, infer only the rest

**Blocks are declared.** Each component marks the units a narrator can name, once, at render:

```html
<li data-guide-unit="stat">
  <span data-guide-part="value">0.23%</span>
  <span data-guide-part="label">Stroke width</span>
  <span data-guide-part="note">At every size</span>
</li>
```

The vocabulary is small and shared: `stat`, `item`, `step`, `card`, `eyebrow`, `heading`, `cell`,
plus the chart family's existing `data-mark`. A mark around a unit wraps the unit's own box (its
parts' painted lines, `paintedBox`), so there is no distance threshold and no tag guessing. Each
component's manifest lists the units it emits, and a conformance check fails a component whose
rendered output drops one, the way the chart contract is checked today.

**Words are addressed, never wrapped.** The speech projection (`slide-speech.js`, and
`chart-narration.js` for charts) already composes the spoken text from the slide; it records, for
each spoken span, the slide source it came from: the unit, the part, and the character range in the
part's text. The track carries it beside `charOffset`. At a cue the Guide builds a DOM `Range` over
exactly those characters and hands it to Vetrina. A Range is measured per line by
`getClientRects()`, it follows reflow, and it adds no nodes.

**Inference is the fallback.** Speech the slide does not print (a narrator's own sentence, "forty
eight point six million" for "$48.6M" when no projection recorded it) still goes through today's
resolver. It runs only when there is no recorded address, and its hit rate becomes a measured
number to drive down, not the main path.

**Vetrina is unchanged.** Its target interface, `RectSource`, is already satisfied by `Element` and
`Range` (`stage.ts`, its own comment says so). #4303 gave it `unit` and `room`; this proposal only
changes what the Guide passes it. Drawing the marks *inside* the slide instead (CSS on the target, so
they scale with the slide's transform for free) was considered and is not proposed: a container with
`overflow: hidden` clips the mark, the mark joins the slide's stacking order, and the hand would stay
on the overlay anyway.

## 4. The spike: measured, not assumed

`tools/spike-guide-addressing.mjs`, Chromium (headless, the sandbox's), 1440x900, three decks
rendered by this repo's engine. Each timing is the median of 5 runs; a lookup is timed over 2,000
sampled words or blocks.

| | q3 board review | baseline gallery | system design foundations |
|---|---|---|---|
| Slides / words / blocks | 17 / 688 / 93 | 120 / 8,809 / 853 | 234 / 20,663 / 1,909 |
| **Range** per word (create + `getClientRects`) | 2.8 µs | 5.1 µs | 10.3 µs |
| **Declared block** (`getBoundingClientRect`) | 1.1 µs | 0.8 µs | 3.0 µs |
| Span per word (`getBoundingClientRect`) | 1.6 µs | 2.8 µs | 2.1 µs |
| Glyph box (`measureText`, per element) | 7.9 µs | 12.2 µs | 17.2 µs |
| Wrapping every word: DOM nodes | 1,042 to 2,906 | 9,895 to 32,958 | 18,794 to 76,052 |
| Wrapping every word: JS heap | 0.8 to 2.2 MB | 1.9 to 3.5 MB | 1.1 to 2.9 MB |
| Wrapping every word: one-time cost | 64 ms | 500 ms | 519 ms |
| Relayout after a width change | no change (fixed-size slides) | 34 to 132 ms | 57 to 202 ms |
| Slides whose paint changed when wrapped (of 8) | 3 | 6 | 2 |
| Control: pixels changed with nothing wrapped | 0 | 0 | 0 |

**Today's resolver**, the Guide resolving one sentence in the exported player (`beat`, which
includes starting the gesture), over the q3 deck's 57 cues: **1.4 ms median, 5.9 ms p90, 8.7 ms
max**.

What it says:

- **Addressing is not the cost.** A Range lookup is 300 to 500 times cheaper than today's
  resolve, and both are far under a frame (16.7 ms). The win of recorded addresses is correctness,
  and the time drops with it.
- **Spans cost more than they save.** A span is a microsecond or two cheaper to measure than a
  Range, but making every word an element quadruples a large deck's DOM, adds 1 to 2 MB of heap, and
  makes every relayout (a window resize, a fit) about 3.5x slower on the largest deck. And they are not
  neutral: the slide's own CSS reaches into them. On the q3 kpi slide the spaced capitals line
  ("PLAN $47.4M · +31% YOY") lost its word spacing and the pills beside it moved
  (`2026-12-18-guide-addressing/spans-change-the-slide.png`, before above, spans below), against a
  control of zero changed pixels. Wrapping would be a visible regression on its own.
- **Glyph boxes are affordable when needed.** `measureText` at 8 to 17 µs per element, cached per
  font, gives the tight box under a line box when a mark must hug letters rather than lines.

Not measured here, and named so a green spike is not over-read: WebKit and Gecko (the same
primitives exist; timings will differ), a phone CPU, and the projection's cost of recording
addresses (it is string bookkeeping it already does for charts).

## 5. The plan, if adopted

One line of work, about four PRs, behind the plan gate (`workflow/fleet.md` §🗺️ Plan gate):

1. **Contract.** The `data-guide-unit` / `data-guide-part` vocabulary, the manifest field, and the
   conformance check; kpi, agenda and the divider eyebrow first (the three the owner flagged).
2. **Addresses.** The projection records source ranges; the track carries them; the Guide builds
   Ranges from them and falls back to the resolver only without one. A test pins the hit rate of
   recorded addresses on the corpus.
3. **The catalog.** Every text component declares its units, in batches, each with its renders.
4. **Retire the guesses.** Once the corpus resolves through addresses, the distance and tag
   heuristics #4303 added become the fallback only, and their thresholds go.

**Not decided here.** Whether the vocabulary lives in the component manifests or in a shared
table; whether authored speech (`@say`) also records addresses (it would need the author's words
matched to the slide once, at render, not per cue).

## 6. As built in PR 1 (#4324): the contract, and the bullet's dot

**The contract (S1).** The vocabulary lives in the component manifests: `guideUnits`, one row per
unit, each with a selector (`at`) and named `parts` (`manifest.schema.json`). kpi declares a `stat`
(value, label, note), agenda an `item` (title, page), divider an `eyebrow` (label).
`tools/build-guide-handles.js` projects the rows into the Guide's generated catalog, beside
`handles`, scoping each comma alternative to its section. When the Guide first looks at a slide, it
stamps `data-guide-unit` on each unit and `data-guide-part` on each part (`declareUnits`). A ring,
box or pill on anything inside a unit encloses the hull of the parts' painted lines (`unitInk`):
no distance threshold and no tag list. `growToRoom` remains, as the fallback for what no component
declares yet (S4 retires it). A marker still never grows.

- *Stamped on the live slide, not emitted by the engine.* Emitting them would mean a pass in each
  of the three render paths and new bytes in every export. Stamping at show time is the
  `handles` precedent (`2026-09-21-manifest-handles.md`): the Guide reads a generated catalog
  rather than learning the components by heart. S3's recorded addresses may move the stamp
  into the projection; nothing here prevents it.
- *Checked against the component's own render.* `test/unit/components/guide-units.test.js`
  renders each declaring component's sample, stress slide and gallery at both orientations
  and fails a unit or part that renders nowhere.

**The bullet's dot (the owner's "Ripple, fix the dot").** The engine paints an outside `disc`,
`circle` or `square`; the theme only colors it. A `::marker` is not a node, and no DOM
measurement reaches its ink in every engine: an `inside` twin's marker width lands it to the pixel
in WebKit and 8 px off in Chromium. So `markerBox` centers it at 0.78 em of the marker's font left
of the item: the engines' own geometry, measured from the dot's pixels (0.82 em in Chromium, 0.80
in WebKit, 0.70 in Firefox). `test/integration/export-nightly/guide-dot.test.js` holds all three
engines to 3.5 px at the slide's own size, and at Present's scales 0.55 and 1.25 to the same miss scaled with the slide plus a pixel of rounding; the old rule, flush against the item, misses by 10.8 to 13 px in each. A list
that blanks its marker (`::marker { content: '' }`, the legal layouts) now has no dot handle.
Numbered outside markers, and a symbol list whose theme paints its own marker text (`.sketch`'s en dash, so `content` is not `normal`), keep the old rule and are logged
(`followups.d/4324-p3-guide-numbered-marker.md`).
