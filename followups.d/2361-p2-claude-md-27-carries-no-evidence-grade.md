---
origin: 2361
priority: P2
recorded: 2026-09-25
area: docs
severity: low
swimlane: engineering/model-policy.md
---

# HARD RULE #27 states an unobserved failure as fact

why now   — `engineering/hard-rules.md` #27 and `engineering/model-policy.md` both say a
            downshifted agent "fails in the expensive direction — well-formed, confident, wrong".
            Their own source, `2026-07-28-model-tiering-retirement.md:48`, says "There is no
            measured failure here." The rule may still be right on decision rights; the wording
            claims more evidence than exists (audit §5, §6).
where     — `engineering/hard-rules.md` `### #27`; `engineering/model-policy.md` "Why, in one line".
progress  — 2026-12-11: the sentence left CLAUDE.md (its #27 line is now "Every agent runs on Opus")
            and lives on in the two files above. Checked on `main` at 03580ff2a.
done when — the owner decides whether the text says "argued, not observed" or keeps its wording.
evidence  — the edited paragraphs, or a dated note keeping them.
verify    — owner decision: a canonical doc's meaning (second filter, row 4).
