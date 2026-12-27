---
status: proposed
summary: >
  Plan, not built. On an emulated phone the Studio answers its first tap at 3.1 s, because 596 KB of code must arrive and
  mount as one program. Splitting out every function that never runs gains only about 0.4 s. A small first program (about
  65 KB) that owns the slide controls, with the preview and the editors as separate entries and today's shell arriving
  behind it, answered the tap at 0.84 s and took typing at 2.6 s instead of 4.7 s in a prototype. The prototype does not
  save. The plan moves the deck's text, saving and undo out of the shell first, then puts the small program in front.
---

# A small first program for the Studio

**Status:** proposed. Building waits for 1.0.0 to ship, the open startup PRs to land, and the owner's yes.

## The answer

Today the Studio is one program. Nothing answers a tap until all of it has arrived and mounted. The recommended design
puts a small program in front and lets the rest arrive behind it. Measured in a prototype, on an emulated phone, first visit:

| What the person gets | Today | Prototype | Change |
|---|---|---|---|
| The first tap is answered | 3.14 s (2.97-3.22) | 0.84 s (0.82-0.91) | 3.7x sooner |
| Compose takes the first keystroke | 4.65 s (4.41-4.69) | 2.56 s (2.54-2.79) | 1.8x sooner |
| The live first slide is in the page | 3.74 s (3.49-3.75) | 2.98 s (2.94-3.29) | 0.8 s sooner |
| The full shell (Share, Present, panels) is live | 3.04 s (2.87-3.11) | 4.57 s (4.37-4.98) | **1.5 s later** |

Medians of 5 loads per arm, alternated on one machine; the range is in brackets. "Today" already includes the fix in PR 1
below. The last row is the price.

**"Answered" means the slide counter moved, not that the new slide showed.** When the person only moves slides, the slide they
asked for shows at 2.45 s (2.39-2.47) instead of 4.20 s (4.07-4.92). So for about 1.6 s the counter is ahead of the slide. On that
path the full shell is 0.5 s later (3.49 s against 2.97 s). Also 5 loads per arm.

**This is not 10x.** Ten times sooner would be a tap answered at 0.31 s, before the page's own style sheet has arrived.

## How it was measured

- Commit `2b990f844`, production-shaped builds, served over HTTP/2 with a trusted certificate (`docs/scripts/serve-h2.mjs`).
- Phone: Chromium at 390x844, processor slowed 4x, 80 ms delay, 6 Mbit/s, empty cache, the welcome deck.
- **Real iPhones and Android phones: UNVERIFIED.** So are WebKit, Firefox, tablets, repeat visits and saved decks on the
  prototype.
- The test server ignores request priorities. A server that honors them may order the files differently, so the gain on
  the live site is also unverified.
- The prototypes and probes are in `2026-12-27-studio-first-program/`: `prototypes.patch`, `order-hints.py` (the load order
  design C was measured with) and the raw samples (`p1` is today, `c2q` is C, `replay` is B). The patch applies to the commit above and is
  never to be merged. It does not pass lint, and `docs/scripts/p9/*.sh` holds paths from the sandbox it ran in.

## Where the time goes today

One traced load, shape confirmed over 3 profiles:

| Until | What happens |
|---|---|
| 0.19 s | The page's HTML arrives |
| 1.90 s | The network is busy: 1,044 KB, of which 601 KB is the Studio's code in 177 files. At this speed 1,044 KB cannot take less than 1.36 s |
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

- **Measured:** the counter moved at 0.71 s, but the slide asked for came at 3.88 s (3.84-4.04; today 4.20 s, 5 loads).
- **Risk:** the counter is ahead of the slide for 3.2 s, twice as long as in design C. A replayed tap can land on a control whose meaning has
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
- **What the prototype does not prove:** it does not save or undo, it draws plain buttons, and the shell mounts a second
  preview under it. Handing over the same preview and editor without a remount is unmeasured and is the hardest part. While
  the shell arrives, total freezing after the first tap rose from 0.72 s to 1.08 s when typing, and from 0.31 s to 0.71 s when only
  moving slides. The longest single freeze was about the same (268 ms against 311 ms when typing). That lands while a person may be typing.

## What design C puts at risk

Read from the source; not tested.

| Area | The danger | What the plan does |
|---|---|---|
| Saving | `useLocalSave` treats the first text it sees as already saved, so typed but unsaved text is never written until another edit | One owner holds the text and its unsaved flag before and after the shell arrives (PR 2) |
| Two tabs | The first save also starts the deck store. If nobody listens for a merge yet, the next save can delete the other tab's edit | The owner registers the merge listener before its first save (PR 2) |
| The handover | Keys typed between the shell reading the text and the first editor leaving are lost | No handover of text: the shell reads the same owner (PR 2) |
| Undo | The shell starts a fresh history at the text it finds. Early edits come back as one step at best, and cannot be undone at all on a deck with no stored history. An adopted history would skip opening its stored past | The owner creates the history and opens it itself (PR 3) |
| Live sessions | A guest's deck is replaced, and a host seeds the session from the shell's text, so early typing can diverge | The first program steps aside when the address has `#live=` or the tab is resuming a session (PR 4) |

The first program also steps aside, and the page loads as it does today, for `?lesson`, `?welcome=1`, `?new`, a sign-in return,
and a saved deck whose text is not in memory yet. The store refuses to write that last one today.

**The deck store cannot be in the chrome.** `studio-store.ts` alone bundles to about 205 KB compressed. The chrome needs only
a title, a count and a place, so it gets a small record instead. The store loads with the editors.

## The plan, as PRs

