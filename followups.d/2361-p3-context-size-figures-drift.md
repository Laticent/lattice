---
origin: 2361
priority: P3
recorded: 2026-09-25
area: docs
severity: low
swimlane: engineering/development.md
---

# Three context-size figures have drifted past the budgets they cite

why now   — `dist/engineering/gotchas.md` measures 18.0k o200k tokens against its own 10k
            read-whole budget (the tiering note says 7k). `dist/docs/components.pick.md` is 5.9k
            (the note says 3.8k). The decisions index `dist/engineering/decisions.md` is 56.8k
            (`development.md` §Context cost says ~36k). The size gates are per row, and the one
            total-size gate covers only CLAUDE.md, so none of this fails (chapter 4 §2.1).
where     — `engineering/decisions/2026-08-17-context-index-tiering.md` (rule 1),
            `engineering/development.md` §Context cost.
progress  — 2026-12-11: re-measured after `npm run build` on `main` at 03580ff2a with
            `gpt-tokenizer/encoding/o200k_base`. Every figure grew (was 10.4k, 4.4k, 37k).
            `engineering/decisions/README.md` no longer quotes a size.
done when — either the read-whole indexes are gated on total size, or the docs stop quoting sizes.
evidence  — the o200k measurement at a quoted sha.
verify    — tier 1 checker if a gate is added (it changes what build:check finds).
