---
marp: true
palette: indaco
pagination: true
---

<!-- @meta{layout=title} -->

# Chart fit fixture

Stress shapes for `tools/check-chart-fit.js` — every slide here must render with
its chart INSIDE the stage clip. These are the shapes that actually broke:
series counts around the row-wrap boundary, a name long enough to wrap the
caption band, and a below-note eating the stage.

---

<!-- @meta{layout=radar, class=small-multiples} -->

## Two series — the widest cell.

- Atlas
  - Speed `8`
  - Cost `6`
  - Risk `7`
- Beacon
  - Speed `5`
  - Cost `9`
  - Risk `4`

---

<!-- @meta{layout=radar, class=small-multiples} -->

## Four series — the four-up row the pad was tuned for.

- Atlas
  - Speed `8`
  - Cost `6`
  - Risk `7`
- Beacon
  - Speed `5`
  - Cost `9`
  - Risk `4`
- Cinder
  - Speed `7`
  - Cost `4`
  - Risk `8`
- Drift
  - Speed `6`
  - Cost `7`
  - Risk `5`

---

<!-- @meta{layout=radar, class=small-multiples} -->

## Six series with a wrapping name and a below-note.

- Northwind Logistics and Distribution Group
  - Speed `8`
  - Cost `6`
  - Risk `7`
- Atlas
  - Speed `5`
  - Cost `9`
  - Risk `4`
- Beacon
  - Speed `7`
  - Cost `4`
  - Risk `8`
- Cinder
  - Speed `6`
  - Cost `7`
  - Risk `5`
- Drift
  - Speed `4`
  - Cost `8`
  - Risk `6`
- Ember
  - Speed `9`
  - Cost `5`
  - Risk `3`

*A below-note, because the stage the row has to fit shrinks when one is present —
that is what tipped 5–8 series into clipping.*

---

<!-- @meta{layout=radar, class=small-multiples} -->

## Nine series — the far end of the grid.

- Atlas
  - Speed `8`
  - Cost `6`
  - Risk `7`
- Beacon
  - Speed `5`
  - Cost `9`
  - Risk `4`
- Cinder
  - Speed `7`
  - Cost `4`
  - Risk `8`
- Drift
  - Speed `6`
  - Cost `7`
  - Risk `5`
- Ember
  - Speed `4`
  - Cost `8`
  - Risk `6`
- Flint
  - Speed `9`
  - Cost `5`
  - Risk `3`
- Garnet
  - Speed `3`
  - Cost `7`
  - Risk `9`
- Harbor
  - Speed `8`
  - Cost `3`
  - Risk `5`
- Iris
  - Speed `6`
  - Cost `6`
  - Risk `6`

---

<!-- @meta{layout=word-cloud} -->

## A word cloud, whose key sits in the rail here and below the cloud at portrait.

- execution `5`
- discipline `4.5`
- velocity `4`
- talent `3`
- risk `2`
- cadence `1`

---

<!-- @meta{layout=title} -->

# Per-component coverage

One slide per chart component, so the gate sees the whole bucket rather than
only the shapes that broke above. The authoring mirrors
`lib/components/chart/chart.gallery.md` — the gallery is the live example, this
is the gate's stable copy of it (the gallery is long-running and moves; a gate
fixture must not).

`tools/check-chart-fit.js` renders this deck at landscape, portrait, square AND strip,
so each slide below is really four cases.

---

<!-- @meta{layout=funnel} -->

## The funnel narrows; the width is the story.

- Visitors `12,000`
  - Two-thirds arrive from inbound, not outbound
  - Paid search makes up the rest
- Signups `4,800`
- Activated `2,160`
- Paid `864`
- Renewed `670`

---

<!-- @meta{layout=gantt} -->

`[{Timeline, 2026 Q1 .. 2026 Q4, today=Q3}]`

## The gantt lays the work against the calendar.

Three workstreams across four quarters; the one at-risk bar quietly gates the rollout.

