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
- The same e2e spec counts window errors while the hidden pane starts. A `ResizeObserver` callback that observes an element no
  deeper than the one just delivered makes the browser raise "ResizeObserver loop completed with undelivered notifications",
  which the Studio's crash counter records. `first-layout.ts` observes the parent too, so the readers' own observers are deeper.
- `docs/e2e/compose-saved-theme.spec.ts`: a pill styled by a saved theme looks the same in Compose as on the slide. It
  fails when the Studio does not hand Compose the theme's CSS.
- `ComposeView.notes-row.test.tsx`: 12 slides parse each icon once (4 parses; 48 before).

## 5. Before and after

Emulated phone (390x844, touch, 4x CPU, 80 ms, 6 Mbit/s) in Chromium, one machine, builds alternated, base `2b990f84`
against `aa0970d3`, 8 runs a cell, median [lowest-highest] ms. No real device was used. Neither build ran the production steps that hoist stylesheets and inject
preloads, so read the change, not the absolute times. The base build also carried the search index and one 677-byte inline
script that does nothing on localhost.

| Deck | Visit | Edit tap | Longest task after ready | Tap to working editor |
|---|---|---|---|---|
| welcome | cold | at ready | 780 [612-962] → 413 [337-624] | 1396 [1349-1523] → 1209 [862-1329] |
| welcome | cold | 1.5 s later | 682 [557-924] → 250 [198-456] | 379 [264-657] → 286 [237-496] |
| welcome | reload | at ready | 574 [491-655] → 220 [203-346] | 985 [864-1033] → 657 [519-966] |
| welcome | reload | 1.5 s later | 527 [467-788] → 194 [182-347] | 272 [217-470] → 271 [224-413] |
| 40 slides | cold | at ready | 1245 [997-1494] → 755 [686-1029] | 2523 [2026-2973] → 1736 [1544-2109] |
| 40 slides | cold | 1.5 s later | 964 [871-1035] → 664 [587-860] | 1049 [864-1387] → 866 [675-1129] |
| 40 slides | reload | at ready | 884 [743-1123] → 537 [437-878] | 1635 [1377-2009] → 1096 [965-1805] |
| 40 slides | reload | 1.5 s later | 881 [690-1383] → 576 [501-974] | 670 [597-1613] → 657 [585-1098] |

A tap at ready gains; 1.5 s later the editor time is inside the noise, except perhaps with 40 slides cold, where the ranges
still overlap.

First tap on Next, 40 slides, tap to the next slide shown, 10 runs a cell:

| Visit | Next tap | Before → after |
|---|---|---|
| cold | at ready | 340 [267-461] → 343 [263-648] |
| cold | 0.4 s later | 428 [268-2213] → 695 [298-1739] |
| cold | 1.5 s later | 668 [602-1032] → 448 [243-660] |
| reload | at ready | 1499 [1198-2281] → 864 [721-1078] |
| reload | 0.4 s later | 566 [477-627] → 553 [465-695] |
| reload | 1.5 s later | 399 [306-899] → 350 [290-415] |

The second row is inconclusive. A tap there either beats the editor build (0.3-0.45 s) or waits behind it: 1.6-2.2 s before,
1.0-1.7 s now. The wait is shorter, and 4 of 10 base taps hit it against 5 of 10 now, so the median says which side of the
split the middle run fell on, not how long a tap takes. The means are 924 and 829 ms.

Desktop (1440x900, not throttled, 8 runs): the slide shows as fast as before, inside the noise, and the 69-82 ms task after it
is gone.

## 6. What is left

Building the editor for every slide, and the browser's one layout of them all. Both grow with the deck. Building only the
slides near the screen is the next line of work (#4591), on its own branch.
