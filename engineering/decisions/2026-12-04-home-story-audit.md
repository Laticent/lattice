---
status: proposed
summary: >
  Audit of the home page as a story: the page is well made, and its hero is still Lattice. In its copy the product
  acts in 19 sentences and the visitor's own life changes in one clause; words for how a presenter feels appear zero
  times; on a phone 95 words stand before the sketch. The twelve principles already hold the visitor's story and the
  home page does not tell it. The surfaces one click from home tell older stories. Fourteen defects found on the way.
---

# Home page story audit: whose story is the page telling?

*2026-12-04 · audit only · landed with the plan in #3783's first pull request · builds on
`2026-12-02-home-redesign.md` and `2026-10-28-home-positioning-audit.md` · the plan that follows from it
is `2026-12-04-home-story-plan.md` · evidence: `2026-12-04-home-story/`*

> **Re-checked on `main` at `691de1e8`** (2026-12-04, this repo's own `npm ci` and build). The built
> home page is 113,536 bytes and `htmlRaw` is 110.9 KB of a 115.4 KB ceiling, as below; the phone page
> is 9,300 px tall at 390 px after every island has loaded. The file's hash changed with the one
> commit since `c813e83b` (the nightly goldens bless), so the "byte-identical to production" claim in
> §2 holds for `c813e83b` only.

## 1. The answer first

The home page is good work: honest, fast, accessible, proved with live slides, and it has one piece of
real delight, the animated sketch of the Studio. It still tells **Lattice's story to the visitor**.
The brief is the reverse: tell **the visitor's story, with Lattice at their side**.

Three measurements say the same thing.

- **The grammar.** In the page's copy, Lattice or one of its parts is the subject of 19 sentences. The
  visitor's own life changes in one clause ("You tell the story") and one beat ("Spend the hour on the
  argument"). Words for how a presenter feels appear 0 times. A real person's words, name or result
  appears 0 times.
- **The first screen.** At every desktop width from 1024 to 2560 px, two of the H1's three lines read
  "Lattice designs / the deck." On a 390 × 844 phone, 95 words stand between the header and the sketch,
  and the sketch's drawing starts on the second screen.
- **The record.** Seven positioning passes in six months moved the page from mechanism to outcome to
  audience. In every one, the visitor opens the headline and the product closes it.

Two findings point at the fix.

- **The visitor's story is already written, in the owner's words.** It is the twelve principles: the
  night before the meeting, "final-v7", the person in the third row, the deck that comes back next
  quarter, the analyst whose proposal can carry the partner's finish. The home page uses almost none of
  it.
- **The story breaks one click from home.** The share card, the Studio's description, its welcome deck
  and three docs pages still tell earlier versions, three of them with "Markdown" in the title, the
  description or the first line.

## 2. What I audited, and how

| Surface | What I did | Evidence |
|---|---|---|
| Home page, `main` at `c813e83b` | Built with this repo's own install: `npm ci` (exit 0), then `cd docs && npm ci && npm run build` (exit 0). Served with `scripts/preview-e2e.mjs` | The built `docs/dist/index.html` is byte-identical to what `https://lattice.style/` served on 2026-12-04 01:07 UTC: 113,536 bytes, sha256 `b21c1ab6…f4a8`. So the local build is the live page |
| Screens | Chromium 157 (Puppeteer's cache), 1440 × 900, 820 × 1180 and 390 × 844, light and dark: first screen, full page, each section, all seven journeys, ten frames of the hero sketch | `engineering/decisions/2026-12-04-home-story/screens/` (a cited subset), `engineering/decisions/2026-12-04-home-story/data/report.json` |
| Copy | The server-rendered copy in the built HTML: 1,407 words with all seven journey panels, 995 visible at once at 1440 px | `engineering/decisions/2026-12-04-home-story/tools/copy_metrics.py`, `engineering/decisions/2026-12-04-home-story/data/home-visible-copy.txt` |
| Docs | Story, principles, What is Lattice?, overview, FAQ, getting started, features, comparison; the Studio's first run; the share card; the two PDFs the page links | Read at `c813e83b`; counts in §7 |
| The git record | 98 commits to the landing files from 2026-05-28 to 2026-12-03, the four decision notes, the squash message of #3765, and issue #3763's public page | §4 |

I read "the fit record" in the brief as the git record.

**Not done.** No real device. One browser engine. Other palettes and dark mode were looked at page by
page, not frame by frame. The home page loads no analytics script (the only outside origins in its HTML
are github.com links and the Buttondown form), so nothing here is a conversion number. Production's
automatic welcome card in the Studio is switched off under browser automation, so I saw it only when
forced with `?welcome=1` on the local build: UNVERIFIED on production.

## 3. What already works, and why

1. **The sketch.** A line drawing lets a visitor see their own deck in it; a screenshot would show
   someone else's. It hands the viewer two and two and lets them add it: a line lands, a bar rises, and
   nobody explains. It says what it is ("A sketch of the Studio"), costs 3.1 KB of HTML and no
   JavaScript, starts when it is seen, pauses, and its numbers add up.
2. **"Who's in the room?"** The one headline that asks about the visitor's world. Six rooms, each with
   a real slide and a full worked deck.
3. **Proof the page cannot fake.** Every slide is drawn live by the engine. Counts come from the engine
   at build time. The venue demo prints the linter's own words. Tests pin the claims.
4. **A line worth protecting.** "Every deck looks like it came from the same team — because it did."
5. **Restraint under a budget.** 110.9 KB of HTML under a 115.4 KB ceiling, no sideways scroll at any
   of the three widths, motion that plays and then rests.
6. **Honesty.** No invented users. Claims bounded to what ships: "By default, nothing changes until
   you apply it."
7. **A written record.** Every cut and every reviewer's finding is on file. This audit took one pass
   because of it.
8. **Assets the page barely uses.** 46 worked decks in `exemplars/`, six of them served as PDFs. Present's
   Rehearse mode, with a clock and an "On pace" indicator. The twelve principles.

## 4. The record: seven passes, one constant

| Date · PR | The H1 | What the pass fixed |
|---|---|---|
| 05-28 · #32 | Write the *words*. The deck builds itself. | Launch: a text file in, a PDF out |
| 06-07 · #81 | (same) | Sells the range, field by field |
| 07-02 · #679 | Write the *words*. The deck is already designed. | Positions against AI generators; fixes a first run that ended in an error |
| 08-02 · #1297 | (same) | The Studio becomes the first door |
| 10-29 · #2956 | (same), with a lead that names four rooms | Outcome first; six rooms; "Say more with less" |
| 11-28 · #3618 | (same) | The Studio moves up; slide jobs; quality in three layers; the venue demo |
| 12-02 · #3765 | You tell the story. Lattice designs the deck. | One story; pick your room; the animated sketch; AI second |

Each pass was right about what it fixed. The constant is the shape of the headline: the visitor is the
subject of the first sentence, and the product is the subject of the second, where the payoff lands.
*The deck builds itself. The deck is already designed. Lattice designs the deck.*

**The scores stalled where the story stops.** October's four scoring rounds ended at 6.7, 7.5, 7.9 and
7.5 for the visitor lens and 7.6, 7.7, 8.0 and 7.5 for the craft lens. Each round's last ask was the
same: a real person's outcome. The rubric scored order, proof and differentiation. It never asked whose
story the page tells.

**The one cold reader on record asked for the same thing** (#3763, 2026-11-28, recorded in
paraphrase): "Speak in impact: what does it do for me?", "tells instead of showing", "You are the
storyteller." Her read of the new page is that issue's last open check. Its public page showed none on
2026-12-04.

## 5. Whose story is it? The measured read

### 5.1 The headlines

| Headline | Who acts |
|---|---|
| You tell the story. Lattice designs the deck. | You, then Lattice |
| Who's in the room? | Your audience |
| Every deck looks like it came from the same team — because it did. | The deck |
| People decide in seconds. Give them a slide, not a paragraph. | Your audience; you are told what to do |
| The same deck, without installing anything. | The product. The same as what? |
| The standard is set before you write, and checked while you do. | The product, in the passive |
| Where to start. | Nobody |

A visitor reads about a fifth of the words on a page (Nielsen Norman Group), so most visitors read
roughly this list. Read top to bottom it is a set of claims in no order of time: who, consistency, a
thesis, an install note, quality, a menu. Nobody in it wants anything, and nothing in it changes.

### 5.2 The copy, counted

Server-rendered home copy at `c813e83b`, all seven journey panels, 1,407 words. The zero rows are exact.
The sentence rows come from simple patterns, so read them as directional. The script is in §11.

| What | Count |
|---|---:|
| Product nouns: Lattice 14, Studio 14, assistant or AI 15, layout 12, engine 6 | **61** |
| Sentences that open with Lattice or one of its parts as the subject | **19** |
| Instructions to the visitor (Write, Choose, Pick, Set, Share, Export…) | **42** |
| Lines that open with the room (the board, donors, students…) | 13, six of them labels |
| Lines that open with You or Your | 8, five of them about ownership, the interface or a label |
| Time in the visitor's own life (night, evening, weekend, deadline, hours, tomorrow…) | **1** ("Spend the hour on the argument") |
| How a presenter feels (confident, sure, calm, nervous, worried, proud, relieved, trust…) | **0** |
| The visitor's work and life (career, promotion, manager, home, family…) | **0** |
| A real person: a quote, a named user, a count of users | **0** |

The product acts. The visitor is told what to do. The room watches. The visitor's own life is in one
clause.

### 5.3 The first screen

| | 1440 × 900 | 390 × 844 |
|---|---|---|
| Words in the first screen | 158 | 106 |
| Words between the header and the sketch | 32 | **95** |
| Where the sketch window starts | 310 px | **756 px**: only its title bar is on screen |
| H1 | Three lines: "You tell the story. / Lattice designs / the deck." | Three lines: "You tell the story. / Lattice designs the / deck." |
| Primary button ends at | 675 px | 550 px |

Visitors spend 57% of their viewing time above the fold and 74% in the first two screens (Nielsen
Norman Group, 2018, measured on desktop). On a phone, the first screen of a page whose thesis is "show
it instead of saying it" is 106 words and no picture.

### 5.4 Show and tell

- The page **shows** two things: slides (the thing made) and the Studio (the tool). It never shows the
  visitor's world: the night before, the room, the screen at the back, the deck coming back next
  quarter.
- 995 words are visible at once at 1440 px. There is no drawing or photograph of a person or a room
  anywhere on the page.
- On a phone a live slide is about 320 px wide, so its text is a few pixels tall until it is
  expanded. The record says the same ("about 4px tall").
- The page is 9,300 px tall at 390 px, 8,191 px at 820 and 7,110 px at 1440. The quality section alone
  is 1,991 px on a phone, more than two screens.

### 5.5 The arc

| A story needs | On the page today |
|---|---|
| A hero who wants something | The deck's destination is named ("the board, the client, the committee"). What the presenter wants is not |
| A problem: outside, inside, and why it is wrong | Outside: drift, in the third section. Inside: nothing. Why it is wrong: only on `/comparison` ("A serious deck shouldn't be a gamble. Making one shouldn't need a designer.") |
| A guide with empathy and authority | Authority: yes, in live proof. Empathy: only on `/story` |
| A plan | Three product steps above the sketch |
| A call to action | Yes: "Start a deck, free" |
| Something at stake | Nothing |
| A success, and who the hero becomes | The room's gain, one room at a time. The presenter's: nothing |
| An ending | "Questions? … and the licenses." |

## 6. The doors: one click from home, older stories

| Door | What it says today | The gap |
|---|---|---|
| **The share card** (`og/lattice.png`) | The H1, and three showcase slides in the blue `indaco` palette. One is titled "Four tiles the eye sweeps in one pass." | The first thing a shared link shows is a slide about slides, the kind October's audit took off the home page, in a palette the home page does not open in |
| **"See a finished deck (PDF)"** | Opens `gallery.pdf`: 120 pages, 5.3 MB, headed "Lattice · Layout Gallery", each page footed with its layout's name | A parts catalog under a button that promises a finished deck. One click deeper, the board update is 12 pages, 0.4 MB, and tells a story: "We beat plan on revenue and margin — and we need your call on capacity by Friday." |
| **"Start a deck, free"** (`/studio/?new=1`) | A deck titled "Untitled deck" with one line: "Start typing to build your deck." On a phone it opens on the Preview tab, not the editor | The story's first act after the click is a blank deck. Every room's "Start a deck in the Studio" link opens the same blank deck, so the room the visitor picked is forgotten at the moment they act |
| **"Open the Studio"** (`/studio/`) | The welcome deck: "**Markdown** for the boardroom. Write plain text. Ship a deck with the taste built in." Then "you write Markdown, the engine designs the slide", "Choose a component. One directive…" | The word the home page took off its main scroll on 2026-12-02 is the first word of the deck the Studio opens. `index.astro` already calls that cover "the one piece of jargon" |
| **The Studio's description** (search results and link previews) | "…in one workspace. **A live prototype of the app redesign.**" | An internal note, published as the product's description |
| **The Studio's welcome card** (seen with `?welcome=1`) | "Welcome to Lattice. A narrated tour of the Studio, about two minutes." | A tour of the tool. Nothing about the deck the visitor came to make |
| **What is Lattice?** | "Two ways to use it": a terminal, or a desktop app "under active development" | The Studio, the home page's first door, is not on the page |
| **Overview** | "A text file in, a polished PDF out." Six cards; none is the Studio | Same |
| **Getting started** | "The quickest first look is the playground" | Home says the Studio |

The word "Studio" appears 0 times in the story, the principles, What is Lattice? and the overview.

## 7. The story and the principles

**The story** (559 words, signed by Sharmarke Aden) is the guide's own voice, and it has what the
home page lacks: an enemy and a cost. "I built Lattice because I can't stand what the slide tools we
all use do to the people who use them." "…the burden of consistency falls on you, slide after slide,
the night before the meeting." It is also the July story: its first sentence defines Lattice as "the
engine that turns plain Markdown into boardroom-quality decks", its proof is a `git diff`, and the
Studio is not in it. It sits in the docs frame, between a sidebar and a table of contents, with no
picture.

**The principles** (2,760 words, 88 uses of "you" or "your", no picture) are where the visitor's story
already lives. Each of these is a moment a presenter has had:

| Principle | The moment, in the owner's words |
|---|---|
| 2. A good deck doesn't need you in the room | "It's forwarded, attached, opened in a room you were never in." |
| 3. You're competing with what's for lunch | "…the person in the third row is deciding between the chicken and the fish." "It doesn't sand you into a house style; it clears the stage." |
| 7. The system carries the consistency | "…about one man in twelve is color-blind and won't say so… might be the one deciding." |
| 8. Predictability is worth more than it looks | "…the 'final-v7' that looks subtly different from 'final-v6' and nobody can say why." "It's the vigilance you pay, forever, guarding against one." |
| 10. A deck outlives the meeting | "…a board deck comes back: next quarter with new numbers." |
| 11. Constraint is what frees you | "It's labor that feels like art because it's slow and fiddly." |
| 12. You practice board-ready before you're in the room | "An analyst's first proposal can carry the same finish as the partner's board deck, so finish stops standing in for seniority and the argument does the talking instead." |

Principle 12 is the page's missing ending. It does for presenters what Bill Bowerman's line, "If you
have a body, you are an athlete", does for Nike
([Nike](https://media.corporate-ir.net/media_files/IROL/10/100529/nike-gs09/sports.html)): it widens
who the standard belongs to.

Two things to fix in the principles themselves. Principle 5 says a PowerPoint export is "just a deck of
those images", while the home page promises "PowerPoint with text you can edit" (true since the
editable export; October audit §16). And a page that says "a slide is a frame in a storyboard, not a
page of prose" explains twelve ideas in 2,760 words with no frame.

## 8. Defects found on the way

On the path of this work unless marked. None is fixed here: this is an audit.

| # | What | Evidence | Size |
|---|---|---|---|
| 1 | On a phone the sketch's drawing is below the first screen | `.wt-win` top at 756 px of 844; 95 words above it | Layout and copy |
| 2 | The H1's second sentence breaks mid-sentence at every desktop width, against the code's own note ("One sentence per line on a wide screen") and #3765's message | Line count by text range at 1024, 1100, 1180, 1280, 1366, 1440, 1536, 1680, 1920, 2560 px: 2 lines each | Copy or layout |
| 3 | The sketch's step-2 number fades out over the first 2.4 s of each 12 s run, before its own step starts, and is faint again for about 1 s after its step ends | Computed style of `.wt-s2 .wt-n`: color reaches rgb(255,255,255) by 17.5% while its background is transparent until 20%. `wt-n2`'s 0%/19% and 71%/100% keyframes leave out `color` and `border-color`, which `wt-n1` and `wt-n3` set | Two lines of CSS |
| 4 | "The same deck, without installing anything." has lost what "the same" points at; so has "the PDF" in its lead | The command line left the main scroll on 2026-12-02 | Copy |
| 5 | "See a finished deck (PDF)" opens the 120-page layout gallery | §6 | One link, one label |
| 6 | The Studio's description calls it "A live prototype of the app redesign." | `docs/dist/studio/index.html` | One string |
| 7 | The welcome deck opens on "Markdown for the boardroom" and says "component" and "directive", against the home page and the copy contract ("marketing surfaces say layout") | `engineering/decisions/2026-12-04-home-story/screens/studio-welcome-forced-1440.jpg` | Deck copy; the owner's call |
| 8 | Principle 5 contradicts the home page on PowerPoint | §7 | One paragraph |
| 9 | What is Lattice? and the overview leave out the Studio | §6 | Two pages |
| 10 | The share card shows self-describing sample slides in another palette | `engineering/decisions/2026-12-04-home-story/screens/og-lattice.png`, `tools/make-og-card.js` | One script |
| 11 | "Search 80 slides" is typed into the sketch; every other count on the page is read from the engine (counts policy, July §7.3) | `HeroWalkthrough.tsx:78`; `loadAll().length` is 80 today | One prop |
| 12 | Every room's Studio link opens the same blank deck | `sections.tsx`: `studio/?new=1` in all six | A Studio change; needs sizing |
| 13 | `/favicon.ico` returns 404 on production | `curl`, 2026-12-04 | Off-path, small |
| 14 | `CLAUDE.md` still opens "Lattice is a Marp-based slide-deck engine", flagged in July | Line 3 | Off-path; a canonical doc, so the owner's call |

One thing I checked and cleared: in paused 2× captures the sketch's pointer looked misplaced. Its
measured position matches its keyframes at every beat. A capture artifact, not a defect.

## 9. What the experts' published work says about this page

These are my readings of published work, applied to this page. None of these people reviewed Lattice.

| Lens | Source | What it says here |
|---|---|---|
| Honor the customer, not the product | Steve Jobs, 1997, on Nike: "They honor great athletes and they honor great athletics." ([transcript](https://speakola.com/corp/steve-jobs-marketing-think-differently-1997)) | The page honors the engine. The presenter is the athlete |
| The customer is the hero; the brand is the guide | Donald Miller, *Building a StoryBrand* ([workbook](https://storybrand.com/downloads/StoryBrand-Online-Marketing-Course-Workbook.pdf)) | §5.5: no want, no inner problem, no stakes, no transformation. The guide shows authority and no empathy |
| The audience is the hero, the speaker the mentor; contrast what is with what could be | Nancy Duarte, *Resonate* ([article](https://www.duarte.com/blog/presentation-storytelling-audience-is-hero/)) | The page opens on what could be and never shows what is. No gap, so no pull |
| "Make me care", and give the audience 2 + 2 | Andrew Stanton, "The clues to a great story" ([notes](https://screencraft.org/blog/pixar-director-andrew-stantons-clues-to-a-great-story/)) | The sketch gives 2 + 2. Nearly every other section hands over 4 |
| A story is a moment of change | Matthew Dicks, *Storyworthy* ([excerpt](https://www.creativity-portal.com/articles/matthew-dicks/secret-great-storytelling.html)) | No moment on the page changes for the visitor |
| A simple drawing lets more people see themselves; meaning happens between panels | Scott McCloud, *Understanding Comics* ([quotes](https://www.goodreads.com/work/quotes/2415847-understanding-comics-the-invisible-art)) | Why the wireframe works, and why the same language can draw the night and the room |
| People read a fifth of the words; most attention goes to the first two screens | Nielsen Norman Group ([reading](https://www.nngroup.com/articles/how-little-do-users-read/), [scrolling](https://www.nngroup.com/articles/scrolling-and-attention/)) | §5.1 and §5.3: the headlines and the first screen have to carry the story |
| People hire a product to make progress; push and pull must beat anxiety and habit | Clayton Christensen; Bob Moesta ([four forces](https://jobstobedone.org/the-four-forces/)) | The page is nearly all pull. The push (the lost night) is missing; the anxieties sit in the FAQ; habit (PowerPoint) gets one line |
| Meet the reader at their level of awareness | Eugene Schwartz, *Breakthrough Advertising* | A cold visitor knows their problem, not the product. The H1 starts at the product |
| Name the change, the stakes and the promised land; features are gifts for getting there | Andy Raskin, ["The Greatest Sales Deck I've Ever Seen"](https://medium.com/the-mission/the-greatest-sales-deck-ive-ever-seen-4f4ef3391ba0) | Gifts and proof are here. The promised land is not |
| "People don't buy products; they buy better versions of themselves." | Samuel Hulick ([features vs benefits](https://www.useronboard.com/features-vs-benefits/)); Kathy Sierra, *Badass* | The page describes the flower. The room lines are the only glimpse of who the visitor becomes |
| Can I picture it? Can I check it? Can nobody else say it? | Harry Dry ([notes](https://www.storyrules.com/lessons-from-copywriting-with-harry-dry/)) | The H1 fails the third test: any deck tool could say it. The protected brand line passes all three |
| Five times as many people read the headline; a story headline puts a person in a moment | David Ogilvy ([quote](https://www.goodreads.com/quotes/191457-on-the-average-five-times-as-many-people-read-the)); John Caples ([the piano ad](https://swiped.co/file/they-laughed-when-i-sat-down-at-the-piano-by-john-caples/)) | No headline holds a person in a moment |
| Empower, don't shame | Jonah Sachs, *Winning the Story Wars* ([article](https://www.fastcompany.com/1679785/empowerment-marketing-advertising-to-humans-as-more-than-just-selfish-machines)) | A guardrail for the fix: the enemy is the lost night, never the visitor's old slides |
| Tie the brand to the moments people buy in | Jenni Romaniuk, Ehrenberg-Bass ([category entry points](http://www.jenniromaniuk.com/blog/2023/1/19/increasing-mental-market-share-by-using-category-entry-points)) | The rooms name places. The moments (the night before, the review that returns) are unnamed |
| People remember the peak and the end | Daniel Kahneman ([peak-end rule](https://en.wikipedia.org/wiki/Peak%E2%80%93end_rule)) | The peak is in the first screen; the end is a link to the licenses |
| Clarity, then relevance, then value, then difference; test with real readers | Peep Laja ([message layers](https://wynter.com/post/b2b-message-layers-framework-wynter)); Joanna Wiebe ([review mining](https://copyhackers.com/2014/10/amazon-review-mining/)) | The page has had one cold reader. Its words should come from five |

## 10. Limits

- **No independent review when written.** The session that wrote this audit could not start
  reviewer agents. The plan's slice 1 runs the review panel; its findings are recorded in the plan,
  §16.
- **No visitor data** exists to check any of this against.
- **Counts are patterns.** §5.2's sentence rows are directional; its zero rows are exact.
- **UNVERIFIED:** a real phone; WebKit and Gecko; production's automatic welcome card; the "one man in
  twelve" figure against a primary source (the principles state it; I found it attributed to the
  National Eye Institute but not on the page I fetched); real PowerPoint opening the editable export
  (already open since October).

## 11. Re-derive it

```sh
# The build and the server (this repo's own install)
npm ci && (cd docs && npm ci && npm run build && node scripts/preview-e2e.mjs &)
# The live page is this build
curl -sL https://lattice.style/ | sha256sum; sha256sum docs/dist/index.html
# Screens and page metrics; the sketch's frames; H1 lines; words in the first screen
NODE_PATH=$PWD/node_modules node engineering/decisions/2026-12-04-home-story/tools/capture.js
NODE_PATH=$PWD/node_modules node engineering/decisions/2026-12-04-home-story/tools/diag.js         # step-2 number, pointer path
NODE_PATH=$PWD/node_modules node engineering/decisions/2026-12-04-home-story/tools/h1.js           # H1 line count by width
NODE_PATH=$PWD/node_modules node engineering/decisions/2026-12-04-home-story/tools/firstscreen.js  # words before the sketch
# The copy counts
python3 engineering/decisions/2026-12-04-home-story/tools/copy_metrics.py
```

The scripts write to `/workspace/audit-shots` and read `/workspace/lattice`; change the two paths at the top
of each to run them elsewhere. They use Puppeteer, as the audit did; the prototype that follows
(`tools/prototype.mjs`) uses Playwright.
