---
status: in-progress
summary: >
  Just after the Studio looks ready on a phone, one main-thread task of 0.8 s (welcome deck) to 1.1 s (40 slides) ran, and
  a tap in it waited. A trace names it: Compose mounting in its hidden pane. About 0.4 s was a walk over the preview's
  6,450 CSS rules, the rest building the editor and a layout of every slide that several readers forced. Those rules
  now come from the build, so nothing walks the sheet, and a hidden mount forces no layout. The before/after timing is not in yet.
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
  reads only what the deck adds in its own `style:`. Compared rule by rule with what the old walk copied from the live
  frame, in 3 palettes, light and dark: identical in Chromium and Gecko. WebKit prints one rule with two extra empty
  `-webkit-mask` lines; it is a `section.kpi` rule, and Compose draws an object under no such section.
  An earlier version cached the walk and cut it into 8 ms slices. That hid the cost instead of removing it, so it is gone.
- **Layout** (`docs/src/lib/first-layout.ts`, `ComposeView.tsx`): framing the slide, the reading watch, the width anchor
  and the end room each read a box at mount. Deferring one only moved the layout to the next, so all of them now wait
  for the browser's own layout when the pane is hidden.
- **The toaster** (`docs/src/components/ui/sonner.tsx`): without a `dir` prop, Sonner calls `getComputedStyle(<html>)` on
  every render, which forces the pending layout. It now gets the direction from the attribute.
- **Icons**: each toolbar icon is parsed once and cloned (880 HTML parses for 40 slides before).

The mount still happens when it did, so this does not repeat `2026-11-08-studio-phone-editor-after-pause.md`, which moved
the build later and made the Edit tap slower.

## 3. A measurement error found on the way

"The bottom bar works 0.85-1.62 s after the slide on a reload" was the probe. `startup-probe.mjs` matched the painted
shell's hidden copy of the buttons. The app's own button is hit-testable 1-3 ms after the slide (4 reloads). The fix to
the probe ships with the shared test tools (#4591), not here.

## 4. Guards

- `docs/e2e/compose-hidden-mount.spec.ts` counts every layout read and every preview rule read inside the task that builds
  the hidden editor, and allows none. The base build fails it with 14 layout reads.
- `pill-sheet.test.ts`: the engine sheet is never read. `inline-object-css.test.js`: what the build picks, and that no
  built-in palette styles an object. `first-layout.test.ts` covers the wait.

## Not done yet

- The before/after timing, arms alternated, including the Edit tap and desktop.
- WebKit and Gecko.
- A saved theme whose own CSS styles a pill: its rules sit in the engine's sheet element, which is no longer read. Perf 1
  gives the palette part its own element; until that lands, Compose would draw such a pill in the engine's look.
- A real phone: UNVERIFIED.
