---
status: in-progress
summary: >
  Just after the Studio looks ready on a phone, one main-thread task of 0.8 s (welcome deck) to 1.1 s (40 slides) ran, and
  a tap in it waited. A trace names it: Compose mounting in its hidden pane. About 0.4 s was a walk over the preview's
  6,450 CSS rules, the rest building the editor and a layout of every slide that several readers forced. Those rules
  now come from the build, so nothing walks the sheet, and a hidden mount forces no layout. The freeze is 0.2-0.36 s on the
  welcome deck and 0.5-0.64 s on 40 slides; what is left is the editor build itself, which grows with the deck.
---

# The phone freeze just after "ready" (2026-12-27)

## 1. What the trace shows

Base `2b990f84`, built here, on the emulated phone profile (390x844, 4x CPU, 80 ms, 6 Mbit/s), one traced load per cell.

| Deck | Visit | The task | When it starts |
|---|---|---|---|
| welcome | cold | 791 ms | about 0.4 s after ready |
| 40 slides | cold | 1,062 ms | about 0.4 s after ready |
| welcome | reload | 588 ms | 0.1 s after the slide shows |
| 40 slides | reload | 974 ms | 0.2 s after the slide shows |

It is `ComposeView`'s effects. Inside it, about 0.4 s is `syncPillSheet` whatever the deck size; the rest is the
ProseMirror view and a layout of every slide.

## 2. What changed

- **The pill sheet** (`docs/src/lib/compose/pill-sheet.ts`): Compose copied the 298 rules that style a pill, spark,
  avatar, icon, picture or video out of the preview's sheet. Every one is the engine's own, and no built-in palette adds
  any, so `tools/inline-object-css.js` now picks them out of the engine's CSS when the site is built. They ship inside
  `esm/inline-editors.js`, which Compose must load before it can draw an object anyway (9 KB more, gzipped). The browser
  reads only what the deck adds in its own `style:`, and the whole sheet only for a saved theme whose CSS styles one of
  these objects (its rules are composed into that sheet). Compared rule by rule with what the old walk copied from the live
  frame, in 3 palettes, light and dark: identical in Chromium and Gecko. WebKit prints one rule with two extra empty
  `-webkit-mask` lines; it is a `section.kpi` rule, and Compose draws an object under no such section.
  An earlier version cached the walk and cut it into 8 ms slices. That hid the cost instead of removing it, so it is gone.
- **Layout** (`docs/src/lib/first-layout.ts`, `ComposeView.tsx`): framing the slide, the reading watch, the width anchor
  and the end room each read a box at mount. Deferring one only moved the layout to the next, so all of them now wait
  for the browser's own layout when the pane is hidden.
- **The toaster** (`docs/src/components/ui/sonner.tsx`): without a `dir` prop, Sonner calls `getComputedStyle(<html>)` on
  every render, which forces the pending layout. It now gets the direction from the attribute.
- **Icons**: each icon in a slide's bar, title and "+ note" row is parsed once and cloned (about 1,200 HTML parses for
  40 slides before).

The mount still happens when it did, so this does not repeat `2026-11-08-studio-phone-editor-after-pause.md`, which moved
the build later and made the Edit tap slower.

## 3. A measurement error found on the way

"The bottom bar works 0.85-1.62 s after the slide on a reload" was the probe. `startup-probe.mjs` matched the painted
shell's hidden copy of the buttons. The app's own button is hit-testable 1-3 ms after the slide (4 reloads). The fix to
the probe ships with the shared test tools (#4591), not here.

## 4. Guards

- `docs/e2e/compose-hidden-mount.spec.ts` counts every layout read and every preview rule read inside the task that builds
  the hidden editor, and allows none. The base build fails it with 14 layout reads.
- `pill-sheet.test.ts`: the engine sheet is read only for a saved theme that styles an object. `inline-object-css.test.js`:
  what the build picks, and that no built-in palette styles an object. `first-layout.test.ts` covers the wait.
- `docs/e2e/compose-saved-theme.spec.ts`: a pill styled by a saved theme looks the same in Compose as on the slide. It
  fails when the Studio does not hand Compose the theme's CSS.
- `ComposeView.notes-row.test.tsx`: 12 slides parse each icon once (4 parses; 48 before).

## 5. Before and after

Emulated phone (390x844, touch, 4x CPU, 80 ms, 6 Mbit/s) in Chromium, one machine, builds alternated, 6 runs a cell, median
[lowest-highest] ms. No real device was used.

| Deck | Visit | Edit tap | Longest task after ready | Tap to working editor |
|---|---|---|---|---|
| welcome | cold | at ready | 751 [601-1179] → 360 [312-464] | 1405 [1179-2047] → 984 [857-1237] |
| welcome | cold | 1.5 s later | 621 [550-852] → 239 [192-256] | 391 [234-540] → 251 [226-282] |
| welcome | reload | at ready | 593 [522-668] → 304 [188-420] | 978 [918-1219] → 688 [529-1087] |
| welcome | reload | 1.5 s later | 503 [483-862] → 196 [172-354] | 287 [218-607] → 262 [241-483] |
| 40 slides | cold | at ready | 1003 [939-1439] → 628 [578-869] | 2033 [1969-2501] → 1524 [1407-2024] |
| 40 slides | cold | 1.5 s later | 833 [804-1540] → 642 [593-1147] | 939 [855-1035] → 772 [672-1626] |
| 40 slides | reload | at ready | 853 [793-981] → 495 [457-512] | 1537 [1424-1661] → 996 [928-1008] |
| 40 slides | reload | 1.5 s later | 692 [661-1278] → 553 [491-846] | 650 [593-743] → 666 [584-954] |

The last row's editor time is inside the noise, and so is the welcome deck's.

First tap on Next, 40 slides, tap to the next slide shown (8 runs; 20 for the second row):

| Visit | Next tap | Before → after |
|---|---|---|
| cold | at ready | 338 [302-559] → 342 [259-727] |
| cold | 0.4 s later | 1628 [322-2355] → 1046 [350-1696] |
| reload | at ready | 1474 [1201-1630] → 821 [731-1093] |
| reload | 0.4 s later | 614 [509-673] → 610 [457-699] |

The second row splits in two: a tap that beats the editor build takes about 0.4 s, one that waits behind it 1.6-2.4 s
before and 1.0-1.7 s now, 10 of 20 runs each way on both builds. The first 8 runs split 1 against 4, by chance.

Desktop (1440x900, not throttled, 10 runs): the slide shows as fast as before, and the 65-76 ms task after it is gone.

## 6. What is left

Building the editor for every slide, and the browser's one layout of them all. Both grow with the deck. Building only the
slides near the screen is the next line of work (#4591), on its own branch.
