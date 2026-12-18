---
origin: 2361
priority: P2
recorded: 2026-09-25
area: docs
severity: low
swimlane: engineering/hard-rules.md
---

# HARD RULES #20 and #24 cite one sanctioned entry where the code has more

why now   — #20 says `SANCTIONED_MARGINS` holds one flex `margin-left:auto`; it holds 3 (the
            checklist `auto` push and two `0.22em` pill margins, in `pills` and `checks`). #24 says
            the only OpenRouter spender is `tools/component-gen-eval.mjs`;
            `SANCTIONED_OPENROUTER_SPENDERS` lists 9. The gates fail on stale entries, but nothing
            checks the prose about them.
where     — `engineering/hard-rules.md` `### #20` and `### #24`; `tools/check-ownership.js` (the two
            allowlists).
progress  — 2026-12-11: the rule texts moved from CLAUDE.md to `engineering/hard-rules.md`, and the
            drift grew (spenders 3 → 9). Counted on `main` at 03580ff2a.
done when — both rule texts state the real entries, or point at the allowlist instead of counting.
evidence  — the diff against the allowlists at the same commit.
verify    — tier 0 self-review; it is a factual correction, not a change of meaning.
