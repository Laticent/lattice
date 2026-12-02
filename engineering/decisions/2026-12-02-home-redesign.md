---
status: in-progress
summary: >
  One design proposal for the home page redesign (issue #3763). The page becomes one story: you tell it, Lattice
  designs it, AI helps when you ask, and you decide what stays. The hero leads with "Human-led, AI-assisted" and shows
  the Studio's chat turning a memo paragraph into a board slide. Under it, visitors pick who is in the room (seven
  journeys, built from the audit's six rooms plus developers); each journey shows its own slide, what to ask the AI, and
  a next step. Markdown, the command line and the download talk move into the developer journey. Nine sections become
  seven. The journey picker and all motion are CSS only: no new eager JavaScript.
---

# Home page redesign: you tell the story, Lattice designs it

*2026-12-02 · approved by the owner: "approve all" (command center, event
`1d6b5154-fc28-44b6-bf5f-1b83570483f2`), D1–D4 as recommended, and "let's go and implement it" in
the Home Redesign session · brief: issue #3763 · builds on
`2026-10-28-home-positioning-audit.md`*

## 1. The answer first

A first-time reader found today's page technical, its pitch buried, its AI invisible and its
audience unclear (#3763). The redesign tells one story in one sentence, then lets the visitor
find their own room:

> **You tell the story. Lattice designs the deck.** AI helps when you ask, and you decide what
> stays.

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
design work; the person decides what stays.

## 3. The hero

**Layout.** Desktop: copy left, the Studio demo right (the same two columns as today). Phone:
copy, the two buttons, then the demo, so both buttons stay on the first screen.

**Copy** (recommended; the H1 and the "same design" line were the owner's to reopen):

- **Lead-in line, above the H1:** Human-led, AI-assisted. Set at body size (17 px) in the
  accent color, not today's 11 px capital-letter label, so it reads as the first words of the pitch.
- **H1:** You tell the story. Lattice designs the deck.
- **Lead:** Write what you mean, the way you'd write a document. Lattice lays out every slide to
  a boardroom standard, and an AI assistant drafts, tightens and checks when you ask. You
  review each change before it lands, and can undo any of them.
- **Buttons:** **Open the Studio** (primary) · **See a finished deck** (the gallery PDF)
- **Small print:** Free and open source. No account needed. (Today's "decks stay in your browser"
  wording is not reused: a deck leaves the browser when you use AI on your own account, as
  `sections.tsx` already says.)

*Alternate H1, if the owner prefers the room to the author:* "Your story, designed for the room
that decides."

**Cut from the hero:** "Write the words" (the reader found it unclear), the Compose/Source
sentence, "Markdown", the preview's Source tab (it prints the slide's Markdown), the "For developers: the command line" button, and the "Not an AI that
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
account or a model on your device. In Review mode, the default, each change waits for your
Apply. The slide is live, drawn by Lattice." We script the exchange, and the page never calls it
a recording (HARD RULE #23).

The six lines behind the slide move to the "I build with code" journey, where they are the point.

**Built so the story never plays over an empty frame.** The live slide needs the engine first
(about 1.3 s to paint, audit §17). The ask and the change card enter on load; the slide's beat
starts when `HeroPreview` (already hydrated) reports the slide painted, by adding one class, so
no new script ships. The waterfall comes from the chat's `edit_slides` tool (a new slide in
Markdown); the page never implies the chart tool drew it. The demo's Apply and Discard are
drawn, not buttons: inert and hidden from screen readers, with the caption carrying the meaning.
The card reuses the Studio's `ChangeCard` markup server-rendered if it renders without the
Studio's store; otherwise it shares its class names (HARD RULE #15), decided in the build.

## 4. Pick your journey

**Under the hero, full width:** "Who's in the room?" and seven choices in one row (two rows on a
phone). The first is selected on load. The seventh, **I build with code**, sits apart from the
six rooms, since a developer is not the audience in the room.

| Choice | The audit's room (§6) | Outcome line (from today's room cards) | What you'd ask the AI | Full deck link (exists today) |
|---|---|---|---|---|
| **Board and investors** | The boardroom | The board reads the decision, not the decoration. | "Turn this paragraph into the decision slide." | A full board update (PDF) |
| **Clients** | The pitch | Every rep sends a deck that looks like the brand. | "Tighten every slide to one idea." | A full sales deck |
| **Public sector** | The briefing | Members see the recommendation and its evidence in one view. | "Check this deck against the rules before the committee sees it." | A full policy briefing |
| **Students** | The lecture hall | Students follow the argument one step at a time. | "Split this proof into steps." | A full lecture |
| **Donors** | The mission | Donors see what their gift did. | "Make these numbers a chart." | A full annual impact report |
| **Specialists** | The review | The team sees the plan, the risk, and the code on one page. | "Find every place we say 'Q3' and make it 'Q4'." | A full project status review |
| **I build with code** | (new) | *New copy:* The same engine from the command line, your editor, or your own app. | "Write a deck from this README." (your own agent) | Command line, libraries, specs, agent instructions |

Each room panel holds: the outcome line, the room's live slide (today's `ROOM_SLIDES`, six of
them, drawn by the existing `FieldCardsLive` loader), the AI ask in a chat bubble headed "In the
Studio, ask:", and two links: **Start a deck in the Studio** (where the chat lives; `studio/?new=1`)
and the room's full example deck. Today's "Edit this in the playground" link goes: the Playground
has no chat, so it would strand the ask. Every ask maps to a chat tool that exists today
(`edit_slides`, `check_deck`, `chart_from_data`, `replace_text`; `design/skills/studio.md` §What
the chat can do). The developer panel has no room slide; it is the home for what the reader asked to
drop: the six Markdown lines behind the hero's slide, the
protected line "A text file in, a polished PDF out", the one command, the libraries, the
specs and the agent link (`data-agent-entry`, which the discovery gate requires on this page).

