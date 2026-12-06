# The Lattice Timing Track (LTT) — spec 1.0

<!-- spec-parts
schema: docs/src/lib/battuta/ltt.schema.json
reference: docs/src/lib/battuta/
tests: docs/src/lib/battuta/conformance/ test/unit/export/ltt-validate-conformance.test.js
-->

**Version:** 1.0 · **Status:** Ratified · **Date:** 2026-10-08 · **Owner:** @saden1 ·
**License:** [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) (this document and its
conformance fixtures; the reference implementation `@laticent/battuta` is Apache-2.0) ·
**Follows:** [How the Lattice specs version and extend](./EXTENDING-1.0.md)

Every change to this spec's meaning (a new field, a new layer, a new version) MUST have the
owner's sign-off. The reasoning behind the format is in
[`2026-09-24-lattice-timing-track.md`](../engineering/decisions/2026-09-24-lattice-timing-track.md).
This page is the contract.

An LTT file says **when each word of a narration is spoken**, for a deck or a
tour, in one JSON shape that every Lattice surface reads the same way. A file is
named `*.ltt.json`.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

## 1. The file

```jsonc
{
  "format": "ltt",
  "version": "1.0",
  "unit": "ms",
  "source":   { "kind": "deck", "id": "board.md" },
  "inputs":   { "engine": "sha256:…", "pace": "moderate", "deckPace": "natural", "lang": "en" },
  "seekable": true,
  "segments": [
    { "id": "d1", "kind": "slide", "at": { "slide": 1 }, "hash": "sha256:…", "basis": "estimate",
      "hold": 0, "track": { "cues": [ /* … */ ], "duration": 3120 }, "tail": 700 },
    { "id": "d2", "kind": "hold",  "at": { "slide": 2 }, "hold": 1400 }
  ]
}
```

The decision note's §4.1 has a longer example: a tour stretch that carries
every layer.

**Times.** A file names its time unit in `unit`: `"ms"` (milliseconds), `"us"`
(microseconds) or `"ns"` (nanoseconds). A reader MUST read a file with no `unit` as
milliseconds. A producer MAY pick the unit its timing needs. Every time field
(`start`, `end`, `duration`, `hold`, `tail`, `waited`, `lead` and `measured`) MUST hold a whole, non-negative number in that
unit, no larger than 2^53 − 1. Times restart at zero in each segment.

Because every time is whole, the packed encoding stores times relative to a cue
and adds them back exactly, and one timing always writes one file. Re-timing a
track to a clip (§10) yields fractions, so a producer MUST round
each time to the nearest whole unit, a half rounding up. A validator MUST refuse a
fraction and a `unit` it does not know. A duration this spec gives in
milliseconds (a 300 ms floor, a half frame) is the same length in any unit.

**`source`.** `kind` is `deck` or `tour`; `id` is whatever its producer uses to
find it again.

**`inputs`.** Every input that changes timing, for the whole file:

| Input | Value | Who carries it |
|---|---|---|
| `engine` | `sha256:` and 64 lowercase hex digits: a content hash that names the timing engine the estimates came from, never its package version | REQUIRED |
| `pace` | `slow`, `moderate` or `fast` | REQUIRED |
| `lang` | the narration's language tag | OPTIONAL |
| `terms` | `sha256:` and 64 lowercase hex digits, the SHA-256 of the canonical JSON (§9) of the deck's `terms:` map. Written only when the map has an entry | OPTIONAL |
| `deckPace` | `brisk`, `natural` or `deliberate` | a deck only, OPTIONAL |
| `viewport` | `{ w, h }`, whole pixels, each at least 1 | a tour only, OPTIONAL |
| `motion` | `full`, `legible` or `still` | a tour only, OPTIONAL |
| `stagePace` | a finite, non-negative number | a tour only, OPTIONAL |

