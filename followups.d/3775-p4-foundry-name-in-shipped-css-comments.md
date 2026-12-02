---
origin: 3775
priority: P4
recorded: 2026-12-02
area: engine
severity: low
swimlane: engineering/decisions/2026-11-21-plain-english-key-renames.md §4
deferred: off-path — rewording these comments changes shipped CSS bytes (dist/lattice.css keeps comments), which needs the export sign-off and a style-needs-common.json refresh; #3775 kept exported bytes unchanged on purpose
source: https://github.com/Laticent/lattice/pull/3775
---

# Shipped CSS comments still call a Foundry finish "fabricated"

#3775 renamed the Studio's Fabricate view to Foundry. Thirteen comment lines in `lib/base/base.finish.css` (12) and
`lib/base/base.tokens.css` (1) still name it: "a fabricated finish", "a mask Fabricate baked", meaning a finish made in that view. The word now reads as
"falsified", the collision the rename removed. Fix: reword them to "a Foundry finish", run `npm run css:build` and
`node tools/style-needs-common.js --write`, and send the owner the export sign-off renders (comment-only change).

done when — `grep -n -i fabricat lib/base/base.finish.css lib/base/base.tokens.css` prints nothing, `node --test test/unit/tools/style-needs-common.test.js` passes, and the owner has seen the export renders.
