studio: +10
playground: +4
home: +2

Renames Q2: `bar` splits into `line` (the section rail) and `stroke` (the eyebrow mark and the stamp shape). The shipped deck-settings words and the rail's option labels spell the new words, a few bytes longer. The lint-core growth (the value rows and the word-by-word rename) lands in its own lazy chunk, inside the reset ceiling from #3720. Measured by CI's docs-build on #3728 at ad16505, and at ddea4b5 after the eyebrow help and the rail's search words.