- Framework
  - Signal taxonomy `Q1..Q2` `done`
  - Scoring model v2 `Q2..Q3` `live` `after=Signal taxonomy`
  - Per-team weighting `Q3..Q4` `at-risk` `after=Scoring model v2`
    - Two teams contest the weighting; the Q3 review decides it.
- Adoption
  - Pilot onboarding `Q1..Q2` `done`
  - Org-wide rollout `Q3..Q4` `after=Per-team weighting`
  - GA `Q4` `milestone` `after=Org-wide rollout`

---

<!-- @meta{layout=journey} -->

## The journey scores each stage of the path.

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

<!-- @meta{layout=kanban} -->

## The board tracks cards across lanes.

- Backlog
  - Waiting cards `S`
- In progress
  - The active limit `M`
- Review
  - Almost done `S`
- Done
  - Shipped work `L`

---

<!-- @meta{layout=map} -->

## The map fills regions by value.

- India `48.2`
  - Largest by volume, thinnest by margin
  - Two new state hubs this year
- Nigeria `36.4`
- Kenya `31.0`
- Brazil `27.5`
- Indonesia `19.3`
- Ethiopia `14.1`
- Bangladesh `11.8`
- Peru `9.6`

---

<!-- @meta{layout=matrix-grid} -->

## The rubric puts a position in a cell.

Your title is the diagonal — the same verb at a wider reach is a different level.

