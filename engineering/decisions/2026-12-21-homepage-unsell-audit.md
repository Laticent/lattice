---
status: proposed
summary: >
  An audit of the "Unsell Doctrine", a homepage critique the owner pasted on 2026-12-21. Three of its
  twelve research claims hold as cited; the rest are overstated, misattributed or unsourced. Its account of our
  site is mostly right but misses what the page already does. None of the eight product promises it
  wants on the homepage is true as worded. The plan keeps the approved five-scene page and takes three
  small, true changes from the doctrine, after fixing one false claim that already ships on /features/.
---

# The "Unsell Doctrine": an audit of the critique and a plan for the homepage

*2026-12-21 · audit and plan only, nothing built · input: the owner's pasted document, judged, not
followed · follows `2026-12-04-home-story-plan.md` (the approved page) and issue #3783*

## 1. The answer first

**Keep the page. Take three small things from the doctrine. Fix one false claim first.**

- **The core idea is sound, but the evidence is weaker than the document claims.** "Show you are
  good, then say plainly what you don't do" rests on real research (Aronson 1966, Eisend 2006,
  Williams 1993). Two of its numbers are wrong: the "71% of B2B influencers" and the "40% of deals stall"
  figures (§4). Two of its inferences go further than their sources say.
- **Its account of our site is mostly accurate, with two misses.** Comparison is one click from home in the top
  bar, not "two clicks deep". The homepage already has a reassurance line on the first screen:
  "Free and open source. Nothing to install. Exports to PowerPoint and PDF. The assistant helps
  only when you ask." (§5)
- **None of the eight promises it wants on the homepage is true as worded** (§6). Three would
  mislead a first-time visitor: "pixel-identical PDF, PPTX, PNG and HTML" (PowerPoint is one picture
  per slide by default, and no test compares formats), "export a vector PDF" in a 90-second test
  (the Studio's PDF button makes an image PDF), and "disable AI" (there is no switch; there is "no
  key connected"). **The plan puts none of them on the homepage as worded.**
- **One of those false claims already ships**: /features/ says "Pixel-identical. Every format comes
  off one engine and matches the others." (`docs/src/pages/features.astro:117`, and again in the page
  description at `:153`). That is the first fix, and it is off the homepage.
- **Most of its new sections would undo the page the owner approved on 2026-12-04** (§8): a
  guarantees strip, a "Why deterministic?" lesson, a "Where Lattice draws the line" block and a
  split between the app and code add four sections to a five-scene story, with about 3 KB of room left under the HTML size limit.
- **What the plan takes** (§9): fix what is false now; add one true storage line to the first screen's
  small print; then a reader test, with a date, that scores today's page against one with an
  honest limit line and a line for people who build with code. The lines ship only if they win on
  measures written down before the build. Neither today's page nor this plan has been read by a real
  reader yet, so neither is treated as proven.

## 2. The critique, in brief

The pasted document has two parts. **Part 1** sets out six principles for selling without pressure,
each with research citations: diagnose the buyer's problem before pitching; teach an honest way to
judge the category; publish to lower risk, not to create obligation; prove competence, then volunteer
trade-offs; keep discovery calm and buying mechanics easy to find; and lead the buyer to a decision.
**Part 2** applies them to lattice.style. It says the homepage's best "unsell" material sits on
/comparison/ and /story/. It proposes six changes: a line contrasting deterministic rendering with
AI-template cleanup in the hero; a strip of "Architectural Guarantees" with seven claims (local-first and
offline, no Lattice server, AGPL-3.0 with an output exception, pixel-identical PDF, PPTX, PNG and HTML,
diffable in git, WCAG-AA by default, any model through your own OpenRouter account or AI turned off);
a "The AI writes; the engine renders" teaching section; a "Where Lattice draws the line" block (no
transitions, a slower first deck, files and diffs over multiplayer cursors); a split between the app and code (Studio
versus the command line and agents); and a closing 90-second test (open a deck, swap the theme,
export a vector PDF). §4 to §6 quote each claim they check.

## 3. What I checked, and how

