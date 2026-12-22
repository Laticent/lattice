# Editorial

The prose rules for writing the words on the slides. These are about
style and rhythm, not layout. The layouts in [skill.md](skill.md) tell
you where to put text. This file tells you how it should sound.

**Scope: words ON a slide.** For the words we write *about* the work — chat
replies, issues, PR bodies, changelog fragments, docs, code comments — the
contract is [engineering/house-style.md](../engineering/house-style.md)
(HARD RULE #30). The two agree on voice and disagree on shape: a slide title is
a complete sentence, an issue title is not.
One exception sits at the end: the words on Studio's own buttons
([Studio buttons that commit](#studio-buttons-that-commit)).

## One title per slide, one heading per pane

These are the words for the parts of a slide, in the docs and in the Studio. Use no others.

| Word | What it is | Written as |
|---|---|---|
| **title** | The slide's one sentence: the claim the slide makes. Every slide has exactly one. | `##` (or `#`) |
| **heading** | A pane's short tag: what the pane holds. Every pane has one. A slide has one title and any number of pane headings. | `###` in a pane |
| **eyebrow** | A short tag above the title: where the slide sits in the argument. | `` `Context` `` above the title |
| **deck title** | The document's name: the file, the browser tab, the PDF's title. | `title:` in front matter |

The Studio says "title" and "heading" only: never "name", and never "title" for a pane's heading.
Compose tags a pane's `###` "Heading", and the `title-missing` messages say "heading" for a pane.

**Every slide and every pane has one, even when it is not drawn.** A few components have no title
slot (today a quote and a big number: no `h1` or `h2` in their manifest's slots), any slide may leave
its `##` out, and a pane may have no `###`. Then the title
or heading is **not shown**: it lives in the record (`<!-- @meta{quote, title=…} -->`,
`<!-- @meta{pane=chart, title=…} -->`) and nothing on the slide changes. The outline and a lens
read it (`lib/core/slide-title.mjs`, through `lib/core/lente-host.mjs`), and so does the lint. A
slide's not-shown title is also its accessible name: the engine writes it as the slide's
`aria-label`, so a screen reader announces it, and the player's article heads the slide with it. A
pane's not-shown heading names the pane in the outline and the lint only. The front-matter `title:`
names the deck, never a slide. The PDF does not carry
it yet: it has no per-slide bookmarks. The `no-title`
modifier is different: it hides a drawn pane heading from the eye, and the heading stays in the
page, so screen readers still read it.

**Lattice fills it in; the author can change it.** We don't control what an author types, and we
don't enforce it. Where a title or heading is missing, Lattice offers one from the slide's own
words, by a fixed rule with no AI: the eyebrow, else the component's own label (a quote's
attribution, a big number's figure and caption, a contact's name), else the opening words, cut to
six. The author keeps it or types their own. The rule lives in `lib/authoring/slide-titles.js`. The
offer is a starting point: it is often a label, not a sentence. It is skipped when it runs past
eight words or repeats another title. Then the last step names the component and where it sits
("Quote · slide 7", "Chart · slide 3, pane 2"), so an offer always exists. A pane slide's own title
never comes from its panes' words: those are the panes' headings.

**A person confirms a title only when a lens needs it.** A lens addresses a slide, and its panes,
by title, so a slide in a lens (`lens=` in its record) warns until its title and its panes'
headings are confirmed: drawn, or typed into the record (`title-missing`). Elsewhere the suggestion
stands in, and nothing warns.

**Edit it where it sits** ([Pentimento](../docs/src/content/docs/pentimento.md)). A drawn title or
heading is edited on the slide. One that is not shown is edited in the same place, the spot a drawn
one would take, never in a menu: menus hold choices (a layout, a look), and words are written where
they belong. In Compose, a slide whose component has no title slot shows a field there, in the pane
heading's frame, dashed and labeled "Title · not shown", filled with the offer and marked
"Suggested" until you type. Any other slide takes its title as a typed `##`, so it shows no field
unless it already holds a recorded title.

A slide's title is its own heading, above its panes: a pane's `###` is that pane's heading, never the
slide's title (`lib/core/slide-title.mjs`).

**A title has plain words and styled words.** Lattice reads every title and heading two ways
([decision](../engineering/decisions/2026-12-20-title-text-and-runs.md)):

- **Its text** is the plain words. A lens, search, the PDF's bookmarks, the browser tab and a screen
  reader all use it, so `## Revenue grew; *costs* grew faster` is named "Revenue grew; costs grew faster".
- **Its styled words** keep the marks for the Studio's own lists of titles: the slide rail, Present's
  section rail, the motion sheet and the change card. These marks carry over: *italic* (`*x*`),
  ~~strikethrough~~ (`~~x~~`), `code` (`` `x` ``), and underline, superscript, subscript and highlight,
  which Markdown has no syntax for, so they are written as HTML: `<u>`, `<sup>`, `<sub>`, `<mark>`.
- **Bold drops.** A title is already bold, so `**x**` changes nothing there; its words stay. Any other
  HTML tag drops too, and its words stay.

Use italic to stress the one word the claim turns on, `code` for a name the reader would type, and a
subscript or superscript for a formula (H<sub>2</sub>O). Don't strike through a title to show a change:
say what changed. `lattice lint` warns on a heading with bold or a strikethrough (`title-marks`), and Fix all
drops the bold.

## Titles are complete sentences

Every title (`## ...`) is a complete declarative sentence. Not a noun phrase,
not a fragment, not a question. A pane heading is the exception: it is a short
tag, five words or fewer, not a sentence.

```md
## The scoring policy is signed by the calibration loop.  ← yes
## Scoring-policy signing                                  ← no
## How does the scoring policy get signed?                ← no
```

The reason: a deck is read at speed. A reader scans the H2 to know what
the slide is *about*. A noun phrase makes them work. A complete sentence
delivers the slide's claim.

A complete sentence in the H2 also forces the writer to figure out what
the slide is actually saying. "Scoring-policy signing" doesn't commit
to anything. "The scoring policy is signed by the calibration loop" makes
a claim, and now the body has to support it.

## Speak-first writing

Every line of body prose should be readable aloud without stumbling. Read
each sentence as if presenting it. If you trip over a possessive cluster
or a polysyllabic pileup, rewrite.

Specifically avoid:

**Possessive stacking.** "The system's policy's enforcement mechanism's
configuration" is unreadable aloud. Restructure: "The system enforces
policy through a configurable mechanism." One possessive at a time.

**Polysyllabic pileups.** "Operationalizing implementation methodology"
is three abstractions deep with no concrete noun in sight. Find a
concrete noun. "Putting the implementation into practice" or "Day-to-day
use" — pick one.

**Nominalizations of verbs.** "Provide the validation" → "validate."
"Make the determination" → "decide." Strong verbs carry meaning faster
than verbs-of-existence-with-a-noun-after-them.

## Cadence variation between slides

A deck where every slide opens "We need to..." or every H2 is "How
[verb]ing X [verbs] Y" reads as monotone. Vary sentence length, varying
opening, vary verb choice deliberately across slides.

A useful pattern is **claim and deliver**. The H2 makes the claim. The
body delivers the support. Don't restate the claim in the body opening.

```md
## The Decision Log lives outside any single team's control.

Every scoring change and logged decision is appended to the Decision Log
itself, in a stream no team can rewrite. A team that scored the wrong
thing cannot quietly un-score it.
```

The body doesn't open with "The audit log is external because..." —
that would just paraphrase the H2. It opens by *delivering* on the
claim with the specific mechanism.

## Concrete nouns over abstract ones

When you have a choice, prefer the concrete noun.

- "The Decision Log" beats "the governance infrastructure"
- "Twelve weeks" beats "a meaningful timeline"
- "The calibration loop signs the scoring policy" beats "Authorization
  happens at the policy layer"

Concrete nouns are faster to read, easier to remember, and harder to
fake. Abstract nouns let the writer hide behind ambiguity. A deck that
trades abstract nouns for concrete ones tightens by 20-30% on average.

## Active voice, named actors

Most slide prose should be active voice with the actor named:

- "The SDK verifies the signature" beats "The signature is verified"
- "Procurement files the request" beats "A request is filed"

The exception is when the actor is genuinely irrelevant (passive: "The
scoring policy is signed before issuance" — fine if the next sentence
names who) or when the verb is the focus (passive: "The weights are
recalibrated on cadence" — emphasizes the recalibration, not the
recalibrator).

Named actors also make role-based prose work. "The signal owner manages
intake quality. The framework operator manages scoring policy. The
product team holds time-bound scoring profiles." Three sentences, three
actors, clear boundaries — the structure delivers the access-control
story without any extra explanation.

## Numbered lists, ordered or not

If the order of items matters (steps, phases, ranked priorities), use a
numbered list. If it doesn't, use bullets. Don't use numbers for visual
emphasis — readers read "1, 2, 3" as sequence.

Within a list, every item should be parallel in structure. If item 1 is
a verb phrase, item 2 should be a verb phrase. If item 1 is a noun
followed by a colon, every item follows the same pattern.

## Card titles

When using cards-grid, compare-prose, or similar layouts where
each card has a short title, the titles should be **noun phrases of
similar weight**. Not sentences (the H2 is the sentence). Not a mix of
noun phrases and verb phrases.

Good card title sets:

- "Layer 1 · Decision Log audit" / "Layer 2 · Calibration audit" / "Layer 3 · SDK local audit"
- "Strategic Bets" / "Quick Wins" / "Defer" / "Time Sinks"
- "What works" / "What requires tuning"

Bad card title sets:

- "Layer 1 · Decision Log audit" / "Validate the application" / "Bonus: SDK"

Parallel structure helps the reader scan the cards as a set.

## Eyebrows over preambles

Eyebrows (`` `Context · Why this matters` `` as an inline-code paragraph above
the heading, set in the heading face's italic) carry positioning information without using a
sentence to do it. Use an eyebrow to say where the slide sits in the
argument. Don't open the body with "In this section we'll discuss..." —
the eyebrow already told the reader.

## Closing slide style

The closing slide gets one sentence. The H2 carries the action. The
body, if any, is a single italic line stating the next step or a
calling-back of the deck's central claim. Resist the temptation to
list bullet-point next steps; that's what a follow-up email is for.

## Specimen voice — per-component gallery copy

The generated per-component galleries speak the **specimen voice** (2026-07-05
Specimen Book decision): each slide demonstrates the component *by describing
it*, the way a type-specimen book shows a typeface by talking about itself.
The six long-running curated decks keep their narrative fiction — they
demonstrate real-deck usage, a different job. These rules bind `manifest.json`
`sample` / `variantDocs` / `stressDoc` content:

- **Elements demonstrate; captions teach.** Slide copy stays inside the
  component's `density` budget and *shows* the layout; the one-sentence
  didactic explanation lives in the `summary` field (`variantDocs.*.summary`,
  `stressDoc.summary` — surfaced as the specimen caption footer and the Explore
  caption). Never inflate element copy to teach — if the lesson doesn't fit
  the summary sentence, it belongs in `<name>.docs.md`. (The field was named
  `caption` before the read-as caption channel took that word — renamed to
  `summary` 2026-07-11, #918; the rendered *footer* is still a caption. That channel
  became `say:` on 2026-09-28, and `@say{…}` on 2026-11-20, so "caption" now means only visible text, as here.)
- **The default sample's H2 states the component's job** as a complete
  declarative sentence. A variant sample's copy names what the variant
  changes. A stress sample's `summary` names the limit shown.
- **Axis defaults document the axis, not a re-render.** When a variant is a
  `variantAxes` entry's `default` (e.g. `map world`), its slide documents the
  axis and the toggle — explicit spelling, when to write it — never a copy of
  the Default slide.
- **Silent slides narrate in their copy.** `title`/`closing` (and other
  `silent` layouts) suppress footer chrome, so their caption footer never
  renders; their sample copy must self-identify, and the Explore caption
  carries the narration.
- **Interim rule for unmigrated components:** a `variantDocs` entry added to a
  component still carrying `voice` debt is short, honest, and budget-clean —
  the migration PR revoices it. Placeholder-shaped content (TBD/TODO/lorem)
  never passes the gallery-contract test.
- **Density integrity (blocked pattern):** `density` values come from
  `tools/calibrate-density.js` output only, calibration artifact committed
  alongside. Raising `density` in the same PR that adds the prose it excuses
  is barred — shorten the copy or move the component to `VOICE_EXEMPT` with a
  reason.

The mechanical gates live in `test/unit/components/gallery-contract.test.js`
(the named `VOICE_DEBT` / `VOICE_EXEMPT` ledger) and `validate()` (total
`variantDocs` coverage of `variants[]`).

## Studio buttons that commit

One rule for the words on Studio's own buttons, outside the slide (owner, 2026-12-14; the audit and its sources are in
[`2026-12-14-studio-action-semantics.md`](../engineering/decisions/2026-12-14-studio-action-semantics.md)):

> If Undo can take it back, apply it live and close with **Done**; a tap outside, or Back on a phone, does the same. Escape cancels: in a
> panel it takes back everything since the panel opened, as one step, and the note "Changes discarded." offers **Undo**;
> in a field you edit in place, a line of slide text or a title, it puts the old text back. If it writes where Undo
> cannot reach, stage it with **Cancel** and **Save** (or the action's own verb). Leaving that form, Back included, keeps what you typed
> as a draft ("Unsaved draft from 3:42", with **Discard**), and nothing asks "Discard changes?"; a secret is never kept.
> An AI suggestion gets **Apply** and **Discard**, then **Undo**. A delete happens at once with **Undo** on the toast;
> only what cannot be undone asks first, with a button named for the act. Never OK, Yes or "Sure?".

Escape revised by the owner (#4212). Back on a phone keeps, like a tap outside (the owner, 2026-12-15): a stray edge
swipe must never cost work. The
[Pentimento page](../docs/src/content/docs/pentimento.md) tells readers the same rule.