The tour inputs are the screen and motion a recorded run depended on. A deck
MUST NOT carry the tour inputs, and a tour MUST NOT carry `deckPace`.

A producer MUST change `engine` whenever its timing engine could time some text
differently, so a file timed by an older engine reads as stale (§9).
*Informative:* Lattice's value is a hash of its timing engine's source code,
published as `ENGINE_HASH` in `@laticent/cadenza`.

**Emphasis goes with the text, not in `inputs`.** Emphasis spans change a
track's timing, but a span is a character range into one line of narration, so
it means nothing file-wide. A segment's spans are part of that segment's hash
input instead (§9).

**`seekable`.** True when every segment's length is known, so the segments lay
end to end on one timeline. A deck is always seekable. A producer MUST NOT mark a tour seekable until
a run has been recorded, and MUST then record, on every waited stretch, how long its
wait took in `waited`.

"Known" means known to the precision of the segment's `basis`. A clip's length
is the estimate until a producer records its `measured`. A producer that does
not decode its clips MUST write `basis: "estimate"` throughout, so a timeline of its
file is exact for captions alone and an estimate for a voiced file. Once a player
loads a clip, rule 7 has it re-time the cue to the clip's real length, so its
timeline follows the real clips. A consumer that needs the voiced timeline
exactly, such as a video export, MUST decode the clips and fill in `measured`
first.

## 2. Segments

Each segment MUST have a unique `id`, a `kind` and an `at`.

| `kind` | Where | Carries | Its length |
|---|---|---|---|
| `slide` | deck; `at: { slide: n }` (1-based) | `hash`, `basis`, `hold`, `track`, `tail`, optional layers | `hold` + the track as played (§10) + `tail` |
| `hold` | deck; a slide with no narration | `hold` only | `hold` |
| `stretch` | tour; `at: { beats: [first, last] }` | `hash`, `basis`, `track`, optional `after` / `waited`, optional layers | the wait + the track as played |

- **A deck MUST have one segment per slide, in order, with no gaps**: slide 1, 2, 3
  and so on. A silent slide still waits its hold, so a missing slide would be a
  missing hold. The first segment's `hold` MUST be 0,
  because Play speaks the first slide at once. Every later slide MUST wait one hold
  when it **arrives**, whether or not it is narrated. The hold is a section hold
  or a slide hold according to the arriving slide.
- **`tail`** is the breath the player holds after a slide's last cue, before
  it advances. The track ends at the end of its last cue, so this is the one part
  of a slide's length the track cannot carry. *Informative:* how long a tail is
  is the producer's choice. Lattice's deck producer writes the larger of the last
  sentence's own breath and the deck pace's leave beat (400, 700 or 1,100 ms for
  `brisk`, `natural` and `deliberate`), so a closing line lands before the next
  slide appears; a weighted closing line keeps its emphasis hold on top of that.
- **A stretch MUST NOT have a tail.** Whatever passes between a stretch's last cue and
  the next stretch's first belongs to that next stretch's wait.
- **`waited`** is how long a recorded run spent between the end of the
  previous segment's track and the start of this stretch's first cue.
- **`after`** names what a stretch waits on before it starts: `awaitUser`,
  `until` or `act`. It is never a time. Absent means the stretch follows the
  previous segment at once.
- **`basis`** says how far to trust a segment's numbers: `estimate` (a timing
  engine's calculation from text alone) or `measured` (re-timed to a real clip).

## 3. Bookends

A deck can say one line before slide 1 and one after the last slide: its
`greeting:` and `closing:` delivery keys ([LFM §6.2](./LFM-1.0.md)). Neither is a slide, so
neither is a segment. They sit in an optional top-level `bookends` object, and
`segments[i]` stays slide i + 1.

```jsonc
"bookends": {
  "greeting": { "morning": {…}, "afternoon": {…}, "evening": {…}, "neutral": {…} },
  "closing": {…}
}
```