| Part | Method | Artifact |
|---|---|---|
| The doctrine's 12 research claims | A research agent read the primary sources and reliable summaries | §4, with citations |
| Our site and product claims | A `fact-checker` read the repo; I re-read the four that carry the plan | §5, §6, with file:line |
| The homepage today | This repo's `npm run build`, then `cd docs && npm run build` (both exit 0), served by `astro preview`, captured by `npm run look` at 1440, 820 and 390 px, light and dark, plus scroll-driven captures of the hero and the close | `.scratch/shots/home/` (not committed); the measured numbers are in §7 |
| Earlier owner calls on the homepage | `2026-12-02-home-redesign.md`, `2026-12-04-home-story-plan.md` §12 and §16.3, issue #3783, `engineering/owner-profile.md` | §8 |

The live site (`https://lattice.style/`) serves the same page: the same H1, the same scene times, and
the same HTML size (76,941 bytes) as the local build.

## 4. The doctrine, checked

| # | Claim | Verdict | What the source says |
|---|---|---|---|
| 1 | Perspective-taking beats self-focused pitching and empathy (Galinsky et al., 2008) | **Overstated** | A *negotiation* study (*Psychological Science* 19(4), 378–384). Perspective-taking beat empathy and a control arm. It did not test pitching. Applying it to sales is an inference |
| 2 | Challenger research; "passive accommodation… lowest-performing profile (7% of top performers)" | **Overstated** | Dixon & Adamson, *The Challenger Sale* (2011). Relationship Builders were 7% of *star performers*, the smallest share. That is not an average performance score. The data is a proprietary CEB survey, not peer-reviewed. "Passive accommodation" is the doctrine's own label |
| 3 | Teaching sidesteps reactance (Brehm, 1966) | **Year right, inference overstated** | Brehm's 1966 book is real. Self-persuasion research (Aronson 1999) is about people making *their own* arguments. A vendor's teaching can still read as a sales attempt |
| 4 | Teaching dampens counter-arguing under the Persuasion Knowledge Model (Friestad & Wright, 1994) | **Citation right, inference wrong** | The model (*J. Consumer Research* 21(1)) says spotting a tactic *starts* coping: skepticism and counter-arguing. It predicts backlash if a sales motive is noticed |
| 5 | Two-sided messaging (Eisend, 2006) | **Confirmed, with limits** | A meta-analysis (*IJRM* 23(2)). Credibility rises reliably. Effects on attitude are weaker, and too much negative information hurts (an inverted U) |
| 6 | Stealing thunder (Williams et al., 1993) | **Confirmed, other domain** | Mock juries (*Law and Human Behavior* 17(6)). Carrying it over to marketing is analogy |
| 7 | Pratfall effect (Aronson et al., 1966), "misquoted" | **Confirmed** | A blunder raised the appeal of a highly competent person and lowered it for an average one. Replications are mixed. "Competence first, then the flaw" follows |
| 8 | "Cute blemishes backfire when buyers evaluate carefully" (Ein-Gar et al., 2012) | **Framed from the weak side** | A small negative detail placed *after* positive information *raised* evaluations under low effort. Under high effort the benefit disappeared. The order condition is missing from the doctrine |
| 9 | "71% of B2B influencers" (2025 Edelman–LinkedIn) | **Wrong as worded** | Two 71% figures, both about U.S. *hidden decision-makers*. 71% rate thought leadership above marketing material for showing value. 71% have little or no contact with sales. 1,934 respondents |
| 10 | "Over 40% of complex deals stall due to misalignment, switching costs and status-quo bias" | **Misattributed** | The 40% comes from the Edelman report, which cites *The JOLT Effect* (Dixon & McKenna, 2022). JOLT: 40–60% of deals are lost to *no decision*, mostly from buyer *indecision*, not status-quo preference. "Switching costs and status-quo bias" contradicts the source |
| 11 | Public content rarely triggers reciprocity | **Unsourced** | Plausible, but no study was found |
| 12 | "Most decision-makers prefer crisp, actionable substance" | **Partly true, unnamed** | Probably Edelman 2025: 57% of hidden decision-makers chose "primer-style content" in a forced choice between two options |

