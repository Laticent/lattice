studio: +162
playground: +284
home: +21

The preview picks the packed base its deck needs (plain, or with pane twins), so it carries the check that asks whether a
deck may hold panes (`lib/core/pane-detect.js`) and the reserved names of the two bases. Given back first: the Studio's
ready-sheet module (`preview-sheet.ts`, 426 bytes) and the sheet hash are gone. Measured against main 2b990f84. No ceiling
is raised. The last 48 Studio bytes let Present, narration and Mastro's fit check use the same bases (`live-render.ts`).