- **Each bookend is laid out exactly as a narrated slide:** `id`, `kind:
  "bookend"`, `hash`, `basis`, `hold`, `track`, `tail` and an optional
  `audio` layer. A reader MUST lay it out as it lays out a slide (§10). Its `id` MUST be unique across the file's
  segments and bookends.
- **The greeting comes in four variants.** A player MUST pick one from the viewer's
  local hour: `morning` from 04:00 to before 12:00, `afternoon` from 12:00 to
  before 17:00, and `evening` from 17:00 to before 04:00, all on the viewer's local clock. `neutral`
  ("Hello") is for a surface with no viewer clock: a video render, a `.vtt`. A
  file that carries a greeting MUST carry all four variants. In LTT 1.0 every variant is
  English; speaking the deck's language is a later addition.
- **The greeting's `hold` MUST be 0** (Play speaks it at once), and its `tail` is
  the gap before slide 1. **The closing's `hold` is the gap after the last
  slide**, and its `tail` MUST be 0.
- **In an HTML export (§8)**, a bookend's audio block MUST be keyed by its
  `id` (`greeting-morning`, …, `closing`) rather than a slide index, and a clip's
  `src` MUST be `#lp-audio/<id>/<n>`.
- **On a timeline (§10)**, the chosen greeting starts at 0,
  every slide starts that much later, and the closing follows the last slide. A
  surface with no viewer clock MUST lay out `neutral`. The bookends sit beside the
  segments, so segment i is still slide i + 1.
- **Where it sits under G4 (§5).** It is not a segment layer, since no
  segment's layout changes. It changes the deck's timeline only.

## 4. The core

A `slide` or `stretch` segment's `track` is a caption track: `cues[]` and
`duration`. Each cue has `display`, `words[]`, `start`,
`end`, `charOffset`, and optionally `endsParagraph` and `weight`. Each word
has `display`, `spoken`, `start`, `end`, `charOffset`, and optionally
`weight`. A `charOffset` counts UTF-16 code units into the source text, as a
JavaScript string index does, so a character outside the Basic Multilingual
Plane counts two. `duration` MUST be the end of the last cue. A narrated segment MUST have at
least one cue, and every cue MUST have at least one word.

The core is **closed**: a key it does not define is an error, and a validator MUST refuse it. Every reader MUST
honor it, and a reader that cannot read the core cannot play the file.

## 5. Layers

A layer is an optional block on a segment, owned by one library.

| Layer | Owner | A reader that does not know it MUST… |
|---|---|---|
| `audio` — `voice`, and `clips[]`: one per cue at most, each `{ cue, src, clip, measured?, lead? }` | Suono | play silently on the estimate |
| `actions` — `{ cue, word, match, verb, target?, arrive? }` | Vetrina | skip it; captions and audio still play |

Everything outside the core is **open**. A reader MUST skip a key it does not know,
and a validator MUST ignore one, so a file written with a later layer still plays
in an older reader.

**The audio layer MUST hold at most one clip per cue.** Every producer records a sentence at
a time, and the transport schedules each cue from the timeline (rule 3), so
the file describes the audio as it exists. A cue with no entry in `clips` has no
audio. `clips` MUST run in cue order. `cue` is the index of the cue a clip speaks,
`src` says where its bytes are, `clip` is the hash of its bytes (`sha256:` and
64 lowercase hex digits), `measured` is its decoded length once a producer has
decoded it, and `lead` is the silence at its head before speech starts (rule
7). A reader MUST read a clip with no `lead` as a lead of 0. The rejected alternative, one clip per segment, meant joining the clips
with the breaths recorded as silence: on a 13-slide, 87-sentence deck, 14.2 s
of encoded silence (~113 KB at 64 kbps), 4 s of encoder lead at the
joins, and a transport that could no longer advance or re-time per sentence.