**How it works, with no JavaScript.** Seven radio buttons and seven panels; CSS shows the panel
whose radio is checked. The switch is instant, with no animation (choreograph: never stagger tab
content). Without CSS, all seven panels show in order, which still reads. The accessibility
contract, checked in the build:

- A `<fieldset>` with the `<legend>` "Who's in the room?" and a line saying the choice changes
  what shows below. Arrow keys move and select, the native radio behavior.
- Each panel opens with its own heading. Choosing a radio does not move focus or announce the
  panel, so a screen reader user reads on to it; unchecked with a real screen reader.
- Hidden panels use `display: none`, so their links leave the tab order.
- The focus ring sits on the visible label (`input:focus-visible + label`), tested by keyboard.
- Every slide frame has a title. A browser that restores a different choice on Back is fine:
  CSS follows the checked radio, and tests never assume the first choice.

This replaces today's "Every room" section and its six cards. Its one dogfooding line ("We make
our own decks with it") stays, under the panels. It answers "play up personas",
"pick your own journey", "artsy or boardroom?" and "the audience is unclear" in one place.

## 5. Section order

| # | Section | Change from today |
|---|---|---|
| 1 | **Hero** | New lead-in line, H1, lead and buttons; the Studio-chat demo replaces the memo/slide pair |
| 2 | **Who's in the room?** (new) | Replaces "Every room" and its six cards |
| 3 | **The Studio** | Moves up one. Gains the AI row (from "Bring your own model"); keeps the live first slide and the trust line |
| 4 | **Say more with less** | Unchanged thesis and slide-jobs picker; moves down two |
| 5 | **Your brand** | Keeps the protected H2 and the restyle showcase; the drift demo and the why cards go |
| 6 | **Quality** | Keeps the venue demo; the three-layer text shrinks to three short lines |
| 7 | **Next steps** | Three cards: Open the Studio, See a finished deck, Questions? (the new FAQ) |

**The Studio section.** The H2 "The same deck, without installing anything." stays (the owner's
"Copy 3 keep", audit §17). Its rows stay at three (an earlier owner pick: a phone pays for every
row), rewritten so AI shows up where you work:

- **Write and check.** Write like a document, beside a live preview of the finished slide. Each
  issue is named and underlined where to fix it. Share a link and up to four people edit with you.