**Sources.** Galinsky et al. 2008, doi:10.1111/j.1467-9280.2008.02096.x
([PDF](https://willmaddux.web.unc.edu/wp-content/uploads/sites/15846/2019/01/Psych-Science-PT-Negotiations.pdf)).
Challenger profiles: [Challenger Inc.](https://challengerinc.com/challenger-selling-profiles/) and
[Gartner](https://www.gartner.com/smarterwithgartner/power-challenger-sales-model). Friestad & Wright
1994, doi:10.1086/209380. Eisend 2006, doi:10.1016/j.ijresmar.2005.11.001. Ein-Gar et al. 2012,
doi:10.1086/660807 ([Stanford GSB summary](https://gsb.stanford.edu/insights/positive-effect-negative-information)).
Edelman–LinkedIn 2025: [report page](https://www.edelman.com/expertise/business-marketing/2025-b2b-thought-leadership-report),
pp. 2, 11–12, 28. JOLT figures: [Challenger Inc.](https://challengerinc.com/losing-to-customer-indecision/).
Brehm 1966, Aronson 1999 (*American Psychologist* 54(11)), Williams et al. 1993 and Aronson et al.
1966 (*Psychonomic Science* 4(6)) rest on bibliographic records and standard secondary accounts.

**What survives.** Principles 4 (competence first, then trade-offs) and 5 (calm discovery, no hidden
mechanics) stand on real, if borrowed, research. Principle 2's boundary is the most useful line in
the document: *your product must pass the rubric you teach.* §6 shows it does not, as worded.
Principles 3 and 6 rest on vendor survey data, misquoted. So the research justifies asking readers, not changing the page, and the approved plan already asks them.

## 5. The doctrine's claims about our site, checked

| Claim | Verdict | Evidence |
|---|---|---|
| The Wednesday 9:00 PM to Thursday 9:40 AM arc, with 9:40 PM, 10:20 PM and 9:02 AM beats | Confirmed | `HeroWalkthrough.tsx:73`; `docs/src/pages/index.astro:139,154,173` |
| "Write what you mean… The assistant sharpens it" is the hero line | **Half right** | The lead is "Write what you mean, like a memo. Lattice designs each slide as you go." (`HeroCopy.tsx:17`). "The assistant sharpens it. You approve." is the drawing's second caption (`HeroWalkthrough.tsx:35`) |
| The strongest candor is "buried two clicks deep" on /comparison/ and /story/ | **Wrong** | Comparison is in the top bar on every page (`docs/src/lib/nav.mjs:46`): one click. Story is in the footer |
| The /comparison/ quotes ("Consistency is the tell", "The AI writes; the engine renders", "your first deck still takes longer than a prompt into Gamma", the Keynote line, "Don't take our word for it") | Confirmed | `comparison.astro:63,214,230,386,389,781` |
| /story/ frames craft as Function · Form · Substance · Finish | Confirmed | `docs/src/content/docs/story.md:52` |
| Trust answers and the code entry point sit in the footer | Confirmed | `landing/sections.tsx:414-425` |
| Studio and Playground overlap; /libraries/ explains it in prose | **Overstated** | One sentence on /libraries/ (`libraries/index.astro:34`). The nav already describes them differently: Studio "Write, review, present — in the browser", Playground "Paste Markdown, see it render" (`nav.mjs:52-65`) |
| The homepage names no limitation | **Half right** | No limitation is named. But the first screen's small print already answers three questions a buyer asks first: cost, install, and what the AI can do (`HeroCopy.tsx:52`) |
| A limitation to volunteer: "files and diffs over multiplayer cursors" | **Wrong** | Live co-editing exists, for up to four people (`tavola/session.ts:220`; `comparison.astro:218`) |

## 6. The promises it wants on the homepage, checked

A homepage promise has to be true for a first-time visitor on the default path: the Studio, no
install, no settings changed.

| Proposed promise | Verdict | Why | True wording today | On the homepage? |
|---|---|---|---|---|
| Pixel-identical PDF, PPTX, PNG and HTML | **Not true** | Default PowerPoint is one picture per slide (`lib/export/pptx-export.js:1-5`). The editable export keeps charts as pictures. The command-line PDF is vector, so not pixels at all. Same input twice gives the same file (`test/integration/export/pdf-reproducible.test.js`). Nothing compares formats | "Render the same source twice and you get the same file." | No. Too technical for this page; it belongs on /features/ |
| WCAG-AA by default | **Partly** | Only palette text colors are gated (`test/unit/palette/structural-text-contrast.test.js`). Nothing covers an author's own colors or images | "Every palette's text meets WCAG AA, light and dark." | No. Already on /comparison/ and /features/ |
| Runs offline in browser or CLI | **Partly** | The service worker caches pages *after* a first visit, and only in production. The command line needs Node and a browser installed (`faq.md:45-47`) | "After your first visit, the Studio keeps working offline." | Not yet. Needs a check on a real phone first |
| No Lattice server sees your deck | **True, with caveats** | Decks live in the browser's storage (IndexedDB, `faq.md:100`); no analytics (`faq.md:121`). Features you turn on send data to the service you chose: the AI provider, encrypted live sessions over public relays, optional Google Drive | "Your decks stay in your browser." | **Yes**, in the small print (§9, item 3) |
| AGPL-3.0 with an output exception "freeing every slide" | **Overstated** | The exception covers the engine code embedded in an HTML export. A PDF or PowerPoint needs no exception, and your content was never covered (`README.md` §License; `LICENSE-EXCEPTIONS`). The owner asked on 2026-11-27 that license wording be drafted carefully and approved by them (`2026-11-27-initiative-3540-map.md`, D2) | — | No. License wording needs the owner's approval, and "Free and open source" already ships |
| Bring any model via your own OpenRouter, or disable AI | **Partly** | Four providers (OpenRouter, Gemini, Anthropic, OpenAI) and on-device models (`ApiKeyPanel.tsx:14`; `faq.md:113`). No off switch: with no key connected, there is no AI | "Use your own key, or none." | Not needed. "The assistant helps only when you ask." already carries it |
| Diffable in git | **Partly** | True for the command line. Studio decks live in the browser and export a `.md` (`ShareSheet.tsx:19`) | "Decks are plain Markdown." | No. Developer-door material |
| 90 seconds: swap the theme, "export a vector PDF", check nothing broke | **Not true on the default path** | The Studio's PDF button makes a 2× image PDF (`docs/src/components/studio/share-export.ts:1217`). Vector comes only through the browser's Print, or the command line. "See a finished deck" opens a PDF, not the Studio | — | No |

## 7. The homepage today

**Measured** (local build of `fd4def69`; on 2026-12-21 `curl -s https://lattice.style/ | wc -c` also returned 76,941 B):

| | Value | Limit |
|---|---|---|
| Home HTML | 76,941 B | soft 72,679 B · ceiling 79,947 B: **3,006 B of room under the ceiling**, already 4,262 B over soft |
| Home startup JavaScript (gzip) | 152.4 KB | soft 144.9 KB · ceiling 159.4 KB |
| Page height | 4,205 px at 1440 · 5,074 px at 390 | the 2026-12-04 plan required the phone page be no taller than 9,300 px |
| Sections | hero, three scenes, close, footer | five scenes, approved 2026-12-04 |

Re-derive: `npm run build && (cd docs && npm run build)`; the HTML and startup-JavaScript rows are the
`home` lines that `docs/scripts/check-route-budget.mjs` prints at the end of the docs build, and
`wc -c docs/dist/index.html` gives the HTML bytes. Page height is `document.documentElement.scrollHeight`
after scrolling to the close, in Playwright at 1440 × 900 and 390 × 844.

**What works, and stays.** Judged against the doctrine's six principles and our own rules
(`design/editorial.md`, `engineering/house-style.md`):

- **Principle 1, diagnose first: strong.** Every scene opens on a moment the visitor has lived: the
  team's mismatched slides, the slide too full for the venue, the memo that hides its point. The
  scene headlines are complete sentences with the visitor as subject, as our editorial rules ask.
- **Principle 4, competence first: strong on the first half.** Three live demos prove mastery before
  any claim: the drift demo, the venue check with a real lint warning and fix, and the memo beside
  its slide. The page never names a limitation, which is the doctrine's one fair point.
- **Principle 5, calm browsing: strong.** Calm pacing, no urgency, one primary button repeated
  twice, no hype words. At 390 px the first screen holds the H1, the lead, both buttons and the
  drawing's slide.
- **Principle 3, de-risk: partly there.** The small print answers cost, install and AI. Storage,
  the code entry point and the comparison sit in the footer. That is the right place for a code
  door, and a thin place for storage.
- **Principle 2, teach the rubric: deliberately thin.** The page shows rather than teaches, by the
  owner's call (§8). The rubric lives on /comparison/, one click away.
- **Principle 6, a clear next step: present.** "Start a deck, free" twice, and three finished decks
  for other rooms. The close leads without arguing.

**Two things the captures showed, neither a page defect.** A full-page `npm run look` capture shows
the close empty, because the close plays only once it is scrolled into view. Captured by scrolling,
it renders correctly at 1440 and 390. At 390 px one mid-animation frame shows "Chat" over faded
editor text, and the resting frame is clean. Reviewers of this page should capture by scrolling.

## 8. What the owner already decided about this page

| Date | The owner's call | Where | What it rules out |
|---|---|---|---|
| 2026-12-02 | "The home page leads with the outcome; AI is the second point." | `owner-profile.md` | Leading with AI-tool pain (doctrine 1) or "The AI writes; the engine renders" as a section (doctrine 4) |
| 2026-12-04 | Five scenes; the Studio section and the three quality cards **leave** the main scroll to pay for them (pick 6, `cut`) | `2026-12-04-home-story-plan.md` §12, §16.3 | Adding a guarantees strip, a rubric section, a trade-offs block and a door fork back in |
| 2026-12-04 | Rule 1: "The visitor or their room is the subject of every headline. 'Lattice' is in none." | same plan, §4 | "Where Lattice draws the line" as a headline |
| 2026-12-04 | Five real readers read the built page; their words decide (slice 7) | same plan, §12 | Rewriting the page on a doctrine before the readers have read it |
| (#3763) | "drop the install and download talk" from the hero | `HeroCopy.tsx:24-25` | A command-line door in or near the hero |
| 2026-11-27 | License wording is drafted with care and approved by the owner | `2026-11-27-initiative-3540-map.md`, D2 | Putting "AGPL-3.0 with an output exception" on the homepage without that approval |

No item reverses these as proposed. Item 6 would reverse the #3763 call only if it moved above the close.

## 9. The plan, ranked

Ranked by what a wrong promise costs us, then by reader value per byte.

**How a change earns its place.** The Studio has no analytics, by design (`faq.md:121`), and we keep no
click counts, so no number like that can settle this. A new decision beats a past one in only two ways:

1. **It removes something false.** That always wins and needs no test. Item 1 is this kind.
2. **It wins a test written down before the build, run on real people.** Before anything changes,
   write the result that keeps it and the result that reverts it. Then score the current page and the
   changed page with the same script and the same readers. If the change does not beat the current
   page, it does not ship. Taste against taste keeps the current page, because a change costs churn.

**Neither page is proven yet.** The current page won its place through review rounds judged against
Apple and Nike principles (`2026-12-04-home-story-plan.md` §16), not through readers, and its own
success check (§13, check 4: four of five readers call it their story) has never run. This note's
proposals are opinions too. So the reader test is the next task, with a date, not a gate that
work waits behind. Agents can stand in as readers to find where people get confused, but they decide
nothing (HARD RULE #23).

**The test, fixed before any build.** Page A is the homepage as it stands after slices A to C ship.
Page B is A plus items 4 and 6. Item 3, the storage line, is a true fact, so it ships in slice C and
the test does not judge it. Each reader reads **one** page cold and is scored on that read only: ten
readers, five per page, assigned at random. Each answers the §10 script from the 2026-12-04 plan plus
item 2's question. The thresholds are fixed numbers, so a single reader cannot swing the verdict by
moving a comparison:

| # | Measure (the §10 script's own words) | B ships only if |
|---|---|---|
| 1 | After ten seconds on the first screen: "Who is this for? What would change for you?" Both answered correctly | at least 4 of 5 on B, and no fewer than on A |
| 2 | "What would stop you starting a deck tonight?" The answer names something the page could have answered | at most 1 of 5 on B |
| 3 | "Whose story was that, yours or the product's?" The answer is "mine" | at least 4 of 5 on B, as the 2026-12-04 plan requires of A (§13, check 4) |

Otherwise A stays. Of B's two lines, a line that no B reader mentions, and that moves no measure, is
cut before B ships. Five readers per page is a small test: it can catch a clear failure, not a fine
difference, which is why a tie keeps A. If only five readers can be found, all five read B cold, and
B must meet the fixed thresholds alone; measure 1's "no fewer than on A" then drops, since no one read A.
**Every item is a proposal for the owner to approve.** None is built, and none changes exported
bytes, so none needs the dark and light export sign-off. This note needs no changeset: a decision
note is not user-visible. Item 1 will need one when it is built.

### 1. Fix the false "Pixel-identical" claim on /features/ (off the homepage)

- **Section:** `/features/`, the Export rows (`features.astro:117`) and the page description (`:153`).
- **Problem:** "Every format comes off one engine and matches the others" is not true: PowerPoint is
  pictures by default, and no test compares formats. The doctrine's own boundary: the product must
  pass the rubric it teaches.
- **Proposal:** row title "Same source, same file"; body "Render the same source and theme twice and
  you get the same PDF, byte for byte. One Markdown file becomes a PDF, a PowerPoint, a PNG or a web page." The description drops
  "pixel-identical to PDF/PPTX/PNG/HTML" for "one Markdown file, exported to PDF, PowerPoint, PNG and HTML".
  If a "matches the others" claim is wanted back, it needs a test that compares formats first.
- **Evidence:** `pdf-reproducible.test.js`; `pptx-export.js:1-5`.
- **Risk:** none to the homepage. **Size:** XS, one file, a changeset. **Conflicts:** none.

### 2. Add one question to the reader test (no page change)

- **Section:** the cold-read script of the approved plan (`2026-12-04-home-story-plan.md` §10), slice 7.
- **Problem:** the doctrine's biggest claims are that skeptical readers look for "the catch", and that
  engineers bounce. Both are testable, and the test is already approved.
- **Proposal:** add "If you wanted to run this from a script or an AI agent, where would you click?" The
  script already asks the first question the doctrine raises: "What would stop you starting a deck
  tonight?" (§10, step 3). Record the answers verbatim with the others.
- **Evidence:** §4: the research on candor transfers from other domains.
- **Risk:** none. **Size:** XS, one line in a plan the owner approved. **Conflicts:** none.

### 3. Add storage to the first screen's small print

- **Section:** the hero's small print (`HeroCopy.tsx:52`).
- **Problem:** "Where your decks are kept" is a question a buyer asks first, and it sits in the footer.
- **Proposal:** "Free and open source, with nothing to install. Your decks stay in your browser and export to
  PowerPoint and PDF. The assistant helps only when you ask." Three sentences, each one breath aloud. Optional Drive sync and live sessions are features the visitor turns on, and the
  footer link keeps the full answer.
- **Evidence:** §6, row 4. **Risk:** the line is the page's only fine print, and five claims fit;
  a sixth would crowd the line. Confirm with the `fact-checker` before it ships, as the approved plan
  requires of every claim on the page (`2026-12-04-home-story-plan.md` §13, check 3). **Size:** XS, about 40 bytes of HTML. **Conflicts:** none; it goes under the H1 on
  wide screens and after the drawing on a phone, so the phone's first-screen word count does not change.

### 4. One honest line about a limit, in the close

- **Section:** the close (`sections.tsx`, `Close`), under "Every room is the boardroom." and its three
  finished decks, as small print beside "Free and open source. Nothing to install."
- **Problem:** the page names no limit. The doctrine's best-supported principle (§4, rows 5 and 7)
  says a limit named *after* competence raises trust, if it is tied to a reason.
- **Proposal:** "We leave out slide transitions so your words carry the deck. Want animation? Use Keynote."
  with "How we compare" linking to `/comparison/`. Small print, not a headline, so rule 1 holds.
- **Evidence:** the same limit, already candid, on /comparison/ (`comparison.astro:230`); transitions
  are ignored by design (`lib/core/deck-settings.prose.js:104`).
- **Risk:** it is the page's first negative sentence, and it lands next to the last button. If the
  readers in item 2 never ask "what's the catch?", it goes. Ship it after the reads, not before.
  **Size:** S, about 200 bytes of HTML. **Conflicts:** none if it stays small print.

### 5. Make "How Lattice compares" findable from the code entry point, not only from Marp

- **Section:** the footer's "Building with code" row (`sections.tsx:425`).
- **Problem:** "How Lattice compares" links to `/comparison/#vs-marp`, so a reader who wants the
  candor table lands mid-page on the Marp section.
- **Proposal:** link `/comparison/` (top), or rename it "How Lattice compares to Marp" if the anchor
  is deliberate.
- **Risk:** none. **Size:** XS. **Conflicts:** none.

### 6. Only if the readers ask for it: a code line under the close

- **Section:** under the close's button.
- **Problem (unproven):** engineers may not find the command line and agent entry.
- **Proposal:** one quiet line: "Building with code? Use the command line, or hand your AI agent our instructions."
  It moves the footer row up; it adds no section.
- **Evidence needed:** item 2's question. **Risk:** under the close, it respects #3763's
  call to drop install talk from the first screen; placed higher, it would reverse it. **Size:** S,
  about 250 bytes. **Conflicts:** the owner's #3763 call, if placed higher. That is the owner's decision.

**Bytes.** Items 3 to 6 together add under 600 bytes of HTML against 3,006 bytes of room under the ceiling, and no
JavaScript. No item needs a ceiling raise.

## 10. What the plan rejects, and why

| Doctrine proposal | Why not |
|---|---|
| A three-item "Architectural Guarantees" strip | Six of its seven claims are untrue as worded (§6); the one true claim fits in the existing small print (item 3) |
| A "Why deterministic?" rubric section, and "The AI writes; the engine renders" on the homepage | It reverses the owner's 2026-12-02 call (AI second) and the 2026-12-04 five-scene cut. It already lives on /comparison/, one click away in the top bar |
| Naming Gamma, Tome and Copilot pain in the hero | AI pain makes AI the subject. The drift scene already makes the point ("They already match") without naming anyone |
| "Where Lattice draws the line" as a section | It breaks rule 1 (no "Lattice" in a headline). One of its three limits is wrong (co-editing exists), and another, "deck #1 takes longer", is a cost, not a choice. Item 4 keeps the one limit that is a real choice |
| The 90-second "export a vector PDF" test | The Studio's PDF is an image PDF (§6). A test the visitor can fail on the default path is worse than no test |
| Splitting Studio and Playground in the top bar | Their nav descriptions already differ. The overlap is one sentence on /libraries/. If it needs fixing, that is a nav change for another line of work, not the homepage |

## 11. Slices

| Slice | What | Size | Waits on |
|---|---|---|---|
| A | Item 1: fix /features/ | XS, one PR | nothing |
| B | Items 2 and 5: the reader question and the footer link | XS, one PR | nothing |
| C | Item 3: storage in the small print | XS, one PR, with screenshots at 1440, 820 and 390 | nothing |
| D | The reader test: page A against page B, with the script and measures in §9 | owner's time: finding ten readers, or five | a date the owner sets |
| E | Items 4 and 6, kept or cut by the test | S, one PR | slice D |

A, B and C can ship as one PR from one session, one commit each. Slice C's storage line is a true
fact, so it ships now and the test does not judge it. Slice D is the owner's to schedule. If no date can be set, the owner picks a substitute (for example, the reader
from #3763 plus four people the owner names). It is never left open-ended.

## 12. Limits

- **The research agent read summaries for three sources** (Brehm 1966, Williams 1993, Aronson
  1966) and could not reach Eisend 2006's full text. The verdicts in §4 rest on those summaries.
- **No reader has read the page.** Every judgment in §7 is mine, against our written rules and the
  doctrine's principles. The five readers decide.
- **Offline was not tested on a real phone.** §6 marks it partly true from the code, and it stays
  off the homepage until a phone proves it.
- **Nothing here is built.** The proposed copy is a draft for the build session, checked against the
  code but not yet read by a `prose-checker`.