An action is anchored to a **word**, never to a time. `match` is the word the
author named, normalized: lower-cased by Unicode's default (not locale-specific)
mapping, then stripped at both ends of every code point that is not a Unicode
letter (`L`) or number (`N`). A validator MUST refuse a file when the `display` of the word at
`{cue, word}` no longer normalizes to `match`. That is how
a narration edit that moved the words under an action is caught.

**What can become a layer (G4).** A new layer MUST change what a reader
finds at some time in some segment (§10). It MUST have its own decision record and the
owner's sign-off. Anything else is metadata and belongs to its producer, not to
this format.

## 6. What only a validator checks

The JSON Schema says what a file can contain. It cannot say how the parts
relate, so a file can pass the schema and still be invalid. A validator MUST check
these rules as well, and a tool SHOULD validate with one when correctness matters. The
rules the schema cannot state:

- which fields belong to which segment kind (`tail` on a slide only, `after`
  and `waited` on a stretch only, no narration on a hold), and which inputs
  belong to a deck or a tour;
- deck segments run one per slide from slide 1 with no gaps, and the first
  one's hold is 0;
- tour stretches run forward through the storyboard's beats: each stretch's
  first beat is no earlier than the previous stretch's last;
- a seekable tour records `waited` on every waited stretch;
- each audio clip names a cue the track has, clips run in cue order, and no cue
  has two;
- the timeline: cue starts in order, each word inside its cue, words running
  forward, cues not overlapping, and `duration` equal to the last cue's end;
- each action's `match` still names the word at `{cue, word}`;
- segment ids are unique.

Two schema-level facts also run the other way: an unknown key outside the core
passes both checks, and a key inside the core fails both.

## 7. Versions

`version` is `"1.<minor>"`, and this spec is `"1.0"`. A new optional field
outside the core is a minor revision. A new **required** field, or any change to
the core, is a new major version, because the core is closed and every reader
depends on it.

So a reader of any 1.x MUST read every 1.y file, ignoring the fields it does not
know outside the core, and MUST refuse a file whose major version it does not
know. A writer MUST write the version it implements.

These are the rules every Lattice spec follows ([EXTENDING §5–§7](./EXTENDING-1.0.md)). A field a producer adds
outside the core MUST carry its producer's prefix (`acme.note`), so it cannot collide with a later minor's field. The
shared cases are in `docs/src/lib/battuta/conformance/validate/`: each holds a file,
whether a 1.x reader accepts it, and the problem it reports.

## 8. Encodings

One data model, two encodings. Conversion is lossless both ways.

- **Canonical** — named keys, every field. This is what tools read and write,
  and a `*.ltt.json` file MUST hold it.
- **Packed** — what an HTML export MUST embed. The file MUST gain `"encoding":
  "packed"`, and each segment's `track` becomes tuples, as does each bookend's.
  Every other key MUST ride through unchanged.

```
PackedTrack = [duration, PackedCue[]]
PackedCue   = [display, start, end − start, charOffset, PackedWord[], {e?, w?}?]
PackedWord  = [display, start − cue.start, end − cue.start,
               charOffset − cue.charOffset, {s?, w?}?]
```

`e` is `endsParagraph` and `w` is `weight`, and a writer MUST write each only when the source
has the key. `s` is `spoken`, which a writer MUST write only when it differs from `display`. A writer MUST
leave the trailing object out when it is empty. *Informative:* on the 141-word
sample in the decision note's §7, the packed form is 4,432 bytes (833 gzipped)
against the canonical form's 13,718 (2,391 gzipped).

**In an HTML export** a player MUST resolve each clip by its `src`: the fragment
below, or a `data:` URI carried in place. A player MUST play nothing for any other `src`, because
the export is self-contained and offline.