- **Ask.** The chat drafts, tightens, finds and replaces, and checks, on your own AI account or a
  model on your device. In Review mode, the default, its changes wait for your Apply; any change
  can be undone. The AI suggests; Lattice designs: the same text and palette give the same
  design. Switch the AI off and nothing else changes.
- **Present and share.** Your notes on your screen, the deck on theirs. Export a PDF, a
  PowerPoint or a web page that works offline.

The Ask row carries the job the "Bring your own model" section's eyebrow and lead did: Lattice
itself never guesses a layout. The "how it works" steps folded into this panel today go: the
hero demo shows the flow.

## 6. What's cut, and where it goes

| Today | Goes to |
|---|---|
| "Every room" six cards | The journey picker (§4) |
| Proof strip ("The artsy deck wins the demo…") | Removed from home; `/comparison` already carries it. The reader read "artsy" as a question about who the page is for |
| "Bring your own model" section, eyebrow included | Its human half becomes the Studio's **Ask** row; its builder half (specs, libraries, Marp/Slidev, licenses) goes to the "I build with code" journey and `/features/` |
| Drift demo and the why cards | Cut; the restyle showcase already shows one brand on every deck |
| "For developers: the command line" hero button | The Developers journey |
| Laticent desktop waitlist | Next steps, one line, until the app ships |
| The "how it works" steps in the Studio panel | Cut; the hero demo shows the flow |
| Next steps' four cards (Studio, For developers, Author decks, Browse the layouts) | Three: Open the Studio, See a finished deck, Questions? (FAQ). Developers and the layouts move to the "I build with code" journey; Say more's slide-jobs picker already shows layouts |
| Compose/Source and Markdown in the hero | The Developers journey and the FAQ |
| — | **New `/faq/` page**: where decks are stored, which formats export, what the AI can and can't do, licenses, offline use, coming from PowerPoint, Marp or Slidev |

**The protect list (audit §9), line by line:**

- Hero first line "A text file in, a polished PDF out": **moves** to the "I build with code" journey. The
  owner's lead ("Human-led, AI-assisted") takes that slot. *Decision D1.*
- "Every deck looks like it came from the same team — because it did.": **kept**, the brand H2.
- "You choose meaning; the engine owns the pixels.": **kept in place**, in the brand section.
- "The artsy deck wins the demo. The deterministic deck wins the boardroom.": **removed from
  home**; `/comparison` already has it (`comparison.astro:494`). The owner reopened this line.
- The comparison concessions and the footer line: **kept**, untouched.

## 7. Where AI and the Studio show up

| Where | What the visitor sees |
|---|---|
| Hero lead-in | "Human-led, AI-assisted": the first words on the page |
| Hero demo | The Studio window; the chat's ask, its change card, Apply, the slide |
| Each journey | What you'd ask the AI in that room, and a door into the Studio |
| The Studio section | The Ask row: your account or on-device, Review mode's Apply, undo, off switch |
| FAQ | What the chat can and can't do, in full |

## 8. Motion (Emil Kowalski's skills, MIT: values used, no text copied)

The bar is review-animations; the timing comes from choreograph; the properties from
animation-performance.

- **One entrance, in the hero demo only.** The three beats enter in order: the ask at 0 ms, the
  change card at +150 ms, the slide once it has painted (§3); each 500–600 ms, opacity 0→1 and a 12 / 8 / 6 px
  rise (the first beat moves furthest), on a fast-out easing curve (`cubic-bezier(0.23, 1, 0.32, 1)`).
  Then the drawn **Apply** shows a press (`scale(0.97)`, 140 ms). Once per visit.
- **The H1 and the lead do not animate.** They are the page's largest paint; fading them in would
  delay it.
- **No scroll reveals anywhere.** Sections are simply there (the brief: never repeated reveals).
- **The journey switch is instant.** No cross-fade, no stagger.
- **CSS only.** Keyframes with `animation-delay`; transform and opacity only, never
  `transition: all`; no JavaScript, so it costs no eager bytes and nothing on the main thread.
