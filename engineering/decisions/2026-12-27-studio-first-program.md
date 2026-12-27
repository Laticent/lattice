---
status: proposed
summary: >
  Plan, not built. On an emulated phone nothing in the Studio answers a tap until 3 s, because about 600 KB of code must
  arrive and mount as one program. Splitting out every function that never runs gains only about 0.4 s. A small first program
  (64 KB) that owns the slide controls, with the preview and the editors as separate entries and today's shell arriving behind
  it, answered at 0.84 s. The shell then took over the same preview frame and the same editor with no lost keystroke. The
  owner approved the groundwork, on conditions; the visible change needs a second yes.
---

# A small first program for the Studio

**Status:** the groundwork is approved on conditions, the rest is proposed. See *Decision* at the end.

## The answer

Today the Studio is one program. Nothing answers a tap until all of it has arrived and mounted. The recommended design
puts a small program in front and lets the rest arrive behind it. Measured in prototypes, on an emulated phone, first visit:

| What the person gets | Today | Prototype | Change |
|---|---|---|---|
| Controls respond to a tap | 2.96 s (2.84-3.07) | 0.84 s (0.81-0.87) | 3.5x sooner |
| Tap Next: the new slide is visible | 4.24 s (3.99-4.27) | 2.94 s (2.84-3.00) | 1.3 s sooner |
| Compose takes the first keystroke | 4.65 s (4.41-4.69) | 2.56 s (2.54-2.79) | 1.8x sooner |
| Tap Share: the sheet is open | 3.47 s (3.30-3.52) | 3.14 s (3.10-3.26) | 0.3 s sooner |
| Tap Present: the slide is up | 6.80 s (6.57-7.33) | 6.31 s (5.26-6.58) | about the same |
| Everything else (Coach, Chat, Deck settings, the menu) | 3.04 s (2.87-3.11) | 4.57 s (4.37-4.98) | **1.5 s later** |

Medians of 5 loads per arm (Share and Present: 4), alternated on one machine; the range is in brackets. "Today" already includes
the style-sheet fix in PR 1 below. The last row is the price, and it is not acceptable in what ships (see PR 4). If the person types
the whole time, those controls arrive later still: 5.47 s in the takeover test.

**The counter moves with the slide.** The first prototype moved the counter at 0.84 s and showed the slide 1.6 s later. That is gone. Now the
tapped button lights up at once and the counter changes with the slide, within 0.1 s. Today the counter runs 1.2 s ahead.

**This is not 10x.** Ten times sooner would be a tap answered at about 0.3 s, before the page's own style sheet has arrived.

## The takeover test

The open question was whether the shell can take over a preview and an editor that are already in use. **Partly proven: it can in emulated Chromium, with a stand-in for the layout.**
A script opened Compose as early as it answered and typed a character every 150 ms until 2 s after the shell arrived. 5 loads per arm:

| Check | Result |
|---|---|
| Same preview frame, same document, same editor, focus kept | 5 of 5 |
| Every character kept, in order (about 30 per load) | 5 of 5 |
| Undo takes the typing back in one step, redo returns it, as today | 5 of 5 |
| The text is saved and survives a reload | 5 of 5 |
| Longest freeze after the editor opens | 246 ms (240-263); today 248 ms (232-267) |
| Total freezing after the editor opens, over a longer typing window | 971 ms (881-1,118); today 866 ms (725-1,001) |
| Slowest key | 262 ms (230-273); today 265 ms (207-310) |
| The slide's pixels across the switch | No change in 3 of 3 loads |
| The editor's pixels across the switch | At most 0.14% change in 3 of 3 loads: a 0.02 px rounding step and the blinking caret |

**How it works.** The first program keeps its preview and editor. When the shell renders its own, it renders an empty slot instead and
passes its settings to the one already running. Typed text goes to the shell as one ordinary edit, so saving and undo work unchanged.

**What went wrong on the way, and what it teaches**
- On a reload, the first version handed the built-in deck text to the shell and overwrote the saved deck. The first program must hand over
  only text that was typed, and must open the saved deck, not the built-in one.
- One toolbar button turned gray at the switch, because the first program had not given Compose the heading rules. It must pass the same
  settings the shell will.

