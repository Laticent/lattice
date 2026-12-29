---
status: proposed
summary: >
  A plan to make the visitor the hero of the home page: one deck, followed through one week of a presenter's life.
  Each scene is shown in the animated-wireframe language the hero sketch already uses, with Feybon given one line.
  The owner approved round 4 of the prototype for the build: five scenes, one evening, a close that turns to every
  room. Includes the copy, the cuts that pay for them, the other first-touch surfaces, the owner's decisions and the checks.
---

# Home page story plan: the visitor is the hero

*2026-12-04 · a plan, a first draft and a static prototype, not a build · issue #3783 · follows
`2026-12-04-home-story-audit.md` · the next round of `2026-12-02-home-redesign.md` · evidence in
`2026-12-04-home-story/`: the first mockups in `storyboards/`, the slice 1 prototype in `prototype/`,
measured by `tools/prototype.mjs` (§16)*

> **Read §12, §16 and §16.3 first.** The owner approved round 4 of the prototype (§16.3) and later
> decisions (§12). Where §1 to §15 differ, those win: the page has five scenes, not seven (no "Who's in
> the room?" section, no scene 6 sketch, no founder's sentence, no principle 12 close); the readers read
> the page once it is built, not before (§2, §9 slice 0, §10, §13 item 4 and §15 still describe
> before-and-after reads); the hero stays an animated drawing; and the numbers PR 2 builds to are §16's,
> not §6's estimate. §1 to §15 keep the reasoning. Scene numbers: §6 counts seven scenes; §16 counts the
> five on the page (1 hero, 2 Wednesday 9:40 PM, 3 the venue, 4 Thursday, 5 the close).

## 1. The answer first

Keep what works: the sketch, the rooms, the live proof, the protected lines. Change the protagonist.

The page becomes **one deck, followed through one week of a presenter's life**. Tuesday the team sends
slides. Wednesday night you write. Thursday at nine the room sees it. Three months on, it comes back.
Each scene opens on a moment the visitor has lived, shows the better version (in the wireframe language
of the hero sketch, or in a live demo the page already has), and gives Feybon one line: what it did,
beside you.

Five moves:

1. **The headline belongs to the visitor and the room.** Recommended: "You tell the story. The room
   gets it." The first sentence is the one the owner picked on 2026-12-02. The second gives the payoff
   to the room. On the built page it sets in two lines at 1024, 1280, 1440 and 1920 px, where today's
   breaks mid-sentence.
2. **The first screen shows.** On a phone the sketch moves into the first screen: 54 words before it,
   down from 95, with the whole slide and the button on screen (the slice 1 prototype, counted the
   same way: §16).
3. **The sketch gets a night and a morning.** A scene line above it ("Wednesday night · board at 9:00
   AM") and one last beat in the room ("Thursday · 9:00 AM · the boardroom": their screen, your notes).
4. **Four scenes for the four things people want**: a frustration removed, a concern conquered, a
   problem solved, a life made easy. Three reuse demos the page already has. One is a new small sketch.
5. **An ending.** Principle 12, the owner's own sentence from the story page, and one last ask: "You
   know what to say. Now show them."

Then the other doors tell the same story: the share card, the Studio's description, its welcome deck's
cover, What is Feybon? and the overview.

The page keeps seven sections. The Studio section and the three quality cards leave the main scroll to
pay for the scenes. No new startup JavaScript. The HTML estimate lands at or under today's; the build
measures it.

## 2. The feeling, and how we will know

Three feelings, in this order:

1. **Recognition.** "That is my Wednesday night."
2. **Relief.** "It doesn't have to go like that."
3. **Resolve.** "I could walk in like that."

Five people who present for a living read the page cold, before and after, with one script (§10). The
question that matters most is its last: *whose story was that, yours or the product's?*

## 3. The story

**In one sentence.** You know what you want the room to understand; tonight you write it, tomorrow
they see it, and Feybon is beside you for the part that used to take the night.

**As a spine**, in the visitor's voice. Each line is a scene.

> Every time a deck was due, the night before went to the slides instead of the argument.
> One night you wrote it as you would a memo, and each slide was drawn as you wrote.
> Because of that, the evening went to what you would say.
> Because of that, you found the slide that was too full for the room before the room did.
> In the morning the board read the decision, not the decoration.
> And when the deck came back next quarter, you changed the numbers.

**Who is who**

| | On the page |
|---|---|
| The hero | The presenter: someone with something to say and a room to say it to |
| What they want | To be understood, and to walk in ready |
| What is in the way | Outside: hours of fiddling, a deck that drifts, a slide too full for the screen. Inside: "I know my material, and my slides don't show it." Why it is wrong: finish should not stand in for seniority (principle 12) |
| The guide | Feybon. Empathy: its builder says why he built it, on the story page, and it is this. Authority: the design is done before you start, and checked for the room |
| The plan | Write what you mean. Pick what the slide has to do. Walk in |
| At stake | The room's attention, and the night |
| The win | The room gets it, and the evening went to the argument |
| Who they become | Someone who presents as if they were already in the boardroom |

## 4. Rules for telling it

1. **The visitor or their room is the subject of every headline.** "Feybon" is in none.
2. **A scene opens on a moment the visitor has lived**, with a day and a place, and ends on something
   changed.
3. **Feybon gets one line per scene**: what it did, beside you. A fact that ships, in plain words.
4. **Show first.** On a phone the picture comes before the paragraph in every scene. A caption is
   twelve words at most.
5. **Give two and two.** Never explain what the picture has just shown.
6. **Promise only what Feybon can cause.** "The room gets it" is the ceiling. Never "the board
   approves".
7. **Honor, don't shame.** The enemy is the lost night and the tool that fights back. Never the
   visitor's old slides.
8. **AI is the helper who waits**: second, never the author. "By default" stays wherever approval is
   promised.
9. **Nothing invented.** No made-up person, quote or result. A drawn scene is labeled a sketch. A
   figure on a sample slide is illustrative, and the page says so.
10. **Protected lines stay verbatim.** Read the headlines alone and they tell the story in order.

## 5. How we show it

The animated wireframe is the page's own visual language. Use it for the visitor's world as well as the
Studio.

- **Draw their world, with the tool in it.** A due line. A wall screen. Their screen and yours. A deck
  coming back.
- **No faces and no stock photos.** A simple drawing lets any visitor see themselves in it.
- **A scene line above each picture**, in the page's mono label style: a day, a time, a place. Time is
  the thread. No elapsed times, so nothing reads as a measured claim.
- **The hero sketch's craft rules, unchanged.** CSS only (transform, opacity, clip-path). One timeline
  that plays when seen and then rests. Pause on anything over five seconds. Reduced motion shows the
  last frame. Tokens only, so it follows the palette and light or dark. Every drawn control checked
  against a screenshot of the real one.
- **Live wherever a claim can be live.** The engine still draws every slide.
- **A budget per new sketch**: about 3 KB of HTML (the hero's is 3.1 KB) and no JavaScript. Its CSS is
  measured too (the hero sketch's is about 12 KB before compression).

## 6. The stories (draft)

The words below are a first draft: mine, written to the house rules, not yet read by an independent
editor. ✔ marks a line on the page today. ✎ marks a new one.

**Superseded in part by round 3 (§16.2).** The page the owner picked has five scenes, not seven:
scene 2 becomes one line of finished decks in the close, scene 6 leaves, the founder's sentence
leaves, and the close drops principle 12's sentence for "You know what to say. Now show them." The
`COPY` object in `tools/prototype.mjs` is the current copy deck; this section keeps the reasoning.

### Scene 1 · The hero: the night before, and the room

**Their moment.** The deck is due in the morning, and you know what you want to say.

**Shown.** The sketch as it is, with a scene line and one more beat.

| Beat | Scene line | In the window | Caption |
|---|---|---|---|
| 1 | Wednesday night · board at 9:00 AM ✎ | New slide, "water", Waterfall ✔ | You pick how to show it. ✎ |
| 2 | | The headline types; six lines land; six bars rise ✔ | You write. The slide keeps up. ✔ |
| 3 | | Chat: "Make the headline say why." Apply. The headline changes ✔ | The assistant sharpens it. You approve. ✔ |
| 4 ✎ | Thursday · 9:00 AM · the boardroom ✎ | Present: their screen shows the slide; yours shows your notes and the next slide | Their screen shows the slide. Yours keeps your notes. ✎ |

**Words.**

- Above the H1 ✔: For decks that go to the board, the client, the committee.
- H1 (decision 1): **You tell the story. The room gets it.**
- Lead: Write what you mean, as you would a memo. Feybon designs each slide as you write, to a
  boardroom standard. Want help? An AI assistant drafts and tightens. By default, nothing changes until
  you apply it. (On a phone the first two sentences sit above the sketch and the rest below it.)
- Buttons: **Start a deck, free** ✔ · **See a finished deck**, which opens the 12-page board update
  instead of the 120-page gallery.
- Small print ✔: Free and open source. No account. Your decks are yours.

**Fixed on the way.** The step-2 number that fades out (audit §8, 3). "80" read from the engine (11).

**Mockups.** `storyboard-1-phone-first-screen.png`, `storyboard-2-desktop-hero.png`.

### Scene 2 · Who's in the room? ✔

Everything stays. Each room gains one line above its outcome line: the moment before the win. These six
are placeholders until people from each room give us theirs (decision 5).

| Room | Their moment ✎ | The outcome ✔ |
|---|---|---|
| Board and investors | The pack went out on Tuesday. They skimmed it before you stood up. | The board reads the decision, not the decoration. |
| Clients | Every rep has their own version of the pitch. | Every rep sends a deck that looks like the brand. |
| Public sector | A long agenda, and a short slot for your item. | Members see the recommendation and its evidence in one view. |
| Students | Week six. The proof is where the room gets lost. | Students follow the argument one step at a time. |
| Donors | They gave in the spring. Now they ask what it did. | Donors see what their gift did. |
| Specialists | One review, and every team wants its detail on the slide. | The team sees the plan, the risk and the code on one page. |

"I build with code" stays as it is.

### Scene 3 · Tuesday: a frustration removed

- **Scene line** ✎: Tuesday · everyone is sending slides
- **Headline** ✔ (protected): Every deck looks like it came from the same team — because it did.
- **Their moment** ✎: Four people wrote four parts. In a slide tool, someone stays late to make them
  match.
- **Feybon, beside you**: Set your colors and logo once, and every part comes out on brand. Share a
  link and edit together, up to four people at once. You choose meaning; the engine owns the pixels. ✔
- **Shown**: four slides that don't match beside the same four in one look, then the live palette
  carousel ✔ ("Change one setting. Every deck follows." ✔). The drift picture is `DriftDemo`, built in
  #2956 and cut in #3765: restore it from `210be186`, don't redraw it.

### Scene 4 · Wednesday, 10:20 PM: a concern conquered

- **Scene line** ✎: Wednesday, 10:20 PM · tomorrow's room has a wall screen
- **Headline** ✎: Find out tonight, not in the room.
- **Their moment** ✎: The slide looked fine on your laptop. Pick the screen it will be shown on, and
  see what the back row sees.
- **Feybon, beside you** ✎: It checks every slide against that screen, and names the problem and the
  fix. The Studio also grades how the whole deck reads.
- **Shown**: the venue demo ✔, untouched. The three cards above it leave.
- **Mockup**: `storyboard-3-phone-scene-and-close.png`, left.

### Scene 5 · Thursday, 9:02 AM: a problem solved

- **Scene line** ✎: Thursday, 9:02 AM · they look up at slide two
- **Headline** ✔: People decide in seconds. Give them a slide, not a paragraph.
- **Their moment** ✔: A deck has one job: to move what you know into the heads of the people who
  decide. A paragraph makes them hunt for the point; a slide built for one idea puts it in front of
  them.
- **Feybon, beside you** ✎: It has a layout for each job a slide does. Pick the job, and it draws your
  list as the chart.
- **Shown**: the memo beside the slide it became, then the job picker ✔. The memo card is
  `HeroBeforeAfter`, also in git at `210be186`.

### Scene 6 · Three months on: a life made easy

- **Scene line** ✎: Three months on · the board meets again
- **Headline** ✎: Next quarter, you change the numbers.
- **Their moment** ✎: The deck comes back, as board decks do. The design is already done.
- **Feybon, beside you** ✎: Ask the assistant to find every "Q3" and make it "Q4". By default, each
  change waits for your Apply.
- **Shown** ✎: a new small sketch. The slide strip. The ask types. A card lists one row per slide.
  Apply all. The numbers change and nothing else moves.

### Scene 7 · The close

- **Scene line** ✎: Any day · any room
- **Headline** ✎, from principle 12: You don't have to be in the boardroom to present like you are.
- **Line** ✎, from principle 12: An analyst's first proposal can carry the same finish as the
  partner's board deck. Then the argument does the talking.
- **The guide's voice** (decision 4), verbatim from the story page: "I built Feybon because I can't
  stand what the slide tools we all use do to the people who use them." Sharmarke Aden, who builds
  Feybon · Read the story
- **The last ask** ✎: You know what to say. Now show them. **Start a deck, free** · See a finished deck
- **One quiet row under it**, for the three worries that stop a start: where your decks are kept,
  PowerPoint, and what the assistant can touch. Each is one link into the FAQ. Then: Get an email when
  the desktop app ships
- **Mockup**: `storyboard-3-phone-scene-and-close.png`, right.

### The headlines, read alone

1. You tell the story. The room gets it.
2. Who's in the room?
3. Every deck looks like it came from the same team — because it did.
4. Find out tonight, not in the room.
5. People decide in seconds. Give them a slide, not a paragraph.
6. Next quarter, you change the numbers.
7. You don't have to be in the boardroom to present like you are.
8. You know what to say. Now show them.

Three are on the page today, and the first keeps its first sentence. "Feybon" is in none.

### What leaves the main scroll, and where it goes

| Today | Bytes of HTML | Goes to |
|---|---:|---|
| "The same deck, without installing anything." (the Studio section) | 6,055 | Its rows become scenes: writing is the hero; asking is beat 3 and scene 6; presenting is beat 4. "No account" stays in the small print and the FAQ. The welcome-deck preview leaves |
| The three quality cards | 2,079 | One sentence in scene 4; the full account on `/features/` |
| The three "Say more" beats | 832 | The job picker's one-line intro |
| "Where to start." and its three cards | 4,895 | The close, and one quiet row for the FAQ and the waitlist |
| The three step labels above the sketch | 372 | One caption per beat |

### What it costs

Measured on the built page at `c813e83b`: home HTML is 110.9 KB under a 115.4 KB ceiling, with 4.5 KB to
spare. The five rows above are 14.2 KB of it. The additions are estimates until built: the room beat
1 KB, the captions 0.4 KB, six scene lines and four "beside you" lines 1.5 KB, the new sketch 3 KB, the
close and its quiet row 2 KB, six moment lines 0.6 KB, the two restored pictures 3 KB. That is about
11.5 KB added, which would leave the page a little under today's. If the build lands over the ceiling
it stops and asks, as the route-budget rules say; this plan asks for no raise. Startup JavaScript: none
added.

**Measured on the round 1 prototype:** 115,482 bytes of HTML, 1,946 bytes over today's 113,536 and
2,688 bytes under the 115.4 KB ceiling (118,170 bytes). **Superseded:** round 4 measures 73,197 bytes
(§16), because the audience section and its six live slides leave. PR 2 builds to §16's number, with
room to spare.

### Every claim, and what backs it

| On the page | What ships | Checked |
|---|---|---|
| The slide keeps up as you write | The Studio re-renders on each edit | Home-redesign note §18 |
| The assistant's changes wait for you, by default | Review is the chat's default mode; Auto applies at once | `design/skills/studio.md` |
| Find every "Q3" and make it "Q4" | The chat's `replace_text` tool: one row per slide, Apply all | `design/skills/studio.md` |
| Their screen, your notes and the next slide | Present's Stage window and presenter view | `PresentOverlay.tsx` ("notes and the next slide alongside, only while a Stage is open"); Stage seen on the local build |
| It checks every slide against that screen | `venue:` and the `capacity-scale` check; the demo is live | `engine-facts.ts` and its test |
| One slide, three layouts (the Thursday scene's switch: Waterfall, Bars, Table) | One Markdown body under three `@meta` lines (`waterfall`, `bar` `row`, `list-tabular` `metric`), drawn by the engine at build time | `room-decks.ts` `DESIGN_LAYOUTS`; `design-slides.test.ts`; the home bake's pixel gate |
| The Studio grades how the whole deck reads | The Coach's deck read | `QualityLayers` on the page today |
| Up to four people at once | Live sessions | The FAQ and the privacy page |
| PowerPoint with text you can edit | The editable export | October audit §16; real PowerPoint still UNVERIFIED |
| A rehearsal clock that says "On pace" (an option for beat 4) | Present's Rehearse mode | Seen on the local build: `0:00 / 3:00`, "On pace" |

## 7. The other doors

| Door | Change |
|---|---|
| The share card | The H1, and the hero's finished slide on "their screen", in the palette the page opens in. `tools/make-og-card.js` |
| Title and description | "Feybon — You tell the story. The room gets it." A description that opens with the visitor |
| "See a finished deck" | Opens `/examples/board-update.pdf`. The gallery keeps its true name: "Every layout (PDF)" |
| The Studio's description | Says what the Studio is for. Drops "A live prototype of the app redesign." |
| The welcome deck's cover | Today "Markdown for the boardroom". The owner's words (decision 3) |
| What is Feybon?, overview, getting started | The Studio is the first way in |
| Principle 5 | PowerPoint with text you can edit |
| The story | The owner's page and pen. Proposed edits only: the first sentence's definition, and one paragraph on the Studio |
| The principles | One frame per principle as scenes ship (2, 3, 8, 10 and 12 map to scenes). Its own card |

## 8. Proof from real people

The page has none, and nothing here invents any. The cold reads in §10 are the way to the first real
sentences. When one reader agrees to be quoted, a strip named "What happened in the room" takes it,
between the rooms and scene 3. Until then the strip does not exist. This is the one part of the plan
blocked on the owner (`followups.d/2956-p2-home-page-next-round.md`).

## 9. How it gets built

Three pull requests, so the 🗺️ plan card goes on the issue before the third opens
(`engineering/workflow/fleet.md`).

| Slice | What | Gate |
|---|---|---|
| **0. Before** | The cold read of today's page with five readers (§10). The owner's six picks (§12) | Recorded in the design note, anonymously unless a reader says otherwise |
| **1. The design note** (PR 1) | A storyboard for every scene, drawn as static prototypes at 390 and 1440 px, light and dark. The copy deck. The claims table. The byte budget, measured from the prototypes | Read cold, before the owner sees it, by reviewers who have not seen this plan: a sales-and-marketing lead, a copy editor (`prose-checker`), a visual and motion reviewer, an `inversion` pass ("how does this page make sure nobody cares?") and a `fact-checker` on the claims table; one `checker` grades. Six agents. Then the owner approves in one round |
| **2. The hero** (PR 2) | The H1 pick. The phone order. The scene line. The room beat. The step-2 fix. "See a finished deck" opens the board update | `e2e/hero-walkthrough.spec.ts` covers the new beat, Pause and reduced motion. A new check holds the H1 to one sentence per line at 1024, 1440 and 1920 |
| **3. The scenes** (PR 2) | Scenes 3 to 6. The Studio section and the quality cards leave. The two pictures come back from git. The new sketch | Every live demo still draws; `engine-facts.test.ts` still pins the venue claims |
| **4. The rooms** (PR 2) | The moment lines, in each room's own words | From the cold reads, not from this draft |
| **5. The close** (PR 2) | Principle 12, the owner's sentence if he says yes, the last ask, the quiet row | |
| **6. The doors** (PR 3) | §7 | The discovery check stays green: unique titles and descriptions |
| **7. After** | The same five readers, the same script. As-built numbers in the note. `owner-profile.md` gains the decisions | |

Every pull request carries what the repo already asks for a website change: screenshots at 1440, 820
and 390 px in light and dark, every palette at 1440 px, no sideways scroll, axe 0, the route budget,
the protected lines checked one by one, a changeset.

## 10. The cold-read script

For five people who present for a living, one from each of at least three rooms. On their own phone.

1. Show the first screen for ten seconds, then hide it. Ask: Who is this for? What would change for
   you? What would you tap?
2. Hand the phone back for two minutes. Ask them to think aloud. Note where they stop, smile, frown or
   skip.
3. Ask: Whose story was that, yours or the product's? Which moment was your week? What would stop you
   starting a deck tonight?
4. Ask for the night before their last big deck, in their own words. This is where the rooms' moment
   lines come from.
5. Ask whether one sentence of theirs may go on the page, with a first name and a role, or without.

Write down what they say, word for word. Use the same script before and after.

## 11. Options considered

| Option | What it is | Why not, or why |
|---|---|---|
| A. Leave the page | Fix only the defects in audit §8 | Cheapest. Leaves the page's subject as it is, which is the brief |
| B. Words only | Rewrite the headlines around "you"; no new pictures | Fixes the grammar. Leaves a phone's first screen as 95 words, and "show, don't tell" untouched |
| **C. One deck, one week** (recommended) | This plan | Changes the protagonist with the page's own assets, inside its budget, one slice at a time |
| D. A deck that presents itself | The hero is a narrated Feybon deck playing in the page (the Guide and the player exist) | The strongest "show". Heavy for a first screen, and a deck about Feybon makes the product the hero again. Worth a separate look as a "watch the story" control that loads on a tap |
| E. Real people's decks | A wall of decks made with Feybon, with their authors' words | What Nike and Apple would do, and the right end state. Blocked: there are no outside users on record yet. §8 is the first step toward it |

## 12. Decisions for the owner

**Decided, 2026-12-04** (owner, in session `session_015KSkL64GKvoWvyR2D5KGC2`, event
`9678a530-563d-4582-8cb6-0fb1e3824575`): every recommended pick. 1 `room`, 2 `beat`, 3 `doors`, 4 `yes`,
6 `cut`. For 5, the owner finds the five readers and they are quoted **anonymously**. The 🗺️ plan for
the line (`line:home-story`, one session, three pull requests, 10 agents, no ceiling raise) was
approved in the same event and is on #3783.

**Changed later, 2026-12-04** (owner, same session): the owner picked round 3 of the prototype
(§16.2). That cuts the founder's sentence from the home page, which reverses pick 4's `yes` for this
page; the sentence stays on `/story/`. The hero's resting frame moves from the room to the writing
beat; pick 2's `beat` still holds. In round 4 (§16.3) the owner asked for every improvement, which
changes scene 4's protected headline to "Slide two. They get it in seconds."

**Decided, 2026-12-04, later** (owner, same session): (1) the copy: "the best outcome", left to the
session; of the Apple and Nike rewrites only the venue scene's "Fix it tonight." is taken (§16.3).
(2) "Build the real page": the design is approved, and PR 2 builds it. Asked next, the owner kept the
hero an animated drawing of the Studio, made faithful to it, with the word "sketch" dropped
("Drawing, made faithful"), over real screenshots. (3) "We land the new page and then we get feedback": slice 0's
before-reads are dropped; the five readers read the page as built (slice 7).

The options as they were put:

1. **The H1's second sentence.**
   - *Keep "Feybon designs the deck."* No change. Feybon keeps two of the headline's three lines.
   - *"The room gets it."* **Recommended.** Keeps your first sentence, gives the payoff to the room, and
     sets in two lines at every desktop width measured. The lead and the sketch then carry what
     Feybon does.
   - *"You know what to say. Now show them."* as the whole H1. The most attitude. A new first sentence
     two days after you picked this one, and three lines on a phone. Recommended as the page's last
     line instead.
   - If silent: the second is prototyped beside the first for the cold reads, and nothing ships.
2. **How the hero shows the morning.** One more beat in the same window (**recommended**: one window,
   one story, least markup), a second small frame beside it, or captions only. If silent: the first two
   are both prototyped, and you pick from a phone recording.
3. **How far this goes.** The home page only; the home page and the doors in §7 (**recommended**: the
   story breaks one click from home today); or both plus the Studio handoff, where the room you picked
   opens its worked deck instead of a blank one. The handoff is a Studio change and needs sizing first,
   so it gets its own card. If silent: home and doors, and the welcome deck's cover waits for your
   words.
4. **Your name and your sentence on the home page.** Yes (**recommended**: a guide with a name earns
   more trust than a brand, and both are already on the story page) or no. If silent: the close ships
   without it.
5. **The five readers.** Who are they, and may we quote them? This is the one thing only you can
   supply. The reader from #3763 can be the first, which closes that issue's last check. If silent: the
   build waits at slice 0, because the plan's main check cannot run.
6. **What leaves.** The Studio section and the three quality cards leave the main scroll, and "Where
   to start." becomes the close and one quiet row (**recommended**). Or nothing leaves, and the scenes
   need a bigger HTML ceiling. If silent: they leave in the prototypes, and you see the page both ways
   before anything merges.

## 13. Done when

1. On a 390 × 844 phone, the first screen shows the H1, the primary button and the whole slide of the
   sketch, with no more than 55 words between the header and the sketch (today 95; the mockup has 50).
2. Every H1 and H2 on the page has the visitor or their room as its subject, each H1 sentence sets on
   one line at 1024, 1440 and 1920 px, and the headlines read alone tell the week in order.
3. Each scene shows its picture before its paragraph on a phone, and every claim on the page has a row
   in the claims table that a `fact-checker` has confirmed.
4. Five real readers have read the page cold, before and after, with the script in §10. In the after
   read, at least four say within ten seconds who it is for and what would change for them, and at
   least four call it their story rather than the product's. Their words are on file. None is
   invented.
5. Home HTML is under its ceiling with no raise; no startup JavaScript is added; the phone page is no
   taller than today's 9,300 px.
6. The share card, the Studio's description, What is Feybon? and the overview tell the same story,
   and no first-touch surface outside the developer door opens with "Markdown" or calls the Studio a
   prototype.
7. Audit §8's defects 1 to 11 are fixed or carry a recorded reason; 12 has its own card.
8. Screenshots at 1440, 820 and 390 px in light and dark, every palette at 1440 px, axe 0, reduced
   motion checked, and a real phone in the owner's hand.

## 14. Risks

- **"The room gets it" promises a result.** It is no bigger than the room lines the page already
  prints, and rule 6 holds the line there. If readers hear a guarantee, "The room sees it." is the
  fallback.
- **Any deck tool could say "The room gets it."** The same is true of today's H1, and of most lines
  that honor the reader. What only Feybon can show sits directly under it: the slide drawn as you
  write. If readers cannot say what Feybon is after ten seconds, the lead opens with a claim the page
  already makes and nobody else can: "The design is finished before you start."
- **Scene lines could read as cute.** They are the first thing to go if readers stumble; the scenes
  stand without them.
- **Cutting the Studio section could hide the product.** The hero is the Studio, and the first
  question in the cold read is "what is this?".
- **The moment lines are mine**, not the rooms'. Slice 4 takes them from readers.
- **The H1 would change two days after it shipped.** The change is one sentence, and the cold reads
  decide, not opinion.
- **A drawn room is not proof.** It is labeled a sketch, and §8 is the path to the real thing.
- **Bytes.** The estimate in §6 is not a measurement. The prototypes in slice 1 are.

## 15. What this plan is not

- **Not built.** The prototype in §16 edits the built page in a headless browser; `docs/` is untouched.
- **Not read by real people yet.** No reader has seen the page or the prototype. Slice 0 is the
  owner's; the rooms' moment lines stay placeholders until it runs.
- **Not endorsed by the people cited.** The audit's §9 applies their published work; that is all.

## 16. The prototype (slice 1)

Every scene of the round 4 page (§16.3; five scenes, numbered as on the page) applied to the page built from `main` at `691de1e3`, by
`2026-12-04-home-story/tools/prototype.mjs` (Playwright, Chromium 157). The page itself is the
real build: the live slides, the venue demo and the job picker are the shipped islands. What the
script adds: the new copy, the scene lines, the room beat, the progress marks, the close, and the
two pictures cut in #3765, rendered from `210be186` by `tools/render-old.tsx` into
`tools/pictures.json` with their CSS in `tools/drift.css`. The Studio section, "Who's in the room?"
and "Where to start." leave the main scroll; the FAQ row and the waitlist form move to the footer.
This is round 4 of the prototype, the cutting pass the owner asked for (§16.3); rounds 1 to 3 are in
git history (round 3 at `3ddc3a9f`) and in §16.2.

**What it measured** (`data/prototype-measure.json`):

| Check (§13) | Today | Prototype | Bar |
|---|---:|---:|---|
| Home HTML, bytes | 113,536 | **73,197** | under 118,170 (115.4 KB), no raise |
| Words between the header and the sketch, 390 × 844 | 95 | **51** | ≤ 55 |
| The sketch's slide within the first 844 px of a phone, headless Chromium | no (window at 756 px) | **yes** (585 to 763 px of 844) | whole slide |
| Primary button on the first phone screen | yes | **yes** (360 to 400 px) | |
| H1 sentences, lines each at 1024 / 1440 / 1920 px | 1 and 2 | **1 and 1** at all three | one line each |
| Phone page height, 390 px, islands loaded | 9,300 px | **4,988 px** | ≤ 9,300 |
| Desktop page height, 1440 px | 7,110 px (audit) | 4,011 px | |
| Startup JavaScript added | | **0** (`scriptsAdded` −1: islands fewer) | 0 |

Most of the 40 KB of HTML saved is the audience section's six live slides. The prototype's CSS is 7.0 KB, plus 4.3 KB for the two restored pictures (`tools/drift.css`), before
compression. The numbers in this section are the last run's `data/prototype-measure.json`, which
also holds the storyboards' run; rerun the script and they regenerate together. In the build it goes in `landing.css`, a stylesheet, so it does not count against the
HTML ceiling.

**The storyboards**, at 390 and 1440 px, light and dark, in `prototype/`:

| Scene | Files |
|---|---|
| The first screen | `first-screen-<width>-<mode>.jpg` |
| 1 · the hero, its three beats | `beats-<width>-<mode>.jpg`; the resting frame (writing) in `scene-1-*` |
| 2 · Wednesday, 9:40 PM, four parts, the drift picture back | `scene-2-*` |
| 3 · Wednesday, 10:20 PM, the venue demo at one screen | `scene-3-*` |
| 4 · Thursday, 9:02 AM, the memo beside the slide it becomes | `scene-4-*` |
| 5 · The close | `scene-5-*` |

**The first-screen row is the full 844 px screen height, not what a visitor sees.** Safari's bars on a
real 390 × 844 iPhone leave about 660 to 750 px, and the slide ends at 763 px, so on a real phone the
slide's foot may sit just under the fold. UNVERIFIED (#23): a real phone can only load the built page,
so PR 2 checks it on an iPhone and trims the hero's top if the slide does not clear the fold.

**What a static prototype cannot show.** Motion: the room beat is drawn as a frozen frame, and PR 2
animates it on the hero's one timeline, with Pause and reduced
motion. A real phone, WebKit and Gecko: UNVERIFIED, as in the audit. The moment lines are this
plan's placeholders, not readers' words.

**Choices the prototype made that the plan left open.**

- On a phone the hero reads: the line above the H1, the H1, the lead, the buttons, the sketch with
  its three progress marks, then the small print. The assistant's line lives in the small print.
- The hero rests on the writing beat, so reduced motion shows words becoming a slide. The scene
  line reads "Wednesday, 9:00 PM · the board meets at 9:00 AM" on beats 1 and 2 and "Thursday, 9:00 AM · the
  boardroom" on the room beat. The clock then runs forward: 9:40 PM, 10:20 PM, 9:02 AM, 9:40 AM.
- Each scene's picture comes before its paragraph on a phone. On a desktop the paragraph sits
  beside the picture, and the venue demo runs full width below at one screen, with a link to the
  rest. Its tab row is hidden in the prototype; PR 2 decides whether it goes or waits behind the link.
- Scene 4 sets the memo beside the hero's own waterfall, which carries the memo's numbers. The job
  picker leaves the page for "See every layout →": none of its six examples is the memo's slide.
- The venue demo's warning reads in plain words in the prototype ("Too full for a conference
  screen: 5 tiles, room for 4." and "Fix: Split it into two slides"), edited after it hydrates. PR 2
  makes that change in the layout, with its test.
- The close turns from the board to every room, then offers three finished decks for other rooms
  before its button. The FAQ row and the waitlist form sit at the top of the footer.

**The copy deck.** The words as they now stand are the `COPY` object at the top of
`tools/prototype.mjs`; where they differ from §6, the prototype is current. PR 2 builds from it.

### 16.1 The review panel

Five reviewers read the prototype cold (§9, slice 1; their reports: `data/review-panel.md`): a sales-and-marketing lead, `prose-checker`,
a visual and motion reviewer, `inversion` and `fact-checker`. None saw this plan's reasoning; the
fact-checker read the claims tables.

**What changed in the prototype because of it.**

| Finding | From | Change |
|---|---|---|
| Scene 5's "draws your list as the chart" is wrong for five of the picker's six jobs | fact-checker | "…draws your list in the layout built for it." |
| The close's headline paraphrased principle 12 | fact-checker | Principle 12's own sentence: "You don't have to be presenting to the board to present like you are." |
| "Feybon, beside you." four times reads as a stamp, and leaves "It…" lines with no subject | prose, sales | The label once, in scene 3; the others open with "Feybon" |
| The hero caption is a garden path and repeats the beats | prose | "A sketch of the Studio. You write and the slide keeps up. In the room, their screen shows the slide and yours shows your notes." |
| The apply caveat said three times in scene 6, and "your Apply" | prose | The caption names the rows only; the line says "By default, each change waits until you apply it." |
| PowerPoint, install and "where do my decks go" are the first objections and sit at the end | sales, inversion | The small print under the buttons: "Free and open source. No account, nothing to install. Export to PDF or PowerPoint. Your decks are yours." The FAQ row stays in the close |
| The room beat inverts in dark mode | visual | The stage stays dark in both modes |
| "Their screen" reads as the progress bar's label; the next slide is an empty box | visual | A "Their screen" tag on the slide; a drawn next slide; the bar reads "Slide 2 of 6" |
| The room beat crowds a phone | visual | On a phone "your screen" stacks under the slide, which grows, and the axis labels drop |
| The scene 6 sketch is below the hero's craft and shows "Applied" against "waits for your Apply" | visual | Thumbnails with a title and a motif, the three changed slides outlined, 11 px floor, "Apply all" waiting, the chat under the strip on a phone |
| Headline orphans ("it did.", "room.") | visual | `text-wrap: balance` on scene headlines; the close's last ask sets one sentence per line, as the H1 does |
| The close sits in the left half at 1440 | visual | Centered at 62ch |

**What it found that is right but not this slice's.**

- **Scene 4 speaks code at its peak** (`capacity-scale`, `venue: huddle`, "On a 16:9 deck…") (sales,
  inversion). The venue demo prints the linter's own words on purpose: it is proof the page cannot fake.
  PR 2 keeps the words and puts a plain sentence first ("Too full for a conference screen: five tiles,
  room for four."), with the rule's name as the small print. A demo change, so it lands with its test.
- **Picture before paragraph leaves scene 4's instruction under two demos on a phone** (visual). The
  plan's rule 4 holds; PR 2 adds a one-line caption above the demo instead.
- **Beat 1 shows an empty slide; Write and Present are both filled** (visual). The sketch as it ships
  today; PR 2's hero slice fixes both with the step-2 color fix.
- **Beat 3 to beat 4 motion** (visual): a tap on Present, the editor fades as the stage fades in
  (about 300 ms), the slide moves into "their screen" (about 600 ms, the sketch's own easing), "your
  screen" follows 120 ms later, the bar fills last, the scene line cross-fades. Reduced motion: a
  cross-fade only. PR 2 builds it to this.
- **The scene 3 carousel's panel is indented off the column, and its label is not under the chosen
  swatch** (visual). On today's page too: logged for PR 2, which touches that section.
- **The palette row's 18 swatches are product-tour noise** (sales). Kept: it is the protected claim's
  live proof.

**Where the reviewers disagree with the owner's picks, for the owner.** Neither changes a pick; both
are on the ❓ card on the PR.

- The sales lead hears "The room gets it." as a promise and reads the founder's sentence as a grievance.
  The plan's risk §14 already names the first, with "The room sees it." as the fallback, and the cold
  reads decide it. The owner picked `yes` for the sentence.
- The inversion pass and the sales lead both say the cut sections took the only real view of the
  product and the install-free line. The small print now carries the line. "See a finished deck"
  opens a real Feybon deck. A real Studio frame in the hero would cost the sketch.
- Inversion: scene 6's payoff (find and replace) is something PowerPoint does too. What PowerPoint
  does not do is keep every slide's design when the numbers change; the line "The design is already
  done." carries that, and the cold reads test it.

**Scores** (sales lead, "would a presenter start a deck tonight?"): today 5/10, the prototype 6/10,
before the changes above.

### 16.2 Rounds 2 and 3: the Apple and Nike lenses

The owner asked how Apple and Nike design and advertising experts would score the page, then asked
to raise the score to 9.5. Two personas read each round cold, with the same prompt every round and a
fresh agent each time: one reasoning from Apple's published marketing practice, one from Nike's and
Wieden+Kennedy's. Neither is a real Apple or Nike employee. Their reports: `data/review-panel.md`
§6 to §8.

| Overall, out of 10 | Today | Round 1 | Round 2 | Round 3 |
|---|---:|---:|---:|---:|
| Apple lens | 5 to 6 | 7.5 | 7.5 | 7 |
| Nike lens | 4.5 | 7 | 7 | 7 |

**What changed between rounds.** Round 2 took the changes both lenses agreed on: a close with one
headline and one button, the principle 12 headline cut, the founder's sentence moved into the
Wednesday scene, the FAQ row and the form moved to the footer, the audience section moved after the
story, the scene 6 sketch cut, three hero beats instead of four, plain words in the venue demo.
Round 3 took the next set: the hero rests on the writing beat under "Wednesday night", the three
beat captions become progress marks, "A sketch of the Studio." goes, the founder's sentence leaves
the page, the audience section becomes one line of three finished decks in the close, one example
each in the venue and job demos, and the Wednesday headline "Four people wrote it. It reads as one
deck." The owner picked round 3 and the forward clock (9:40 PM for the Wednesday scene).

**What we learned.** A cold persona read of a static prototype settles near 7, whatever changes.
Each fresh reader finds three new things, and by round 3 the lenses reversed their own earlier asks:
the Apple lens asked for the writing frame at rest in round 2 and for the room frame in round 3, and
the founder's sentence went into scene 3 and then off the page at its asking. More rounds would chase
noise. What every round kept, across six reads: the H1, the night-to-morning timeline from the
presenter's chair, "Find out tonight, not in the room.", the close "You know what to say. Now show
them.", and the venue before and after. What is left needs the build, not the prototype: a faithful
drawing of the Studio instead of a sketch, the motion, and pictures large enough to read on a phone. The bar
that decides is the five readers (§10), not these scores.

**Open for the owner, from round 3.** The Nike lens hears scene 4's protected headline "People
decide in seconds. Give them a slide, not a paragraph." as a lecture and offers "Slide two. They have
it in seconds."; it also offers "Walk in ready." as the brand's short line. Round 4 (§16.3) took both,
on the owner's word: the headline, and "You walk in ready." on the room beat.

**The agent budget.** Rounds 2 and 3 took four agents, two over this line's ten, on the owner's OK.

### 16.3 Round 4: the cutting pass

The owner asked for every improvement the round 3 reads named that a prototype can carry. A cutting
pass in the spirit of Saint-Exupéry ("nothing left to take away") and Rams ("less, but better"),
read by me against their published principles, not by a cold reader. No agents.

| Round 3 finding | From | Round 4 |
|---|---|---|
| Each scene stacks six layers | Apple lens, restraint 6 | Each scene keeps the time, the headline, one picture and one sentence; the "beside you" lines go |
| Scene lines carry extra words | cutting pass | Time only: "Wednesday, 9:40 PM", "Wednesday, 10:20 PM", "Thursday, 9:02 AM", "Thursday, 9:40 AM" |
| The lead asserts what the picture should prove | cutting pass | "Write what you mean, like a memo. Feybon designs each slide as you go." |
| The venue demo explains itself | Apple lens | Its two paragraphs leave; the before, the plain warning and the after stay |
| The slope chart sits alone, its caption repeats it | Apple lens | The memo beside the slide it becomes |
| Scene 4's headline lectures | Nike lens, owner's OK | "Slide two. They get it in seconds." (was protected; the owner changed it) |
| The payoff line said twice; the fine print twice | both lenses | Beat 3 reads "You walk in ready."; "You look up. They're already with you." only in the close |
| No ownable short line | Nike lens, brand 6 | "You walk in ready." on the room beat |
| The page reads as boardroom only | owner | The board stays the one story; the close adds "Every room is the boardroom." (Nike lens, round 1) and, before its button, "Pitching clients, teaching, raising money? See a finished deck for your room:" with three decks (Apple lens, round 2) |

**Read aloud.** The owner asked that the page read aloud exceptionally well. Every line was read
aloud; seven tripped and changed:

| Was | Now | Why |
|---|---|---|
| "Write it like a memo." | "Write what you mean, like a memo." | "it" pointed at nothing |
| "board at 9:00 AM" | "the board meets at 9:00 AM" | clipped aloud |
| "Four people wrote it. It reads as one deck." | "Your team's slides arrive. They already match." | who the four were was never said |
| "…every part comes out on brand." | "Set your colors and logo once. Feybon does the rest." | "on brand" is jargon, and the picture's own caption already says every slide matches, whoever writes it |
| "…against tomorrow's screen…" | "…against the screen they'll see. Fix it tonight." | a screen has no tomorrow; the Nike lens's ending is shorter aloud |
| "They have it in seconds." | "They get it in seconds." | echoes the H1's "gets it" |
| "…Nothing to install. Walk in ready." | "…Nothing to install." | a tagline in the small print reads as a slip |

**Still the build's, not the prototype's:** a faithful drawing of the Studio in the hero (the owner's pick, §12), its motion, and pictures
large enough to read on a phone (the drift cards). The bar that decides is the five readers.

### 16.4 The Thursday scene shows its slide in three layouts (#4224, 2026-12-28)

The scene's "after" was a drawing: the hero's waterfall at rest, made by hand in CSS. It repeated the hero and
showed one layout. It is now the engine's own slide, drawn at build time (`2026-12-05-home-bake.md`), in three
layouts of the same six numbers: a waterfall, bars and a table. Three labeled radios in the frame's caption bar
switch between them. The scene's time, headline, sentence and link do not change, and neither does the memo.

- **One slide.** The three share one body and differ in their `@meta` line only (`room-decks.ts`
  `DESIGN_LAYOUTS`). `design-slides.test.ts` fails if the engine draws a different headline, label or figure in
  any of them. The waterfall adds its scale ($0 to $15M); no layout draws another word the others lack.
- **Not the issue's example.** #4224 suggested one claim and three figures in a ledger, cards and a big number.
  A `big-number` slide carries one figure, and `stats` crowds past five tiles (`stats.docs.md`), so neither
  holds the memo's six lines whole. The three layouts here do, which is what lets the test be exact.
- **The frame holds still.** The page's HTML holds the whole frame: the caption bar with the switch in it, and
  the 16:9 stage. Nothing in the scene moves when the slides arrive or when the layout changes
  (`home-design-switch.spec.ts`). The switch has no transition, so reduced motion has nothing to turn off.
- **The slide on show first.** The island draws the slide a reader sees, then the other two once it is in and
  the browser is idle, or at the first press, focus or choice in the frame (`DesignDemo.tsx`). Drawn all at
  once, the two a reader does not see kept the one they do waiting. Measured in a phone-sized window with the
  processor slowed four times, scrolled straight to the scene: the slide on show is in 0.9 s after the scroll
  begins, just before the scroll ends (1.0 s), the median of five runs. An earlier build that drew all three at
  once took 1.7 s; that run was not kept. The scene was plain HTML before, so the three frames are new work for
  the page: about 0.9 s more of it at that speed on a quiet machine. The longest task stays within 10 ms of the
  longest before, and the time tasks spend past 50 ms grows by about 60 ms (medians, 78 to 141 ms).
- **The switch is the browser's own.** Three native radios under drawn labels, the technique of the hero's pause
  control. The keyboard, a tap and a screen reader get the platform's radio group: one tab stop, arrows move the
  choice (around the ends too in Chromium and Firefox, not in WebKit), and it is announced as one of three. It
  shows when the first slide does: until then the frame keeps the switch's space and hides it, so the
  frame never offers a control that would do nothing. The island takes up the choice the radios hold, which a
  browser puts back on the way back to the page. The chosen radio has a thicker border, so the choice does not
  rest on color, and takes the system's selection colors in high contrast. In each of the site's 18 palettes,
  light and dark, the words of the switch keep 4.5 to 1 against their ground, and the chosen border and the
  keyboard's ring keep 3 to 1 (`home-design-switch.spec.ts`). One thing the browser does not do everywhere:
  WebKit does not count a radio that an arrow key moved to as focused by the keyboard (`:focus-visible`), so the
  focus ring vanished on the first arrow. The island marks the frame when an arrow key moves the choice
  (`data-keys`) and the ring stays; a pointer clears the mark. A first build used the site's shared radio group
  (`ui/radio-group`). It worked, and it cost every page: the bundler moved code the pages already loaded into new
  startup files, 195 to 785 more bytes gzipped on each of the five budgeted routes, the Studio's among them.
- **No startup script added.** Both deferred demos load one lazy chunk (`HomeDemo.tsx`) through the eager half
  the page already had (`LiveDemos.tsx`). The home page's startup script is 13 bytes smaller gzipped (157,377 to
  157,364) and the other four budgeted routes keep their size to the byte, so §13's check 5 holds.
- **What it costs.** #4224 asked for no added height on the phone. This misses that. On a 390 px phone the
  switch takes its own row under the frame's title, and the page is 5,186 px tall, 64 px more than before
  (5,122 px); with a mouse at that width it is 41 px more (5,100 to 5,141). At 820 px on a touch screen it is
  13 px more (4,846 to 4,859) and at 1440 px 4 px more (4,243 to 4,247). §13's limit is 9,300 px. The home
  page's HTML grows 984 bytes (78,382 to 79,366, under its 85,141 ceiling). The file of baked slides goes from
  44,211 bytes gzipped with six slides to about 29,700 with nine, because the slides now share one copy of the
  texture definitions, and it has a ceiling (`2026-12-05-home-bake.md` §2, steps 7 and 8). The docs build bakes
  63 captures where it baked 42, about a minute more.
- **The owner picked it.** Shown today's scene beside this one, and told about the 64 px and the small chart, the
  owner wrote "i like the new look" (2026-12-29, command center event
  `9901c2ba-1f39-8f64-b33d-814aa3f26805`). A bigger chart was offered and not picked (`followups.d/`).
- **With JavaScript off** the frame keeps its caption and says "Turn on JavaScript to see the slide."
- **When a load fails.** Without the file of baked slides the island draws the three layouts live, and the
  switch and the expand button work as before. Without the island's own script (a failing connection, or a tab
  left open across a deploy) the frame keeps its caption and its size, hides the switch and the expand button,
  and says "The slide has not loaded. Reload the page to see it." No script says so: React leaves an island empty
  when its code does not arrive, the island holds a placeholder until it loads, and the stylesheet shows the
  line for an empty island (`landing.css` `.ds-failed`). Without the loader, which the page asks for at once, the
  island never starts; every visit begins that way, so the stylesheet waits 20 seconds before it shows the line,
  and takes it back if the loader comes. When neither the file nor the engine loads, the slide's place holds the
  preview's own card with a Retry button. The scene used to be plain HTML, which cannot fail to load; this is what
  the engine's slide costs it. The venue demo and the close screens have no such line: their space closes up when
  their script fails, as it did before this change (`followups.d/`).
- **Found on the way: nobody could see the Retry button.** In the venue scene two things lay over that card
  before this change. The loading placeholder is painted after the card, so a reader saw an empty box and no
  words. The layer that opens the expand view took the press, and opened an empty view. Both now go while the
  card is there, in every frame and in the expand view. In a box too short for the words, such as the venue
  scene's two halves on a phone, the button stands alone and a screen reader still gets the words. The close's
  screens are decoration, so they keep the placeholder and drop the card, whose hidden button the keyboard could
  reach. `slide-expand-zoom.spec.ts` reads the card from a picture of the page: Playwright calls a covered button
  visible, and its click went through.
- **The slide keeps its own line.** A slide draws a line around itself, and the box that clips it can end on a
  fraction of a pixel. At 820 px the clip rounded down and the bottom line was gone. The box now lets one pixel
  past its edge (`overflow-clip-margin`), and `home-design-switch.spec.ts` reads the drawn line.
- **Found on the way: a test that read six slides of nine.** `reader-alarms.spec.ts` checks that no slide on the
  page shows a reader an authoring alarm. It never scrolled, and a demo below the fold loads when a reader nears
  it, so the test read the previews that had loaded and passed over the rest without a word: the venue scene's
  and the close's, and none of the three this change adds. It now brings every demo into view, waits until every
  slide host the page marks holds its frame, and fails if it reads fewer frames than the page marks hosts.
- **Found on the way: the page at 320 px.** The home page scrolled sideways in a 320 px window before this
  change, by 3 px with a mouse and 29 px on a touch screen. The footer's one grid column took the full width of
  the email field. The column is now `minmax(0, 1fr)`, the fix made for the same cause on the layout catalog,
  the Learn lists and the Vetrina board (`2026-12-04-docs-reader-audit.md` §5.6), and `narrow-320.spec.ts` holds
  the home page with them. The switch's three labels fit a 320 px window whole (`home-design-switch.spec.ts`).
  At that width the footer is 113 px taller on a touch screen (637 to 750 px), because its links now wrap
  inside the window where they ran off its side.
- **Found on the way: icons in high contrast.** The site draws an icon as a background in the text color, under
  a mask (`.ico`). Forced colors repaints every background as the page's ground, so in Chromium every such icon
  vanished, and a frame's expand button, an icon and nothing else on a wide screen, was blank. The docs
  sidebar's arrow had the fault and its fix before (#4350). `.ico`, the catalog's menu glyph and the craft lab's
  expand glyph now carry the same one declaration, `forced-color-adjust: preserve-parent-color`, and the two
  catalog icons that set a color of their own inherit it in forced colors. `masked-icons.test.ts` reads every
  stylesheet and source file for a masked glyph without the declaration; `masked-icons-forced-colors.spec.ts`
  reads the drawn colors on five pages, in Chromium and Firefox. One glyph is left: the playback control of the
  Studio's Motion studio, Studio code this change does not touch. It is logged in `followups.d/` with the
  engine's own shapes: on the gallery deck, 95 of 99 vanish in forced colors.