The packed LTT MUST ride in one inert block,
`<script type="application/lattice+ltt" data-lp-ltt>`, with every `<` written as
`\u003c`. The clip bytes MUST NOT ride in it: each slide with audio MUST get its own
`<script type="application/lattice+audio" data-lp-audio="<n>">`, a JSON array of
`data:` URIs, where `n` is the slide's 0-based index. A clip's `src` in the LTT
MUST name its place there as the fragment `#lp-audio/<n>/<k>`: entry `k` of block
`n`. The split exists because a viewer pays for what is parsed. The LTT is a few
kilobytes and the transport needs all of it at Play; the clips are megabytes and
the player needs one slide's at a time.

## 9. Staleness

- A segment's `hash` is `sha256:` and the 64 lowercase hex digits of the
  SHA-256 of the UTF-8 bytes of its **hash input**: the canonical JSON of
  `[text, inputs]`, or of `[text, inputs, emphasis]` when the segment's
  narration carries emphasis.
  - `text` is the exact string the segment's track was built from. For a tour
    stretch, `text` also covers the storyboard steps the stretch spans, written
    as the tour's own format defines, so only a tool that reads that format can
    recompute it.
  - `inputs` is the file's `inputs` object.
  - `emphasis` is the segment's emphasis spans, one list per line of narration,
    in line order. A deck slide is one line. A span is `{ start, end, weight }`:
    a half-open range of UTF-16 code units into that line, and its weight. When
    no line has a span, the input is the two-element form, so adding no emphasis
    moves no hash.
- **Canonical JSON** is JSON as ECMAScript's `JSON.stringify` writes it with no
  spacing, except that every object's keys are sorted at **every** depth, by
  UTF-16 code unit. Arrays keep their order.
- A **golden vector** to check an implementation against. With `text`
  `Now click Publish.` and `inputs`
  `{ "pace": "moderate", "engine": "sha256:0000000000000000000000000000000000000000000000000000000000000000", "viewport": { "w": 1440, "h": 900 } }`,
  the hash input is

  ```
  ["Now click Publish.",{"engine":"sha256:0000000000000000000000000000000000000000000000000000000000000000","pace":"moderate","viewport":{"h":900,"w":1440}}]
  ```

  and the hash is
  `sha256:fc9a0b2221489e4b3e4ac7e061887e56b0eacfeea22f7f7f9474837ad47639a7`.
- A `hold` segment has no hash and is never stale. Any other segment is
  **stale** when its `hash` differs from the hash of its source now, or when its
  source no longer exists. A stale `estimate` segment MAY be rebuilt freely. A
  stale segment that holds measured data (a `measured` basis, a clip with
  `measured`, or a recorded `waited`) MUST be flagged and kept, because it cannot
  be rebuilt from text. Marking a segment stale MUST NOT edit the file.

## 10. The timing functions

