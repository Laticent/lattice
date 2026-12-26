---
origin: 4529
priority: P2
recorded: 2026-12-24
area: website
severity: medium
deferred: off-path — found by a test of capital letters; these are missing recipes and tokens in the kit, each its own small design
swimlane: engineering/decisions/2026-07-13-native-widget-shadcn-ownership.md
source: https://github.com/Laticent/lattice/pull/4529
---

# Laticent UI's guide leaves out five things two fresh builders both needed

why now   — two agents each built an email app from the kit alone (2026-12-24) and reported the same gaps. Every outside
            builder will hit them.
what      — 1. Opening a dialog from the command palette or from a closing sheet: focus is lost unless the builder delays
            it. Both wrote their own delay. 2. No starter palette: the guide lists the roles and gives no values, so each
            builder invented about 20 colors. 3. Dark mode does not mention `color-scheme`, so native controls stay
            light. 4. No recipe for a field with a hint and an error, or for an empty state. 5. TypeScript 7 needs a
            `*.css` type declaration, and the setup steps do not say so.
where     — docs/src/components/ui/SKILL.md, docs/src/components/ui-kit-demos/setup.md, the command, dialog and sheet
            manifests.
done when — the guide answers all five, and a fresh agent building the same app reports none of them.
verify    — repeat the build with the brief in PR 4529, then `node --test test/unit/ui-kit/*.test.js`.
