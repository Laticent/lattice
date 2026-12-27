---
status: shipped
summary: The docs preview runtime carries only what every slide needs; six parts (graph, callouts, drawn, tiles, ink, qr) load on the first slide that needs one, sent ahead by the host so nothing flashes, cached by the warm-up so they work offline. 351 to 212 KB compressed. The full runtimes are unchanged.
---

# The preview runtime loads in parts — 2026-12-27

**Date:** 2026-12-27 · **Status:** SHIPPED with this change

## The problem

Every page of the site that shows a live slide loaded one script of 1,017 KB (351 KB compressed) before its first slide.
Coverage over 27 decks, light and dark: a first slide runs about 270 KB of it, and no deck ever ran more than 444 KB. The
rest was drawing code for flowcharts, picture callouts, Mermaid, collages, logo walls and the sketch finish, on every visit.

## The design

- **One table** (`lib/runtime/parts/table.mjs`) names each part, the marks in the engine's HTML that ask for it, and the
  selector that says exactly when a slide needs it. The runtime, the hosts and the build all read it.
- **The build** (`tools/runtime-parts.js`) swaps each moved module for a stand-in in the preview build only. A part borrows
  the modules it shares with the runtime (`parts/shared.js`), so there is one copy of the code and of its state.
- **The full runtimes are untouched.** `feybon-runtime.js` and `-min.js` (exports, VS Code, Marp) have everything inline.
  The two lines in `lib/runtime/index.js` that mention parts are labeled `PREVIEW_PARTS:` and dropped from those builds.

Who loads a part, in order:

1. A host that writes a document puts the part's `<script>` ahead of the runtime's (`partTags`).
2. A host that patches a slide into a live document waits for the part first (`partsBeforePatch`), with the old slide still
   up. A flowchart also waits for its layout engine. The wait ends after 3 seconds, or the moment a newer change arrives
   (`docs/src/lib/parts-wait.ts`), and the older render then draws nothing. Each render has a signal that remembers the
   change, so one that arrives before the wait starts counts too.
3. The runtime loads what a host missed, then runs its pass again. A load that fails is asked for again by itself, four
   times, and once more when the network comes back.
4. The Studio's warm-up fetches every part after the first slide, so the next need reads the cache, offline too.

## Traps

- **Never name a part after a plugin.** Mermaid's pass reads any `<script src>` holding its name as the host's own library
  tag, waits for it, then gives the author back their source. The part was called `mermaid` for one build; the home page's
  bake caught it.
- **A moved module with a second importer comes back whole.** The test compares the finished bundle with
  `parts/startup.json`, module by module.
- **A part that bundles its own copy of a shared module doubles its size and splits its state.** Lend it instead.

- **A wait inside a render holds up the next one.** The frame scheduler runs one render at a time, so a slow part would have
  frozen navigation, and a deck swap that skips the scheduler would have been drawn over. A review caught both.

- **A first flowchart is still painted undrawn for about 50 ms**, because its slide is a new document. `main` does the same,
  and then paints the fallback grid too, which this change removes.

## What it is worth: smaller, not faster

The startup file drops from 351 to 213 KB compressed. On an emulated phone nobody sees that. On slow 4G (1.6 Mbit/s, 150 ms, 4 times
slower CPU, full tier, first visit, 12 alternated rounds), the median paired change against `main` was -0.02 s for the first
live slide and -0.20 s for the first key in Compose, sooner in 8 of 12 rounds each. On top of the early first slide (#4601)
it was +0.06 s and +0.08 s, sooner in 6 of 12. Every range crosses zero. Pull request #4624 is parked on that result:
six more files and their loading rules need a gain a person can feel.

**Warm the parts last.** The first version warmed them ahead of the Compose editor. In a single slow round the editor took
0.7 to 0.8 s longer to open; with the parts after it, that is gone.

## The guards

`test/unit/runtime/runtime-parts.test.js` holds the startup module list, a compressed-size ceiling that only goes down, no
duplicated module, the marks against the selectors over the gallery and eight example decks, and parts ahead of the runtime
in every host. It also runs the built runtime against loads that fail, hang and come back. `docs/e2e/preview-runtime-parts.spec.ts` holds the late arrival, `docs/e2e/studio-warm-offline.spec.ts` the
offline one. The route budget's engine line went down with it.

## To add a part

Add its row to the table and its entry to `CONTENTS` and `STAND_INS`, run `node tools/build-runtime.js`, then the unit test:
it names every line `startup.json` can lose. Lower `maxGzip` to the number it prints.
