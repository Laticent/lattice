---
status: proposed
summary: >
  Plan, not built. On an emulated phone nothing in the Studio answers a tap until 3 s, because about 600 KB of code must
  arrive and mount as one program. A small first program makes the page's own drawn controls work at 0.8 s, with the preview,
  the editors and the menu as separate files and today's shell arriving behind it. The shell takes over the same slide frame and
  the same editor, in Chromium and WebKit, with no lost keystroke in one tab. Two tabs typing in the same saved deck still fail under heavy load. Coach, Chat and Deck settings open later than today until
  they get their own files. The owner said yes to the groundwork for after 1.0; the desk added that the takeover test must pass. The visible change needs a second yes.
---

# A small first program for the Studio

**Status:** the groundwork is approved on conditions, the rest is proposed. See *Decision* at the end.

## The answer

Today the Studio is one program. Nothing answers a tap until all of it has arrived and mounted. The recommended design
puts a small program in front and lets the rest arrive behind it. Measured on the newest prototype, on an emulated phone, first visit:

| What the person gets | Today | Prototype | Change |
|---|---|---|---|
| Controls respond to a tap | 2.94 s (2.91-3.07) | 0.83 s (0.82-0.87) | 3.5x sooner |
| Tap Next: the new slide is visible | 4.18 s (4.05-4.31) | 2.87 s (2.80-2.90) | 1.3 s sooner |
| Compose is open and ready to type in | 4.23 s (4.03-4.34) | 2.81 s (2.61-3.10) | 1.4 s sooner |
| Tap Menu: it is open | 3.60 s (3.44-3.76) | 1.39 s (1.33-1.71) | 2.2 s sooner |
| Tap Share: the sheet is open | 3.49 s (3.32-3.65) | 3.22 s (2.97-3.43) | 0.3 s sooner, ranges overlap |
| Tap Coach: it is open | 3.31 s (3.19-3.45) | 4.09 s (4.03-4.19) | **0.8 s later** |
| Tap Chat: it is open | 3.36 s (3.28-3.40) | 4.17 s (4.06-4.40) | **0.8 s later** |
| Tap Deck settings: they are open | 3.61 s (3.42-3.80) | 4.47 s (4.30-4.95) | **0.9 s later** |

Medians of 5 loads per arm, alternated on one machine; the range is in brackets. "Today" already includes the style-sheet fix that
Perf 1 now carries (it was PR 1 here). **The later rows are the price.** They are not acceptable in what ships, and *The controls that come later* says
what each needs.

**On slow 4G** (150 ms, 1.6 Mbit/s, 5 loads per arm) controls respond at 2.11 s (2.09-2.24) against 8.15 s (7.78-8.83) today, and Next shows its slide at 6.01 s (5.84-6.12) against 9.60 s (9.22-10.39).
Today's build showed slide 1 for a moment after the tap in 3 of 5 loads ([#4610](https://github.com/Laticent/feybon/issues/4610)); the prototype in 0 of 5.

**This is not 10x.** Ten times sooner would be a tap answered at about 0.3 s, before the page's own style sheet has arrived.

## How it works

**The controls are the ones already on the page.** The page draws the app's own bars as plain HTML before any code runs, and today they do nothing.
The first program makes those same buttons work. There is no second set of buttons, and when the shell arrives its bars land on
the same spots. In one pictured load the top two bars looked the same before and after the switch, and the slide area changed by 0.16% of its pixels. What appears then is the slide names in the bottom strip and the New slide button.

**One layout, shared.** The first program makes the boxes from the page down to the slide frame and the editor, once. The shell later writes its
sizes and styles onto those boxes and puts its own parts around them. Nothing is moved at the switch. The prototype uses fixed heights for the bars and measures the slide box once; the build must draw those boxes from the shell's own sizes, or test that they agree. It
needs no new browser feature.

**One preview and one editor.** Where the shell would draw its own, it draws nothing and passes its settings to the one already running. Typed text goes to the shell
as one ordinary edit, so saving and undo work unchanged.

**The menu is its own file.** It opens without the shell. A row that needs the shell waits for it, then opens its panel with "Menu" as the way back, as today.

**It steps aside when it cannot be sure.** The page starts as it does today for a live session (joining, hosting or resuming), any address with a setting other than
`?deck=`, a screen wider than 699 px, and a deck whose text is only in the vault.

