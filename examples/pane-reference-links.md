---
palette: indaco
pagination: true
footer: "Reference links in panes"
---

<!-- @meta{layout=title} -->

# A link is a link, in a pane too

`Reference-style links · one definition, every slide`

Write `[the text][label]` anywhere, define `[label]: url` once, and every slide resolves it, panes included.

---

<!-- @meta{layout=content} -->

## On an ordinary slide

- The quarterly numbers are in [the Q3 report][q3]
- The plan they feed is [the 2027 plan][plan]
- Both labels are defined once, on the last slide of this deck, and still resolve here

---

<!-- @meta{columns} -->

## Side by side

### What we measured

- Revenue and margin, from [the Q3 report][q3]
- Churn by cohort, from [the retention study][churn]

### What we [plan][plan] next

- Fund the pilot in Q1
- Read the full case in [the 2027 plan][plan]

> The links in both panes, and in the right pane's title, resolve against the deck's definitions.

---

<!-- @meta{layout=content} -->

## Where the links point

- Three labels, each defined once, right below this list
- A definition draws nothing on its slide: only the links that name it show

[q3]: https://example.com/reports/q3
[plan]: https://example.com/plans/2027
[churn]: https://example.com/studies/retention
