studio: +378
playground: +14

Six Studio title readers now share Lente's title rule, `lib/core/slide-title.mjs`, instead of each carrying its own
regex. The deletions are real (deck-lint −76 bytes), but the rule used to ride inside the `deck-outline` chunk
(−5,882) and, now that deck-lint and the lazily loaded Studio modules import it too, Vite gives it a chunk of its own
(+6,298): +378 gzip bytes is that split's overhead, not new code. Inlining the regexes again to save it would undo
HARD RULE #1. The playground's +14 is the same module's import in its single-slide render. Measured by CI's route
budget on `0bd835f`.