## The takeover test

The open question was whether the shell can take over a preview and an editor that are already in use. **In emulated Chromium and WebKit, it can**, apart from the two-tab case under load below. The desk decides whether that meets its
condition; real phones are still untested.

| Check, 5 loads per arm unless said. Undo, saving and freezes: Chromium only | Result |
|---|---|
| Same slide frame | 5 of 5 in Chromium, and 15 of 15 in the layout test in each browser |
| Same editor (Chromium); focus kept (layout test) | 5 of 5; 10 of 10 in each browser |
| Every character kept, in order | 5 of 5 |
| Undo takes the typing back in one step, redo returns it, as today | 5 of 5 |
| The text is saved and survives a reload | 5 of 5 |
| The frame and the editor stay where they are: switching while idle, while scrolling, and as the screen shrinks by a keyboard's height | Never moved more than half a pixel, 15 of 15 in Chromium and 15 of 15 in WebKit |
| Turning the phone sideways and back (a slightly earlier build) | Same place and size as today in Chromium, 1 load. In WebKit it kept its place, 1 load, not compared with today |
| Longest freeze after the editor opens | 270 ms (246-297); today 259 ms (251-317) |
| Slowest key | 252 ms (240-313); today 299 ms (174-377) |
| Total freezing after the editor opens, over a longer typing window | **1,149 ms (1,021-1,398); today 914 ms (873-1,329)** |
| Full Studio is in place, if the person types all the time | **6.32 s (5.58-8.23); today 3.00 s (2.95-3.06)** |

The last two rows are the honest cost. The shell still has to start, and here it starts while the person is typing. The longest single freeze is about the same as today.
The editor keeps working while the shell arrives.

**What the test does not cover:** a real iPhone or Android phone, a real on-screen keyboard (the test shrinks the screen by the same amount), Firefox, tablets, desktop, the
Source editor, an actual live session (only that the first program steps aside for one), and a deck with long stored history.

**What went wrong on the way, and what the build must keep**
- The first version handed the built-in deck text to the shell on a reload and overwrote the saved deck. Hand over only text that was typed, and open the saved deck.
- Turned sideways, the slide shrank into a corner. The sideways layout must use the same boxes. After the fix it matches today, and the slide no longer reloads on each turn (today: 3 frames for two turns; prototype: 1).
- A toolbar button turned gray at the switch, because Compose had not been given the heading rules. Pass the same settings the shell will.

## Work that could be lost

Each typed change goes to disk at once, in a slot that belongs to this page. When the deck store is ready, the first program merges its text with the store's, saves
through the store, and drops its own copy once that save is queued, all in one step. If the page dies before that, the next visit puts the text back as an edit.

The rows about typed text check that each text is there **exactly once**, after a reload. In the "early" rows the typing began before the shell arrived, in every load.

**Not tested:** closing the page just after the handover, before the queued save reaches the vault; and a vault that fails to open, where the prototype hands over anyway.

| Case, 5 loads each in Chromium and in WebKit | Result |
|---|---|
| The page closes before the shell arrives | Text is back once on the next visit, 10 of 10 |
| A saved deck, typed into early; undo takes back only the new text | 10 of 10 |
| Two tabs type early on a deck never saved | Both texts kept, 10 of 10 |
| Two tabs type early on a saved deck | Both texts kept, 10 of 10. **Under heavy load, Chromium: 4 of 10.** See below |
| Two tabs type after startup, one after the other, on a deck never saved | Both texts kept, 10 of 10 |
| Another tab saves while this one starts | All three texts kept, 10 of 10 |
| Joining or hosting a live session, or a deck only in the vault | Steps aside, 30 of 30. In WebKit, hosting logged a failed script load in 4 of 5 loads; that test reloads the page mid-load, which may be why |

Under heavy load (four busy processes on four cores, Chromium, 10 loads each), two tabs on a never-saved deck and another tab saving mid-start also passed 10 of 10.

