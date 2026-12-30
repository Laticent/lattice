---
origin: 4781
priority: P1
recorded: 2026-12-29
area: website
severity: low
deferred: off-path — it can only be right once the bot has rendered the deck's new PDF, after this PR merges
swimlane: engineering/decisions/2026-12-04-home-story-plan.md
source: https://github.com/Laticent/feybon/pull/4781
---

# Link the policy briefing from the end of the home page

why now   — the owner approved four finished decks there. The policy briefing's PDF on `main` does not say its names and
            figures are invented; the one rendered from its new source does. Linking it earlier shows a made-up briefing
            as if it were real.
where     — `CLOSE_DECKS` in `docs/src/components/landing/sections.tsx` (`['policy-briefing', 'a policy briefing']`) and
            the example list in `docs/scripts/sync-portal.mjs` (`'government-public/policy-briefing'`). Commit
            `2b801110a2` on `feat/finished-decks` has both.
done when — the golden bless has replaced `exemplars/government-public/policy-briefing.pdf` and the home page links it.
evidence  — `pdftotext` on that PDF finds "Sample deck". Measured with the link in: the page is no taller from 360 px
            up, and 24 px taller at 320 px.
verify    — open all four links on feybon.com. The docs deploy does not run for `exemplars/**` alone, so this change is
            also what puts the four new PDFs on the site, unless another docs deploy came first.
