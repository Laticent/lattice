---
status: proposed
summary: >
  Audit of the 204 documentation pages behind the home page, and a plan to rebuild them around what the reader
  came to do. Measured on a local production build of c813e83 at seven widths; the home page itself is out of
  scope. No page says who it is for. The pages are sorted by artifact across five page shells, and the reader the
  home page now invites in, a non-technical author in the Studio, has no path: the four Introduction pages never
  name the Studio, 17 Studio lessons are linked from no page, and "Next" leads into the command line. Live slides are framed three ways with three sets of buttons; on a phone their text is 5 px
  and cannot be enlarged; 91 pages switch from slide to source with a 350 ms 3D flip. The page frame itself is sound
  from 390 to 1920 px. Proposes four reader paths and two shelves, one page contract built from the catalog's Learn
  pages, one live-slide frame built from LiveFrame and CraftLab, motion and device rules, and nine slices. Records
  two defects found on the way: body text falls back to a system face in Chromium, and the top bar marks the wrong
  section, or none, on 41 pages.
---

# Docs audit: meet the reader

*2026-12-04 · a proposal; nothing is built · scope: every page behind the home page · builds on
`2026-12-02-home-redesign.md` and `2026-10-28-home-positioning-audit.md` · the figures, the page census and the
scripts are in `2026-12-04-docs-reader-audit/`*

## 1. The answer first

The home page now tells one story: you tell it, Lattice designs it, and you pick the room you present to. Click
**Docs** and the story stops. The 204 pages behind the home page are sorted by what Lattice is made of (guides,
components, libraries, plugins, specifications), drawn in five different page shells, and written for a reader
nobody named. The person the home page invites in, an author with a deck due and no wish to learn Markdown, finds a
hub that talks about Markdown, PDF and `git diff`, a "Getting started" that opens with `git clone`, and no page
about the Studio.

The material is good. Two pieces of it are already the answer. The **Principles** page names a frustration in every
section and removes it. The **library pages** show first (a live demo) and tell second (a Learn page in one fixed
order). The plan makes those two the rule everywhere, and puts every page on a path a reader can follow.

![Figure 1. Eight numbers from the census.](2026-12-04-docs-reader-audit/fig-01-by-the-numbers.png)

**Your questions, answered.**

| You asked | Answer | Where |
|---|---|---|
| Who is the audience? | Six readers, best named by what they came to do: make a deck, write in Markdown, make it yours, build with code, decide if it fits, and the AI assistant that reads for one of the other five. You named the first four. | §4 |
| Are we serving them? | The AI assistant fully. The developer well. The designer and the Markdown writer partly. The non-technical author and the evaluator least. | Figure 3 |
| Is there discipline in how we present information? | Inside one shell, yes: the 29 Learn pages share one order, held by a test. Across shells, no: five H1 sizes, five reading sizes, eight names for "where next", three footers, two phone menus. | §5.3, §5.7 |
| Do we show real slides the same way, with the same actions? | No. Three frames, three sets of buttons, three slide sizes on one laptop. The best frame, the home page's, is on no docs page. | §5.4 |
| The flip animation? | It is on 91 pages and should go. Lattice's own introduction says it has "no spinning transitions". Two more animations, on the concept page, fail the same tests. | §5.5 |
| Desktop, laptop and mobile? | The page frame is sound: one page of 206 scrolls sideways between 390 and 1920 px, by 3 px. What sits inside the frame is not: slide text is 5 px on a phone and 7.7 px on a tablet in the docs labs, with no way to enlarge it, and lines run 81 to 108 characters on a laptop against Lattice's own rule of 45 to 75. | §5.6 |
| Should every concept have a page? | A concept earns a page when you can name its reader, the moment they meet it, and what they can do after reading. Today some concepts have six pages in two shells and the Studio's have none. | §5.10, §6.8 |

**What to protect** (§5.11): Principles and The story; the libraries' demo-and-Learn pair and its fixed order; the
hubs' "Use it when" line; the Craft labs and their "Try this" line; the status-and-labels track and its cheat
sheets; the voice of the FAQ; the agent pack; the page frame that already holds at every width.

**The plan, in five moves** (§6).

1. **Name the reader on every page.** Four paths (Make a deck, Write in Markdown, Make it yours, Build with code)
   and two shelves (Look it up, Why Lattice). The Docs front door asks one question: what did you come to do?
2. **One page contract.** Every page opens the same way (who it is for, the promise, what you leave with), shows
   before it tells, gives one thing to try, and closes on one next step. Six page kinds, each with a fixed spine and
   a free middle. A test holds it, the way `catalog.test.ts` holds the Learn pages today.
3. **One live-slide frame.** The home page's frame, CraftLab's slide-beside-source and the Specimen's variants
   become one component with one row of verbs. The flip goes.
4. **Give the Studio author a path.** About six pages, built from the 17 lessons, the FAQ and the September
   audit's backlog.
5. **Hold the docs to the deck standard.** Titles that make the point, lines of 45 to 75 characters, motion only
   when the reader starts it, every route checked at five widths, counts derived instead of typed.

**The size of it.** Of the 204 pages, 102 keep their words as they are, 91 change only because one shared frame
changes under them, 11 need their words reworked, and about a dozen are new (Appendix A).

