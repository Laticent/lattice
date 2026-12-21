studio: +75

The title scanner (lib/core/title-runs.mjs) now also reports whether a title's source pairs bold or a strikethrough,
for the `title-marks` lint (#4419), and `blankCommentsAndFences` (lib/core/slide-title.mjs) can report whether a text ends
inside an open comment, which the lint's unterminated-comment skip reads. Both ride the Studio's eager slide-title chunk:
64 gzip bytes for the flags (CI's docs-build at c73b4a8) and 7 for the comment state, 71 in all (at acf1331); 75 once merged with main's #4380 (at c5b142d), as the chunk compresses differently. The rule itself lives in the lint core, which loads
after first paint: studio lintCoreGz 199,807 → 200,423 B, inside the raise the owner chose on 2026-12-21 (#4418).
