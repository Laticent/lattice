---
origin: 3928
priority: P2
recorded: 2026-12-07
area: engine
deferred: off-path — PR 3928 fixes the retired-syntax rules the owner hit; these 12 are other rules, one fix each, and belong in their own PR
severity: low
swimlane: lib/authoring/rules.md
source: https://github.com/Laticent/lattice/pull/3928
---

# Twelve lint rules with one deterministic rewrite still have no fix button

```text
  P2 · [no ticket] give the 12 mechanical rules a fix, so Quick fix and Fix all N cover them
       why now   — PR 3928's census (its first comment) read every rule without a fix. These have
                   exactly one right rewrite that does not change what the author meant:
                     statement-ol-bold (strip **), meta-in-html-block (blank line above),
                     map-highlight-implied (drop the word), histogram-dash-range (dash → ..),
                     ep-curve-point (separator arm: strip thousands commas),
                     chart-table-unescaped-pipe (escape the pipes inside the {> cell),
                     bracket-list-closed-early (repaired arm), variant-inert (source arm),
                     list-modifier-inert (`numbered` on a 1. list), flowchart-mermaid-arrow,
                     shell-fence-is-script (tag → bash), stray-export-settings (delete the block).
       how       — each finding carries `autofixable` plus `replace` / `replaceLine` or a
                   `fixReplacement` case in lib/authoring/lint-core.js; flip the Autofix cell in
                   rules.md (the registry test checks it); one test per rule: the fixed text
                   lints clean and renders the same as the hand-written fix.
       done when — `node --test test/unit/authoring/diagnostics-registry.test.js` passes with ✓ in each
                   of the 12 rows, and each rule's test shows its fixed text lints clean.
       cost      — one PR, about a day.
```