**Two defects found on the way, worth fixing before any of this.** In Chromium, body text on every docs page tested
renders in the fallback face (Arial or Helvetica on a reader's machine), because the 400 and 700 weights of Outfit
are files no page preloads (§5.9). And the top bar marks the wrong section, or none, on 41 pages (§5.3).

**What this audit is not.** It is not a reader study. The site carries no analytics and no outside reader was asked.
The reader model in §4 comes from what the repository already says about its audiences. The plan's last slice is
five cold reads, one per path.

## 2. Scope and method

**Scope.** Every reader-facing page except the home page. The Studio and the Playground count only as places a
docs page sends the reader.

**Surface.** A local production build of `main` at `c813e83` (2026-12-03): `npm install`, then
`cd docs && npm install && npm run build` (exit 0, 216 pages), served by `docs/scripts/preview-e2e.mjs` on
`http://localhost:4321`. Not the deployed site.

**Census.** Playwright 1.65.1's Chromium (build 1255) loaded 206 pages, the 204 plus the two apps, at 1920 × 1080,
1440 × 900, 1280 × 800, 1024 × 768, 820 × 1180, 390 × 844 and 320 × 568. Playwright's WebKit loaded them at 390 and
820. That is 1,854 page loads, with no load failure and no console error. Each load recorded the page's width
against its window, every box that scrolls sideways, text sizes, link targets, line length, slide frames, headings,
the top bar's current item and the page's links.

**Fonts.** For layout measures and screenshots the audit forced the web fonts to load (it rewrote
`font-display: optional` to `swap` in flight), so the layout findings describe the designed page. §5.9 measures a
first visit without that change.

**Static counts.** Links, the search index and page structure were read from the built HTML in `docs/dist/`.

**Motion.** Reviewed against the skills at `github.com/emilkowalski/skills` (commit `f2a50de`, MIT), the source the
home redesign used for its motion rules: `review-animations` (ten standards), `remove-animations` (the gate),
`improve-animations` (the audit categories), `choreograph`, `animation-vocabulary`, and for devices `break-ui`,
`mobile-native` and `fix-layout-shift`. The audit uses their values and copies no text. Appendix D maps each
skill to where it is used.

**Reading ease.** A Flesch–Kincaid grade on each page's prose, with code and tables removed. It is a rough
instrument, used here only to compare groups of pages.

**Not verified** (HARD RULE #23).

- A real phone, tablet or Windows machine. Every "phone" and "tablet" number is Chromium or WebKit at that window
  size.
- Font rendering in Safari and Firefox beyond a width comparison (§5.9).
- Dark mode and the 17 other palettes. Every screenshot is the default palette, light.
- Accessibility beyond page structure. The axe gate and the accessibility desk own that.
- Whether `@laticent/lattice` is on the public npm registry. The sandbox's registry answered 404, which does not
  settle it.
- What any reader does. See §4.4.

## 3. What exists

204 pages and about 241,000 words, in five page shells.

| Group | Pages | Words | Shell | What a page is |
|---|---:|---:|---|---|
| Docs (the sidebar) | 61 | 89,000 | Starlight | Prose, some with a live lab |
| Layouts ("Components") | 81 | 102,000 | Its own: search and a tree on the left | An index and 80 generated layout pages |
| Libraries | 37 | 31,000 | Catalog; each demo stands alone | A hub, 18 demos, 18 Learn pages |
| Plugins | 23 | 14,000 | Catalog | A hub, 11 demos, 11 Learn pages |
| Features, Comparison | 2 | 4,600 | Their own | A capability table; a long argument |

The build also writes 21 redirect pages, 10 utility pages (404, offline, gift, prototypes, two tour pages), the
home page and the two apps. None of those is in scope.

The docs sidebar holds 61 pages in nine groups, all open: Introduction (4), Get started (1), Guides (5),
Typography (3), Inline elements (9), Reference (8), Craft (25), The model (2), Specification (4).

![Figure 2. One page of each type at 1440 px. Five shells: the docs (rows 1 to 3), the layouts (index and page), the catalog (hubs, Learn, plugin demo), a library demo with no site header, and Features and Comparison.](2026-12-04-docs-reader-audit/fig-02-page-types-1440.jpg)

## 4. Who reads the docs

### 4.1 What the repository already says

Nobody has written down who the docs are for. The repository answers the question in six other places, and the
answers agree more than they differ.

| Source | What it says about readers |
|---|---|
| Your brief for this audit | Non-technical people, technical people, developers, designers. |
| The Studio's dial (`2026-07-17-studio-persona-dial.md`) | Three people, one Studio: a newcomer who is not technical (Read), a familiar author who wants "to write Markdown and see slides" (Write), an expert (Craft). The stops are "named for what you do, not who you are, so no stop reads as a rank". |
| The home page (`2026-12-02-home-redesign.md` §4) | Six rooms a deck is presented to, plus "I build with code". Every room's button opens the Studio. |
| The concept map (`/model/concepts/`) | Each of the four axes has an owner: deck authors, layout designers, engine maintainers, theme designers. |
| "What is Lattice?" (`/introduction/`, "What changes for…") | Authors, brand and design, architects, and "InfoSec, risk, and procurement". |
| The agent pack (`/llms.txt`, `/agents/`) | AI agents: "Start here, under 1,500 tokens." |

Two things follow. First, the readers differ by **what they came to do**, not by the room they present to: a
chief of staff and a lecturer follow the same steps in the Studio. Second, the product already names its stops with
verbs. The docs should use the same kind of word.

### 4.2 Six readers

| Reader | Came to | The frustration to remove | The worry to answer | Reads today |
|---|---|---|---|---|
| **Make a deck.** The author who does not code: a chief of staff, a sales lead, a program officer, a teacher. *You named this reader.* | Turn what they know into a deck that looks finished, present it, send a PDF or a PowerPoint. | The night before the meeting, spent fighting text boxes. | "Where is my deck kept? Can I get a PowerPoint? Does an AI change my words? Do I need Markdown?" | The FAQ. A Studio lesson, if they type the right word into search. |
| **Write in Markdown.** The technical author: an engineer, an analyst, an academic, someone coming from Marp, Slidev or Beamer. *You named this reader.* | Learn the few rules, pick the right layout, check the deck, render it in a build, keep it in version control. | Slides that drift, in a binary file nobody can review. | "How much is there to learn? Am I locked in?" | Getting started, Authoring decks, the layout pages, the inline guides and cheat sheets, the command-line guide. |
| **Make it yours.** The designer or brand owner. *You named this reader.* | Put the brand's colors and type in once. Build a theme, a finish or a layout. | Policing every deck for the wrong blue. | "Will it stay accessible? Do I have to write code?" | Themes and palettes, Typography, the three Craft tracks, the glossary. |
| **Build with code.** The developer: lifting one library, writing a plugin, implementing the format, wiring an agent. *You named this reader.* | Get one part running in their own app. | Rebuilding audio, captions, undo or lint from scratch. | "What does it depend on? What is the license? Is the format stable?" | Library demos and Learn pages, the specifications, the README on GitHub. |
| **Decide if it fits.** The evaluator: a team lead, a brand gatekeeper, IT and security. *Added: "What is Lattice?" already writes to them.* | Decide whether a team should adopt it. | Reading three pages to find one answer about privacy or licenses. | "What can't it do? Who can see our decks?" | What is Lattice?, Comparison, Features, Privacy, the FAQ. |
| **Read it for someone.** The AI assistant asked to write or check a deck. *Added: the site already ships a pack for it.* | The rules in few tokens, one file per layout, a checker it can run. | Loading 95,000 tokens to pick one layout. | Whether what it read matches the engine. | `llms.txt`, the agent pack, the Markdown copy of every page. |

The last row is there for a reason beyond completeness. **The agent pack is the best documentation on the site,
judged by the standard this audit applies to the rest.** It is sorted by job ("Write a deck", "Render and check").
It says who each file is for ("For a small model: 19 layouts in one self-contained file, for a 4k-token context").
It budgets for its reader's attention ("under 1,500 tokens"). It says what to read next. The plan asks for the
same care for people.

### 4.3 Are we serving them?

![Figure 3. Six readers against the six questions a reader asks. Ratings are the auditor's judgment from the evidence in §5.](2026-12-04-docs-reader-audit/fig-03-who-the-docs-serve.png)

- **Make a deck: not served.** The Docs door describes Markdown and PDF. The four Introduction pages never name the
  Studio. No page teaches it. Following "Next" from the first page leads through "Getting started" (`git clone`)
  to the command line.
- **Write in Markdown: served, with friction.** This reader has the most pages. Their main guide is one
  18-minute page that also carries Studio menus and notes for AI agents. Site search cannot find a layout by
  name. Layout pages hide the slide while you edit its source.
- **Make it yours: served once found.** The three Craft tracks are the strongest teaching on the site. They sit
  in the seventh sidebar group, below the sidebar's fold on a laptop, and the hub tells a designer up front that
  "all three tracks assume a checkout and a terminal" while the no-code route is the last section of the page.
- **Build with code: served.** Every library has a live demo and a Learn page. The reference then leaves the site
  for GitHub (107 links from Learn pages), and none of these pages is in site search.
- **Decide if it fits: partly.** Comparison is candid, down to "When Lattice is the wrong tool". "What is
  Lattice?" still describes two ways to use it, a terminal and a desktop app "under active development", and
  Features still says "No GUI". Trust facts sit on four pages.
- **The AI assistant: served.**

### 4.4 What we do not know

The site carries no analytics (checked: no tracking script in any built page), and GitHub Pages gives no access
log. So nobody knows which pages are read, where readers arrive, or where they give up. The only reader signals
are the feedback sheet, which opens a GitHub issue, and one cold reader's notes on the old home page (#3763). The
six readers above are a model from the repository's own statements. The relative size of each group is unknown.
§7 slice 8 and §8 decision 7 say how to find out without tracking anyone.

## 5. Findings

Each finding says what is wrong, the evidence, who it hurts and its priority in the repository's own words
(high, medium, low).

### 5.1 No page says who it is for, and the front door predates the Studio *(high)*

- The home page's main button is "Start a deck, free", and 11 of the 27 links in its main content open the Studio.
- **Docs** in the top bar opens `/overview/`. Its first sentence: "Lattice turns a plain Markdown file into a
  boardroom-ready slide deck". Its six cards: Text in, PDF out · One palette, every deck · Themed diagrams ·
  Version control · Accessible by default · No service, no account. Its "Where to go next" cards reach four of the
  nine sidebar groups. It does not mention the Studio, the FAQ, Typography, the libraries or the plugins.
- The Studio is named **0 times** on Overview, What is Lattice?, Principles and The story. "What is Lattice?" ends
  with "Two ways to use it": a terminal, and a desktop app "under active development".
- "Getting started" opens with `git clone` and Node 22.17. The command-line guide two pages later installs with
  `npm install @laticent/lattice` "or clone the repository". Two pages, two install stories.
- The pages a newcomer meets first are the hardest to read. Of the 61 docs pages only the LFM specification
  scores harder than "Getting started" (grade 8.4, level with the concept map). The FAQ, added with the home
  redesign (#3765) for the same newcomer, scores 4.9.
- The pager runs one line through all 61 pages for every reader: Overview → What is Lattice? → Principles → The
  story → Getting started → Authoring decks → Deck settings → Themes → the command line → Writing a code package.
- On a 1440 × 900 laptop the sidebar shows 22 of its 61 links before it scrolls. Reference, Craft, The model and
  Specification start below that line.
- No page carries a line saying who it is for. A few say it in passing, and they are the best openings on the
  site: the Craft hub ("if you want the deck in your brand's colors") and Understanding LFM ("Just want to write
  decks? … Building tooling?").

**Who it hurts.** Every reader pays for the missing sentence. The non-technical author pays most, because the
first three screens tell them the docs are for someone else.

### 5.2 The reader the home page invites in has no path *(high)*

- The Studio is named on 56 of the 104 docs and catalog pages, always in passing. No page is about it. The
  sidebar has no group for it.
- **Compose**, the Studio's default editor and the one the home page demonstrates, is named on 4 pages. The
  Coach is named on 4.
- The Studio ships **17 lessons**, each phrased as the learner's question: "How do I present?", "How do I get a
  PowerPoint file?", "How do I check my deck?". Each has a link (`/studio/?lesson=…`). **No docs page links
  one.** A reader finds a lesson only by typing a matching word into the search box.
- `design/skills/studio.md` is a 3,100-word guide to the Studio: where everything is, which key does what, where
  decks are kept, what the chat can do. It is written for AI agents and published in the agent pack. People do
  not get it.
- This gap is known. `followups.d/2348-p1-author-reference-docs.md` (recorded 2026-09-24) lists eight groups of
  shipped features no page teaches, among them speaker notes, presenting, exporting and sharing, and ends: "A
  Studio user guide (editing, Coach, Present, Share) is a separate PR after this one."
- Where a docs page hands the reader on to try something, it sends them to the Playground on 95 pages and to the
  Studio on 5.
- The exception is the FAQ. It answers this reader's real questions in plain words, and it is the one docs page
  the home page links for them.

**Who it hurts.** The reader the home page was rebuilt for.

### 5.3 Five shells, and the seams show *(high for search, medium for the rest)*

| | Docs | Layouts | Catalog hubs and Learn | Library demo | Features, Comparison |
|---|---|---|---|---|---|
| Pages | 61 | 81 | 42 (with plugin demos) | 18 | 2 |
| H1 at 1440 px | 42 px | 40 px (index 44) | 60 px (plugin demo 44) | 40 px | 52 and 60 px |
| Size most text is set in | 16 px | 16 px | 17 px (hubs 15, plugin demo 14) | 12 to 13 px | 14 px |
| Column | 720 px | 880 px | 800 px | 681 px | 1,132 px |
| Characters per line | 81 to 92 | 108 | 82 | 84 | 103 |
| Left navigation | Sidebar | Search and tree | None | None | None |
| "On this page" | Yes | No | Learn pages only | No | No |
| Site header | Yes | Yes | Yes | **No** | Yes |
| Footer | Previous and Next only | None | 8 links | None | 10 links |
| Phone menu | Full-screen list | Side sheet | Side sheet | None | Side sheet |
| In site search | Yes | No | No | No | No |

**The top bar marks the wrong place on 41 pages.** Of the 61 docs pages, 28 mark "Docs", 27 mark nothing (Craft,
Typography, Reference, FAQ, Privacy) and 6 mark "Components" (the Craft pages about components). All 8 layout
pages under `/components/comparison/` mark both "Components" and "Comparison". Cause: `docs/src/lib/nav.mjs:40`
lists eight path words for Docs and omits `craft`, `typography`, `reference`, `faq` and `privacy`; and
`isCurrent` (`nav.mjs:168`) tests `pathname.includes('/' + seg)`, so `/craft/components/…` matches "components"
and `/components/comparison/…` matches "comparison".

**Site search finds 61 of the 204 pages.** The search index (`docs/dist/pagefind/pagefind-entry.json`) holds 61
pages, the Starlight ones, because only they carry `data-pagefind-body`. Typed into the search box on the built
site:

| Query | First results | Missing |
|---|---|---|
| `verdict-grid` | Upgrading an older deck · Marks in layouts · The six answers | The verdict-grid layout page |
| `waterfall` | LTT 1.0, the timing-track specification | The waterfall layout page |
| `karaoke captions` | LFM 1.0, the specification | Cadenza, whose hub card says "karaoke-style captions" |
| `KaTeX` | What is Lattice? · LFM 1.0 | The Math plugin's pages |
| `present` | A lesson: "How do I present?", then five docs pages | A page about presenting (none exists) |

![Figure 4. Three searches on the built site. None returns the page the reader wants.](2026-12-04-docs-reader-audit/fig-04-search.jpg)

**Two phone menus.** The docs shell opens a full-screen list with the 61 pages under it. Every other shell opens
a side sheet with a line under each destination and the theme controls. Figure 5 also shows the double mark.

![Figure 5. The phone menu in three shells at 390 px. Middle: "Components" and "Comparison" are both marked current.](2026-12-04-docs-reader-audit/fig-05-phone-menus.jpg)

**Three words on one screen.** The layouts index is reached from a top-bar item named "Components", opens with
the H1 "Every layout, one click from a live preview", and continues "80 components". It carries three search
boxes with three scopes: the docs search in the header, which does not search layouts, and two layout searches.

**By design, and kept:** the 18 library demos stand alone with no site header, because "standing alone is part
of what it demonstrates" (`CatalogLayout.astro`). The audit records the cost (a reader there has only the
breadcrumb) and does not propose to change it.

### 5.4 Three frames for a live slide, three sets of buttons *(high)*

A live slide is the site's best proof. It is shown three ways.

| | Specimen | CraftLab | LiveFrame |
|---|---|---|---|
| Where | 80 layout pages, 11 plugin demos | 30 docs pages | The home page only (8 frames) |
| Says what the slide is | No | A label | A title and one fact |
| Slide and source together | **No**: one or the other | Yes, source under the slide | No source |
| Editing | Yes, with the slide hidden | Yes, the slide repaints as you type | No |
| Expand | No | No | **Yes**: button or tap, pinch zoom to 4× |
| Reset | Always shown and always live. The script means to hide it until an edit; its `hidden` attribute loses to the stylesheet | Always there, dimmed until an edit, by design | n/a |
| Light and dark | No | Yes, on most labs | n/a |
| Variants | Yes (chips) | No | No |
| An exercise | No | Yes ("Try this") | No |
| Hand-off | "Open in Playground", "Explore in Playground" | None | "Start a deck in the Studio" |
| Switching panels | A 350 ms 3D flip | Instant | n/a |

![Figure 6. Four pages that each pair a live slide with an explanation, built four ways: a layout page, a plugin demo, a plugin Learn page and a Craft page.](2026-12-04-docs-reader-audit/fig-06-four-ways-to-show-a-slide.jpg)

**One laptop, three slide sizes.** At 1440 px the same 1,280 px slide is drawn 694 px wide in a docs lab, 846 px
on a layout page and 1,098 px on a plugin demo.

**On a phone no docs slide can be read.** At 390 px the slide is 308 to 332 px wide and most of its words reach
the reader at about 5 px. On a tablet at 820 px the docs shell keeps its sidebar, so a lab's slide is 462 px wide
and its words are 7.7 px. No docs frame can be expanded. The home page's can.

![Figure 7. Slide width and the size of its words, by frame and window. Measured inside the slide frame.](2026-12-04-docs-reader-audit/fig-07-slide-sizes.png)

**Switching from Preview to Edit moves the page.** Measured with motion off on eight pages: the frame gets 48 to
492 px shorter at 1440 px, so everything below jumps up, and 46 to 737 px taller at 390 px, so everything below
jumps down (Appendix B4). And once the source is open the slide is gone: the reader edits blind, then switches
back to look. The Craft labs show the right loop, slide above and source below.

**62 pages show nothing.** No slide, no demo, no picture: text, code and tables only. Among them are all six
pages a newcomer meets first: Overview, What is Lattice?, Principles, The story, Getting started and Authoring
decks. The home positioning audit's third claim was "Show, don't tell". The docs' front rooms tell.

### 5.5 Motion: the flip, and two more *(medium; the flip is your call and already made)*

"What is Lattice?" says of the product: "It has no fly-ins, no spinning transitions and no per-object animation
timeline. What moves is there to carry meaning." The docs do not hold themselves to it.

**The flip.** On all 91 Specimen pages, Preview ⇄ Edit rotates the whole stage in 3D: `rotateY(0 → 90° → 0)` over
350 ms with `ease-in-out` under `perspective: 2200px` (`docs/src/styles/components.css:107, 216–229`), and
JavaScript swaps the content at the midpoint with a timer (`docs/src/playground/specimen.js:21, 157–174`). No
decision note asks for it. Against the review standards:

| Standard | The flip | Verdict |
|---|---|---|
| Justified motion | A slide and its source are not two sides of one card. The turn explains nothing and hides both for a third of a second. | Fails |
| Frequency | A tab switch on a reference page, pressed again and again. The gate's rule for tab switches is "delete". | Fails |
| Under 300 ms | 350 ms. | Fails |
| Easing | `ease-in-out` on what is an exit and an entrance. | Fails |
| Interruptible | Keyframes and two timers. A second press during the turn is ignored or swaps the content mid-turn; it cannot reverse. The editor waits 175 ms for focus. | Fails |
| Cohesion | The only 3D motion in the docs. Every other switch on the site is instant, by decision (home redesign §4, §8). | Fails |
| Reduced motion | Honored: the swap is instant. | Passes |

The reduced-motion path is the fix. It already exists and already works.

![Figure 8. The flip, caught 105 ms in. The slide and its text are skewed in 3D on the way to a text editor.](2026-12-04-docs-reader-audit/fig-08-the-flip.jpg)

**The concept page.** `/model/concepts/` opens with a 3D sequence tied to the scroll bar
(`ConceptWalkthrough.astro`). The sequence is 3,060 px tall at 1440 px, about three and a half screens, and for
the first third of it the stage holds nine labels and little else; on a phone those labels are 5 to 7 px. The
first sentence of explanation comes after it. At its start it also turns by itself, on a frame loop that never
stops running (`ConceptWalkthrough.astro:297`), and the second 3D graph further down does the same
(`ConceptGraph.astro:207`).
Explaining is a valid reason to animate. Holding the text back until the reader has scrolled through an animation
is not. The home redesign set the rule for its own page: "No scroll reveals anywhere."

![Figure 9. The concept page at six scroll positions. The slide appears after about 1,500 px of scrolling.](2026-12-04-docs-reader-audit/fig-09-concept-page-scroll.jpg)

**Smaller items.**

| Where | What | Verdict | Why |
|---|---|---|---|
| `catalog.css:178, 271` | Hub cards and buttons lift 1 to 2 px on hover. No hover gate, no reduced-motion rule, no press state. | Reduce to the border change; gate hover to a real mouse; add a press state | On touch a tap leaves the card lifted. The home page gates hover and adds press feedback. |
| `ui/dialog.tsx:58` through `CommandDialog` | The search palette opens and closes with a 200 ms fade and zoom. | Remove for the palette only | It opens from a keyboard shortcut. The standard for that is no animation. The dialog is shared with the Studio, so scope the change to the palette. |
| `ui/sheet.tsx:51` | The phone menu slides in over 500 ms with `ease-in-out`. | Keep the slide; tuning the curve is a separate card | A drawer may take up to 500 ms. Shared with the Studio. |
| `landing.css:387` | The slide skeleton pulses while a slide renders. | Keep | A loading state; stops when the slide paints; off under reduced motion. |
| `landing.css:424–427` | The consent strip for a plugin's code flashes twice. | Keep | Rare, purposeful, stops by itself. |
| `pages/libraries/filo/index.astro:112` | The Filo demo flashes a change. | Keep | The motion is the demo's subject. |

### 5.6 Devices: the frame is sound, what sits inside it is not *(medium; slide legibility is high)*

**Good news first, with numbers.** Pages wider than their window, out of 206:

| Window | 1920 | 1440 | 1280 | 1024 | 820 | 390 | 320 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chromium | 0 | 0 | 0 | 0 | 0 | 1 (3 px) | 6 |
| WebKit | | | | | 0 | 0 | |

The one page at 390 is `/components/chart/heatmap/`. The six at 320 are `/components/` (15 px),
`/components/chart/heatmap/` (74), `/components/chart/quadrant/` (8), `/libraries/segno-languages/learn/` (6),
`/libraries/vetrina/` (43) and `/plugins/` (12). The existing overflow guard (`docs/scripts/check-overflow.mjs`)
checks five named cases at four widths; this sweep is the first over every route.

![Figure 10. The same 18 page types at 390 px. The frame holds everywhere.](2026-12-04-docs-reader-audit/fig-10-page-types-390.jpg)

**What a reader on a phone or a tablet still meets.**

| What | Measured | Where |
|---|---|---|
| Slides too small to read | About 5 px text at 390; 7.7 px in docs labs at 820; no Expand | All 121 pages with a live slide (§5.4) |
| The tablet squeeze | At 820 the docs shell keeps its sidebar and leaves a 488 px column; the layouts shell folds its tree away and gives the slide 750 px | 61 docs pages |
| Lines too long on a laptop | 81 to 108 characters at 1440, against 45 to 75 in Lattice's own "Typography anywhere" checklist | Every shell |
| Tables that hide their right edge | 54 pages have a table that scrolls sideways inside the page at 390 px, with no cue | Already logged: `followups.d/3593-p3-docs-tables-clip-narrow.md` |
| Text under 12 px | 143 of 204 pages: every page outside the docs shell. 11 px labels and facts, 9 to 10.5 px tags, and 5 to 7 px labels on the concept map at 390 | Layouts, catalog, demos, the model pages |
| Long pages | Median 6.9 phone screens. The Diagnostics specification is 84, the front-matter reference 35, Authoring decks 24 | Docs |
| Small breadcrumbs | 18 to 22 px tall on a phone; the home redesign set 44 px for touch | Layouts, catalog, library demos |

![Figure 11. At 820 px. Left two: a docs lab squeezed beside the sidebar. Right two: the layouts and catalog shells give the slide the full width.](2026-12-04-docs-reader-audit/fig-11-tablet-820.jpg)

![Figure 12. Seven full pages at 390 px. Slides are thumbnails; the layout page's slots table wraps to a few words per line.](2026-12-04-docs-reader-audit/fig-12-phone-full-pages.jpg)

### 5.7 Every page opens and closes its own way *(medium)*

**Openings.** A Learn page opens with a kicker, a name, a promise, two sentences and a row of facts. A docs page
opens with a noun: "Overview", "Getting started", "Authoring decks", "Deck settings", "Switches", "Privacy". The
hubs open with a claim: "18 small libraries, each for one job." Lattice's own Typography page teaches the rule
the docs break: "Let the title make the point."

**Closings.** The site has eight names for the last section of a page, and 43 pages have none.

| Name | Pages |
|---|---:|
| Related | 79 |
| Next | 29 |
| Go deeper | 29 |
| More plugins | 11 |
| Where to go next | 8 |
| What to read next | 3 |
| Learn more | 1 |
| Still stuck | 1 |
| (none) | 43 |

**The pager.** Previous and Next follow the sidebar's order, so they cross from one subject to another: after
"Questions and answers" comes "Privacy", then "Make it yours"; after "Typography anywhere" comes "Things you put
in a line".

**The model is already here.** The 29 Learn pages share one order (the problem, the idea, how to use it, where
else it fits, how Lattice uses it, what it does not do, go deeper), and `catalog.test.ts` fails the build when a
page breaks it. The 80 layout pages share another, generated from their manifests. Inside those two families,
moving from page to page already feels familiar.

### 5.8 Words: two vocabularies, typed counts, facts that aged *(medium)*

- **Two words for one thing.** "Component" appears 355 times and "layout" 303 times across the docs and catalog
  pages; "theme" 359 times and "palette" 198. The glossary settles it by listing both: "Theme: one CSS file of
  colors. Also called a palette." The home page chose "layouts" for visitors. The top bar says "Components".
- **Four words with three meanings each.** The Craft glossary lists them itself: canvas, layer, axis, mark.
- **Counts are typed by hand in prose and derived on generated pages.** The layout catalog is "sixty-one" on four
  Craft pages, "more than seventy" on What is Lattice?, and 80 on the layouts index, Features and the home page,
  which count the manifests at build time. Buckets are "fourteen" on two pages and "thirteen" in the glossary.
- **Facts that aged** sit on pages with no named reader: "Two ways to use it" (§5.1); "No GUI, no proprietary
  file" on Features, which the Studio's Compose editor has since made untrue.
- **The voice is right where it is recent.** The FAQ, Typography and the plugin demos read at grade 4 to 6. The
  six entry pages read at 6 to 8 (Appendix B5).

### 5.9 Defect: in Chromium, the docs' body text renders in the fallback face *(high; its own card)*

This is not a design finding. It is a defect, and it touches the first impression of every page.

- `docs/src/styles/fonts.css` sets `font-display: optional` on every face. The file's own note says what that
  means: a page that does not preload a face "never reaches its own typeface on a first visit at all".
- `FontPreloads.astro` preloads three files and says three are enough because "every Outfit weight" is the same
  file. That is no longer true. `outfit-300`, `-500` and `-600` are one file (32,292 bytes). **`outfit-400.woff2`
  (14,032 bytes) and `outfit-700.woff2` (14,060 bytes) are different files** (different md5), and the build
  emits three Outfit files. Weight 400 is the body text. Weight 700 is bold. Neither is preloaded on any page.
- Catalog hubs and Learn pages preload nothing: `CatalogLayout.astro:42` mounts the preloads only when the page
  has a specimen. Features has its own head and no preloads. That is 32 pages.
- **Measured** in two Chromium builds with the browser's own report of the font it used
  (`CSS.getPlatformFontsForNode`), on a first visit to the built site, twice:

| Page | Preloads | Body text | H1 |
|---|---:|---|---|
| `/overview/`, `/getting-started/`, `/principles/`, `/guides/authoring/` | 3 | **Fallback** | Playfair |
| `/components/comparison/verdict-grid/`, `/plugins/math/` | 3 | **Fallback** | Playfair |
| `/libraries/`, `/plugins/`, `/libraries/suono/learn/`, `/plugins/math/learn/` | 0 | **Fallback** | **Fallback** |
| `/features/` | 0 | **Fallback** | **Fallback** |

  On a reload the docs pages still painted their body text in the fallback. On a reader's machine the fallback
  is Arial or Helvetica for Outfit and Times New Roman for Playfair (the `local()` lists in `fonts.css`).
- Firefox and WebKit: a width comparison says the web fonts are applied there. That is an inference, not a
  reading of the font.
- The gate for this, `docs/e2e/font-preload.spec.ts`, checks that two routes carry three preload links. It does
  not check the catalog or Features heads, and it does not check that the face a page paints with is one it
  preloads.
- The same cause reaches the home page. That page is out of scope here; the fix is not.

![Figure 13. Left: a first visit in Chromium, as shipped. Right: the designed page. On the Learn page and Features every face has fallen back.](2026-12-04-docs-reader-audit/fig-13-first-visit-fonts.jpg)

**UNVERIFIED** on a real device and on the deployed site.

### 5.10 Some concepts have six pages, and the Studio's have none *(medium)*

You asked whether every concept should have a page, and who would care. A census of nine concepts:

![Figure 14. Nine concepts against the four faces a concept can have. Green: a page exists. Amber: it exists somewhere a reader will not find it. Red: nothing.](2026-12-04-docs-reader-audit/fig-14-concept-faces.png)

- **Over-covered and split.** Sparks has four pages in two shells: a demo and a Learn page in the catalog, a
  guide and a cheat sheet in the docs. Status marks have six. Each page is good. Nothing tells the reader the
  four are one subject, and the two shells do not share a tab bar.
- **Uncovered.** Compose, Present, Share and the Coach are what the home page sells. They have lessons no page
  links, and one FAQ answer between them.
- **Covered for nobody in particular.** The concept map explains the four-axis model in the engine's terms
  ("a Frame carves the slide into Cells") and says it "mirrors the in-repo design doc". It is a maintainer's page
  on a reader's site. The same model, told for a reader, is Principle 1: "A slide is four decisions, not one."

### 5.11 What is good, and should be protected

- **Principles and The story.** Twelve convictions, each one a frustration named and removed: "the deck that
  reflows the night before the meeting". This is the voice for the whole site.
- **The libraries.** A hub that opens with a claim, cards that say "Use it when…", a demo, then a Learn page in
  one order that a test holds. This is the structure for the whole site.

![Figure 15. The 18 library demos. Each is hand-built and each follows the same rhythm.](2026-12-04-docs-reader-audit/fig-15-library-demos.jpg)

- **The Craft labs.** Slide above, source below, one "Try this" line, a Reset that is always there. This is the
  loop for every live slide.
- **The Craft hub's opening**: who each track is for, what you need before you start, how to read the pages, and
  what to do if you would rather click than type.
- **The status-and-labels track and the cheat sheets.** A learning track read in order, with its lookup page
  kept apart.
- **Understanding LFM.** One subject in two registers: "the gentle tour" and "the exact, lawyer-proof rules",
  with a close that routes three readers three ways.
- **The FAQ.** Plain words, the reader's own questions, grade 5.
- **The agent pack**, for the reasons in §4.2.
- **The page frame.** 206 pages, six widths, one page 3 px over.
- **The gates.** A site whose Learn pages cannot drift out of order is a site that can hold a house style.

## 6. The plan: meet the reader

### 6.1 The idea

The home page asks "Who's in the room?". The docs ask the next question: **"What did you come to do?"** Behind
each answer is a short path of pages. Each page is one scene in the reader's own story, and every scene is told
in the same order: here is your frustration, here is what changes, see it, do it, here is your next step.

That order is not new. It is the Principles page's voice on the library pages' spine. Three rules carry it.

1. **One reader and one job per page.** A page that serves two readers becomes two pages, or one page with two
   doors in.
2. **Show before tell.** The live thing comes before the explanation.
3. **The same first screen, the same last screen, the page's own middle.** Familiar from page to page, without
   every page being the same page.

### 6.2 Four paths and two shelves

![Figure 16. The same pages, sorted by what the reader came to do.](2026-12-04-docs-reader-audit/fig-16-the-map.png)

- **Paths are named with verbs**, as the Studio's dial is, so that no door reads as a rank and nobody has to say
  who they are. The Studio's dial decision rejected a "who are you?" picker as "a self-classification tax at the
  moment of least information". A door that says what you will do does not ask that.
- **A path is read in order.** Its sidebar shows that path's pages, in order, and the two shelves. The pager
  follows the path, not the whole site.
- **A shelf is dipped into.** Look it up holds everything a reader returns to for an exact spelling. Why Lattice
  holds what an evaluator reads once.
- **The catalogs stay where they are.** The layouts, the libraries and the plugins keep their own pages and
  shells. They become steps on a path and entries in site search.
- **No page is deleted, and URLs move only where they must.** A moved page gets a line in the `redirects` map
  in `docs/astro.config.mjs`, as earlier moves did.

![Figure 17. Four paths, scene by scene. Green: the page exists. Amber: it exists and needs rework. Red: new.](2026-12-04-docs-reader-audit/fig-17-reader-paths.png)

**Where the new pages come from.** Almost none starts from a blank file.

| New page | Built from |
|---|---|
| Make a deck: start, pick the right slide, check, present, share | The 17 lessons (each page links its lessons with "Show me in the Studio"); `design/skills/studio.md`; the "Naming", "Sharing" and "Deck setup" sections of Authoring decks; items 3 to 6 of `followups.d/2348-p1`; the home page's slide-jobs picker (`landing/SlideJobs.tsx`) |
| Where your decks live | The FAQ's storage and privacy answers; the Privacy page |
| Write it with an AI assistant · Give Lattice to your AI agent | `/llms.txt` and the agent pack's own README |
| Pick a look | The home page's restyle showcase (`landing/RestyleShowcase.tsx`); the Typography page's two labs |
| Embed the engine | The README's entry-point table and "Embed in a browser" |
| Trust | Privacy; the FAQ's license answer; the InfoSec paragraph of What is Lattice?; the accessibility rows of Features |

### 6.3 The page contract

![Figure 18. The five parts of every page, the question each answers, and where each part is already built.](2026-12-04-docs-reader-audit/fig-18-page-contract.png)

**What a page declares.** Six lines of front matter:

```yaml
path: write          # make | write | yours | build | lookup | why
kind: guide          # start | guide | show | concept | reference | story | hub
promise: Set the whole deck's look once, at the top of the file.
leaveWith: A deck in your theme, size and type
needs: A browser
next: guides/themes  # the next scene on this path
```

Six kinds teach. The seventh value, `hub`, marks a page that only routes (the front door, the Craft hub, the
three catalog hubs): it carries the opening and a list of doors, and no "Next".

**How it reaches the page.** The opening and the close are drawn from those lines by two shared parts, so the
61 docs pages get both without a change to their body. The catalog and layout pages feed the same two parts from
what they already hold: the catalog schema has `promise`, `intro`, `useWhen` and `facts`; the layout manifests
have a description and "when to use". In the docs shell the two parts replace Starlight's page title and its
pagination, the way the site already replaces its header, head and sidebar. (To verify in the build.)

**How it is held.** One test, the size of `catalog.test.ts`: every page declares a path and a kind; the promise
fits 80 characters, as the catalog's does; `next` points at a page that exists; a page on a path shows a live
slide, a demo or a picture in its first screen, or says why not. The six kinds do not all get a fixed list of
headings. Learn pages and layout pages keep the orders they have. A guide's headings are its own.

**How pages stay different.** The contract fixes the first screen and the last. Lattice's editorial rule for
slides says the rest: "claim and deliver", and vary the cadence, because "a deck where every slide opens the same
way reads as monotone" (`design/editorial.md`). A page's title stays a short name for the sidebar and search. Its
promise makes the claim, as "18 small libraries, each for one job." does today.

### 6.4 The kit

Every part exists somewhere on the site today. HARD RULE #15 applies: extend, do not reinvent.

| Part | Exists as | Work | Used on |
|---|---|---|---|
| Page opening | The Learn page's hero in `layouts/LearnPage.astro` | Lift it into a shared part; mount it in the docs shell | Every page |
| Live slide | `landing/LiveFrame.tsx`, `SlideExpandDialog`, `slide-expand-bus.ts`, `lib/preview-zoom.ts`; `craft/CraftLab.tsx`; `Specimen.astro` | One component (§6.5) | The 121 pages with a slide, and new ones |
| Concept tabs | `catalog/CatalogTabs.astro` (Demo, Learn) | Two more tabs: Guide, Cheat sheet | Sparks, status marks, pills, avatars |
| Try this | The lab's hint line | A part that stands alone | Guides |
| Show me in the Studio | `lib/lesson-catalog.ts`, `/studio/?lesson=…` | A link that takes a lesson id | Make a deck |
| Facts row | `.cat-facts` | None | Openings |
| The close | `.cat-pager`; Starlight's pagination | One part, one name: "Next" | Every page |
| Go deeper | The Learn page's last section | None | Show-and-tell pages |
| Layouts by job | `landing/SlideJobs.tsx` | Reuse | Pick the right slide |
| Looks side by side | `landing/RestyleShowcase.tsx` | Reuse | Pick a look |
| One footer, one phone menu | The catalog footer; the side sheet in `site/NavActions.tsx` | Use both in the docs and layouts shells | All shells but the library demos |

### 6.5 One live-slide frame

![Figure 19. Three frames today, and the one frame that keeps the best of each.](2026-12-04-docs-reader-audit/fig-19-three-frames-one-frame.png)

- **One component, three callers.** A lab passes editable CSS. A layout page passes variants. A plugin demo
  passes examples. Everything else is shared.
- **It renders through what CraftLab uses today** (`DeckPreview` and the single-slide renderer), so there is no
  second preview builder and no new sanitizer sink (HARD RULE #22).
- **Verbs, in one order, with one name each:** Expand · Copy · Reset · Dark · See every variant · Start a deck
  with this. A frame shows the verbs that apply to it.
- **Slide and source together.** Side by side in a wide frame, stacked in a narrow one. On a phone the source
  starts closed behind "Show the Markdown".
- **Nothing flips and nothing below moves.** A switch is instant, and the frame keeps its height.
- **The frame carries the home frame's accessibility contract**: the button is the one accessible way to expand,
  the tap layer is hidden from assistive technology, focus returns to the button. The Preview and Edit control
  becomes real tabs with panels, or a plain pair of buttons.

**Numbers to hit, measured in the build as this audit measured them.**

| Measure | Today | Target |
|---|---|---|
| Size of a slide's words at 1440 and at 820 | 11.6 to 18.3 px; 7.7 px in docs labs at 820 | 12 px or more, every caller |
| At 390 | About 5 px, no way to enlarge | One tap to a full-screen slide with pinch zoom |
| Page movement on a switch | Up to 492 px (1440) and 737 px (390) | 0 px |
| Slide widths on one laptop | 694, 846 and 1,098 px | One width, or two by a stated rule |
| Frames, button sets | 3 and 3 | 1 and 1 |

The layouts route has a size budget (`docs/route-budget.json`). The build measures it before and after.

### 6.6 Motion rules for the docs

A docs page is read, searched and returned to. That puts nearly all of it in the class the motion skills call
frequent, where the right amount of motion is close to none.

1. **Content does not move by itself.** No entrance, scroll or idle animation on a docs page.
2. **A switch is instant.** Tabs, panels, variants, light and dark.
3. **One explanation per page may animate, when the reader starts it.** It can be paused, and its last frame is
   a picture that stands without the motion.
4. **Feedback is allowed, and small.** A press state (scale 0.97 over 100 to 160 ms). A color change on hover,
   for a real mouse only.
5. **A loading state may pulse**, and stops when the content arrives.
6. **Reduced motion shows the finished state.**
7. **Motion in a pull request is reviewed** against the `review-animations` standards. Curves and durations
   come from tokens, starting with the curve the home page uses, `cubic-bezier(0.23, 1, 0.32, 1)`.

Applied to what exists, in the `remove-animations` report format:

| # | Where | Was | Verdict | Deciding rule |
|---|---|---|---|---|
| 1 | `components.css:216`, `specimen.js:157` | 350 ms 3D flip between slide and source, 91 pages | Delete | A tab switch; no purpose |
| 2 | `ConceptWalkthrough.astro` | A 3,060 px 3D sequence tied to scrolling; idle rotation | Reduce: the exploded slide as a still picture first; the sequence plays from a button | Holds content back; an explanation the reader did not start |
| 3 | `ConceptGraph.astro:207` | A graph that turns by itself | Reduce: it turns while dragged | A loop on a resting element |
| 4 | `catalog.css:178, 271` | Cards and buttons lift on hover, on touch too | Reduce to the border change, gated to a mouse; add a press state | Hover seen many times a visit; sticky on touch |
| 5 | `CommandDialog` | The search palette fades and zooms open | Delete, for the palette only | Opened from the keyboard |

Kept: the slide skeleton, the consent strip's two flashes, the Filo demo's change flash, the phone menu's slide.

### 6.7 Device rules for the docs

- **Checked widths:** 320, 390, 820, 1280 and 1440 px. Today's rule is 1440, 820 and 390
  (`engineering/development.md`). This adds the small-phone floor from `break-ui` and a laptop floor.
- **Every route, not five named cases.** A sweep that reads the built pages, as this audit's did.
- **The rules a page must meet:**
  - no page wider than its window;
  - a slide's words at 12 px or more, or one tap from it;
  - reading lines of 45 to 75 characters at 1280 px and up, the numbers on Lattice's own Typography page;
  - no text under 12 px on a phone;
  - a table that scrolls sideways shows that it does (`followups.d/3593-p3` picks the pattern);
  - navigation targets 44 px tall on a phone.
- **The tablet.** Below about 1024 px the docs shell folds its sidebar away, as the layouts shell does, so a lab
  gets the width.
- **Real devices.** Before the line of work closes, the devices desk opens one page of each kind on a real phone
  and a real tablet. Until then every device claim in a pull request stays UNVERIFIED.

### 6.8 The concept rule

- **A concept earns a page when three lines can be written:** who the reader is, the moment they meet it, and
  what they can do after reading that they could not do before. Those three lines become the page's opening.
- **If the three lines cannot be written, it is a glossary entry:** one definition and a link to the page where
  the reader meets it.
- **One concept, one home, up to four faces:** Show, Tell, Do, Look up. The faces share one tab bar, as Demo and
  Learn do today. Sparks keeps its four pages and gains the bar that says they are one subject.
- **The concept map** passes the test for one reader, the person building a layout, and moves to Build with
  code with a still picture first. For everyone else the same idea is already told as Principle 1.

### 6.9 Words

- **The reader's word first.** "Layout" in everything a reader meets, with "component" kept for the reference
  and the engine; "theme" over "palette" the same way. The glossary keeps both, as it does now.
- **A promise on every page**, in outcome terms, 80 characters at most. The catalog's rule, applied everywhere.
- **Counts are derived.** A number of layouts, buckets, palettes or libraries in prose comes from the build, as
  it does on Features and the home page. No typed counts.
- **One bar for the words.** The home redesign set it: "a communications manager who trains partners to
  present, and a former Pulitzer-winning journalist."
- **A term is defined where it is first used.** The two hubs do this well: "the Studio, Lattice's editor in the
  browser".
- **A page that outgrows its job splits**, the way a slide past its capacity does. A report, not a gate.

### 6.10 Other ways to do this, and why not

| Option | What it buys | Why not |
|---|---|---|
| Do nothing | No cost now | The home page's promise breaks at the first click, and each new feature adds another kind of page |
| Fix the defects only (slice 0) | Fonts, top bar, search and the flip | The right first step either way. It leaves the reader unnamed |
| Move every page into one shell | The seams close | It costs the layouts their browser, the catalog its pages and the library demos their point. Shared parts close the same seams with less risk |
| Sort the docs by room, like the home page | One model across the site | A room is who the deck is for. The docs reader differs by what they do: a chief of staff and a lecturer follow the same steps |
| Ask "who are you?" at the door | A tailored site | The Studio's dial decision already rejected this, for good reasons |
| Give every concept a page | Completeness | It doubles the page count for readers nobody named |

## 7. The work, in slices

Nine slices. Each is one pull request or a few, in the order that unblocks the most. This is a line of work of
more than three pull requests, so it passes the plan gate first (`workflow/fleet.md`).

| # | Slice | Done when | Needs | Takes in |
|---|---|---|---|---|
| 0 | **Fix first.** (a) Preload the faces that paint, on every head. (b) The top bar marks the right section. (c) Site search indexes every documentation page. (d) Delete the flip. (e) The six pages at 320 px. | (a) In Chromium, on a first visit, body text and H1 report the web font on one page of each shell, and `font-preload.spec.ts` fails when a painted face is not preloaded. (b) All 61 docs pages mark "Docs" and only "Docs"; the comparison layouts mark only "Components". (c) The index holds 186 pages or more, and "waterfall" returns the waterfall layout first. (d) No `ll-flip` and no `perspective` in `components.css`; the switch is instant. (e) No page wider than its window at 320. | Nothing | |
| 1 | **The reader contract.** The front-matter fields; the opening and the close as shared parts; the contract test; the six lines filled in on all 61 docs pages. | Every docs page declares a path and a kind, shows the opening and one "Next", and the test fails a page that does not. Screenshots at 1440, 820 and 390. | Decisions 1 and 2 | The eight closing names |
| 2 | **One live-slide frame.** | One component draws every live slide on layout pages, plugin demos and labs. The numbers in §6.5 are met and reported. | Slice 0d; decision 4 | |
| 3 | **The front door and the map.** The Docs page asks "What did you come to do?"; the sidebar shows a path; the pager follows it; one footer and one phone menu. | Each path's first page is one click from the door and says who it is for; the pager on a path page never leaves the path; every old address still answers, by itself or by a redirect. | Slice 1; decisions 1 and 8 | |
| 4 | **Path: Make a deck.** About six pages. | Each page passes the contract, links its lessons, and a person who has never seen Lattice reaches a shared PDF without leaving the path (slice 8 proves it). | Slices 1 and 3; decision 3 | `followups.d/2348-p1-author-reference-docs.md` items 3 to 6, the Studio half; the picture view of the layouts that #297 asked for (closed as obsolete on 2026-10-25; the layouts index still shows 80 cards and no picture); the docs half of `followups.d/2371-p2-vetrina-demo-and-docs-section.md` (sending a deck) |
| 5 | **Path: Write in Markdown.** Split Getting started and Authoring decks; one install story; the assistant page. | The two pages are split as Appendix A says; the first page shows a rendered slide; every page that installs tells the same install story; the path's "Next" never leaves it. | Slices 1 and 3 | `2348-p1` items 1, 2 and 6, and the command-line half of 3 and 4; `followups.d/2798-p3-website-page-for-the-legend-plugin.md` |
| 6 | **Paths: Make it yours, Build with code; the shelf Why Lattice.** Pick a look; the concept tab bar; Embed the engine; Trust; What is Lattice? and Features brought up to date. | Each path passes the contract; "What is Lattice?" names the Studio; no typed count remains in prose. | Slices 1 and 3 | `2348-p1` items 7 and 8 |
| 7 | **Motion and devices.** The concept page; the hover lifts; the palette; the motion and device rules written into the house docs; the all-route sweep; tables on phones; the tablet fold; line length. | The verdict table in §6.6 is applied; the sweep passes at five widths on every route; reading lines are 45 to 75 characters at 1280 and 1440. | Decisions 5 and 6 | `followups.d/3593-p3`, `3765-p2-landing-heading-margin-reset` |
| 8 | **Proof.** Five cold reads: one person per path and one evaluator, each given a job and the Docs door. | Each read is recorded in the reader's own words, as the home page's was; what they hit is fixed or logged. | Slices 3 to 6; decision 7 | Related: `followups.d/2956-p2-home-page-next-round.md`, which waits on a real reader's words |

**Order.** Slice 0 stands alone and can start at once. Slices 1 and 2 are independent of each other. Slice 3
follows 1. Slices 4, 5 and 6 can run side by side after 3, on separate pages. Slice 7 can start after 2. Slice 8
closes the work.

**The whole line of work is done when** every page declares its reader and passes the contract test; one frame
draws every live slide; the sweep passes on every route; and five people who were not in the room each finished
their job from the Docs door.

## 8. Decisions for the owner

Each is written to be answered in a word. The recommended answer is first.

1. **How the docs are sorted.** *Recommended:* by what the reader came to do, in four paths and two shelves
   (§6.2), including the two readers this audit added, the evaluator and the AI assistant. *Or:* keep sorting by
   what a thing is. *Or:* sort by room, like the home page.
2. **The page contract.** *Recommended:* adopt the five parts and the six lines of front matter, held by a test
   (§6.3). *Or:* adopt it as guidance with no test.
3. **A Studio path while the Studio still says Preview.** *Recommended:* build it in this line of work, marked
   Preview, from the lessons and the FAQ. The home page already sends every non-developer there. *Or:* wait
   until the Studio drops the label.
4. **Where a docs slide sends the reader.** *Recommended:* "Start a deck with this" opens the Studio; "See every
   variant" opens the Playground's gallery; editing happens in the page. This needs a way to hand one slide to
   the Studio, which the Playground has and the Studio does not; without it the button opens
   `/studio/?new=1`. *Or:* keep the Playground as the only hand-off.
5. **Motion.** *Recommended:* adopt the seven rules in §6.6 and the five verdicts under them. The palette change
   touches a part the Studio shares, so it is scoped to the palette alone. *Or:* delete the flip and leave the
   rest as it is.
6. **What the device sweep costs.** It is a new check in CI, so it is yours. *Recommended:* run it nightly and on
   demand. *Or:* on every pull request that touches the docs (slower). *Or:* do not add it, and keep the five
   named cases.
7. **How we learn what readers read.** *Recommended:* five cold reads in slice 8, and a "Was this page useful?"
   link that opens the feedback sheet the site already has. No analytics: the site carries none today. *Or:*
   add privacy-safe page counts, and say so on the Privacy page.
8. **The word in the top bar.** *Recommended:* rename the item "Components" to "Layouts". The address
   `/components/` and the engineering word stay. *Or:* keep "Components" and say "layouts (components)" in prose.

## 9. Risks, and what is not known

- **The readers are a model.** Six readers from the repository's own statements. None was asked, and their
  relative numbers are unknown. Slice 8 is the first real evidence, and it comes last. If one cold read can
  happen before slice 3, it should.
- **Devices.** Every phone and tablet number here is a window size in a desktop browser engine. Sticky hover,
  the address bar's effect on height, zoom on focus and safe areas do not show there.
- **The font defect** is measured in headless Chromium on a local server. The cause is in the files, so the
  finding should hold on the deployed site. It is not yet seen there.
- **Starlight.** The plan assumes its page title and pagination can be replaced and its content schema extended,
  as its header and sidebar already are. To verify in slice 1.
- **Size budgets.** A shared frame and opening add bytes to routes that have a budget (`components`,
  `getting-started`). The build measures before and after, and stops with the numbers if a ceiling is near.
- **The agent pack reads the same pages.** The Markdown copies and `llms-full.txt` are built from them. New
  front matter and moved pages must keep `md-twins` and `check-discovery` green, and the copies should carry the
  path and the promise too.
- **Search engines.** Moving and retitling pages changes addresses and titles. Redirects cover the first; the
  sitemap's `lastmod` covers the second.
- **The Studio is still moving.** A docs path for it will need upkeep. Linking lessons, which are tested against
  the Studio, keeps most of the detail out of prose.
- **Shared parts.** The dialog and the sheet belong to the Studio too. Slice 7 touches the palette only.
- **Scope held.** The home page is untouched. The Studio and the Playground are untouched, apart from the one
  hand-off in decision 4.

## Appendix A. Every page, and what happens to it

All 204 pages are in `2026-12-04-docs-reader-audit/page-census.csv`, one row each: the shell, the word count,
the length on a phone, what the page shows, its closing section, what the top bar marks, whether site search
holds it, and the proposed path, kind and change.

**The tally.**

| Change | Pages | Which |
|---|---:|---|
| Keep the words; add the opening and the close from front matter | 102 | Most docs pages; the hubs; the Learn pages; the library demos |
| Keep the words; the shared frame changes under the page | 91 | The 80 layout pages and 11 plugin demos |
| Adapt | 6 | Themes and palettes, Privacy, the Craft hub, the two model pages, the layouts index |
| Refresh | 2 | What is Lattice?, Features |
| Split | 2 | Getting started, Authoring decks |
| Rewrite | 1 | The Docs front door (Overview) |
| New | About 12 | §6.2 |

**The 61 docs pages.** "Top bar marks" is today's state; it should read "Docs" on every row.

| Page | Words | Shows | Top bar marks | Proposed path | Kind | Change |
|---|---:|---|---|---|---|---|
| `/craft/` | 715 | text only | (none) | Make it yours | hub | Adapt: lead with the look and the no-code route |
| `/craft/components/anatomy/` | 1,294 | live lab | Components | Make it yours | concept | Keep |
| `/craft/components/capacity/` | 563 | live lab | Components | Make it yours | concept | Keep |
| `/craft/components/checklist/` | 563 | text only | Components | Make it yours | reference | Keep |
| `/craft/components/css-rules/` | 941 | live lab | Components | Make it yours | concept | Keep |
| `/craft/components/first-component/` | 1,015 | live lab | Components | Make it yours | start | Keep |
| `/craft/components/slots/` | 623 | live lab | Components | Make it yours | concept | Keep |
| `/craft/examples/component/` | 854 | live lab | (none) | Make it yours | reference | Keep |
| `/craft/examples/finish/` | 647 | live lab | (none) | Make it yours | reference | Keep |
| `/craft/examples/theme/` | 562 | live lab | (none) | Make it yours | reference | Keep |
| `/craft/finishes/anatomy/` | 741 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/finishes/checklist/` | 542 | text only | (none) | Make it yours | reference | Keep |
| `/craft/finishes/first-finish/` | 804 | live lab | (none) | Make it yours | start | Keep |
| `/craft/finishes/layers/` | 1,137 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/finishes/screen-and-print/` | 573 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/glossary/` | 1,119 | text only | (none) | Make it yours | reference | Keep |
| `/craft/themes/anatomy/` | 847 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/themes/categorical/` | 919 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/themes/checklist/` | 987 | text only | (none) | Make it yours | reference | Keep |
| `/craft/themes/contrast/` | 607 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/themes/first-theme/` | 874 | live lab | (none) | Make it yours | start | Keep |
| `/craft/themes/light-dark/` | 671 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/themes/rest/` | 784 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/themes/tokens/` | 764 | live lab | (none) | Make it yours | concept | Keep |
| `/craft/troubleshooting/` | 1,033 | text only | (none) | Make it yours | guide | Keep |
| `/faq/` | 753 | text only | (none) | Why Lattice | reference | Keep; linked from every Make a deck page |
| `/getting-started/` | 659 | text only | Docs | Write in Markdown | start | Split: the browser start moves to Make a deck; one install story; show the first slide |
| `/guides/authoring/` | 4,121 | text only | Docs | Write in Markdown | guide | Split: Studio how-tos move to Make a deck; the rest becomes "How a deck is written" |
| `/guides/cli/` | 4,549 | text only | Docs | Write in Markdown | guide | Keep |
| `/guides/code-packages/` | 2,633 | text only | Docs | Build with code | guide | Keep; moves path |
| `/guides/deck-settings/` | 1,352 | live lab | Docs | Write in Markdown | guide | Keep |
| `/guides/inline/` | 624 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/inline/avatars-cheat-sheet/` | 542 | text only | Docs | Look it up | reference | Keep; becomes the Look up face of its concept |
| `/guides/inline/avatars/` | 1,185 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/inline/sparks-cheat-sheet/` | 623 | text only | Docs | Look it up | reference | Keep; becomes the Look up face of its concept |
| `/guides/inline/sparks/` | 1,710 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/status/` | 765 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/status/answers/` | 1,236 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/status/cheat-sheet/` | 568 | text only | Docs | Look it up | reference | Keep; becomes the Look up face of its concept |
| `/guides/status/component-pills/` | 1,117 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/status/marks-in-layouts/` | 1,387 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/status/pills/` | 1,209 | live lab | Docs | Write in Markdown | guide | Keep; shares one tab bar with its plugin demo and Learn page |
| `/guides/status/upgrading/` | 480 | text only | Docs | Write in Markdown | guide | Keep |
| `/guides/themes/` | 838 | text only | Docs | Make it yours | guide | Adapt: show the palettes side by side |
| `/introduction/` | 908 | text only | Docs | Why Lattice | story | Refresh: add the Studio; derive the layout count |
| `/model/concepts/` | 962 | diagram | Docs | Build with code | concept | Adapt: picture first, motion started by the reader, name the reader |
| `/model/form-model/` | 1,159 | diagram | Docs | Build with code | concept | Adapt: name the reader; the diagrams come before the tables |
| `/overview/` | 306 | text only | Docs | Front door | hub | Rewrite: ask what the reader came to do; name the Studio |
| `/principles/` | 2,881 | text only | Docs | Why Lattice | story | Keep; add the opening and the close |
| `/privacy/` | 446 | text only | (none) | Why Lattice | reference | Adapt: one Trust page (privacy, storage, licenses, accessibility) |
| `/reference/cli/` | 3,809 | text only | (none) | Look it up | reference | Keep |
| `/reference/front-matter/` | 3,621 | text only | (none) | Look it up | reference | Keep |
| `/reference/switches/` | 744 | text only | (none) | Look it up | reference | Keep |
| `/spec/diagnostics/` | 10,772 | text only | Docs | Build with code | reference | Keep |
| `/spec/lfm/` | 7,891 | text only | Docs | Build with code | reference | Keep |
| `/spec/ltt/` | 4,998 | text only | Docs | Build with code | reference | Keep |
| `/spec/understanding-lfm/` | 841 | text only | Docs | Build with code | concept | Keep; linked from Write in Markdown |
| `/story/` | 561 | text only | Docs | Why Lattice | story | Keep; add the opening and the close |
| `/typography/` | 599 | live lab | (none) | Make it yours | guide | Keep; also a step on Make a deck |
| `/typography/anywhere/` | 443 | text only | (none) | Make it yours | concept | Keep |
| `/typography/concepts/` | 1,511 | live lab | (none) | Make it yours | concept | Keep |

**The other 143 pages.**

| Group | Pages | Proposed path | Kind | Change |
|---|---:|---|---|---|
| Layouts index | 1 | Look it up | hub | Adapt: a picture of each layout; enter site search |
| Layout pages | 80 | Look it up; a step on Make a deck and Write in Markdown | show and tell | The live-slide frame; enter site search |
| Libraries hub | 1 | Build with code | hub | Keep |
| Library demos | 18 | Build with code | show and tell | Keep: they stand alone by design |
| Library Learn pages | 18 | Build with code | show and tell | Keep; preload fonts; enter site search |
| Plugins hub | 1 | Write in Markdown | hub | Keep |
| Plugin demos | 11 | Write in Markdown | show and tell | The live-slide frame |
| Plugin Learn pages | 11 | Write in Markdown | show and tell | Keep; preload fonts; enter site search |
| Features | 1 | Why Lattice | reference | Refresh: it still says "No GUI" |
| Comparison | 1 | Why Lattice | story | Keep; its buttons open the Playground, not the Studio |

## Appendix B. Measurements

### B1. Pages wider than their window

| Window | Engine | Pages loaded | Pages wider than the window | Which |
|---|---|---:|---:|---|
| 1920 × 1080 | Chromium | 206 | 0 |  |
| 1440 × 900 | Chromium | 206 | 0 |  |
| 1280 × 800 | Chromium | 206 | 0 |  |
| 1024 × 768 | Chromium | 206 | 0 |  |
| 820 × 1180 | Chromium | 206 | 0 |  |
| 390 × 844 | Chromium | 206 | 1 | `/components/chart/heatmap/` (3 px) |
| 320 × 568 | Chromium | 206 | 6 | `/components/` (15 px), `/components/chart/heatmap/` (74 px), `/components/chart/quadrant/` (8 px), `/libraries/segno-languages/learn/` (6 px), `/libraries/vetrina/` (43 px), `/plugins/` (12 px) |
| 820 × 1180 | WebKit | 206 | 0 |  |
| 390 × 844 | WebKit | 206 | 0 |  |

### B2. What the top bar marks, on the 61 docs pages

| Marks | Pages | Which |
|---|---:|---|
| Docs | 28 | Introduction, Get started, Guides, Inline elements, The model, Specification, three cheat sheets |
| Nothing | 27 | Craft (19), Typography (3), Reference (3), Questions and answers, Privacy |
| Components | 6 | The six Craft pages under `/craft/components/` |

Outside the docs: the 8 pages under `/components/comparison/` mark "Components" and "Comparison"; the 18 library
demos have no top bar.

### B3. Slide size and text size inside the frame

| Page | Frame | Window | Slide width | Scale | Smallest text | Most text | Largest text |
|---|---|---:|---:|---:|---:|---:|---:|
| `/components/comparison/verdict-grid/` | Specimen | 390 | 320 px | 0.25 | 3.7 px | 5.3 px | 9.3 px |
| `/components/evidence/kpi/` | Specimen | 390 | 320 px | 0.25 | 3.7 px | 5.3 px | 11.4 px |
| `/components/chart/bar/` | Specimen | 390 | 320 px | 0.25 | 1.9 px | 5.4 px | 9.3 px |
| `/plugins/math/` | Specimen | 390 | 308 px | 0.24 | 5.1 px | 5.1 px | 9 px |
| `/craft/themes/anatomy/` | CraftLab | 390 | 332 px | 0.26 | 3.3 px | 5.5 px | 29.7 px |
| `/guides/status/` | CraftLab | 390 | 332 px | 0.26 | 3.9 px | 5.5 px | 10.4 px |
| `/typography/` | CraftLab | 390 | 332 px | 0.26 | 5.5 px | 5.5 px | 9.7 px |
| `/components/comparison/verdict-grid/` | Specimen | 820 | 750 px | 0.59 | 8.8 px | 12.5 px | 21.9 px |
| `/components/evidence/kpi/` | Specimen | 820 | 750 px | 0.59 | 8.8 px | 12.5 px | 26.7 px |
| `/components/chart/bar/` | Specimen | 820 | 750 px | 0.59 | 4.4 px | 12.7 px | 21.9 px |
| `/plugins/math/` | Specimen | 820 | 738 px | 0.58 | 12.3 px | 12.3 px | 21.5 px |
| `/craft/themes/anatomy/` | CraftLab | 820 | 462 px | 0.36 | 4.6 px | 7.7 px | 41.4 px |
| `/guides/status/` | CraftLab | 820 | 462 px | 0.36 | 5.4 px | 7.7 px | 14.4 px |
| `/typography/` | CraftLab | 820 | 462 px | 0.36 | 7.7 px | 7.7 px | 13.5 px |
| `/components/comparison/verdict-grid/` | Specimen | 1440 | 846 px | 0.66 | 9.9 px | 14.1 px | 24.7 px |
| `/components/evidence/kpi/` | Specimen | 1440 | 846 px | 0.66 | 9.9 px | 14.1 px | 30.1 px |
| `/components/chart/bar/` | Specimen | 1440 | 846 px | 0.66 | 5 px | 14.4 px | 24.7 px |
| `/plugins/math/` | Specimen | 1440 | 1098 px | 0.86 | 18.3 px | 18.3 px | 32 px |
| `/craft/themes/anatomy/` | CraftLab | 1440 | 694 px | 0.54 | 6.9 px | 11.6 px | 62.2 px |
| `/guides/status/` | CraftLab | 1440 | 694 px | 0.54 | 8.1 px | 11.6 px | 21.7 px |
| `/typography/` | CraftLab | 1440 | 694 px | 0.54 | 11.6 px | 11.6 px | 20.2 px |

"Most text" is the size at which half the slide's characters are set or larger, after the frame's scale.

### B4. How far the page moves when a Specimen switches from Preview to Edit

Motion off, so the switch is instant. A negative number means the frame got shorter.

| Page | At 1440 px | At 390 px |
|---|---:|---:|
| `/components/comparison/verdict-grid/` | −112 px | +353 px |
| `/components/evidence/kpi/` | −112 px | +276 px |
| `/components/chart/gantt/` | −48 px | +737 px |
| `/components/anchor/title/` | −307 px | +148 px |
| `/components/statement/quote/` | −350 px | +46 px |
| `/components/legal/statute-stack/` | −177 px | +302 px |
| `/plugins/math/` | −492 px | +79 px |
| `/plugins/mermaid/` | −384 px | +130 px |

### B5. Reading ease, by group

| Group | Pages | Grade (median) | Range | Words per sentence |
|---|---:|---:|---|---:|
| Plugin demos | 11 | 4.6 | 4.4 to 5.2 | 12.6 |
| Cheat sheets and reference | 6 | 5 | 2.9 to 6.4 | 13.5 |
| Inline guides | 9 | 5.2 | 4.5 to 6 | 13.5 |
| Typography | 3 | 5.4 | 4.7 to 5.6 | 11.4 |
| FAQ and Privacy | 2 | 5.6 | 4.9 to 5.6 | 12.9 |
| Craft | 25 | 5.9 | 5 to 7.4 | 12.5 |
| Plugin Learn pages | 11 | 5.9 | 4.5 to 7.1 | 13.1 |
| Guides | 5 | 6.1 | 5.8 to 7.7 | 13.8 |
| Hubs | 2 | 6.7 | 5.6 to 6.7 | 15.3 |
| Library Learn pages | 18 | 6.9 | 5.4 to 7.4 | 13.1 |
| Introduction (four pages) | 4 | 7 | 5.9 to 7.7 | 14.2 |
| Layout pages | 80 | 7.6 | 5.2 to 9.4 | 13.1 |
| Specifications | 4 | 8.3 | 6.8 to 8.9 | 17.4 |
| The model | 2 | 8.4 | 7.5 to 8.4 | 14.7 |
| Getting started | 1 | 8.4 | 8.4 to 8.4 | 14.9 |

A Flesch–Kincaid grade on prose only. Lower is easier. A rough instrument: use the order, not the decimals.

### B6. Where a page sends the reader, counted in the built pages' main content

| Sends the reader to | Pages that do |
|---|---:|
| The Playground | 95 (80 layout pages, 11 plugin demos, Features, Comparison, Getting started, Authoring decks) |
| The Studio | 5 (three Craft pages, the FAQ, Authoring decks) |
| A Studio lesson | 0 |
| GitHub | 40 (157 links: 107 from Learn pages, 30 from the specifications, 10 from the model pages) |

### B7. What a page shows

| Shows | Pages |
|---|---:|
| A live slide in a Specimen | 91 |
| A live slide in a CraftLab | 30 |
| A hand-built demo | 18 |
| A diagram | 2 |
| A picture | 1 |
| Text, code and tables only | 62 |

## Appendix C. How to re-derive the numbers

The scripts are in `2026-12-04-docs-reader-audit/method/`, with a `README.md` that gives the order to run them.
They expect a built site (`cd docs && npm run build`) served on port 4321 (`node docs/scripts/preview-e2e.mjs`),
and the docs package's own Playwright. Paths at the top of each script name the checkout.

| Script | What it produces |
|---|---|
| `pages.mjs` | The page list from `docs/dist/`, with redirects and utility pages marked |
| `crawl.mjs <engine> <widths> <out.json> [none or fold or full]` | The census: one record per page and width |
| `summ.mjs`, `anatomy.mjs`, `detail.mjs` | The per-group tables from a census file |
| `probes.mjs` | Text size inside slide frames; the sidebar's fold; the flip stills; first-visit screenshots |
| `shift.mjs` | Appendix B4 |
| `font-first-visit.mjs`, `font-cross-engine.mjs` | §5.9: the font a first visit paints with |
| `search.mjs` | §5.3: what the search box returns for 20 queries |
| `handoffs.py`, `showtell.py`, `readability.py` | Appendix B6, B7 and B5 |
| `census.mjs`, `appendix.mjs` | `page-census.csv`, the table in Appendix A and the tables in Appendix B |
| `flip.mjs`, `concept.mjs`, `menu.mjs`, `search-shot.mjs`, `full.mjs` | The stills behind Figures 4, 5, 8, 9, 11 and 12 |
| `targets.mjs`, `reset.mjs` | Breadcrumb heights on a phone (§5.6); the Specimen's Reset button and tabs (§5.4) |

## Appendix D. The motion skills, and where each is used

From `github.com/emilkowalski/skills` at `f2a50de` (MIT). Values used, no text copied, as in the home redesign.

| Skill | Used for |
|---|---|
| `review-animations` | The ten standards the flip is tested against (§5.5) |
| `remove-animations` | The keep, reduce or delete gate, and the report format (§6.6) |
| `improve-animations` | The audit's motion categories: purpose, easing, origin, interruption, cost, accessibility, cohesion |
| `choreograph` | "A switch is instant": tab content never staggers or cross-fades |
| `animation-vocabulary` | Naming what was found: a 3D flip, a scroll-driven animation, an idle loop |
| `break-ui` | The 320 px floor, the real container width, and zoom as a check |
| `mobile-native` | Hover gated to a real mouse, press feedback, and the rule that only a real device verifies a phone claim |
| `fix-layout-shift` | Treating the Preview and Edit jump as a layout shift after interaction (Appendix B4) |
| `emil-design-eng`, `ui-cheatsheet.md` | The 65-character line, tabular numbers, the press state |