Two questions have one answer in every reader: where a player is, a given time
after a segment starts, and where each segment starts on a file's timeline. A
reader MUST answer both from the layout below, and a player MUST arm its timers from the
same layout (the arrival hold, a silent cue's length and every breath), so the
transport (§11) restates no timing rule of its own. A clip's length is its
`measured`, or, before a producer records one, the length the platform reports
once the clip loads (rule 7).

**The layout.** A reader MUST lay a segment out as the transport plays it:

- a slide or bookend first holds for `hold`, and a stretch waits for its
  `waited` (0 if none). A `hold` segment is its `hold` and nothing else;
- a cue whose clip records `measured` plays for its measured speech, the
  larger of one unit and `measured − lead`, and its words are re-timed to that
  length (below). A cue whose clip records no `measured` plays for its
  estimate, `end − start`;
- a cue with no clip plays for its estimate, but never less than 300 ms, and
  900 ms when the estimate is 0 (rule 4). Its words still run on the estimate,
  and the last one is held through the rest of the floor;
- after each cue comes its breath: the track's gap to the next cue's start, and
  after the last cue of a slide or bookend, `tail`. A stretch has no tail.

A segment's length is the sum of its hold or wait, every cue's played length and
every breath.

**Re-timing a cue** to a new length `L`: every word's `start` and `end` in
the cue scale linearly from the cue's `start` by `L` over the cue's estimated
length (taken as at least one unit). The cue keeps its `start`, and its `end`
becomes `start + L`. Every later cue and word moves by the change in the cue's
`end`, so the breaths between cues keep their lengths.

**Where a player is**, `t` (in the file's unit) after a segment starts:

- the **phase** is `hold` (a slide or bookend) or `wait` (a stretch) before the
  first cue starts; `cue` while a cue plays; `gap` in the breath after it; and
  `end` once the segment's length has passed. A segment with no cue is `end`;
- the **cue** is the last one that has started;
- the **track time** is the cue's `start` plus the time since it started, held
  at the cue's `end` through its floor and its breath. A caption crawl reads
  the track at this time;
- the **word** to show as spoken is the last word of that cue whose `start` is
  at or before the track time, read no later than one unit before the cue's
  `end`. There is no word while the cue's first word has not started. The word
  is held through every pause inside the segment;
- the **actions due** are those whose cue is before the current one, or whose
  cue is the current one and whose word is at or before the current word.

**The timeline** of a seekable file lays its segments end to end, each starting
where the one before it ends, with the bookends placed as §3 says. A file
that is not seekable has no timeline, because a wait of unknown length has no
place on one. A tool that is asked for one MUST refuse rather than guess.

**The conformance fixtures** in `docs/src/lib/battuta/conformance/*.json` pin
this arithmetic: each holds a file, its expected timeline, and the expected
phase, cue, word and track time at chosen moments. They cover no hold on slide
1, an arrival hold on every later slide, `hold` segments, the breath between
cues and after the last one, the silent-cue floor, and lead trim.

## 11. The transport

The timing functions tell a player **where in a segment** it is. The transport
decides **when to move between segments**. These rules bind every
player, including a capture that renders a video (§12).

1. **Play** MUST speak the current slide at once, with no hold. **The first Play of a
   page load on slide 1** MUST speak the greeting first, when the file has one, then
   hold its `tail` and speak slide 1. The first Play uses the greeting up
   wherever it starts, so the greeting MUST NOT play later in that page load.
2. When a slide's narration ends, the player MUST **advance first, then hold on the
   slide that arrived, then speak it**. The hold is the section or slide hold
   of the arriving slide. A slide with no narration that the player advanced to MUST stay on
   screen for exactly its hold.
3. **The timeline is the clock.** A player MUST schedule every cue, breath, hold
   and slide from its own clock against the timeline (§10),
   never from the platform's report that a clip has ended. A platform reports a
   clip's end late, by tens of milliseconds and differently on each platform, so
   waiting on that report makes a live viewing drift further behind on every
   clip. Scheduled from the timeline, a live viewing and a capture show the same
   timing.
4. **A cue with no clip** MUST show its caption and hold for its estimated length,
   but never less than 300 ms (and 900 ms when the estimate is missing). The
   caption crawl MUST still run on the estimate itself. So in a captions-only
   export, a cue shorter than 300 ms plays longer than its track says, and a
   timeline for such a file applies the same floor (§10). **A
   clip that cannot play** MUST be treated the same way, once: a decode error, or a
   play request the platform rejects for any reason but one. That one is an
   autoplay refusal, the platform refusing to play audio until the viewer acts,
   and it MUST stop narration instead.
5. **Pause MUST restart the slide** rather than resume mid-word. Pausing during a
   bookend MUST end it: Play then speaks the slide, and the bookend MUST NOT repeat.
6. **Manual navigation MUST re-anchor** on the chosen slide and speak it with no
   hold. **Onto a slide with no narration, the player MUST stay**:
   narration remains armed, nothing is said, and the next manual move
   onto a narrated slide speaks it. A viewer who chose a silent slide wants to look
   at it; speaking it would reach the end of its narration at once and advance, so
   the slide left as soon as it arrived. A silent **last** slide MUST end narration
   instead, as reaching the end does. Play on a silent slide is rule 1, not rule 6:
   it advances at once and holds on the slide that arrives.
7. Within a segment, a player MUST re-time a cue to the decoded clip's length
   (§10) once it knows that length, as the timing functions do,
   so playback and the timeline agree. A measured length MUST NOT enter playback
   any other way. **Lead trim:** a clip with leading silence (`lead`) MUST start playing
   `lead` in, and the cue MUST be re-timed to the clip's length **minus** `lead`,
   the speech alone. The crawl's clock inside the cue MUST be the clip's play position
   minus `lead`, so it starts at the first word. `lead` MUST cover all the
   silence before the first word: an encoder's delay **plus the voice's own
   silence** before it speaks. A producer that counts only the encoder's delay
   lights each caption early by the voice's silence, and a player that skips the
   trim plays that silence while its crawl clock already runs, so its caption
   leads the voice by the whole `lead`. A clip that records no `lead` has a lead of
   0. A player MUST seek into
   a clip and re-time its cue only once it knows the clip's duration and that
   duration is longer than `lead`; before then a seek can end the clip at once
   and skip the sentence.
8. **The closing** MUST play when narration reaches the end of the deck by itself:
   the last slide ran out of cues, or the player advanced onto a silent last slide
   (rule 2). It MUST wait its `hold`, speak, hold its `tail`, and end
   narration. It MUST play at most once per page load. A silent last slide reached by
   manual navigation ends narration under rule 6 and MUST NOT get a closing.

## 12. What video export guarantees (G5)

A video export is a capture of a player that follows §11, so **it
guarantees what that player shows**: narration, slide and hold timing, and
whatever else the player draws. Media does not play on the capture's clock, so in
a capture:

- the producer MUST decode every clip first and record its `measured`;
- a voiced cue MUST last its clip's `measured − lead`, re-timed as rule 7
  re-times it, and its timer MUST be armed as a cue with no clip arms one (rule 4);
- a clip with no `measured` MUST be treated as a clip that cannot play (rule 4).

The video therefore follows the file's timeline (§10) exactly,
shifted by any lead-in the capture adds before Play, and MUST lay out the `neutral`
greeting. Its captions, as a track in the video or a sidecar file, MUST be laid out by the same
timeline. A capture MUST NOT write a file when a voiced cue starts more than half a
frame from where the timeline puts it, when a slide is not on screen from the
first frame at or after its timeline start, or when narration has not finished.

A deck or a tour can export to video, as the user chooses, as either can export to a player. The same guarantees
hold for each; a tour's video MUST show its actions as the tour's player plays them.

*Informative:* Lattice's `lattice video` is the reference capture; how it works
is in `engineering/pipeline.md` §6, and its encoder, muxer and frame rate are
recorded in
[`2026-09-25-video-export.md`](../engineering/decisions/2026-09-25-video-export.md).

## 13. Conformance

Each row names a party this spec binds and where its rules are. The rules themselves are in the sections named; this
section adds none.

| Who | Conforms when it |
|---|---|
| A producer (a writer) | writes files that meet the core (§4) and every rule in §6, changes `engine` whenever its timing could change (§1), writes whole times in the file's unit (§1), writes the version it implements (§7), and hashes each segment as §9 says |
| A reader | honors the closed core (§4), skips what it does not know outside it (§5), reads every 1.y file and refuses an unknown major (§7), and answers the timing questions from the layout in §10 |
| A validator | checks the schema and every rule in §6 |
| A player | is a reader that also follows the transport rules (§11) |
| A video capture | is a player that also meets §12 |

## 14. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-11-27 | First published version. Records: `engineering/decisions/2026-09-24-lattice-timing-track.md`, `engineering/decisions/2026-10-08-library-trio-before-publish.md`, `engineering/decisions/2026-11-27-specs-1-0.md`. |