- **Reduced motion:** no movement and no delays; the demo appears whole, opacity only.
- **Never blocks.** Every real button and link works the moment it is visible.
- **Press feedback:** a 0.97 scale over 120 ms on buttons and journey choices; hover styles only
  on devices with a mouse (`(hover: hover) and (pointer: fine)`, mobile-native).

## 9. The phone layout (390 px)

- **Screen 1:** lead-in line, H1 (about 38 px), lead, both buttons. The hero uses `min-height: 100svh`
  (the phone's small-viewport height) only if the first screen would otherwise show half the demo;
  otherwise natural height.
- **Screen 2:** the Studio demo, full width; the change card above the slide.
- **Screen 3:** "Who's in the room?" Seven short labels wrap to two rows; each choice is at least
  44 px tall. The panel puts the slide first, then the outcome, the ask and the link.
- Hover gated; `:active` feedback; `touch-action: manipulation` on choices; no horizontal scroll.
- **Checks before merge (break-ui):** 320 px, 200% zoom, the longest label ("Board and investors")
  and the longest outcome line at 320 px, `min-width: 0` on every text column.
- **Length target:** today's phone page is 13,000 px; the redesign should come in shorter, measured
  in the build, since two sections leave.

## 10. Cost against the route budget

**Measured today** (local `npm run build` on `main` at 1b8c0c43, `check:route-budget`): home HTML
is 129.5 KB against a 130.9 KB ceiling (1.4 KB left); eager JavaScript is 309.3 KB against 326.0 KB
(16.7 KB left, since #3629 raised the ceiling). CI measures its own numbers on the PR.

HTML per section today: hero 11.9 KB · say more 3.3 KB · Studio 8.2 KB · rooms 16.7 KB · proof
strip 1.7 KB · brand 25.0 KB · quality 6.5 KB · bring your own model 5.1 KB · next steps 8.1 KB.
The cuts in §6 remove the rooms section, the proof strip, the model section and the brand
section's drift demo and why cards: at least 23 KB before the journey picker adds its own.

- **Startup JavaScript ("eager"): about zero added.** The picker is radios and CSS; the motion is
  CSS plus one class from the hero's existing script; the journey slides reuse the
  `FieldCardsLive` loader the room cards use today. This holds only while the hero demo adds no
  new interactive component. Cutting the "Bring
  your own model" section and the drift demo may give bytes back.
- **The live slide moves closer to the top.** `FieldCardsLive` records that a live slide right
  under the hero once kept CI from reaching network idle (#2956). Only the selected panel's slide
  renders, at idle, after the hero's; the build checks network idle and the hero's paint time.
- **The new `/faq/` page** needs its own route-budget entry, a CI configuration change (part of D3).
- **HTML: paid for by the cuts.** The demo and seven journey panels add markup; the six room
  cards, the proof strip, the drift demo, the why cards and the builder panel leave. That is
  reasoning until the build measures it; this note records the measured numbers. If the page still lands over its ceiling, the build
  stops and asks with the numbers (the route-budget rules), never a silent raise.

## 11. Canva and Gamma: what we noticed, and what we do differently

**How we looked.** Both sites refused automated fetches (HTTP 403), so the owner recorded both
home pages on an iPhone (2026-12-02, about 26 s each, top to bottom). What follows is read from
those recordings, on a phone.

**What we saw.**

- **Canva.** A purple gradient hero with a question for a headline, one line listing everything it
  makes, and "Start designing". Then a prompt box playing on loop, an "open the app" banner, and a
  sideways tab row by *tool* (AI, Presentations, Social, Video…), each tab a stack of named AI
  features with collage art and floating name-tag cursors. Then a template wall, cards by
  *company size* (small business, enterprise), app integrations, a closing gradient call to
  action, and a footer with app-store badges.
- **Gamma.** A deep indigo hero with a promo pill, a "storytelling" headline, a line saying an AI
  agent "knows your goals", and "Start for free". Then a carousel of generated decks, and four
  workflow chapters with small capital labels (brainstorm, design, refine, connect), each with a
  heading, three icon bullets, a visual and the same button. A sticky "Start for free" bar sits at
  the bottom of every phone screen. Format cards, customer portraits and logos, an FAQ on the
  home page, and a large footer.

**What it adds up to.** Both sell breadth and the AI as the maker: you describe, it produces.
Both choose by tool, workflow or company size, never by who the work is for. Both prove with
logos, faces and looping media.

| They | We do instead, because |
|---|---|
| Make the AI the creative partner that writes and designs | The person tells the story; AI helps inside a deck they wrote; Lattice designs. Our rooms want the author's argument, not a generated one |
| Sell breadth: presentations, documents, social, video, websites | One thing done to a boardroom bar: decks for rooms that decide |
| Choose by tool, workflow step or company size | Choose by **who's in the room**: the audience the deck must persuade |
| Prove with logo walls, portraits and testimonials | Prove with the live engine: real slides rendered on the page. Real-user proof stays open (§12), and none is invented |
| Loop video, carousels and a fresh visual per section | One short entrance, then still. Motion that earns its place |
| Put the FAQ and a sticky sign-up bar on the home page | A separate FAQ page, as the reader asked; buttons where the reader decides, not on every screen |
| A new design per prompt | The same text and palette give the same design; the author approves every change |

**One overlap to avoid.** Gamma's headline uses "storytelling", and our recommended H1 says "You
tell the story". The idea is opposite (theirs: the AI tells it with you; ours: you tell it), and
"you are the storyteller" is the reader's own phrase, so the H1 stands. The page never uses the
word "storytelling".

We lift no copy, layout or visual identity from either.

## 12. How it answers #3763, point by point

| Reader's point | Answer |
|---|---|
| A technical dump; tells instead of showing | The first screen shows the Studio, the AI and a slide; seven live slides follow in the journeys |
| No Markdown | Gone from the hero (the Source tab included), the Studio rows and the main scroll; lives in the "I build with code" journey and the FAQ |
| Drop the install and download talk | No command-line button; the waitlist is one line in next steps; install lives in the "I build with code" journey |
| Looks like a blog, not a hero page | A two-column hero with a product window, one large H1, two buttons, then an interactive chooser |
| The pitch is buried | The pitch is the H1: "You tell the story. Lattice designs the deck." |
| "Write the words" is unclear | Cut |
| Reads as template software | The hero shows your words becoming the right slide, not a template gallery |
| Speak in impact | Every journey leads with its outcome line, in the audience's words |
| AI isn't visible early | The lead-in line, the hero demo and every journey |
| Show the Studio; show an AI-assist use case | The hero demo is both; the Studio section follows the journeys |
| Put "human-led, AI-assisted" in the pitch | The first words on the page, at body size; the lead spells it out. D2 offers it as the H1 |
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
  "artsy deck" line made it worse by naming the other camp in a headline; it leaves home
  (`/comparison` keeps it), and the journey picker answers the question directly.

**Issue #1943** (the July competition's 27 unapplied critiques): their text is in neither the
repo nor PR #1297's body or comments (searched 2026-12-02); the decision note records only their
counts. They can't be recovered, and this redesign replaces the page they critiqued. Its other
checks ride on this build: screenshots at 1440, 820 and 390 px in light and dark; every palette
at 1440 px in both modes; a measured paint time instead of a claim. The deployed preview can't
be opened from the sandbox, so the owner's phone look at it is the real-device check, and until
then it stays UNVERIFIED.

**Real-user proof** (`followups.d/2956-p2`): once built, the same reader gives the new page a cold
read, recorded anonymously in her own words. That is the first item of proof, and it stays open
until then.

## 13. Decisions for the owner

- **D1. The hero's first line.** Today it is the protected "A text file in, a polished PDF out".
  **Recommend: replace it with "Human-led, AI-assisted"**, set larger, and move the protected line
  to the "I build with code" journey. It's the one protected line that talks file formats at the
  top of the page.
- **D2. The H1.** **Recommend: "You tell the story. Lattice designs the deck."**, with
  "Human-led, AI-assisted" just above it. Alternates: "Human-led, AI-assisted decks for the rooms
  that decide." (the phrase in the H1 itself), or "Your story, designed for the room that decides."
- **D3. The FAQ page.** **Recommend: build it in this line of work**, as the last commit; it is
  where the cut technical material lands, so cutting without it loses information. It needs a
  route-budget entry, which is a CI configuration change.
- **D4. Motion.** **Recommend: adopt the skills' values as §8 sets them**: one short entrance in
  the hero demo, CSS only, nothing on scroll. The other choice is no motion at all.

## 14. The build, if approved

One branch, one PR, one commit per item: (1) the hero and its demo, (2) the journey picker,
(3) the Studio rows, (4) the cuts and the new order, (5) the FAQ page, (6) this note's measured
numbers. Screenshots at 1440, 820 and 390 px, light and dark; the break-ui checks; the protect
list checked line by line; the route budget measured; a changeset.

## 15. As built (2026-12-02)

**Measured** (local `npm run build`, `check:route-budget`, before → after): home HTML 129.5 KB →
**106.1 KB** (−23.4 KB; ceiling 130.9 KB); home startup JavaScript 309.3 KB → **303.8 KB**
(−5.5 KB: the hero lost its Preview/Source tabs, and with them Radix tabs). Phone page height
13,000 px → **8,602 px**; 7,814 px at 820 and 6,984 px at 1440. No sideways scroll at 390, 820 or
1440. The hero's live slide paints in 0.9–1.5 s in the screenshot runs. "Open the Studio" ends at
504 px on a 390 × 844 phone, inside the first screen.

**Where the build differs from the proposal:**

- **The slide's entrance.** The live slide shows the shared loading skeleton and fades in on its
  own once drawn (single-slide-render keeps its frame transparent until then), so the CSS
  animates only the ask and the change card. The paint sets `data-painted` on the figure, which
  plays the drawn Apply's press. No fallback timer is needed.
- **The FAQ is a docs page** (`docs/src/content/docs/faq.md`, in the Reference sidebar and the
  home footer), not a new route in `route-budget.json`. The owner approved a size-budget entry
  for it with D3, but a docs page is not one of the ledger's budgeted routes, so none was added.
- **The "Edit this in the playground" handoff is gone** with the room cards; its helper
  (`docs/src/lib/landing-handoff.ts`) had no other caller and was deleted.
- **The developer panel** prints the hero slide's Markdown (ten lines) with ligatures off and
  wrapped, so `<!--` shows as typed and nothing scrolls sideways on a phone.

**Budget ratchet:** the home `htmlRaw` soft target was left 12.9 KB loose, which the budget gate
fails as stale. It was lowered to 107,411 bytes (ceiling 118,152) with `route-budget:rebaseline` on
the owner's "lower it", in this PR, since on `main` the page is still over the new ceiling.

**Independent review** (a `checker` on the diff, the owner's OK for a fifth agent): three claims
were corrected before merge: the code panel's "six lines" (it is ten), the hero lead's "you review
each change" (Auto mode applies at once; it now says changes wait for review "by default"), and
"up to four people edit with you" (the cap is four in total).

**Open:** every palette flip leaves nodes, listeners and heap behind, on `main` too; this page
shrinks it but does not fix it (`followups.d/3765-p2-home-palette-flip-grows-heap.md`). The
perf-torture landing cycle now churns only the palette after each room's first render, so it
covers less than the old hero-tab remount did.

**Owner's phone pass (2026-12-02, screen recording of the preview).** Fixed in this PR:
- **Room decks open as PDFs on our site.** The six journey decks linked to GitHub's file viewer;
  `docs/scripts/sync-portal.mjs` now stages them at `/examples/<name>.pdf`, as it does `gallery.pdf`.
- **Palette swatches read as live in dark mode.** They used the light accents, near-black for ten
  palettes, so on a dark page those looked switched off; the swatches now take each palette's
  colors for the page's mode (the color-blind-safe palettes, light in both modes, show their white
  page). Each swatch is a 34 px tap area, 44 px on touch, around the 26 px dot, with hover gated to a
  real mouse.
- **Headings get their space back.** An unlayered `h1, h2, h3 { margin: 0 }` in landing.css cancels
  every heading's `mb-*` utility; the home page's headings use padding instead. The shared rule is
  logged off-path: `followups.d/3765-p2-landing-heading-margin-reset.md`.

Swept after: no layout shift on load, no sideways overflow in any journey, no console errors
(Chromium 390 and 1440, WebKit iPhone 15 Pro, light and dark); axe 0.

## 16. One frame for every live slide, with expand (owner, 2026-12-02, in this PR)

The owner liked the Studio preview's window and asked for the same framing on every live slide,
with an expand control ("Add it to #3765 now"). Built:

- **`LiveFrame`** (`docs/src/components/landing/LiveFrame.tsx`): a caption bar (what the slide is,
  one fact in mono, the expand button) over the slide set inset. Used by the six journey slides, the
  slide-jobs picker, the venue demo (each slide of the fix expands on its own), the restyle carousel
  (the `theme:` setting moved into its caption bar) and the Studio preview. The hero demo stays the
  Studio window it already is.
- **Expand:** the caption-bar button, always visible (a phone has no hover; a keyboard needs a stop),
  and a tap anywhere on the slide, through a tap layer hidden from assistive tech, since a slide is
  an iframe whose clicks never reach the page. Islands register each slide in
  `slide-expand-bus.ts`; `SlideExpand` listens for `[data-expand]` clicks and loads
  `SlideExpandDialog` (the site's shared dialog, the slide drawn live through `DeckPreview`) on the
  first one. Escape, a tap outside and Close dismiss it; focus returns to the frame's button.
- **Cost, measured:** home HTML 113.9 KB at the ceiling's 118.2 KB (the icon is the shared CSS mask
  set, not an SVG per frame); startup JavaScript 306.1 KB, 2.4 KB more than before the frames, for the
  listener, and still 3.2 KB under `main`. The proposal's "no startup JavaScript" estimate was wrong
  by those 2.4 KB.
- **Checked:** WebKit (iPhone 15 Pro) and Chromium 1440, light and dark: eight frames, button and
  tap both open the right slide (the carousel's in its current palette), Escape closes and focus
  returns, no overflow, no errors; axe 0; `SlideExpand.test.tsx` (failing arm shown: no focus return).

## 17. Round 2: the walkthrough, AI second, an expert copy pass (owner, 2026-12-02)

The owner's phone read of the static hero demo ("I don't know how one reads this") set this round:
an animated sketch of the Studio, AI as the second point of the pitch, and a plan reviewed by a
sales-and-marketing lead and a copy editor before the build, to the bar of a communications
manager who trains partners to present and a former Pulitzer-winning journalist. The cold reader's
notes in #3763 stay one person's view, weighed where they hold.

- **The hero walkthrough** (`HeroWalkthrough.tsx`, CSS in landing.css "Hero walkthrough"): a line
  drawing of the real Studio (top bar, Compose with its layout pill, the preview, "New slide" and its
  "Search N slides" gallery, the Chat panel) in four captioned steps, the assistant last: choose a
  layout, write it like a memo, Lattice designs it, the assistant sharpens it and you approve. CSS
  only: transform, opacity and clip-path on one 12 s timeline, twice, then the finished frame; a
  Pause control (a checkbox) for moving content past 5 s; reduced motion shows the finished frame; the
  pointer moves in container units on wide windows, and a phone gets tap rings on the targets. Its
  numbers add up (12.0 + 3.1 + 0.8 − 1.2 − 0.1 = 14.6, 22%). It replaced the static chat demo and its
  live slide, so `HeroPreview` and its test are gone.
- **Who it is for, first:** the first line is now "For decks that go to the board, the client, the
  committee." (both reviewers: "Human-led, AI-assisted" made AI the page's first word). This revises
  D1; the owner's later instruction ("AI ... should be the second point") is the authority.
- **AI second everywhere:** the lead's AI sentence comes after the outcome, bounded to Review mode
  ("By default, nothing changes until you apply it"); the rooms' asks became one small "Ask the
  assistant:" line under the links; the Studio's Ask row names "the assistant".
- **Order:** hero, rooms, **your brand** (moved up: consistency is why a team adopts Lattice), say
  more with less, the Studio, quality, next steps.
- **Copy:** jargon out of the main scroll (verdict grid, palette, Contract, live, Markdown in a frame
  label); repeats cut (the Studio intro's third "nothing to install", the quality intro, the next-steps
  subhead); "rendered live" bounded to "apart from the sketch at the top"; the buttons read "Start a
  deck, free" and "See a finished deck (PDF)".
- **Checked:** the walkthrough frame by frame at 1440 and 390 px; axe 0 at three widths, both modes;
  no layout shift or overflow (Chromium 390/1440, WebKit iPhone); expand still works; 35 browser specs
  green on desktop, mobile, WebKit phone and Gecko. Home HTML 109.7 KiB (ceiling 115.4), startup
  JavaScript 305.7 KB (under `main`).


## 18. Round 3: the owner's score review (2026-12-02, in this PR)

- **The sketch renders as you type.** Lattice re-renders on each edit, so "Lattice designs it" is no
  longer a step of its own: the slide's title types with the editor's headline and each bar rises as
  its line lands. Three steps: Choose a layout · Write. The slide keeps up. · The assistant sharpens it.
- **It starts when seen.** Measured before: the sketch began at ~140 ms, the fonts landed at ~1 s, and
  on a phone it sat below the fold. A small script holds it on frame 0 until the fonts are in and 60%
  of the window is on screen, then starts it from 0 (`e2e/hero-walkthrough.spec.ts`, WebKit phone).
- **Expand zooms.** On a portrait phone the expand view was no wider than the frame. The dialog now
  reuses the Studio's pinch zoom (`lib/preview-zoom.ts`) to 4x; the frame's button reads "Tap to zoom"
  on a touch phone; the close is a quiet 16px glyph (`e2e/slide-expand-zoom.spec.ts`, failing arm:
  without the iframe's `pointer-events: none` the pinch never reaches the zoom surface).
- **Slides start sooner** (owner's pick of three; baking a first paint and leaving it were the others).
  Every frame starts about a screen (1000px) before it scrolls in. The engine was already fetched
  eagerly on this page (`components/site/EngineWarm.astro`, `allowEager`); a second warm-up through
  `ensureEngine` was tried and removed: importing the loader into a home script regrouped shared chunks
  and cost the Studio 1.8 KB of startup JavaScript for nothing the existing warm-up did not already do.
  Evidence (Chromium, local `build:e2e` preview, medians of 5):

  | Measure | Before | After |
  |---|---|---|
  | Desktop, first live slide after load | 1,079 ms | 924 ms |
  | Phone, jump to the brand frame, slide drawn after | 1,264 ms | 1,241 ms |
  | Phone, jump to the audience frame, slide drawn after | 834 ms | 693 ms |
  | Phone, reader-paced scroll, total time a frame sat on screen blank (3 runs) | 176, 144, 144 ms | 0, 0, 0 ms |

  A jump gives the early start no lead, so those rows move little; the scroll row is the one a reader
  sees.
  The Studio's own speedups (#3752 saved copy, #3734, #3710, #3692) do not carry here: they paint a
  copy saved on an earlier visit, and a first-time visitor has none.
- **Polish:** a 0.96 : 1.04 hero split with one sentence per H1 line; the Studio frame shows the
  welcome deck's stats slide, not its jargon cover; one headline in the brand section; a shorter
  Ask row; the color-blind swatches in their own row on a phone.
- **The sketch shows Compose, faithfully.** It demonstrates Compose, the Studio's default editor, not
  Source: no Markdown syntax on the home page. Checked against a screenshot of the real Studio with the
  same waterfall in Compose: each list line now has Compose's drawn accent dash, each value sits in a
  bordered code pill, rises are the pass hue and falls the fail hue as the waterfall kind draws them, and
  the axis prints the list's own labels. The source text is the real waterfall syntax (signed values in
  code spans; `$12.0M` and `$14.6M` bare, so they are levels).
