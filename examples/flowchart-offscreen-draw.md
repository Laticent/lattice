---
marp: true
palette: indaco
size: 16:9
pagination: true
header: "Lattice · Flowchart off screen"
---

<!-- @meta{layout=title} -->

`Lattice · Fix deck`

# A flowchart below the fold draws the same as one in view.

A preview that skips off-screen slides no longer measures their charts at zero. Scroll down: every line label and group title below is set at its size.

---

<!-- @meta{layout=flowchart, footer="In view on load — the reference drawing"} -->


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

<!-- @meta{layout=flowchart, class=lr, footer="Below the fold — groups and labeled lines"} -->


`Analytics`

## Every event lands in the warehouse within a minute.

- Sources `c1`
  - Web events `io`
  - Billing DB `cylinder`
  - => Ingest queue
- Pipeline `c2`
  - Ingest queue
    - => Stream processor
  - Stream processor
    - -enrich-> Feature store
    - => Warehouse
  - Feature store `cylinder`
  - Warehouse `cylinder`
    - -nightly-> ML training
- ML training
  - -models-> Feature store

---

<!-- @meta{layout=flowchart, footer="Below the fold — a decision flow with labeled branches"} -->


`Refunds`

## Most refunds clear without a person.

- Request `pill` => Amount check
- Amount check `diamond`
  - -under $50-> Auto refund
  - -over $50-> Agent review
- Agent review
  - -approved-> Auto refund
  - -denied-> Notify customer
- Auto refund `done` => Notify customer
- Notify customer `pill`

---

<!-- @meta{layout=flowchart, class=tb, footer="Below the fold — group titles on an org chart"} -->


`Support`

## Three teams answer every ticket.

- Frontline `c1`
  - Chat
  - Email
- Specialists `c2`
  - Billing
  - Technical
- Escalations `c3`
  - On-call lead
- Chat -hands off-> Billing
- Email -hands off-> Technical
- Technical -pages-> On-call lead

---

<!-- @meta{layout=flowchart, footer="Last slide — the farthest from the first screen"} -->


`Release`

## Nothing ships without a green stage.

- Build => Test => Stage => Release
- Test -flaky-> Quarantine
- Quarantine `warn` -fixed-> Test
- Stage -rollback-> Build `dashed`
- Release `pill` -alert-> Build

*A failure at any step returns to Build.*