Each stands alone, leaves the Studio working, and can be the last one. Sizes are my estimates.

| # | PR | Gain | Guard | Size |
|---|---|---|---|---|
| 1 | Keep the prepared sheet's absolute text in the first-visit bake | Freezing 0.4 s less (1.82 to 1.42 s). The shell came 0.25 s sooner, but the ranges overlap (2.87-3.31 against 2.81-3.05 s, 5 loads) | A unit test that fails if adopting the bake reads the sheet again | ~10 lines |
| 2 | Move the deck's text, unsaved flag, timers and merge listener out of the shell into one plain module. [#4278](https://github.com/Laticent/feybon/issues/4278) (closed) moved saving into a hook; this moves the ownership out of React | None by itself | Existing save tests, plus: text typed before the shell mounts is on disk after a page close | Medium |
| 3 | Move the undo history and the focus hub into that module | None by itself | Type, mount the shell, undo: the text returns, and older stored steps still follow | Medium |
| 4 | The first program: chrome and preview, phone only, with the step-aside rules | First tap 3.1 s to about 0.8 s, and the asked-for slide 4.2 s to about 2.5 s | A list of modules allowed in the first program, a 90 KB budget for the chrome and a separate one for the preview, and a tap probe in the startup bench | Large |
| 5 | Open Compose and Source without the shell | First keystroke 4.7 s to about 2.6 s | A keystroke probe; early typing survives reload, undo and a second tab | Medium |
| 6 | The shell takes over the same preview and editor, with no remount | Removes the second preview and the freeze it causes | The frame and the caret are the same objects before and after; longest freeze no worse than today | Large, and the real unknown |
| 7+ | Break the shell into regions that load on their own ([#4277](https://github.com/Laticent/feybon/issues/4277), second wave) | Brings Share and Present forward again | The same module list, one per region | One PR per region |

**Order of proof.** PR 6 is the riskiest and should be prototyped before PR 4 merges. If the handover cannot be made invisible, stop
after PR 3: the shell is still easier to change, and nothing has been lost.

**PR 4 must not ship without 6** if the second preview is visible or freezes typing. They can share a release behind one switch.

## How this fits the other startup work

- **[Perf 2](https://claude.ai/code/session_01DPMMjFCDi1CX4DbtBRjmJR)** paints a copy of the first slide at about 1.0 s (its number). With design C the controls
  under that copy would be live at about the same time. Neither replaces the other. It owns the bake that PR 1 changes.
- **[Perf 1](https://claude.ai/code/session_01DPMMjFLBC2nxaeZexYiU7B)** is replacing the prepared sheet and found the same wasted second read. If its version stops that read, PR 1 is already done and drops out.
- **[Perf 3](https://claude.ai/code/session_01DPMMjHqwdwUMvPFUfBshGM)** plans to take the deck's text out of the shell's render. PR 2 is the same move and should be one piece of work. I sent it the conditions its
  version must meet.
- **[Perf 4](https://claude.ai/code/session_01DPMMjGLBTmWsesgi1YNRFp)** ([#4592](https://github.com/Laticent/feybon/pull/4592)) makes the hidden Compose cheaper to build. PR 5 gains from it directly.
- **[Perf 7](https://claude.ai/code/session_01DPMMjF2Fghaai1UwbNt6J5)** ([#4593](https://github.com/Laticent/feybon/pull/4593)) measures repeat visits. Use its bench for them. There the network matters
  less and running code matters more, so expect a smaller gain.

## The honest ceiling

| Moment | Floor seen | What still limits it |
|---|---|---|
| First tap | About 0.7 s, with almost no code | The HTML, the 52 KB style sheet and 100 KB of fonts |
| The next live slide | About 2.5 s | The engine, its 345 KB runtime and the 162 KB style sheet |
| First keystroke | About 2.6 s | Compose is 524 KB with everything it shares |
| Share, Present, panels | Later than today until PR 7 | The shell is still one 9,700-line component |

To go further, the next targets are the preview's runtime and Compose's own size, not the shell.

## Already ruled out, so nobody repeats it

| Note | Ruled out |
|---|---|
| [Shell decomposition, August](2026-08-23-studio-shell-decomposition.md) | A general feature registry; loading the lint core on demand from the print options (§5.1); removing the shell's AI-status fetch (§5.3) |
| [Startup bake-off, October](2026-10-23-startup-bake-off.md) | A single icon file (0.08 s on HTTP/2); settling the preview sooner; dropping the load hints, lowering them, or moving them all to the end of the page; inlining the CSS (judged on Lighthouse only) |
| [Boot order, October](2026-10-23-studio-boot-order.md) | Starting the engine from the HTML; removing the runtime prefetch alone; fetching the base theme early |
| [React mount profile, November](2026-11-09-studio-react-mount-profile.md) | Hunting for one slow child. The shell's own body is the largest item, which supports this plan |
| [Startup findings, November](2026-11-29-studio-startup-3644-findings.md) | Separate bundles for the base, shell, preview, Source and Compose, with early hints for the editors: it changed the security policy's reach across the site, and reloads jumped to slide 1. **Both are risks for design C.** Also: starting everything at once; a saved copy of the composed CSS; filtering the CSS; handing the baked frame over |
| [Lighthouse, December](2026-12-19-studio-lighthouse.md) | Expecting a CDN cache to move the score |
| This note | Designs A and B alone; asking the browser to compile files ahead (no gain in 5 loads); starting the shell together with the first program |

## Decision for the owner

Approve design C in the order above, starting with PRs 1 to 3, which change nothing a person can see except a faster first
visit? PR 4 would come back for a second yes, with the handover prototype's numbers. *(No answer yet.)*
