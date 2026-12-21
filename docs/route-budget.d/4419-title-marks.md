studio: +64

The title scanner (lib/core/title-runs.mjs) now also reports whether a title's source pairs bold or a strikethrough,
for the `title-marks` lint (#4419). The scanner rides the Studio's eager slide-title chunk, so the two flags cost it 64
gzip bytes (measured by CI's docs-build on #4419 at c73b4a8). The rule itself lives in the lint core, which loads
after first paint: studio lintCoreGz 199,807 → 200,423 B, inside the raise the owner chose on 2026-12-21 (#4418).
