/**
 * A deck that clips in a way `claim-hero` fixes and `claim-quiet` does not: one gantt slide with more rows, a callout
 * and a note than its stage holds, under a header, a footer and pagination. Shared by the fit-grace tests and the
 * installed-package test, so both check the same advice (`↳ grace: slide N fits with \`claim-hero\``).
 */
const GANTT = `<!-- @meta{layout=gantt} -->

\`[{Timeline, 2026 Q1 .. 2026 Q4, today=Q3}]\`

## General availability depends on one contested decision.

- Framework
  - Signal taxonomy \`Q1..Q2\` \`done\`
  - Scoring model v2 \`Q2..Q3\` \`live\` \`after=Signal taxonomy\`
  - Per-team weighting \`Q3..Q4\` \`at-risk\` \`after=Scoring model v2\`
- Adoption
  - Pilot onboarding \`Q1..Q2\` \`done\`
  - Org-wide rollout \`Q3..Q4\` \`after=Per-team weighting\`
  - GA \`Q4\` \`milestone\` \`after=Org-wide rollout\`

> If the weighting decision slips past October, GA moves to Q1.

GA also needs SOC 2 sign-off, expected 20 November.`;
const FM = '---\npalette: indaco\nheader: "Header"\nfooter: "Footer"\npagination: true\n---\n\n';

module.exports = { GANTT, FM };
