---
marp: true
size: 4K
palette: cuoio
pagination: true
header: "Lattice · Chart family coverage"
---

<!-- @meta{layout=title, header="", footer=""} -->



# More charts join the family

`Chart family · Coverage`

`journey`, `word-cloud`, and `roadmap` now render in the shared chart-frame skeleton — the same header, caption, and surface every other chart already wears — and roadmap's state markers go color-blind-safe.

---

<!-- @meta{layout=content, footer=Why fold them in · content} -->


## One family, defined by the frame — not the bucket.

A chart-family member is any layout the engine wraps in `.chart-frame`. That net is wider than "data series": `state-chart` is a graph, `journey` is a structured walk, `word-cloud` is a packed canvas. What they now share is the skeleton — eyebrow, centered title, body, caption — and the opt-in `canvas` surface panel. `journey` and `word-cloud` were the last two charts mirroring that chrome by hand; they now inherit the real thing.

---

<!-- @meta{layout=journey, footer="journey — now framed · chart family"} -->


## Customer onboarding · trial to activation.

- Evaluate
  - Read case study `{who=prospect, mood=5}`
  - Book demo `{who=prospect, mood=4}`
  - Live demo `{who=prospect, mood=4}` `{who=sales}`
- Trial
  - Trial signup `{who=prospect, mood=3}`
  - Workspace setup `{who=user, mood=1}` `{who=onboarding}`
- Activate
  - First report `{who=user, mood=3}`
  - Daily use `{who=user, mood=5}`

---

<!-- @meta{layout=journey, class=curve, footer="journey curve — the affect contour · chart family"} -->


## Curve · the affect contour.

- Evaluate
  - Read case study `{who=prospect, mood=5}`
  - Book demo `{who=prospect, mood=4}`
- Trial
  - Trial signup `{who=prospect, mood=3}`
  - Workspace setup `{who=user, mood=1}`
- Activate
  - First report `{who=user, mood=3}`
  - Daily use `{who=user, mood=5}`

---

<!-- @meta{layout=word-cloud, footer="word-cloud — now framed · chart family"} -->


## What 38 win/loss interviews kept saying, by frequency.

- time-to-value `5`
- security `4`
- onboarding `4`
- pricing `3`
- integrations `3`
- support `2`
- roadmap `2`
- contracts `1`
- residency `1`

---

<!-- @meta{layout=word-cloud, class=gradient, footer="word-cloud gradient — heat ramp by weight · chart family"} -->


## Retro palettes, ramped hottest-first.

- velocity `5`
- ownership `4`
- handoffs `4`
- review `3`
- scope `3`
- testing `2`
- cadence `2`
- docs `1`

---

<!-- @meta{layout=roadmap, footer="roadmap — now framed, shape-distinct markers · chart family"} -->


## What ships in each phase, by workstream.

| Workstream | Foundation `{Q2}` | Hardening `{Q3}` | Scale `{Q4}` |
| --- | --- | --- | --- |
| Framework | [x] Signal taxonomy | [-] Scoring model v2 | [ ] Per-team weighting |
| Adoption | [x] Pilot onboarding | [-] Weekly review | [ ] Org-wide rollout |
| Governance | [x] Decision log | [x] Calibration cadence | [ ] Board reporting |
| Tooling | [x] Intake form | [/] Dashboards | [ ] Self-serve exports |

---

<!-- @meta{layout=progress, footer="progress — an established member, same skeleton · chart family"} -->


`H1 2026 · Phase 1 readiness`

## They sit beside the charts that were always here.

Same chart-frame header and caption as the two new members above.

- Signal Intake `92%` `on-track`
- Scoring policy `68%` `at-risk`
- Decision Log `81%` `on-track`
- Calibration cadence `34%` `deferred`
- Adoption `12%` `blocked`

---

<!-- @meta{layout=divider} -->

`Lattice · Chart family`

# The frame is the membership.
