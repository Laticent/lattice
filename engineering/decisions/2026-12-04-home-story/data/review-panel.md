# The slice 1 review panel: the five reports

*2026-12-04 · #3783 slice 1 · five subagents of session `session_015KSkL64GKvoWvyR2D5KGC2`, each read cold
(no plan, no audit), on the prototype at commit `555a3ae3` · what changed because of them: the plan, §16.1*

The reports are kept as returned, trimmed only of the file lists the agents echoed back.

## 1. A sales-and-marketing lead (general-purpose agent, persona)

**Ten seconds on the phone.** Who it's for: clear from the eyebrow. What changes for them: only half
there. "The room gets it" is an outcome with no mechanism; the mechanism is in the lead, read twice. What
I'd tap: "Start a deck, free". But "Free and open source. No account." isn't on the phone's first screen,
and that line removes the friction.

**Whose story.** Mostly the visitor's, a real step up: "You tell the story. The room gets it.", "Find out
tonight, not in the room.", "Next quarter, you change the numbers.", "The pack went out on Tuesday. They
skimmed it before you stood up." It slips back into the product's story in "You choose meaning; the
engine owns the pixels", the "Lattice, beside you." label on every scene, and the founder quote.

**Three weakest moments.** (1) Scene 4's warning box shows `capacity-scale`, `venue: huddle` and "On a
16:9 deck, Lattice never splits a slide for you": developer language at the most persuasive point.
Rewrite: "Too full for a conference screen: 5 tiles, room for 4. Split it into two slides?" (2) Scene 7's
close: the headline is muddled, the founder quote reads as a grievance, the Laticent email box adds a
second brand. (3) PowerPoint is buried in "Before you start". Put "Exports to PowerPoint and PDF" next to
the free line in the hero. Also weak: the swatch row in scene 3 is product-tour noise.

**Promises and cute lines.** Might not keep: "The room gets it"; "to a boardroom standard"; "every page
of the board pack matches"; "up to four people at once" as a feature; "A sketch of the Studio" admits
the first visual isn't the product. Cute: the timestamp eyebrows by the seventh; "because it did.";
"Lattice, beside you."; "Then the argument does the talking."

**Scores, "would a presenter start a deck tonight?"** New page 6/10: the timeline makes it about my
Thursday and scene 4 is a real reason to switch, but the hero hides how it works, jargon leaks in, and
PowerPoint is buried. Today's page 5/10: says plainly what it does, free/no-account above the fold, but
a feature list in the product's voice.

## 2. A copy editor (`prose-checker`)

**AI tells.** "Lattice, beside you." four times: once is a brand stamp, four is a drumbeat, and it leaves
s4 and s5 starting on a vague "It". "X, not Y" three times; trim the unprotected ones. The beats are a
same-shape drumbeat, and the hero caption repeats two of them.

**Repetition.** The apply caveat three times (lead2, the s6 line, the s6 caption, which copies the
protected line almost word for word).

**Read-aloud.** heroCap's "and on the day their screen shows the slide while yours keeps your notes" is
a garden path. s7's "present like you are" strands "are". "your Apply" treats a button as a noun.

**Claims too strong.** s4 "names the problem and the fix"; s3 "up to four people at once"; s4 "grades
how the whole deck reads"; s6 "The design is already done." (holds unless new numbers break a layout).

**Five fixes.** The label once (s3), then name the subject. heroCap: "A sketch of the Studio. You write
and the slide keeps up. In the room, the screen shows the slide and your laptop shows your notes." s6
caption: one row for each slide it changed. s6 line: review each change before it lands. s7 headline
reworded.

**Verdict.** Mostly plain and concrete; the tells are structural.

## 3. A visual and motion reviewer (general-purpose agent, persona)

1. The presenting frame inverts in dark mode: the room turns cream and the slide black. Give the stage a
   color that stays dark in both modes.
2. In light, the frame reads in about two seconds only halfway: "Their screen" reads as the progress
   bar's label; "Next slide" is an empty box; Write and Present are both filled. Tag the slide, draw the
   next slide, outline Write.
3. Phone crowding in the presenting frame: axis labels collide, "your screen" takes 45% of the width.
   Stack it under the slide, or hide the labels.
4. The Q4 sketch is below the hero sketch's craft: interchangeable thumbnails, 9 px labels, a lopsided
   panel, faint in dark, and "Applied" contradicts "waits for your Apply".
5. Dead space at 1440: the close sits in the left 55%.
6. The scene 3 carousel panel is indented off the column; its label is not under the chosen swatch.
7. Scene 2 has no time stamp; the close's two equal headlines compete; headline orphans ("it did.",
   "room."): add `text-wrap: balance`.
8. Scene 4 on a phone: the copy falls below both demos.
9. Beat 1 shows an empty slide.

Beat 3 to beat 4: a tap ring on Present; the editor fades as the stage fades in (about 300 ms); the
slide moves into "their screen" (about 600 ms, `--wt-ease`); "your screen" slides in 120 ms later; the
bar fills to 2 of 6 last; the scene line cross-fades. Reduced motion: cross-fade only.

## 4. An inversion pass (`inversion`)

How the page makes sure a presenter does not care, ranked: (1) "Will this work with my PowerPoint
world?" goes unanswered until the last row. (2) It looks unfinished: "A sketch of the Studio", a PREVIEW
badge, an email box for a desktop app, and the cut Studio section was the only real-product view. (3)
Confidentiality: "Share a link" reads as "my board pack is on someone's server"; "By default" reads as a
hedge. (4) It reads like a developer tool: `capacity-scale`, `venue: huddle`, a mono `waterfall` tag,
"I build with code". (5) Losing control: "the engine owns the pixels", "never splits a slide for you".
(6) Students and Donors dilute "board, client, committee". (7) Scene 6's payoff, find and replace, is
something PowerPoint does.

What the cuts cost: the install-free line and the only non-sketch product view (Studio section);
"boardroom standard" asserted, not shown (quality cards); an on-ramp for someone who already has a deck
("Where to start."). Alternative: keep the story and add a three-line "straight answers" strip under the
hero. Verdict: proceed with changes.

## 5. A fact-checker (`fact-checker`)

31 confirmed, 5 refuted, 2 overstated, 9 forward proposals, 3 unverifiable. Every product claim checks
out except two overstated lines: scene 5's "draws your list as the chart" (one of the picker's six jobs
is a chart) and the close's paraphrase of principle 12 (`principles.md:277` says "You don't have to be
presenting to the board to present like you are."). Confirmed with file and line: the default Review
mode, the four-person cap (`tavola/session.ts:219`), `capacity-scale`'s message and fix
(`lint-core.js:6104`), the deck grade (`scorecard.js`), `replace_text`'s one row per slide and Apply all
(`architect-agent.ts:852`, `ChangeCard.tsx:225`), the Stage window and presenter view
(`PresentOverlay.tsx:857`), the founder's sentence verbatim (`story.md:14`), the 12-page board update
served at `/examples/`, and the three FAQ anchors. The five refuted numbers were §16's, read from a
`measure.json` the script had rewritten after §16 was written; §16 now reads the final run's file.
