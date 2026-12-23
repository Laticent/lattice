---
status: shipped
summary: >
  The proof plan now starts from the kind of work. From every 🚦 card on 1,114 PRs (2026-10-28 to 2026-12-18), each kind
  of change has a profile in pre-merge-card.md: its fixed proofs, the ceiling a session reaches alone, the owner's steps
  and the probes to run first. `npm run evidence` sorts a diff into kinds and prints the plan pre-filled; a diff spanning
  several kinds takes the union of their proofs, the strictest ceiling and one interaction claim per pair, which
  `npm run card` enforces; `/confidence` tags each miss with its kind so a repeated surprise moves into the profile.
---

# Verification profiles by kind of work

**Asked** (owner, 2026-12-19): "we need to create verification profiles by the kind of work and what it took to raise".
Then: when a PR touches several kinds, take the union of their proofs, let the strictest ceiling win, and require
interaction claims; evidence must list every kind and say so. This follows
`2026-12-18-proof-plan-first.md`: that record moved the bar before the build; this one gives the bar its starting point.

## What was measured

The dataset is in `2026-12-19-verification-profiles/` (its README is this record's appendix): `cards.jsonl` holds every
card on the 1,114 PRs carded from 2026-10-28 to 2026-12-18, with each PR's files; `node profile.mjs` prints the table
below. A PR is right first time when its first card was VERY HIGH, it was the only card, and it named no raise round.

| Kind (PRs) | First card VERY HIGH | Right first time | Rounds per PR | What most often limited the first card |
|---|---|---|---|---|
| Studio UI (278) | 42% | 6% | 2.0 | a real device, another browser |
| Tests only (147) | 71% | 19% | 1.4 | a CI run |
| Docs only (140) | 81% | 26% | 1.1 | a CI run |
| Workflow tooling (114) | 54% | 9% | 1.7 | after merge or a person |
| CI (87) | 37% | 7% | 1.8 | after merge or a person |
| Engine (86) | 50% | 8% | 1.8 | another browser, a real device |
| Slide layout (86) | 53% | 8% | 2.0 | the owner's look |
| Export (80) | 36% | 3% | 2.6 | the owner's look |
| Chart / diagram (43) | 53% | 2% | 2.3 | a render, the owner's look |

**Kinds compound.** Giving each file one kind (its first matching rule), the 659 PRs that touched one kind were right
first time 16% of the time, the 199 with two kinds 7%, and the 256 with three or more 3% (`profile.mjs`'s definition of
right first time, with `kindsOf`). A change that spans kinds
fails where they meet, which no single kind's proofs cover; hence the interaction claim.

## What changed

1. **One rule set for kinds**, `tools/work-kinds.js`, lifted from `profile.mjs` (which now imports it and prints the same
   table byte for byte). Each file has one kind; `tests only` and `docs only` count only when nothing else matched.
2. **The profiles table** in `engineering/workflow/pre-merge-card.md` §Verification profiles, one row per kind, written
   from each kind's real `raise it`, `ceiling` and `raised` text. It is the one source: `tools/lib/verification-profiles.js`
   reads it, and a test fails when a kind has no row or a row's ceiling disagrees with its proofs.
3. **`npm run evidence` prints the plan pre-filled**: every kind, the union of their fixed proofs as claim rows, the
   strictest ceiling, an `Interaction: A × B:` row per pair, the owner's steps and the probes. The checker-review line is
   left as a comment, so `npm run card` still refuses the plan until a checker has read it.
4. **`npm run card` reads the kinds from git**, prints them as a `kinds` row, and refuses a plan spanning 2+ kinds without
   an interaction claim per pair. PRs opened before 2026-12-20 get a warning, so no card in flight breaks.
5. **The learning loop**: `/confidence` tags each miss with the kinds on the PR's newest card (`kind not on the card` for
   cards from before this change), per PR and in the tally. A kind that keeps missing on one surface gets that surface
   in its row, in the PR that fixes the miss.

## Not done

- The table's causes come from keywords in card text (`profile.mjs`), so they are approximate; the rows were written by
  reading the cards, not only the counts.
- Palette token (4 PRs), finish (0), desktop (5) and lint (6) have too few cards; their rows come from the rules and the
  few cards there are, until data exists.
