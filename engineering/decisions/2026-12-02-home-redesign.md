---
status: proposed
summary: >
  One design proposal for the home page redesign (issue #3763). The page becomes one story: you tell it, Lattice
  designs it, AI helps when you ask, and you approve every change. The hero leads with "Human-led, AI-assisted" and shows
  the Studio's chat turning a memo paragraph into a board slide. Under it, visitors pick who is in the room (seven
  journeys, built from the audit's six rooms plus developers); each journey shows its own slide, what to ask the AI, and
  a next step. Markdown, the command line and the download talk move into the developer journey. Nine sections become
  seven. The journey picker and all motion are CSS only: no new eager JavaScript.
---

# Home page redesign: you tell the story, Lattice designs it

*2026-12-02 · proposal for the owner's one round · brief: issue #3763 · builds on
`2026-10-28-home-positioning-audit.md`*

## 1. The answer first

A first-time reader found today's page technical, its pitch buried, its AI invisible and its
audience unclear (#3763). The redesign tells one story in one sentence, then lets the visitor
find their own room:

> **You tell the story. Lattice designs the deck.** AI helps when you ask, and nothing changes
> until you approve it.

Three moves carry it:

1. **The hero shows, not tells.** The Studio's chat turns the memo paragraph a board skims past
   into the waterfall slide it should have been. The visitor sees the Studio, the AI and the
   result in the first screen, without reading a word about Markdown.
2. **Pick your journey.** Right under the hero: "Who's in the room?" Seven choices. Each shows
   that room's slide, what you'd ask the AI for there, and where to go next.
3. **Fewer, plainer sections.** Nine sections become seven. Install, Markdown, command-line and
   download talk leave the main scroll for the developer journey and a new FAQ page.

## 2. The page story

| Beat | The visitor thinks | The page answers |
|---|---|---|
| Hero | "What is this, and what does it do for me?" | You write what you mean; Lattice designs it; AI helps; you decide. Shown in the Studio |
| Journey | "Is it for someone like me?" | Your room, your slide, your ask, your next step |
| The Studio | "How does working in it feel?" | Write, check, present, in a browser tab; the chat on your terms |
| Say more with less | "Why would slides like this land better?" | One idea per slide, in a form built for that job. Live |
| Your brand | "Will my team's decks match?" | Every deck looks like it came from the same team, because it did |
| Quality | "Will it hold up in the real room?" | The engine checks the slide against the room's screen |
| Next steps | "Where do I start?" | Open the Studio, see a finished deck, read the FAQ |

The "storyteller" line runs through it: the person tells the story; Lattice and AI do the
design work; the person approves.

## 3. The hero

**Layout.** Desktop: copy left, the Studio demo right (the same two columns as today). Phone:
copy, the two buttons, then the demo, so both buttons stay on the first screen.

**Copy** (recommended; the H1 and the "same design" line were the owner's to reopen):

- **Eyebrow:** Human-led, AI-assisted
- **H1:** You tell the story. Lattice designs the deck.
- **Lead:** Write what you mean, the way you'd write a document. Lattice lays out every slide to
  a boardroom standard, and an AI assistant drafts, tightens and checks when you ask. Every
  change waits for your yes.
- **Buttons:** **Open the Studio** (primary) · **See a finished deck** (the gallery PDF)
- **Small print:** Free and open source. No account. Your decks stay in your browser.

*Alternate H1, if the owner prefers the room to the author:* "Your story, designed for the room
that decides."

**Cut from the hero:** "Write the words" (the reader found it unclear), the Compose/Source
sentence, "Markdown", the "For developers: the command line" button, and the "Not an AI that
guesses your slides… same design every time" line. Determinism stays on the page in the Studio
section's one line (§5) and on `/comparison`, where it has room to be explained.

**The demo: the Studio's chat, one exchange.** A framed Studio window, drawn in HTML (not a
picture), in three beats:

1. **You ask.** A chat message: "Make this a slide for the board." Under it, the memo paragraph
   the current hero already uses (revenue from $12.0M to $14.6M…).
2. **The AI proposes.** A change card, styled as the Studio's real Review-mode card: "Slide 3 ·
   new waterfall slide", with **Apply** and **Discard**.
3. **Lattice designs.** The live waterfall slide, rendered by the engine (today's
   `HERO_SLIDE` and `HeroPreview`), with the **Apply** button shown pressed.

A caption under it says what is real: "An example of the Studio's chat. It runs on your own AI
account or a model on your device, and you approve every change. The slide is rendered live."
The exchange is scripted; the page never claims it is a recording (HARD RULE #23).

The Source tab on today's preview stays, so a curious reader can still see the six lines behind
the slide. It is one tap away, not the pitch.

## 4. Pick your journey

**Under the hero, full width:** "Who's in the room?" and seven choices in one row (two rows on a
phone). The first is selected on load.

| Choice | The audit's room (§6) | Outcome line (exists today) | What you'd ask the AI | Next step |
|---|---|---|---|---|
| **Board & investors** | The boardroom | The board reads the decision, not the decoration. | "Turn this paragraph into the decision slide." | A full board update (PDF) |
| **Clients** | The pitch | Every rep sends a deck that looks like the brand. | "Tighten every slide to one idea." | A full sales deck |
| **Public sector** | The briefing | Members see the recommendation and its evidence in one view. | "Check this deck for anything a committee would misread." | A full policy briefing |
| **Students** | The lecture hall | Students follow the argument one step at a time. | "Split this proof into steps." | A full lecture |
| **Donors** | The mission | Donors see what their gift did. | "Make these numbers a chart." | A full annual impact report |
| **Specialists** | The review | The team sees the plan, the risk, and the code on one page. | "Find every place we say 'Q3' and make it 'Q4'." | A full project status review |
| **Developers** | (new) | The same engine from the command line, your editor, or your own app. | "Write a deck from this README." (your own agent) | Command line, libraries, specs, agent instructions |

Each panel holds: the outcome line, the room's live slide (today's `ROOM_SLIDES`, rendered by the
existing `FieldCardsLive` island), the AI ask in a chat bubble with "you approve it" under it, and
two links: "Edit this slide" (today's playground handoff) and the room's full example deck (today's
`deck` links). Every ask maps to a chat tool that exists today (`edit_slides`, `check_deck`,
`chart_from_data`, `replace_text`; `design/skills/studio.md` §What the chat can do), so no panel
promises what the Studio can't do. The developer panel is the home for what the reader asked to
drop: Markdown ("Write it as Markdown, if you prefer: Source shows every deck as text"), the
protected eyebrow line "A text file in, a polished PDF out", the one command, the libraries, the
specs and the agent link (`data-agent-entry`, which the discovery gate requires on this page).

**How it works, with no JavaScript.** Seven radio buttons and seven panels; CSS shows the panel
whose radio is checked. Arrow keys move between choices natively; screen readers hear one group,
"Who's in the room?". The switch is instant, with no animation (choreograph: never stagger tab
content; prototype: switching is instant). Without CSS, all seven panels show in order, which
still reads.

This replaces today's "Every room" section and its six cards. It answers "play up personas",
"pick your own journey", "artsy or boardroom?" and "the audience is unclear" in one place.

## 5. Section order

| # | Section | Change from today |
|---|---|---|
| 1 | **Hero** | New eyebrow, H1, lead and buttons; the Studio-chat demo replaces the memo/slide pair |
| 2 | **Who's in the room?** (new) | Replaces "Every room" and its six cards |
| 3 | **The Studio** | Moves up one. Gains the AI row (from "Bring your own model"); keeps the live first slide and the trust line |
| 4 | **Say more with less** | Unchanged thesis and slide-jobs picker; moves down two |
| 5 | **Your brand** | Keeps the protected H2 and the restyle showcase; the drift demo and the why cards go |
| 6 | **Quality** | Keeps the venue demo; the three-layer text shrinks to three short lines |
| 7 | **Next steps** | Three cards: Open the Studio, See a finished deck, Questions? (the new FAQ) |

**The Studio section's rows**, rewritten so AI shows up where you work:

- **Write.** In Compose, like a document, beside a live preview of the finished slide. Share a
  link and up to four people edit with you.
- **Ask.** The chat drafts, tightens, finds and replaces, and checks, on your own AI account or a
  model on your device. Its changes wait for your Apply. Switch it off and nothing else changes.
- **Check.** The same checks every deck gets, with each issue named and underlined where to fix it.
- **Present & share.** Your notes on your screen, the deck on theirs. Export a PDF, a PowerPoint
  or a web page that works offline.

One line under the rows keeps the determinism claim, bounded as the owner set it on 2026-11-28:
"The AI suggests; Lattice designs. The same text and palette give the same design."

## 6. What's cut, and where it goes

| Today | Goes to |
|---|---|
| "Every room" six cards | The journey picker (§4) |
| Proof strip ("The artsy deck wins the demo…") | Off home; stays on `/comparison`. The reader read "artsy" as a question about who the page is for |
| "Bring your own model" section | Its human half becomes the Studio's **Ask** row; its builder half (specs, libraries, Marp/Slidev, licenses) goes to the Developers journey and `/features/` |
| Drift demo and the why cards | Cut; the restyle showcase already shows one brand on every deck |
| "For developers: the command line" hero button | The Developers journey |
| Laticent desktop waitlist | Next steps, one line, until the app ships |
| Compose/Source and Markdown in the hero | The Developers journey and the FAQ |
| — | **New `/faq/` page**: where decks are stored, which formats export, what the AI can and can't do, licenses, offline use, coming from PowerPoint, Marp or Slidev |

**The protect list (audit §9), line by line:**

- Hero eyebrow "A text file in, a polished PDF out": **moves** to the Developers journey. The
  owner's lead ("Human-led, AI-assisted") takes the eyebrow slot. *Decision D1.*
- "Every deck looks like it came from the same team — because it did.": **kept**, the brand H2.
- "You choose meaning; the engine owns the pixels.": **kept**, under the Studio rows.
- "The artsy deck wins the demo. The deterministic deck wins the boardroom.": **moves** to
  `/comparison` (the owner reopened this line).
- The comparison concessions and the footer line: **kept**, untouched.

## 7. Where AI and the Studio show up

| Where | What the visitor sees |
|---|---|
| Hero eyebrow | "Human-led, AI-assisted": the first words on the page |
| Hero demo | The Studio window; the chat's ask, its change card, Apply, the slide |
| Each journey | What you'd ask the AI in that room, and "you approve it" |
| The Studio section | The Ask row: your account or on-device, Apply, off switch |
| FAQ | What the chat can and can't do, in full |

## 8. Motion (Emil Kowalski's skills, MIT: values used, no text copied)

The bar is review-animations; the timing comes from choreograph; the properties from
animation-performance.

- **One entrance, in the hero demo only.** The three beats enter in order: the ask at 0 ms, the
  change card at +150 ms, the slide at +300 ms; each 500–600 ms, opacity 0→1 and a 12 / 8 / 6 px
  rise (lead moves furthest), easing `cubic-bezier(0.23, 1, 0.32, 1)`. Then **Apply** shows a
  press (`scale(0.97)`, 140 ms). About 1.2 s end to end, once per visit.
- **The H1 and the lead do not animate.** They are the page's largest paint; fading them in would
  delay it.
- **No scroll reveals anywhere.** Sections are simply there (the brief: never repeated reveals).
- **The journey switch is instant.** No cross-fade, no stagger.
- **CSS only.** Keyframes with `animation-delay`; transform and opacity only, never
  `transition: all`; no JavaScript, so it costs no eager bytes and nothing on the main thread.
- **Reduced motion:** no movement and no delays; the demo appears whole, opacity only.
- **Never blocks.** Every button is clickable the moment it is visible.
- **Press feedback:** `:active` `scale(0.97)` over 120 ms on buttons and journey choices; hover
  styles only under `(hover: hover) and (pointer: fine)` (mobile-native).

## 9. The phone layout (390 px)

- **Screen 1:** eyebrow, H1 (about 38 px), lead, both buttons. The hero uses `min-height: 100svh`
  only if the first screen would otherwise show half the demo; otherwise natural height.
- **Screen 2:** the Studio demo, full width; the change card above the slide.
- **Screen 3:** "Who's in the room?" Seven short labels wrap to two rows; each choice is at least
  44 px tall. The panel puts the slide first, then the outcome, the ask and the link.
- Hover gated; `:active` feedback; `touch-action: manipulation` on choices; no horizontal scroll.
- **break-ui checks before merge:** 320 px, 200% zoom, the longest label ("Board & investors")
  and the longest outcome line at 320 px, `min-width: 0` on every text column.
- **Length target:** today's phone page is 13,000 px; the redesign should come in shorter, measured
  in the build, since two sections leave.

## 10. Cost against the route budget

The home route has about 1.1 KB of HTML and 0.3 KB of eager JavaScript room left (audit §17).

- **Eager JavaScript: about zero added.** The picker is radios and CSS; the motion is CSS; the
  journey slides reuse the `FieldCardsLive` island the room cards load today. Cutting the "Bring
  your own model" section and the drift demo may give bytes back.
- **HTML: paid for by the cuts.** The demo and seven journey panels add markup; the six room
  cards, the proof strip, the drift demo, the why cards and the builder panel leave. The numbers
  are measured in the build and recorded here. If the page still lands over its ceiling, the build
  stops and asks with the numbers (the route-budget rules), never a silent raise.

## 11. Canva and Gamma: what we noticed, and what we do differently

**How we looked.** Both sites refused automated fetches (HTTP 403), and the sandbox would not
load them in a headless browser, so this reads their pages through public write-ups and what is
widely known about them, not a fresh capture. **UNVERIFIED** against today's live pages; the
owner can paste screenshots if a closer look matters.

| They tend to | We do instead, because |
|---|---|
| Lead with a prompt box: type a topic, AI makes the deck | Lead with the person's story; AI helps inside a deck you wrote. Our rooms want the author's argument, not a generated one |
| Sell breadth: "presentations, websites, and more" | One thing done to a boardroom bar: decks for rooms that decide |
| Choose by plan or product (free, pro, teams; docs, sites, social) | Choose by **who's in the room**: the audience the deck must persuade |
| Prove with logo walls, user counts and testimonials | Prove with the live engine: real slides rendered on the page. Real-user proof stays open (below) |
| Autoplay video, marquees, many scroll reveals | One short entrance, then still. Motion that earns its place |
| A new design per prompt | The same text and palette give the same design; the author approves every change |

We lift no copy, layout or visual identity from either.

## 12. How it answers #3763, point by point

| Reader's point | Answer |
|---|---|
| A technical dump; tells instead of showing | The first screen shows the Studio, the AI and a slide; seven live slides follow in the journeys |
| No Markdown | Gone from the hero, the Studio rows and the main scroll; lives in the Developers journey and the FAQ |
| Drop the install and download talk | No command-line button; the waitlist is one line in next steps; install lives in the Developers journey |
| Looks like a blog, not a hero page | A two-column hero with a product window, one large H1, two buttons, then an interactive chooser |
| The pitch is buried | The pitch is the H1: "You tell the story. Lattice designs the deck." |
| "Write the words" is unclear | Cut |
| Reads as template software | The hero shows your words becoming the right slide, not a template gallery |
| Speak in impact | Every journey leads with its outcome line, in the audience's words |
| AI isn't visible early | The eyebrow, the hero demo and every journey |
| Show the Studio; show an AI-assist use case | The hero demo is both; the Studio section follows the journeys |
| Put "human-led, AI-assisted" in the pitch | It's the eyebrow, and the lead spells it out |
| No cohesive story; it contradicts itself | One story (§2); the "artsy" line and the "not an AI" disclaimer that fought the AI pitch both leave the hero |
| "You are the storyteller" | The H1 |
| Play up personas; pick your journey | The journey picker (§4) |
| "Decision makers decide" | Confirmed below |
| Artsy or boardroom? | Confirmed below; the picker names the rooms, and the "artsy" line leaves home |
| A separate FAQ page | `/faq/` (§6) |

**The two reads marked "to confirm":**

- **"Decision makers decide": confirmed, with one sharpening.** The page speaks to the person who
  presents, about the people who decide. The buyer is usually that same presenter, so the copy
  says what the deck does for them ("the board reads the decision"), not what Lattice is.
- **"Artsy or boardroom?": confirmed.** The page didn't say who it was for. The proof strip's
  "artsy deck" line made it worse by naming the other camp in a headline; it moves to
  `/comparison`, and the journey picker answers the question directly.

**Issue #1943** (the July competition's 27 unapplied critiques): the critiques were never written
to the repo (`2026-07-30-landing-studio-promotion.md` records them as returned, not saved), so
they can't be recovered. This redesign replaces the page they critiqued. Its remaining checks
ride on this build: screenshots at 1440, 820 and 390 px in light and dark on four palettes, and a
measured paint time instead of a claim.

**Real-user proof** (`followups.d/2956-p2`): once built, the same reader gives the new page a cold
read, recorded anonymously in her own words. That is the first item of proof, and it stays open
until then.

## 13. Decisions for the owner

- **D1. The hero eyebrow.** It is on the protect list ("A text file in, a polished PDF out").
  **Recommend: replace it with "Human-led, AI-assisted"** and move the protected line to the
  Developers journey. It's the one protected line that speaks Markdown at the fold.
- **D2. The H1.** **Recommend: "You tell the story. Lattice designs the deck."** Alternate: "Your
  story, designed for the room that decides."
- **D3. The FAQ page.** **Recommend: build it in this line of work**, as the last commit; it is
  where the cut technical material lands, so cutting without it loses information.

## 14. The build, if approved

One branch, one PR, one commit per item: (1) the hero and its demo, (2) the journey picker,
(3) the Studio rows, (4) the cuts and the new order, (5) the FAQ page, (6) this note's measured
numbers. Screenshots at 1440, 820 and 390 px, light and dark; the break-ui checks; the protect
list checked line by line; the route budget measured; a changeset.
