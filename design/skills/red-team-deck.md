---
name: red-team-deck
description: "Use when a deck is about to meet its audience: attack its argument as the toughest person in the room would, then invert it (how does this deck fail?), and strengthen the slides that do not hold."
kind: operate
studio: true
---

# Skill — Red-team a deck's argument before the room does

> The room will find the weak slide. Find it first: attack the argument as its
> toughest reader, ask how the deck fails, and fix what does not hold.

**Read this when** a deck asks for a decision, money or a change of plan, or the author
says "poke holes in this". **You'll produce** a ranked list of attacks, each with the
slide it hits and the fix, a short inversion (the strongest case that the deck is
wrong), and the deck strengthened where an attack landed.

This skill attacks the argument. Whether each number is true is `fact-check`. Whether
each slide looks right is `review-slides`.

---

## The 10/10 bar

- **Each attack is concrete**: the slide, the question the reader will ask, and why the
  deck does not answer it.
- **Attacks are ranked by damage**: an attack that sinks the ask comes before a nit.
- **The inversion is argued properly**, then you say whether you believe it.
- **The ones that held are listed too**: what you attacked that survived. That is half
  the value.
- **Every landed attack gets a fix** on the slide, or an answer in the notes for the
  presenter.

## Mental model

Two lenses, kept apart:

1. **Red team: break it on its own terms.** Accept the deck's goal and ask where the
   argument fails to get there.
   - **The unsupported leap.** A heading that claims more than its evidence shows.
   - **The missing number.** "Significant growth" with no figure; a cost with no
     benefit beside it.
   - **The question nobody answered.** What does this cost? What if we do nothing? Why
     now? Who owns it? What are the risks?
   - **The cherry-pick.** A chart that starts at the good quarter; one customer quote
     standing in for all of them.
   - **The buried ask.** The decision appears only on the last slide, or never plainly.
   - **The seam between slides.** Slide 4's numbers do not support slide 5's
     conclusion.
2. **Inversion: is the whole deck the wrong case?** Refuse the framing.
   - "How would I make this pitch fail?" Then check which of those things the deck
     already does.
   - **Wrong problem.** Does it solve what actually hurts, or what was easiest to show?
   - **A simpler option that wins.** Is there a smaller ask that gets most of the
     value?
   - **Doing nothing.** What really happens if the room says no?

Steelman the case against, then say plainly whether you find it persuasive. An
inversion you do not believe, argued without saying so, wastes the author's time.

## Recipe

1. **Name the audience and the ask.** Who is in the room, what they care about, and the
   one decision the deck wants. If the deck has no single ask, that is attack one.
2. **Read it as that audience**, slide by slide, writing every question they would
   interrupt with.
3. **Run the red-team checks** above against every slide and every seam between slides.
4. **Run the inversion.** Write the strongest one-paragraph case against the deck, then
   one line on whether you believe it.
5. **Rank the attacks** by damage to the ask: sinks it, weakens it, distracts.
6. **Fix the landed attacks**: a sharper heading that claims only what the evidence
   shows, the missing number, a risks slide, the ask moved up front. Put answers the
   slides cannot hold into the speaker notes (`@note`), so the presenter has them.
7. **Render and lint** after the edits: `npx @laticent/lattice lint deck.md`.

## The contract — the report

```markdown
**Audience:** the board. **Ask:** approve $2M for the Atlas expansion.

### Attacks, most damaging first
1. **Sinks the ask — slide 6.** "Why now?" The deck never says what waiting costs.
   Fix: added the Q1 competitor launch and the lost-deals figure to slide 6.
2. **Weakens — slides 4→5.** Slide 4 shows growth in one region; slide 5 concludes
   it holds in all three. Fix: slide 5's heading now names the one region.
3. **Distracts — slide 9.** Three risk bullets with no owner. Fix: an owner per risk.

### Held
- The cost model on slide 7 survives the "what if adoption is half" question:
  the payback still lands inside two years.

### Inversion
The strongest case against: a $400K pilot in one region answers the same question for
a fifth of the money. I find it partly persuasive; the deck now names the pilot as the
fallback on slide 10.
```

## What good looks like / What bad looks like

| Good | Bad |
|---|---|
| "Slide 6: the board will ask 'why now?' and nothing answers it." | "The argument could be stronger." |
| Attacks ranked by damage to the ask | Twenty nits in slide order |
| "Held: the cost model survives half adoption." | Only failures listed |
| An inversion argued, then a plain verdict on it | A devil's advocate case with no verdict |

## Ship checklist

- [ ] The audience and the single ask are named.
- [ ] Every slide and every seam between slides was attacked.
- [ ] Attacks are ranked, each with its slide and its fix.
- [ ] The inversion is written, with a verdict.
- [ ] What held is listed.
- [ ] Every landed attack is fixed in the deck or answered in the notes, and the deck lints clean.

## Common mistakes

| Mistake | Fix |
|---|---|
| Attacking the styling | That is `review-slides`; stay on the argument |
| Checking facts here | That is `fact-check`; run it separately |
| Vague attacks | Name the slide and the question the room will ask |
| Rewriting the deck in your own voice | Fix the claim; keep the author's words |
| Inverting without a verdict | Say whether you believe the case against |

<!-- repo-only -->
## Canonical sources

- `.claude/agents/red-team.md` and `.claude/agents/inversion.md`: the two lenses.
- `engineering/orchestration.md`: the adversarial trio.
- `design/skills/deck.md`: the narrative arc these attacks test.
<!-- /repo-only -->
