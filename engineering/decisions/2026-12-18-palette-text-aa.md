---
status: shipped
summary: Palette text and status ink hold WCAG AA (4.5:1) on --bg and --bg-alt, gated per palette file by theme-surface-aa since PR 1160; the a11y palettes' dark side is not yet gated (issue 1878)
last-updated: 2026-12-18
---

# 2026-12-18 — Palette text meets WCAG AA, gated per palette (from the record of PR 1160)

This note records a contract that shipped without a note of its own. It is written from the
record (PR #1160, issues #1152, #1165 and #1878) for `NFR-A11Y-002` in
`../requirements/requirements.yml`. It adds no new decision.

## The symptom

Issue #1152 (2026-07-21) found palette status ink below AA where the docs chrome draws it as small
text: carbone's `--fail` at 2.28:1 in light mode, and `--warn` at 4.29:1 in a11y-achromatopsia. The
contrast audit reported 0 failures, because it checked status colors only as fills and text only on
the main canvas.

## The rule, as shipped

PR #1160 (merged 2026-07-22) set it, and the gate holds it:

- **Text and status ink meet 4.5:1** (WCAG AA for normal text) on the surfaces they are drawn on:
  `--bg` and `--bg-alt`. That covers `--text-secondary`, `--text-label`, and `--pass`, `--warn` and
  `--fail` used as foreground ink.
- **Every palette, every change.** `test/unit/palette/theme-surface-aa.test.js` runs
  `auditTheme()` (`tools/contrast-audit.js`) over each palette and requires 0 failures and 0 missing
  tokens.
- **Fixed at the source.** #1160 raised 19 pairs to AA by darkening ink at fixed hue (light-side ink,
  plus one dark-side fix in concrete), rather than adding exceptions.
- **Engine-composed pairs are listed, not hidden.** Mermaid and chart fills the engine composes are
  an explicit `EXTERNAL_BG` list the audit reports as unchecked (#1165).

## What the gate covers today

The audit reads one mode per palette file: the one the file pins with `color-scheme`
(`tools/contrast-audit.js`). Each palette ships a light file and a `-dark` twin (`palettes/carbone/`
and `palettes/carbone-dark/`, for example), so both modes are gated. The exception is the five
accessibility palettes (`a11y-base` and the four color-blindness ones): they have no dark file, so
only their light side is gated. Issue #1878 tracks that. Its first example, carbone's light arm,
was fixed by #1302 and #1891, and carbone is now AA in both modes.

## Where it lives

`palettes/<name>/<name>.css` (the tokens), `tools/contrast-audit.js`, `test/unit/palette/theme-surface-aa.test.js`,
`../gotchas/css.md` (the #1160 entry), `../../design/theming.md`.