**What the test does not cover**
- **Position.** The prototype keeps the frame over the shell's slot by measuring it on every animation frame. `StudioShell.tsx` records that this
  approach was removed because it drifts on iPhones. The real version must share one layout: the first program owns the boxes, and the
  shell fills in around them. The browser's own way to move a live frame, `moveBefore`, is not in Safari
  ([support table](https://caniuse.com/wf-move-before), checked 2026-12-27). **The shared layout is not prototyped.**
- **The tab bar.** The prototype draws plain buttons, so the bar visibly changes. With the app's own controls it should not; untested.
- Closing the page before the shell arrives, which would lose the typing (PR 2 is for this). A second tab, a live session, a saved deck, the Source editor,
  tablets, desktop, WebKit, Firefox, an on-screen keyboard, and real phones.

## How it was measured

- Commit `2b990f844`, production-shaped builds, served over HTTP/2 with a trusted certificate (`docs/scripts/serve-h2.mjs`).
- Phone: Chromium at 390x844, processor slowed 4x, 80 ms delay, 6 Mbit/s, empty cache, the welcome deck.
- **Real iPhones and Android phones: UNVERIFIED.** So are WebKit, Firefox, tablets, repeat visits and saved decks on the
  prototype.
- **The clock:** every time is read at the start of an animation frame, by looking at the page itself, never from a timer or message queued
  after one. "Visible" means faded in, with its fonts loaded. "In the page" means present but perhaps not yet faded in.
- The time breakdown, code sizes and coverage below were read off the tools and have no raw sample in the folder.
- The test server ignores request priorities. A server that honors them may order the files differently, so the gain on
  the live site is also unverified.
- The prototypes and probes are in `2026-12-27-studio-first-program/`: `prototypes.patch`, `order-hints.py` (the load order
  design C was measured with) and the raw samples (`p1` is today, `c2q` is C, `c3q` is C with
  the takeover, `replay` is B). The patch applies to the commit above and is
  never to be merged. It does not pass lint, and `docs/scripts/p9/*.sh` holds paths from the sandbox it ran in.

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
  This work need not run at all (PR 1).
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

## What design C puts at risk

Read from the source. The takeover test above has since covered the handover and undo rows for the welcome deck.

| Area | The danger | What the plan does |
|---|---|---|
| Saving | `useLocalSave` treats the first text it sees as already saved, so typed but unsaved text is never written until another edit | One owner holds the text and its unsaved flag before and after the shell arrives (PR 2) |
| Two tabs | The first save also starts the deck store. If nobody listens for a merge yet, the next save can delete the other tab's edit | The owner registers the merge listener before its first save (PR 2) |
| The handover | Keys typed between the shell reading the text and the first editor leaving are lost | No handover of text: the shell reads the same owner (PR 2) |
| Undo | The shell starts a fresh history at the text it finds. Early edits come back as one step at best, and cannot be undone at all on a deck with no stored history. An adopted history would skip opening its stored past | Hand the typing to the shell as one edit. The test shows one undo step, as today. PR 3 may not be needed |
| Live sessions | A guest's deck is replaced, and a host seeds the session from the shell's text, so early typing can diverge | The first program steps aside when the address has `#live=` or the tab is resuming a session (PR 4) |

The first program also steps aside, and the page loads as it does today, for `?lesson`, `?welcome=1`, `?new`, a sign-in return,
and a saved deck whose text is not in memory yet. The store refuses to write that last one today.

**The deck store cannot be in the chrome.** `studio-store.ts` alone bundles to about 205 KB compressed. The chrome needs only
a title, a count and a place, so it gets a small record instead. The store loads with the editors.

## The plan, as PRs

Each stands alone, leaves the Studio working, and can be the last one. Sizes are my estimates.

| # | PR | Gain | Guard | Size |
|---|---|---|---|---|
| 1 | ~~Keep the prepared sheet's absolute text in the first-visit bake~~ | Long-task time before the slide falls 0.4 s (1.82 to 1.42 s); shell 0.24 s sooner, ranges overlap | **Dropped:** Perf 1's new version stops the second read (its word, from the code; not timed) | None |
| 2 | Move the deck's text, unsaved flag, timers and merge listener out of the shell into one plain module. [#4278](https://github.com/Laticent/feybon/issues/4278) (closed) moved saving into a hook; this moves the ownership out of React | None by itself | Existing save tests, plus: text typed before the shell mounts is on disk after a page close | Medium. Perf 3 builds it |
| 3 | Move the undo history and the focus hub into that module | None by itself | Type, mount the shell, undo: the text returns, and older stored steps still follow | **Probably not needed.** Decide after PR 2, with a deck that has stored history |
| 4 | The first program: chrome, preview, Share and Present, phone only, with the step-aside rules | The first table's rows 1, 2, 4 and 5 | A list of modules allowed in the first program, a 90 KB budget for the chrome and a separate one for the preview, the tap probe, and **no control later than today** | Large |
| 5 | Open Compose and Source without the shell | First keystroke 4.7 s to about 2.6 s | A keystroke probe; early typing survives reload, undo and a second tab | Medium |
| 6 | The shared layout and the takeover | No second preview or editor | The takeover test above as a browser spec, in Chromium and WebKit: same frame, same editor, no lost key, no moved pixel | Large |
| 7+ | Break the shell into regions that load on their own ([#4277](https://github.com/Laticent/feybon/issues/4277), second wave) | Brings Share and Present forward again | The same module list, one per region | One PR per region |

**PRs 4, 5 and 6 reach people together**, behind one switch, because each alone is worse than today somewhere: 4 without 6 shows two previews, and 6
has nothing to take over without 4.

**Share and Present** come back in PR 4. In the prototype they open from the first program without the shell. Present and Share each load about
410 KB more when tapped. **Coach, Chat, Deck settings and the menu are still 1.5 s late.** Before the switch goes on, each needs the same treatment or a
faster shell (PR 7). If neither gets them back to today's time, the switch stays off.

**Making Next faster still.** The build could paint every welcome slide the way Perf 2 paints the first, so slide 2 would not wait for the engine. I have asked
Perf 2; not answered and not measured. It helps the welcome deck only. A saved deck would keep the honest wait.

## How this fits the other startup work

- **[Perf 2](https://claude.ai/code/session_01DPMMjFCDi1CX4DbtBRjmJR)** paints a copy of the first slide at about 1.0 s (its number). With design C the controls
  under that copy would be live at about the same time. Neither replaces the other. It owns the bake that PR 1 changes.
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
| First keystroke | About 2.6 s | Compose is 460 to 520 KB with everything it shares, depending on the build |
| Coach, Chat, settings | Later than today until PR 7 | The shell is still one 9,700-line component |

**What could leave each at startup.** Measured by which functions ran on the welcome deck, so these are ceilings that no real split reaches:

| Program | Size now | Ran | What could wait |
|---|---|---|---|
| Preview runtime, first slide | 346 KB | 108 KB | Up to 238 KB, about 0.3 s of download plus compiling. Candidates by source size: the chart family (76 KB uncompressed), Mermaid hooks (42), hand-drawn shapes (30), QR codes (23) |
| Compose beyond the first program, opened and typed in | 267 KB | 134 KB | Up to 133 KB. Candidates: tables (27 KB uncompressed), toasts (33), the command menu (11) |

A later slide may need what the first did not, so the runtime would load each part when a slide names it. October measured that kind of split for the
engine's chart code and put its ceiling at 0.2 s, so prototype before planning it.

## Already ruled out, so nobody repeats it

| Note | Ruled out |
|---|---|
| [Shell decomposition, August](2026-08-23-studio-shell-decomposition.md) | A general feature registry; loading the lint core on demand from the print options (§5.1); removing the shell's AI-status fetch (§5.3) |
| [Startup bake-off, October](2026-10-23-startup-bake-off.md) | A single icon file (0.08 s on HTTP/2); settling the preview sooner; dropping the load hints, lowering them, or moving them all to the end of the page; inlining the CSS (judged on Lighthouse only) |
| [Boot order, October](2026-10-23-studio-boot-order.md) | Starting the engine from the HTML; removing the runtime prefetch alone; fetching the base theme early |
| [React mount profile, November](2026-11-09-studio-react-mount-profile.md) | Hunting for one slow child. The shell's own body is the largest item, which supports this plan |
| [Startup findings, November](2026-11-29-studio-startup-3644-findings.md) | Broad regrouping of the bundles with early hints for the editors. It changed the security policy's reach across the site, and reloads sometimes reset to slide 1, cause not established. **Both are risks for design C.** Grouping alone did speed up phone cold loads (10.83 to 9.94 s, two pairs). Also: starting everything at once; a saved copy of the composed CSS; filtering the CSS; handing the baked frame over |
| [Lighthouse, December](2026-12-19-studio-lighthouse.md) | Expecting a CDN cache to move the score |
| This note | Designs A and B alone; asking the browser to compile files ahead on a first visit (no clear gain in 5 loads: shell 0.18 s sooner with overlapping ranges, slide 0.08 s later). Perf 7 is measuring it for repeat visits; starting the shell together with the first program |

## Decision

**2026-12-27, the owner, in the optimization desk's session** (event `79acbf6b-0334-8a69-b665-c83eee7d9860`, read at its source). Asked:
"Approve the three groundwork changes for the new startup design, to be built after 1.0?" Answer, verbatim: **"yes"**.

The desk asked the same thing in its message with a condition, "provided the takeover test passes". So:

- **PRs 1 to 3 are approved** once 1.0.0 is out and the takeover test has passed. **That condition is still open.** The desk calls the
  result so far a partial pass, because the shared layout is not prototyped. PR 1 has since dropped out.
- **PRs 4 and later are not approved.** They go back to the owner with the shared-layout prototype and a run on a real iPhone.
- Nothing here authorizes a merge.
