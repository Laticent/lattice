# q-and-a

> Anticipated questions paired with prepared answers — the end-of-pitch 'what we expect to be asked' slide.

**Function** inventory · **Form** stack · **Substance** structure

**Tags** `pitch` · `board-deck` · `recommendation`

Use to pre-empt the room: line up the three or four hardest questions the audience will raise and answer each one before it is asked. The question reads as a prompt; the prepared answer carries the substance. Distinct from a reference FAQ (many terse look-up pairs) — this is a few weighty defenses of a recommendation.

## Agent contract

**Capacity** ~4 items (over 4 overflows) — past that, split across slides (automatic). Four pairs fit bare and a fifth with `compact`, which tightens the spacing (measured); past five, split the slide.

**Density** aim ~12 words per item; past ~16 it reads as a wall of text — a one-line question and a short answer.

**By venue** (`venue:`, ~12 words each) it holds laptop ~4 · huddle ~4 · conference ~3 · hall ~3 items. At ~6 words each: 4 · 4 · 3 · 3. With `compact` (~12 words): 5 · 5 · 4 · 3. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional kicker above the headline — wrap a short label in backticks, e.g. `Anticipated questions`. |
| `title` | a `## ` heading | no | Optional headline framing the set — name the pressure ('What the board will press on'), not a bare label ('Q&A'). |
| `question` | a list | yes | One top-level list item per question, in the order you want to take them (lead with the toughest). Author it as plain interrogative text — no bold. Questions are indexed automatically (01, 02, …), so a `ul` and an `ol` render the same. |
| `answer` | a list nested 1 level under an item | yes | The prepared answer, nested one level under its question. Two or three sentences that actually close the question down — a reasoned response, not a restatement. Every question needs one. |

### Variant decision rule

- **default (no modifier).** Three or four pairs read fine as a plain vertical stack — the base look needs no extra structure.
- **`spine`.** The pairs want a strong visual throughline connecting question to question — threads them down an accent spine.
- **`rail`.** Questions should be scannable as a left-hand index while answers sit in their own column — number, question and answer share one baseline, so a row reads as a single line.
- **`tab`.** Each question should read as a labeled tab with its answer folding directly beneath it.
- **`grid`.** Exactly four pairs fit naturally into a two-by-two — an even count, not five or three. Each cell packs to its own top, so the four questions start on the same line whatever length they run; the answers follow their own question rather than lining up across the row.
- **`solo`.** One single question is weighty enough to deserve the entire slide.

### Common mistakes

- **Bolding or otherwise emphasizing the question text.** Author the question as plain interrogative text. The layout supplies its own numbered-index and prompt-weight styling — bolding the question doesn't fight it (bold is emphasis inside the lifted label, never the label itself) but italicizing or otherwise marking it up can nest inside that styling in ways that look inconsistent across questions, so keep it plain.
- **Assuming `ul` vs `ol` changes which marker or numbering renders.** Unlike `list`, where list type is a real signal, q-and-a indexes questions automatically regardless of list type — `ul` and `ol` render identically here, so the choice carries no meaning.

## When to use

- **The questions are the point.** The slide that ends a pitch by naming the hard questions and answering them first. Anticipating the objection and closing it on your terms is more persuasive than waiting to be asked — it signals you have already done the thinking.
- **Three or four weighty pairs.** A few substantive questions, each with a reasoned two-to-three-sentence answer. Past five the answers compress below persuasion; for a long reference list of one-line look-ups use `list-tabular` or `glossary` instead.
- **Question as prompt, answer as substance.** The layout deliberately weights the two unequally — the question is the lighter prompt, the answer is the payoff. Lead each pair with the interrogative line and nest the prepared answer one level under it.

## When NOT to use

- **A flat FAQ of one-liners.** Six or more terse question/answer pairs you flip back to as a reference belong in `list-tabular` or `glossary`, which are built to stack many short look-ups. q-and-a is for a few defended answers, not a help page.
- **Rhetorical questions with no answer.** Every question needs a nested answer that genuinely closes it. A bare question used as a section header or a hook is a `divider` or a `statement`, not a Q&A pair.
- **Evaluation criteria in disguise.** If the top-level item is a requirement you are scoring against (with a rationale below), that is `list takeaway` over a `1.` list, not a question you expect to be asked. q-and-a defends; a numbered `list takeaway` evaluates.

## Authoring

```markdown
<!-- @meta{layout=q-and-a} -->

## What we expect to be asked.

- First question the audience will raise?
  - The prepared answer — two or three sentences that close it down.
- Second question?
  - The prepared answer.
- Third question?
  - The prepared answer.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│       What we expect to be asked.       │
│                                         │
│  Q  Why not wait two quarters?          │
│  A  The window closes in Q3.            │
│                                         │
│  Q  What if pricing shifts?             │
│  A  Contracts lock 2026 rates.          │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `spine` — spine

Pairs threaded down an accent spine.

```markdown
<!-- @meta{layout=q-and-a, class=spine} -->

## spine threads the pairs down an accent spine.

- How long may a question run?
  - One line.
- And the answer?
  - Four words or so.
- How many pairs fit?
  - Four; five with compact.
```

### `rail` — rail

Numbered exhibit rows in columns.

```markdown
<!-- @meta{layout=q-and-a, class=rail} -->

## rail hangs the questions on a left rail.

- How long may a question run?
  - One line.
- And the answer?
  - Four words or so.
- How many pairs fit?
  - Four; five with compact.
```

### `tab` — tab

Underlined prompts; answers hang below.

```markdown
<!-- @meta{layout=q-and-a, class=tab} -->

## tab folds each answer under a question tab.

- How long may a question run?
  - One line.
- And the answer?
  - Four words or so.
- How many pairs fit?
  - Four; five with compact.
```

### `grid` — grid

Four pairs in a two-by-two.

```markdown
<!-- @meta{layout=q-and-a, class=grid} -->

## grid deals the pairs into two columns.

- How long may a question run?
  - One line.
- And the answer?
  - Four words or so.
- How many pairs fit?
  - Four; five with compact.
- Why four pairs here?
  - Grids want even counts.
```

### `solo` — solo

One pair, the whole slide.

```markdown
<!-- @meta{layout=q-and-a, class=solo} -->

## solo gives one question the whole slide.

- What does solo change?
  - One pair, full canvas.
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`list-tabular`](../../inventory/list-tabular/list-tabular.docs.md) — many terse question/answer look-ups to flip back to, not a few weighty defenses
- [`glossary`](../../inventory/glossary/glossary.docs.md) — term/definition reference pairs rather than question/answer pairs
- [`list`](../../inventory/list/list.docs.md) — `list takeaway` over a `1.` list: numbered criteria with rationale — evaluation, not anticipated objections
- [`cards-stack`](../../inventory/cards-stack/cards-stack.docs.md) — parallel co-equal cards with no question/answer role split
- [`decision`](../../comparison/decision/decision.docs.md) — a single verdict to state rather than a set of questions to defend

## Demo deck

See [q-and-a.gallery.light.pdf](./q-and-a.gallery.light.pdf) for rendered examples of every variant.