**The cause of the failure under load is not established.** In 3 of the 6 failures one tab's text was missing from both tabs. In the other 3 the text saved on an earlier visit was not there exactly once.
Today's build shows both of these too, even without load, plus doubled blocks: it failed 5 of 5 completed loads under load (a sixth crashed). On `main` at `2e5d60c53`, served as the live site is, on 4G speeds and with the files already cached,
two tabs opened together and typed in at once at 1440 px doubled text in 13 of 18 completed runs ([#4618](https://github.com/Laticent/feybon/issues/4618)). Typing 2 seconds later was right in 10 of 10.

**The doubling is explained.** The store's merge (`threeWayText`) replays both sides' edits, so an edit both sides already hold goes in twice. Counting a shared edit once, in a test build, gave 20 of 20 right where today's build doubled.
The missing text is a second defect, not explained yet, and the test build still showed it. The prototype uses the same merge, so both probably reach it too; that has not been tested. **PR 2 must pass this case under load before anything else is built on it.**

**Four mistakes the build must not repeat.** Earlier versions of this prototype made each one, and my first tests missed the first two because they only asked whether the text was present:
1. The handover ran again on every redraw, and merged text went in up to 7 times. Hand over once.
2. The early copy outlived the handover, and the next visit put it back a second time. Drop it in the same step as the save. Better still, PR 2 should store the early copy as the deck store's own kind of edit, which can be applied twice without harm.
3. It handed over before the store had read the vault. Until then a never-saved deck goes to one shared slot where the last tab wins. Wait for the store.
4. It merged with what the shell last drew, which can be a moment behind the store. Merge with the store.

**A related defect is already fixed.** Two tabs on a never-saved welcome deck lost one tab's text ([#4603](https://github.com/Laticent/feybon/issues/4603)). The prototype carries its own two-place fix; `main` now has a fuller one ([#4615](https://github.com/Laticent/feybon/pull/4615)), and the build should use that.

## The controls that come later

A tap on any control is answered at about 0.83 s. The button lights up and the panel follows when it can.

| Control | Opens without the shell? | Prototype against today |
|---|---|---|
| Next, Compose, Share | Yes | Sooner; Share's ranges overlap. The prototype's Share works only for the untouched welcome deck |
| Previous, Present | Yes | Previous was not timed. Present was timed only on an older build |
| Menu | Yes | 2.2 s sooner. Library, Version history, and Settings opened from it, at once and 6 seconds later. Search opened in one look by eye; the test could not confirm it |
| Coach, Chat, Deck settings | No | 0.8 to 0.9 s later |
| Source, deck switcher, slide map, reader views | No | The tap starts the shell, then presses the real control. Not tested one by one |

**Coach, Chat and Deck settings cannot match today while the full shell draws them.** The tap starts the shell at once, and it still needs its 354 KB beyond the first program.
Fetching the shell's files early did not help and made Next 0.7 s slower (3 loads, an earlier build), so it is ruled out. The menu shows the cure: as its own 50 KB file it opens far sooner than today. The others need the same:

- **Chat** is already a separate file (296 KB). It needs a way to open without the shell.
- **Coach and Deck settings** are written inside the shell and must be moved out first. See *Splitting the shell*.

## Rules for PR 2, the text's owner

Read from the source, and tested on the welcome deck and a saved deck.

| Area | The danger | What the plan does |
|---|---|---|
| Saving | `useLocalSave` treats the first text it sees as already saved, so typed but unsaved text is never written until another edit | One owner holds the text and its unsaved flag before and after the shell arrives |
| Two tabs | The first save also starts the deck store. If nobody listens for a merge yet, the next save can delete the other tab's edit | The owner registers the merge listener before its first save, and the store knows the text a never-saved deck opened with |
| The handover | Keys typed between the shell reading the text and the first editor leaving are lost | The shell reads the same owner. **The prototype does not do this:** it hands over one edit, and that is what the tests passed on. PR 2 must run the takeover and text tests again |
| Undo | The shell starts a fresh history at the text it finds. An adopted history would skip opening its stored past | The early typing must appear in the shell's history as one edit. The test shows one undo step, as today |
| Live sessions | A guest's deck is replaced, and a host seeds the session from the shell's text, so early typing can diverge | The first program steps aside |

**The deck store cannot be in the first program.** `studio-store.ts` alone bundles to about 205 KB compressed. The first program reads the small copy of the open deck that the Studio already keeps for a fast start.

## How it was measured

- Commit `2b990f844`, production-shaped builds, served over HTTP/2 with a trusted certificate (`docs/scripts/serve-h2.mjs`).
- Phone, for every time in this document: Chromium at 390x844, processor slowed 4x, 80 ms delay, 6 Mbit/s, empty cache, the welcome deck.
- The work-loss, layout and rotation tests ran without the slowed processor or network, with a fixed delay per file (120 ms for work loss, 40 ms for layout).
- **Real iPhones and Android phones: UNVERIFIED.** So are Firefox, tablets and repeat visits on the prototype. WebKit was used for the layout, rotation and work-loss tests,
  never for times.
- Chromium here has no graphics card, so the Studio may have picked its low-memory setting. Both arms ran the same way.
- **The clock:** every time is read at the start of an animation frame, by looking at the page itself, never from a timer or message queued
  after one. "Visible" means faded in, with its fonts loaded. "In the page" means present but perhaps not yet faded in.
- The time breakdown, code sizes, coverage, the 0.16% picture comparison and the early-fetch test were read off the tools and have no raw sample in the folder.
- The test server ignores request priorities. A server that honors them may order the files differently, so the gain on
  the live site is also unverified.
- The prototypes and probes are in `2026-12-27-studio-first-program/`: `prototypes.patch`, `order-hints.py` (the load order) and the raw samples. In the `final-` samples `p1` is today and `c4d` is the
  newest prototype. The layout and rotation runs used `c4d` just before the last change to how text is saved, and WebKit's layout was repeated after it; the older files hold earlier ones. The patch applies to the commit above and is never to be merged. It does not pass lint, and its scripts hold paths from the sandbox it ran in.

## Where the time goes today

One traced load, shape confirmed over 3 profiles:

| Until | What happens |
|---|---|
| 0.19 s | The page's HTML arrives |
| 1.90 s | The network is busy: 1,044 KB, of which 601 KB is the Studio's code (596 to 601 KB, depending on the build) in 177 files. At this speed 1,044 KB cannot take less than 1.36 s |
| 2.50 s | The code evaluates (158 ms), then React starts the shell |
| 3.1 s | The shell commits and the preview mounts (567 ms) |
| 4.4 s | The engine (188 ms) and the preview's own runtime (156 ms) evaluate, and the slide shows |

By cause, over about 4.7 s: idle, waiting for the network, 1.2 s. Compiling code, 0.8 s. React itself, 0.27 s. The shell's
own code, 0.13 s. The preview runtime, 0.3 s. Reading the slide's style sheet, 0.23 s. The remaining 1.8 s or so I
cannot split cleanly: about 1.1 s of it is the browser's own native work, which partly overlaps the compiling.

Three things the brief asked about:

- **The slide sanitizer and the video overlay cost about 25 ms.** Their names appear in the profile because shared
  style-sheet code landed in those files. The real cost is that a first visit re-reads the whole prepared sheet to make its
  links absolute, although the build already did it: `takeNewcomerBake` keeps the finished text and drops the absolute one.
  This work need not run at all; Perf 1's version stops it.
- **StudioIsland is a thin wrapper.** Its cost is the shell it imports.
- **Half the code never runs before the slide.** 783 of 1,598 KB ran.

**On a desktop there is little to win.** With no slowdown the workspace is usable at 1.04 s (3 loads). A saved 40-slide deck on
the phone is usable at 4.66 s (3 loads), with an empty cache.
Real repeat visits are not measured here.

## The designs

### A. Ship only the code that runs

Keep one program and split out everything unused at startup.

- **Measured ceiling:** I cut all 3,040 functions that never ran, which no real split can match. Code fell from 593 to 352 KB
  compressed. The shell mounted at 2.75 s instead of 3.13 s, and the slide was clear at 4.40 s instead of 4.83 s (5 loads).
- **Risk to saving, undo and live sessions:** low. **Size:** many small PRs.
- **Verdict:** about 0.4 s at most. The August note's "24% by feature" is part of this 0.4 s. Not enough alone.

### B. Record early taps and replay them

Keep the program. A small script makes the drawn controls accept taps, shows the press, and repeats each tap on the real control
once it mounts.

- **Measured:** the counter moved at 0.71 s, but the slide asked for was in the page at 3.88 s (3.84-4.04; today 4.20 s, 5 loads).
- **Risk:** the counter is ahead of the slide for 3.2 s. A replayed tap can land on a control whose meaning has
  changed. Typing cannot be recorded safely. It also breaks the standing rule that drawn chrome "must not read as live"
  (`StudioChromeSkeleton.tsx`).
- **Size:** one PR. **Verdict:** no. It answers early but the result is hardly sooner, and typing gains nothing dependable.

### C. A small first program, with the shell behind it (recommended)

The November findings note proposed this shape as its next step ("a small shared boot layer" with independent entries). Three
independent entries: the **chrome** (Preview, Compose and Source tabs, slide controls), the **preview**, and the **editors**.
Today's shell loads after the first slide.

- **Size at startup:** the chrome is 8 KB plus React, 64 KB compressed. The preview entry is 249 KB. The shell's
  other files wait.
- **Order matters as much as size.** With the chrome's 7 files hinted at the end of the page's head it answered at 1.37 s
  (one load). Hinted right after the security policy, at high priority and with the
  preview's files at low, 0.84 s. October tested moving all of the then 98 hints later, never a few of them earlier.
- **When the shell starts matters too.** Starting it at once made typing 0.7 s later and brought the shell only 0.3 s sooner
  (3 loads). Start it after the first slide.
- **Risk:** high if the text has two owners, which is why the plan moves ownership first. See the next section.
- **Freezing.** In the first prototype, total freezing after the first tap rose from 0.72 s to 1.08 s when typing, and from 0.31 s to 0.71 s when only
  moving slides. The longest single freeze fell from 311 to 268 ms when typing and rose from 162 to 196 ms when moving slides.

## The plan, as PRs

Each leaves the Studio working. PRs 4 to 6 stay behind a switch until all of them are in. Sizes are my estimates.

| # | PR | Gain | Guard | Size |
|---|---|---|---|---|
| 1 | ~~Keep the prepared sheet's absolute text in the first-visit bake~~ | Long-task time before the slide falls 0.4 s (1.82 to 1.42 s); shell 0.24 s sooner, ranges overlap | **Dropped:** Perf 1's new version stops the second read (its word, from the code; not timed) | None |
| 2 | Move the deck's text, unsaved flag, timers and merge listener out of the shell into one plain module. [#4278](https://github.com/Laticent/feybon/issues/4278) (closed) moved saving into a hook; this moves the ownership out of React | None by itself | Existing save tests, plus: text typed before the shell mounts is on disk after a page close | Medium. Perf 3 builds it |
| 3 | Move the undo history and the focus hub into that module | None by itself | Type, mount the shell, undo: the text returns, and older stored steps still follow | **Probably not needed.** Undo did not reach back into an earlier visit on today's build either (0 of 6 loads; the prototype did in 3 of 11). Decide after PR 2 |
| 4 | The first program: the drawn controls made live, preview, menu, Share and Present, phone only, with the step-aside rules | The first table, except Compose | A list of modules allowed in the first program, a 90 KB budget for the chrome and a separate one for the preview, the tap probe, and **no control later than today** | Large |
| 5 | Open Compose and Source without the shell | Compose ready to type in: 4.2 s to 2.8 s | A keystroke probe; early typing survives reload, undo and a second tab | Medium |
| 6 | The shared layout and the takeover | No second preview or editor | The takeover and work-loss tests above as browser specs, in Chromium and WebKit | Large |
| 7 | Coach, Chat and Deck settings open without the shell (pieces S0 to S4 below) | Those three no later than today | The same module list, one per piece | One small PR, then one per piece |

**PRs 4, 5 and 6 reach people together**, behind one switch, because each alone is worse than today somewhere: 4 without 6 shows two previews, and 6
has nothing to take over without 4.

**The switch stays off until Coach, Chat and Deck settings open no later than today.** So PR 7 lands before the switch goes on, even though it can be built last.

**Making Next faster still.** [Perf 2](https://claude.ai/code/session_01DPMMjFCDi1CX4DbtBRjmJR) has one 44 KB file with painted copies of slides 2 to 6, each identical to the live slide (its measurement). We agree on the design: fetched at low priority, shown by one call,
a later tap cancels an earlier picture, and the copy stays until the live slide is the one asked for. With the first program it must beat 2.9 s without making the live slide later. That is not measured. It helps the welcome deck only.
It is parked on `proto/studio-next-slides` until the early controls are approved. Still to test there: the file failing to load, fast repeated taps, and other browsers.

**The wrong slide after a tap ([#4610](https://github.com/Laticent/feybon/issues/4610)).** In the prototype the tap usually comes before the live slide is drawn, so the asked-for slide is the first one drawn. A tap that lands while slide 1 is being drawn is not covered by that, so PR 4 needs a rule:
the placeholder stays until the live slide is the one the counter names. That rule may also work alone in today's Studio, before this plan. Nobody has traced the cause or tried it.

## Splitting the shell ([#4277](https://github.com/Laticent/feybon/issues/4277), second wave)

`StudioShell.tsx` is 10,570 lines, and one function holds nearly all of it. I read its parts with a script: what each block of the screen uses, and which of that nothing else uses.
"Needs" is how many values the piece would take from the shell. Few needs means a clean cut.

| Piece | Lines that can leave | Needs | Verdict |
|---|---|---|---|
| S1. Settings: Deck and Slide together | 1,052 | 54 | Yes. Apart they are 681 and 202 lines but share about 9 fields, so one session takes both |
| S2. Coach | 468 | 37 | Yes |
| S3. Deck switcher and the launcher | 178 | 18 | Yes, the easiest; proves the pattern |
| S4. Chat without the shell | Already a file | Not counted | Yes, once S0 exists |
| Preview pane | 621 | 116 | Not alone. PR 6 owns its boxes |
| Editor pane | 440 | 122 | Not alone. PR 5 and PR 6 own it |

Two open PRs already move this way. [#4605](https://github.com/Laticent/feybon/pull/4605) (Perf 10) takes the open and closed state of Share, Settings, Version history and Feedback out of the shell. [#4604](https://github.com/Laticent/feybon/pull/4604) (Perf 3) routes typing
through one function, and Perf 3 counts 196 lines that read the deck's text, 28 hooks that depend on it and 11 child components that take it. Its sketch is that each reader subscribes to only what it needs. S0 should build on both.

**S0 comes first, and it is small:** one module that says what a piece may read (the deck's text and current slide from PR 2, the settings, open and close) and do (edit the text, go to a slide,
show a notice). Without it each piece would take its values as 18 to 54 separate settings, and every session would edit the same lines.

**Do not carry the memory leak along.** Remembered callbacks in `StudioShell.tsx` that hold each other keep every past render alive ([#4609](https://github.com/Laticent/feybon/issues/4609)). S0's actions must read the current text when called, not hold a copy of it,
and each piece must pass that issue's test.

**Then S1 to S4 can be built side by side.** Each deletes a different part of `StudioShell.tsx` and adds its own file. Each has the same test: the piece opens from the first program, opens no later than today, looks
the same pixel for pixel, and the shell still opens it. The fleet rule allows two sessions at once, so: S3 with S1, then S2 with S4.

**What this buys is on-time panels, not a smaller start.** The August study found that moving single features out saves little of the startup code, and this plan does not dispute it.

## How this fits the other startup work

- **[Perf 2](https://claude.ai/code/session_01DPMMjFCDi1CX4DbtBRjmJR)** paints a copy of the first slide at about 1.0 s (its number). With design C the controls
  under that copy would be live at about the same time. Neither replaces the other. It owns the prepared slide.
  Two of its findings bind PR 4: app files requested earlier can crowd out that copy on slow 4G (seen at 1.89 to 4.81 s), so time a first visit with [#4601](https://github.com/Laticent/feybon/pull/4601) merged in; and a top-level `await` in `studio-boot.ts` made the bundler add 120 preloads.
- **[Perf 1](https://claude.ai/code/session_01DPMMjFLBC2nxaeZexYiU7B)** is replacing the prepared sheet and found the same wasted second read. Its version stops that read, so PR 1 drops out.
- **[Perf 3](https://claude.ai/code/session_01DPMMjHqwdwUMvPFUfBshGM)** plans to take the deck's text out of the shell's render. PR 2 is the same move and should be one piece of work. I sent it the conditions its
  version must meet.
- **[Perf 4](https://claude.ai/code/session_01DPMMjGLBTmWsesgi1YNRFp)** ([#4592](https://github.com/Laticent/feybon/pull/4592)) makes the hidden Compose cheaper to build. PR 5 gains from it directly.
- **[Perf 7](https://claude.ai/code/session_01DPMMjF2Fghaai1UwbNt6J5)** ([#4593](https://github.com/Laticent/feybon/pull/4593)) measures repeat visits. On its bench the slide is clear at 3.85 s by the
  fifth visit, with about 2 s of long tasks, so running code is the limit there. The first program should help; not measured.

## The honest ceiling

| Moment | Floor seen | What still limits it |
|---|---|---|
| First tap | About 0.7 s, with almost no code | The HTML, the 52 KB style sheet and 100 KB of fonts |
| The next live slide, visible | About 2.9 s | The engine, its 345 KB runtime and the 162 KB style sheet |
| Compose ready to type in | About 2.8 s | Compose is 460 to 520 KB with everything it shares, depending on the build |
| Coach, Chat, settings | Later than today until PR 7 | The shell is still one component of about 9,900 lines |

**Which parts could leave.** Measured by which functions ran on the welcome deck. These are ceilings that no real split reaches. Compressed KB, unused of total:

| Program | Could wait | The parts | What it would take |
|---|---|---|---|
| Preview runtime, first slide | 238 of 346 | Graph layout, Mermaid and hand-drawn shapes (about 50), charts (22), picture callouts (13), collage (8), QR codes (8). The rest is spread thinly | About 100 KB in five groups, each loaded when a slide names it |
| Compose beyond the first program, opened and typed in | 133 of 267 | Tables (7), command menu (4), toasts (4), images and inline objects (7), `lastra` (9). Most of the rest is inside the editing library | 25 to 30 KB at best |

October put the ceiling for the chart split at 0.2 s, so prototype before planning. **[Perf 11](https://claude.ai/code/session_01DPMMjEaCGoaWNo1TVmJacJ) now owns this** and has the data.

## Already ruled out, so nobody repeats it

| Note | Ruled out |
|---|---|
| [Shell decomposition, August](2026-08-23-studio-shell-decomposition.md) | A general feature registry; loading the lint core on demand from the print options (§5.1); removing the shell's AI-status fetch (§5.3) |
| [Startup bake-off, October](2026-10-23-startup-bake-off.md) | A single icon file (0.08 s on HTTP/2); settling the preview sooner; dropping the load hints, lowering them, or moving them all to the end of the page; inlining the CSS (judged on Lighthouse only) |
| [Boot order, October](2026-10-23-studio-boot-order.md) | Starting the engine from the HTML; removing the runtime prefetch alone; fetching the base theme early |
| [React mount profile, November](2026-11-09-studio-react-mount-profile.md) | Hunting for one slow child. The shell's own body is the largest item, which supports this plan |
| [Startup findings, November](2026-11-29-studio-startup-3644-findings.md) | Broad regrouping of the bundles with early hints for the editors. It changed the security policy's reach across the site, and reloads sometimes reset to slide 1, cause not established. **Both are risks for design C.** Grouping alone did speed up phone cold loads (10.83 to 9.94 s, two pairs). Also: starting everything at once; a saved copy of the composed CSS; filtering the CSS; handing the baked frame over |
| [Lighthouse, December](2026-12-19-studio-lighthouse.md) | Expecting a CDN cache to move the score |
| This note | Designs A and B alone; asking the browser to compile files ahead on a first visit (no clear gain in 5 loads: shell 0.18 s sooner with overlapping ranges, slide 0.08 s later). Perf 7 is measuring it for repeat visits; starting the shell together with the first program; fetching the shell's files early (Next 0.7 s slower, panels no sooner) |

## Decision

**2026-12-27, the owner, in the optimization desk's session** (event `79acbf6b-0334-8a69-b665-c83eee7d9860`, read at its source). Asked:
"Approve the three groundwork changes for the new startup design, to be built after 1.0?" Answer, verbatim: **"yes"**.

The desk asked the same thing in its message with a condition, "provided the takeover test passes". I read "three groundwork changes" as PRs 1 to 3, the numbering the plan had then. So:

- **PRs 1 to 3 are approved** once 1.0.0 is out and the takeover test has passed. PR 1 has since dropped out. The desk
  called the earlier result a partial pass because the shared layout was missing. It is now prototyped, with the results above. **The desk decides whether the condition is met.**
- **PRs 4 and later are not approved.** They go back to the owner with these numbers and a run on a real iPhone.
- Nothing here authorizes a merge.
