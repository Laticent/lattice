---
name: fact-check
description: "Use when a deck's numbers, names, dates and claims must hold up in the room: list every checkable claim, check each against its source, and mark it confirmed, wrong or unverifiable."
kind: operate
studio: true
---

# Skill — Fact-check every claim on a deck

> One wrong number on a board slide costs the room's trust in every other number. List
> each claim, open its source, and mark it confirmed, wrong or unverifiable, with the
> evidence.

**Read this when** a deck carries numbers, names, dates, quotes or "X does Y" claims and
is going to someone who will act on it, or the author asks "is this right?". **You'll
produce** a claims table with a verdict and evidence for each, and the deck corrected
where a claim was wrong.

This skill checks what the deck says against its sources. It does not judge whether the
argument is good; that is `red-team-deck`.

---

## The 10/10 bar

- **Every checkable claim is listed**: numbers, percentages, totals, dates, names,
  titles, quotes, rankings, and "we did X" or "X causes Y".
- **Each claim has exactly one verdict**, with evidence: the source, where in it, and
  the value found there.
- **Counts and sums are recomputed**, never eyeballed. A chart total, a "three
  reasons" heading over four bullets, percentages that should add to 100.
- **The same number agrees everywhere**: the title slide, the chart, the notes and the
  closing ask.
- **Nothing is marked confirmed that you did not open.**

## Mental model

Four verdicts, and only four:

| Verdict | Means | Evidence |
|---|---|---|
| **confirmed** | you opened the source and it says this | the source and the exact place in it |
| **wrong** | the source says something else | what it actually says |
| **unverifiable** | no source you can reach settles it | what would settle it, and who holds it |
| **proposal** | the deck's own forward claim: a target, a forecast, an ask | whether it is consistent with the rest of the deck |

- **"Wrong" is for a fact that is false.** Uncertainty is "unverifiable", never "wrong".
- **A forecast is not a fact.** "We will reach $4M in Q3" is a proposal. Check that its
  inputs are real and that it agrees with the other slides. Do not mark it wrong for
  being in the future.
- **Internal consistency is checkable without any source.** Slide 3 says 42%, slide 9
  says 40%: one of them is wrong, and you can say so.

## Recipe

1. **Extract the claims.** Read the deck slide by slide, including the speaker notes and
   chart data. List each claim with its slide number, quoted exactly.
2. **Find the source for each.** The author's data file, a linked report, a pasted table
   or a public record. Ask the author for the source of any claim you cannot trace,
   rather than guessing.
3. **Check each claim against its source.** Open it. Find the value. Copy what it says.
4. **Recompute everything arithmetic.** Sum the chart series, recompute each percentage,
   count the items a heading promises.
5. **Cross-check the deck against itself.** The same metric on every slide it appears,
   the same dates, the same spelling of each name.
6. **Correct the deck** for every "wrong", keeping the author's voice. Mark each
   "unverifiable" for the author to settle. Do not delete a claim to make it go away.
7. **Report** the table, leading with the count of wrong claims.

## The contract — the claims table

```markdown
**14 claims: 11 confirmed, 1 wrong, 1 unverifiable, 1 proposal.**
The wrong one is on the closing slide, where the ask depends on it.

| Slide | Claim | Verdict | Evidence |
|---|---|---|---|
| 2 | "Revenue grew 42% year over year" | confirmed | finance.xlsx, sheet FY, row 14: 41.8% |
| 5 | "Churn fell to 3.1%" | wrong | churn.csv says 3.4% for Q3; 3.1% is Q2 |
| 7 | "Customers rank us first for support" | unverifiable | no survey attached; ask the author for the source |
| 9 | "We reach break-even in Q2 2027" | proposal | consistent with slide 6's cost line |
```

## What good looks like / What bad looks like

| Good | Bad |
|---|---|
| "Slide 5: the source says 3.4%; the deck says 3.1%." | "The numbers look reasonable." |
| A chart total recomputed from its rows | "The chart adds up" without adding it |
| "Unverifiable: needs the Q3 survey; Dana holds it." | A guessed source marked confirmed |
| A forecast marked proposal and checked for consistency | A forecast marked wrong for being in the future |

## Ship checklist

- [ ] Every number, name, date, quote and causal claim is in the table.
- [ ] Each has one verdict, and each confirmed claim names where you saw it.
- [ ] Every sum, percentage and count was recomputed.
- [ ] The same figure agrees on every slide and in the notes.
- [ ] Every wrong claim is corrected in the deck, and `npx @laticent/lattice lint deck.md` is clean after the edits.

## Common mistakes

| Mistake | Fix |
|---|---|
| Confirming from memory | Open the source; if you cannot, it is unverifiable |
| Marking uncertainty as wrong | Wrong needs a source that says otherwise |
| Skipping the notes and the chart data | Claims hide there too; read them |
| Rounding differences called errors | 41.8% shown as 42% is confirmed; say the rounding |
| Fixing a claim by deleting it | Correct it, or mark it for the author |

<!-- repo-only -->
## Canonical sources

- `.claude/agents/fact-checker.md`: the four buckets and the "count by counting" rule.
- `design/editorial.md`: the words on a slide.
<!-- /repo-only -->
