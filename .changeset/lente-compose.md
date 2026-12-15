---
"@laticent/lente": minor
"@laticent/lattice": minor
---

A reader view can now make a slide the deck does not have. Write `compose:` in the view's line under `lenses:`, and the view puts two panes from any slides side by side on a new slide, in that view only: `compose: [{ title: "Where we landed", panes: ["Q3 revenue › Revenue by line", "Churn by cohort › Retention by month"], at: { after: "Results" } }]`. Each pane is named by its titles, slide title then pane title, never by position. `lattice deck.md --lens recap` and the Studio's preview write the composed slide where `at` puts it.

Approval covers each composed slide's panes as they read now, so editing a source pane holds the view until someone approves it again, as does a carried setting that reaches the composed slide or a move that reorders the view. A pane brings only what it shows: a `carry` record in it styles the composed slide but runs no further, and its link definitions stay with their slide. An address that names no pane, or two, makes the view Broken: it refuses to export and the Reader views panel says which address failed. After a retitle in the Studio, the panel offers Follow the retitle, which writes the new address. A view that composes is a cut, never a rung. In the Studio, Preview on a view that composes also opens the file a reader gets, read-only, so the made-up slide is seen before anyone approves it.

In Lente, `composePlan` resolves the addresses, `addressOf` gives a unit's shortest address, and `pinCompose` and `followCompose` follow a retitle. A host reads a piece's source through `rules.piece`, and its `cut` writes composed slides through `o.compose`. `previewLens` returns that file before approval. `docLensEligibility` and `materialize` can now return the reason `broken`.