<!-- @note{The one chart this fixture never carried, and the gap cost what a gap costs
(#1620): matrix-grid's `table-layout: auto` table cannot render below its
min-content width, so `width: 100%` was a request the browser was free to ignore.
At portrait it ran 225.6px past its box with the Verb column cut; at story it was
cut SILENTLY, because that overflow lands inside `.chart-body`'s clip and never
reaches the slide edge for the corpus probe to see.

KEEP THE DEK TO ONE LINE. A six-row grid is height-tight, and an eight-line dek
clips it 169px at landscape and 555px at portrait — measured while writing this
slide. That is capacity, not a layout defect (the same class as #1600), and it is
not what this slide is here to watch. The table below is the committed gallery
matrix VERBATIM, so the gate measures the real reference content rather than a
reduced one that would fit either way.} -->

`[Wider reach, Deeper cognition]`

| Verb | Self | Team | Org | Field |
| ---------- | :--: | :--: | :--: | :---: |
| Create     | [ ]  | [-]  | [-]  | [x] Distinguished |
| Evaluate   | [ ]  | [-]  | [x] Principal | [-] |
| Analyze    | [ ]  | [-]  | [x] Staff | [-] |
| Apply      | [-]  | [x] Senior | [-] | [ ] |
| Understand | [x] Mid | [-] | [ ] | [ ] |
| Remember   | [x] Junior | [-] | [ ] | [ ] |

---

<!-- @meta{layout=piechart} -->

`H1 2026 · 1,840 person-hours`

## The pie gives each share one wedge.

Nearly half went to producing decks; the deciding itself was the smallest slice.

- Deck production `46%`
  - 92 decks, averaging 18 slides each
  - Most of it review-cycle churn
- Meetings about meetings `22%`
- Realigning on priorities `18%`
- Stakeholder management `9%`
- Actually deciding `5%`

---

<!-- @meta{layout=progress} -->

`H1 2026 · Phase 1 readiness`

## Progress bars race toward their targets.

Snapshot at 14:00 UTC. Status pills reflect the most optimistic reading of the available data.

- Signal Intake `92%` `on-track`
- Scoring policy `68%` `at-risk`
- Decision Log `81%` `on-track`
- Calibration cadence `34%` `deferred`
- Adoption `12%` `blocked`

---

<!-- @meta{layout=quadrant} -->

`[{Effort, 0..10}, {Reach, 0..100}]`

## The quadrant scatters items on two axes.

Effort in analyst-weeks; reach as the percent of teams that would adopt it.

- Quick Wins
  - Weekly signal digest `{2, 82}`
  - Slack intake bot `{3, 72}`
- Strategic Bets
  - Scoring model v2 `{8, 88}`
    - Owner: Platform team
    - A 3-week spike de-risks the roadmap
  - Decision-log API `{7, 74}`
- Defer
  - Per-team weighting UI `{2, 28}`
  - Maturity self-assessment `{1, 20}`
- Time Sinks
  - Bespoke board exports `{8, 18}`
  - Custom calibration tooling `{9, 26}`

---

<!-- @meta{layout=radar} -->

`[{Scale, 0..10}]`

## The radar maps strengths around the compass.

- Meridian
  - Performance `9`
    - Measured as p95 latency; lower is better
    - Our strongest axis against the field
  - Pricing `7`
  - Support `8`
  - Ecosystem `6`
  - Security `9`
- Vantage
  - Performance `7`
  - Pricing `8`
  - Support `6`
  - Ecosystem `9`
  - Security `7`
- Helios
  - Performance `6`
  - Pricing `9`
  - Support `7`
  - Ecosystem `8`
  - Security `8`

---

<!-- @meta{layout=hub-spoke} -->

`Transformation program · Workstream status · Q3`

## Two of six workstreams are off track.

- Program office
  - Customer onboarding
  - Core platform migration `at-risk`
  - Data governance
  - Vendor consolidation `blocked`
  - Branch network
  - Workforce reskilling

---

<!-- @meta{layout=hub-spoke, class=tiered} -->

`Platform organization · Service ownership · 2026`

## Four platform teams own eleven services; two are in trouble.

- Platform org
  - Payments
    - Card issuing
    - Acquiring
    - Fraud scoring `at-risk`
  - Data
    - Warehouse
    - Streaming
    - ML platform
  - Identity
    - Login
    - Consent
  - Core banking
    - Ledger `blocked`
    - Accounts
    - Statements

---

<!-- @meta{layout=roadmap} -->

`H2 2026 · Rollout plan`

## The roadmap grids workstreams against phases.

| Workstream | Foundation `{Q2 2026}`   | Hardening `{Q3 2026}`      | Scale `{Q4 2026}`         |
| ---------- | ---------------------- | ------------------------ | ----------------------- |
| Framework  | [x] Signal taxonomy    | [-] Scoring model v2     | [ ] Per-team weighting  |
| Adoption   | [x] Pilot onboarding   | [-] Weekly signal review | [ ] Org-wide rollout    |
| Governance | [x] Decision log       | [x] Calibration cadence  | [ ] Board reporting     |
| Tooling    | [x] Intake form        | [/] Dashboards           | [ ] Self-serve exports  |

---

<!-- @meta{layout=state-chart, class=lr} -->

`Submission lifecycle`

## States connect; the arrows carry the rules.

How a draft moves from author to publication.

- Draft `start`
  - -submit-> Submitted
- Submitted `on-track`
  - -review-> In Review
- In Review `at-risk`
  - -approve-> Approved
  - -reject-> Draft
  - -revise-> In Review
  > Two reviewers must sign off before approval.
- Approved
  - -publish-> Published
- Published `end`

*Rejected drafts return to the author; revisions stay in review.*

---

<!-- @meta{layout=flowchart} -->

`Platform`

## Payments sit between four parties.

- Customers `c1`
  - Shopper `circle`
    - -browses-> Storefront
  - Merchant `circle`
    - -lists items-> Storefront
- Platform `c2`
  - Storefront
    - => Payments
  - Payments
    - -screens-> Fraud checks
    - <-> Card networks
  - Fraud checks `diamond`
  - -ships via-> Carriers
- Partners `c3`
  - Card networks `square`
  - Carriers `square`
- Regulators `doc`

---

<!-- @meta{layout=timeline-list} -->

## The timeline pins events to their dates.

Four milestones show the shape; the date chips carry the when.

1. `Q1` The first milestone
   - One clause says what changed here.
2. `Q2` The second, marked `decision`
   - A tag names the milestone's kind.
3. `Q3` The third milestone
   - Sixteen words is each entry's budget.
4. `Q4` The fourth milestone
   - Four to six entries reads best.

---

<!-- @meta{layout=word-cloud} -->

## Weight is meaning in a word cloud.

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

<!-- @meta{layout=diagram} -->

## A diagram is a body in a stage cell too.

The inset assertion (#1598) governs every bucket with a stage, not just the
charts — so the fixture carries one diagram, and the `.mermaid-svg` arm of the
body selector is exercised by the shipped gate rather than only by hand-pointing
it at `diagram.gallery.md`. A `<blockquote>` sibling below is the case that made
diagram's second inset visible: it always sat at the frame inset while the
diagram sat 64px inside it.

```mermaid
flowchart LR
  A["Section"] --> B["Stage"]
  B --> C["Body"]
```

> The body, the dek and this panel share one left edge.

---

<!-- @meta{layout=kanban, class=claim-bleed} -->

## A bleeding chart still has a floor.

**This slide lints as a warning ON PURPOSE — `claim-bleed-unsafe` — and that is
the point of it.** kanban now declares `"excludes": ["claim-bleed"]`, so an author
is warned off to `claim-hero`. But a warning is not an error: the deck still
renders, and until #1598 it rendered SLICED, because the chart's own 64px inset
had been silently flooring a bleed nothing ever tested. The floor is now explicit,
and this slide is what proves it holds for the author who bleeds one anyway. No
committed deck combines a chart with `claim-bleed`, which is exactly why nothing
caught the regression.

- Backlog
  - Waiting cards `S`
- In progress
  - The active limit `M`
- Review
  - Almost done `S`
- Done
  - Shipped work `L`

---

<!-- @meta{layout=quadrant, class=canvas} -->

`[{Effort, 0..10}, {Reach, 0..100}]`

## A painted panel is the one body that earns an inset.

The opt-in glass canvas paints a surface on `.chart-body`, so §6.1's second
clause applies and its inline padding is legitimate — the gate proves that by
MEASUREMENT (a non-transparent background) rather than by a class list. This
slide is the only committed coverage of the `canvas` modifier; without it the
panel's inset chain had no gate at all.

- Quick Wins
  - Weekly signal digest `{2, 82}`
  - Slack intake bot `{3, 72}`
- Strategic Bets
  - Scoring model v2 `{8, 88}`
  - Decision-log API `{7, 74}`
- Defer
  - Per-team weighting UI `{2, 28}`
- Time Sinks
  - Bespoke board exports `{8, 18}`

---

<!-- @meta{layout=timeline-list, class=canvas} -->

## The one per-chart panel tuning.

1. `Q1` The first milestone
2. `Q2` The second, marked `decision`
3. `Q3` The third milestone

<!-- @note{The `quadrant canvas` slide above is a height-bound SVG on the FAMILY panel
default, so it cannot see a PER-CHART one. timeline-list is the only chart that
has one (`--chart-panel-x` at tall/strip), and deleting an inline token silently
retuned it 3x tighter until the trio caught it — twice, independently. This slide
is what watches it now. Kept deliberately short: `timeline-list canvas` at
portrait is height-tight on `main` too, and this fixture is here to exercise the
panel token, not to re-litigate that.} -->

---

<!-- @meta{layout=bar} -->

## Eight long business-unit names, the row-flip case.

- Global Transaction Services `$4.2M`
- Enterprise Platform Licensing `$3.8M`
- Managed Infrastructure `$3.1M`
- Professional Services `$2.4M`
- Partner and Channel `$1.9M`
- Regulated Markets `$1.2M`

---

<!-- @meta{layout=bar, class=grouped} -->

## Four categories, four series — the crowded grouped case.

- Q1
  - Plan `3.2`
  - Actual `2.9`
  - Prior year `2.4`
  - Forecast `3.0`
- Q2
  - Plan `3.6`
  - Actual `3.8`
  - Prior year `2.8`
  - Forecast `3.5`
- Q3
  - Plan `4.0`
  - Actual `4.4`
  - Prior year `3.1`
  - Forecast `4.2`

---

<!-- @meta{layout=bar, class=diverging} -->

## Signed values off a centered zero rule.

- Pricing `+1.4`
- Volume `-0.9`
- Mix `+0.5`
- Currency `-1.2`
- Cost base `-1.9`

---

<!-- @meta{layout=stacked-bar} -->

## Six periods, six parts — the tail-fold case.

- Q1 FY24
  - Enterprise `41`
  - Mid-market `24`
  - SMB `16`
  - Channel `11`
  - Marketplace `6`
  - Other `2`
- Q2 FY24
  - Enterprise `39`
  - Mid-market `25`
  - SMB `17`
  - Channel `12`
  - Marketplace `5`
  - Other `2`
- Q3 FY24
  - Enterprise `37`
  - Mid-market `27`
  - SMB `18`
  - Channel `12`
  - Marketplace `4`
  - Other `2`

---

<!-- @meta{layout=stacked-bar, class=share} -->

## Normalized to a hundred, where only the mix reads.

- FY23
  - Licenses `18.4`
  - Services `6.2`
  - Support `4.1`
- FY24
  - Licenses `19.1`
  - Services `9.8`
  - Support `4.6`

---

<!-- @meta{layout=line} -->

## Twelve periods, six series — the widest line case.

- Q1 24
  - Enterprise `4.1`
  - Mid-market `2.6`
  - Services `1.2`
  - Public sector `0.9`
  - Channel `0.7`
  - Marketplace `0.4`
- Q2 24
  - Enterprise `4.4`
  - Mid-market `2.9`
  - Services `1.6`
  - Public sector `1.1`
  - Channel `0.8`
  - Marketplace `0.5`
- Q3 24
  - Enterprise `4.2`
  - Mid-market `3.4`
  - Services `2.3`
  - Public sector `1.2`
  - Channel `0.9`
  - Marketplace `0.6`
- Q4 24
  - Enterprise `3.8`
  - Mid-market `3.9`
  - Services `3.1`
  - Public sector `1.4`
  - Channel `1.0`
  - Marketplace `0.7`

---

<!-- @meta{layout=line, class=stacked-area} -->

## Composition over time, stacked to a total.

- FY23
  - Licenses `18.4`
  - Services `6.2`
- FY24
  - Licenses `19.1`
  - Services `9.8`
- FY25
  - Licenses `19.6`
  - Services `15.4`

---

<!-- @meta{layout=waterfall} -->

## Nine steps with long driver names, the crowded bridge.

- Opening cash `12.0M`
- Price realization `+1.4M`
- Volume shortfall `-0.8M`
- Product mix `-0.6M`
- Currency translation `-0.3M`
- Cost base inflation `-1.9M`
- Working capital `+0.4M`
- One-off receipts `+0.2M`
- Closing cash `10.4M`

---

<!-- @meta{layout=tower} -->

## Six layers and seven reinsurers, the crowded tower.

- Layer 6 `$100M xs $400M`
  - Acme Reinsurance Company `35%`
  - Globex Re `30%`
- Layer 5 `$100M xs $300M`
  - Vantage Re `25%`
  - Umbra Re `25%`
  - Meridian Re `25%`
  - Helios Re `25%`
- Layer 4 `$100M xs $200M`
  - Orion Re `50%`
  - Globex Re `50%`
- Layer 3 `$100M xs $100M`
  - Acme Reinsurance Company `50%`
  - Vantage Re `50%`
- Layer 2 `$75M xs $25M`
  - Helios Re `100%`
- Layer 1 `$15M xs $10M`
  - Acme Reinsurance Company `100%`
- Retention `$10M`

---

<!-- @meta{layout=risk-matrix} -->

## Twelve risks with long names, four in one cell.

- Cyber outage at the primary data center `{4, 5}` `{2, 4}`
- Ransomware across the broker network `{4, 5}`
- Cloud provider regional failure `{4, 5}`
- Third-party claims system outage `{4, 5}`
- Gulf hurricane season above the model `{3, 5}` `{3, 3}`
- Reserve shortfall on long-tail casualty `{3, 4}`
- Regulatory fine for late reporting `{2, 4}`
- FX swing on euro-denominated premium `{4, 2}`
- Key person loss in the cat modeling team `{2, 3}`
- Pandemic business interruption `{1, 5}`
- Office flood `{1, 2}`
- Social inflation on liability verdicts `{3, 3}`

---

<!-- @meta{layout=histogram} -->

`[{Annual aggregate loss, log}, {Share of simulated years}]`

## Twelve unequal bands on a log axis, the tail under one percent.

- Attritional `$1M..$2M` `18%`
- `$2M..$5M` `21%`
- `$5M..$10M` `16%`
- `$10M..$20M` `13%`
- `$20M..$50M` `11%`
- `$50M..$100M` `8%`
- `$100M..$200M` `6%`
- `$200M..$400M` `3.5%`
- `$400M..$700M` `2%`
- `$700M..$1B` `0.9%`
- `$1B..$2B` `0.5%`
- Cat tail `$2B..$5B` `0.1%`

---

<!-- @meta{layout=ep-curve} -->

`[{Return period}, {Gross loss}]`

## Four curves, ten return periods from 1-in-2 to 1-in-10,000.

- Gross OEP
  - `{2, $20M}`
  - `{5, $55M}`
  - `{10, $120M}`
  - `{25, $190M}`
  - `{50, $300M}`
  - `{100, $410M}`
  - `{200, $520M}`
  - `{250, $560M}`
  - `{1000, $900M}`
  - `{10000, $1.6B}`
- Gross AEP
  - `{2, $35M}`
  - `{10, $150M}`
  - `{100, $480M}`
  - `{10000, $1.9B}`
- Net OEP after the cat program
  - `{2, $20M}`
  - `{10, $50M}`
  - `{100, $90M}`
  - `{10000, $1.2B}`
- Net AEP after the cat program
  - `{2, $30M}`
  - `{10, $70M}`
  - `{100, $130M}`
  - `{10000, $1.4B}`

---

<!-- @meta{layout=scatter, class=bubble} -->

## Ten entities with a size measure — the cluster case.

- Atlas `{$420k, 18%, size=1200}`
- Borealis `{$310k, 24%, size=900}`
- Cirrus `{$240k, 61%, size=640}`
- Delta `{$180k, 72%, size=520}`
- Ember `{$95k, 84%, size=410}`
- Fornax `{$88k, 79%, size=260}`
- Gemini `{$82k, 76%, size=250}`
- Hydra `{$79k, 74%, size=240}`

---

<!-- @meta{layout=slope} -->

## Eight entities in a tight band — the de-collision case.

- Northwind `fail`
  - 2023 `31%`
  - 2026 `24%`
- Kestrel Group `live`
  - 2023 `22%`
  - 2026 `29%`
- Vantage
  - 2023 `19.4%`
  - 2026 `21.1%`
- Meridian
  - 2023 `18.9%`
  - 2026 `20.4%`
- Fornax
  - 2023 `18.2%`
  - 2026 `19.6%`
- Halcyon
  - 2023 `17.8%`
  - 2026 `18.8%`

---

<!-- @meta{layout=slope, class=dumbbell} -->

## Ten rows with long names — the row-label case.

- Global Transaction Services
  - 2023 `31`
  - 2026 `24`
- Enterprise Platform Licensing
  - 2023 `22`
  - 2026 `29`
- Managed Infrastructure
  - 2023 `19`
  - 2026 `21`
- Professional Services
  - 2023 `16`
  - 2026 `15`
- Partner and Channel
  - 2023 `14`
  - 2026 `18`

---

<!-- @meta{layout=bullet} -->

## Seven KPI rows at the stated ceiling.

- New ARR `4.2M` `5.0M`
- Expansion ARR `3.6M` `3.0M`
- Gross renewal `2.8M` `2.6M`
- Services revenue `1.1M` `1.8M`
- Partner-sourced ARR `0.9M` `1.4M`
- Net revenue retention `1.2M` `1.1M`
- Committed pipeline `2.1M` `2.4M`

---

<!-- @meta{layout=line} -->

## Category names long enough to overhang the plot edge.

- Financial Year 2024 (restated) `4.2`
- Financial Year 2025 (restated) `5.1`
- Financial Year 2026 (forecast) `6.4`

---

<!-- @meta{layout=bullet} -->

## A shared axis whose last tick is five characters wide.

- Qualified pipeline `128%` `100%`
- Win rate `112%` `100%`
- Ramped reps `96%` `100%`

---

<!-- @meta{layout=slope, class=dumbbell} -->

## Fourteen dumbbell rows, every one named.

- Enterprise Platform
  - 2024 `10`
  - 2026 `14`
- Commercial Mid-market
  - 2024 `11`
  - 2026 `13`
- Public Sector Frameworks
  - 2024 `12`
  - 2026 `16`
- Payments Core
  - 2024 `13`
  - 2026 `15`
- Data Platform
  - 2024 `14`
  - 2026 `19`
- Developer Relations
  - 2024 `15`
  - 2026 `17`
- Billing Operations
  - 2024 `16`
  - 2026 `18`
- Corporate Security
  - 2024 `17`
  - 2026 `21`
- Field Enablement
  - 2024 `18`
  - 2026 `20`
- Customer Success
  - 2024 `19`
  - 2026 `24`
- Partner and Channel
  - 2024 `20`
  - 2026 `22`
- Professional Services
  - 2024 `21`
  - 2026 `26`
- Managed Operations
  - 2024 `22`
  - 2026 `25`
- Trust and Compliance
  - 2024 `23`
  - 2026 `28`

---

<!-- @meta{layout=slope} -->

## Six entities inside one point of each other.

- Atlas
  - FY23 `20.0`
  - FY26 `30.6`
- Borealis
  - FY23 `20.3`
  - FY26 `31.4`
- Cormorant
  - FY23 `20.6`
  - FY26 `32.2`
- Delphinus
  - FY23 `20.9`
  - FY26 `33.0`
- Equuleus
  - FY23 `21.2`
  - FY26 `33.8`
- Fornax
  - FY23 `21.5`
  - FY26 `34.6`

---

<!-- @meta{layout=heatmap} -->

## A matrix at its ceiling — ten rows by twelve columns.

|  | M0 | M1 | M2 | M3 | M4 | M5 | M6 | M7 | M8 | M9 | M10 | M11 |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| January 2026 acquisition cohort | 100 | 71 | 59 | 55 | 52 | 50 | 48 | 47 | 46 | 45 | 44 | 43 |
| February 2026 | 100 | 58 | 44 | 41 | 39 | 38 | 37 | 36 | 35 | 34 | 33 | 32 |
| March 2026 | 100 | 62 | 48 | 45 | 43 | 42 | 41 | 40 | 39 | 38 |  |  |
| April 2026 | 100 | 69 | 57 | 54 | 51 | 49 | 48 |  |  |  |  |  |
| May 2026 | 100 | 66 | 54 | 50 |  |  |  |  |  |  |  |  |
| June 2026 | 100 | 64 | 52 |  |  |  |  |  |  |  |  |  |
| July 2026 | 100 | 61 |  |  |  |  |  |  |  |  |  |  |
| August 2026 | 100 |  |  |  |  |  |  |  |  |  |  |  |
| September 2026 | 100 |  |  |  |  |  |  |  |  |  |  |  |
| October 2026 | 100 |  |  |  |  |  |  |  |  |  |  |  |
