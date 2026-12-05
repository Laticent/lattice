# math

Each slide opens with its record, `@meta{layout=NAME}`, written inside an HTML comment.

> Boardroom-quality math layouts for mathematicians, quants, ML researchers, physicists, statisticians, and economists. Rendered equations with persona-appropriate surround.

**Function** evidence · **Form** canvas · **Substance** prose

**Tags** `formula` · `assessment` · `reference`

Use when the slide IS the equation. `$$…$$` renders as a centered display block and `$…$` inline. Variants surround the math with the structure each persona expects: hero + legend (feature), step + justification (derivation), Definition/Theorem/Proof cards (theorem), side-by-side comparison (compare), equation + plot (canvas), matrix + properties (matrix), estimate ± uncertainty + interpretation (stats).

## Agent contract

**By venue** (`venue:`, ~6 words each) it holds laptop ~7 · huddle ~6 · conference ~3 · hall ~2 lines. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lint:deck` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional inline-code rubric above the heading (e.g. `Linear regression · OLS`). Authored as an inline-code paragraph, not a heading, so it stays lint-safe (no heading-order violation). |
| `heading` | a `## ` heading | yes | One-sentence framing of what the math establishes. |
| `equation` | a `$$` equation or a fenced code block tagged `math` | yes | Display equation wrapped in `$$…$$` or a ```math fence (the same equation). Renders centered. |
| `legend` | a list | no | 'where:' legend. Each li introduces an `$x$` symbol followed by its definition. |
| `legendValue` | a list nested 1 level under an item | no | `math matrix`: a legend row's value, nested under its label (`- shape` then `  - $n \times p$`). It runs beside the label in the value column. |

Under a variant, a slot changes shape:

- `derivation`: `equation` is written as a table or a `$$` equation.
- `theorem`: `equation` is written as a `>` blockquote.

### Variant decision rule

- **default (no modifier).** Same as `feature` (the bare layout defaults to it) — a single hero equation with a "where:" legend. With no legend (no list beside the equation) the equation takes the whole stage, centered, with no divider; the universal alignment modifiers move it (`align-left`/`align-center`/`align-right` sideways, `align-top`/`align-middle`/`align-bottom` vertically, on one slide or deck-wide through `class:`). As everywhere, naming one axis puts the other back at the universal default (top-left), so name both to place it. Add a legend and the split returns.
- **`feature`.** Explicit synonym for the default layout — one closed-form expression, legend to the side.
- **`derivation`.** The argument is a multi-step chain (2-4 steps), each needing its own justification — a proof or derivation, not a single closed form.
- **`theorem`.** Formal Definition/Theorem/Proof exposition for a pure-math audience stating and proving a claim.
- **`compare`.** Two or three competing formulations side by side (e.g. frequentist vs Bayesian estimators) — the contrast between approaches is the point.
- **`canvas`.** The equation needs a paired visual — a function plot or diagram — typically for ML/quant audiences illustrating a curve or transformation.
- **`matrix`.** Linear-algebra-heavy content — a matrix or block structure that needs its own properties/dimensions legend alongside it.
- **`stats`.** The headline is a point estimate with uncertainty (CI, p-value, n) rather than a bare closed-form equation.
- **`decompose`.** A factorization — a matrix laid out as a sequence of matrices (e.g. LU, SVD) — a compound of `matrix`, not a single hero matrix.

### Common mistakes

- **Eyebrow written as plain or bold text instead of inline code.** The eyebrow matches `p:has(> code:only-child):has(+ h2)` (the shared before-heading rule) — wrap it in backticks and keep it as the section's first child, immediately before the `## heading`; unwrapped it's just a plain paragraph with no eyebrow styling.
- **Legend items lead with plain text instead of the rendered symbol, e.g. "beta hat — OLS coefficient" instead of the symbol wrapped in `$...$`.** Each legend `li` should lead with the symbol exactly as it appears in the display equation, wrapped in `$...$` (e.g. `$\hat\beta$` — OLS coefficient) — plain text doesn't render as math and breaks the visual match between the equation and its legend.
- **Assuming a math slide stays whole at portrait, story or mobile. It does not: since #2136 `math` splits on its rendered STRUCTURE, so a hero equation with a five-symbol legend becomes a cover plus one legend page per symbol, and a `theorem` becomes one card per page.** Author for the SEAM the variant has. bare/`feature`/`matrix`/`decompose` paginate their legend with the equation repeating above every page, and `derivation` paginates its rows with the table header repeating — so each legend item and each step must read on its own. `theorem` and `compare` get one card or one column per page, so a card that only makes sense beside its neighbor will not. `stats` and `canvas` are fixed scaffolds and keep the whole slide. 16:9 is untouched; the split has never applied there. A run's pages carry a forward pointer naming the next one, read from the member's title — a member that leads with an equation is named by the prose beside it, so give a legend symbol a real description (`- $\sigma$ — the logistic link`) rather than leaving it bare. A block written BETWEEN two members rides the page of the member it FOLLOWS, so a sentence meant to introduce the next card will sit under the previous one; a block written BEFORE the first member is framing and repeats on every page. And a member whose math does not TYPESET is named by the prose beside it rather than by its broken source, so give one a description.

## When to use

- **The equation IS the argument.** When a single closed-form expression, identity, or estimator carries the slide. The typesetter renders it; Lattice gives it the room. For surrounding prose with one inline `$x$`, use content.
- **Pick the variant from the persona.** Quants reach for feature and stats. ML researchers reach for canvas (equation + plot). Pure mathematicians reach for theorem and derivation. Linear-algebra-heavy work reaches for matrix. The base layout works for everyone.
- **Legend, not footnotes.** The `where:` list under the equation defines every symbol introduced. The audience should never have to scroll back to remember what $\hat\beta$ or $X$ stands for.

## When NOT to use

- **Two display equations in the base layout.** The base layout holds one hero equation. Use `math compare` side by side, or `math derivation` for a chain.
- **Symbols without a legend.** Three undefined symbols make a puzzle, not a claim. Give every non-trivial symbol a legend entry, or keep the equation simple enough to know cold.
- **ASCII math instead of real math markup.** Plain text like `beta_hat = (X'X)^-1 X'y` bypasses the renderer. Wrap math in `$$…$$` (display) or `$…$` (inline).

## Authoring

```markdown
<!-- @meta{layout=math} -->

`Eyebrow · context`

## One-sentence framing of what the equation establishes.

$$ y = f(x) $$

- $y$ — what we predict
- $x$ — input variable
- $f$ — the relation under study
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Equation heading.                      │
│                                         │
│  E = m c²    │  WHERE                   │
│              │  E = energy              │
│              │  m = mass                │
│              │  c = speed of light      │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `feature` — feature

Alias for the base layout: a hero equation with a named legend.

```markdown
<!-- @meta{layout=math, class=feature} -->

`Logistic regression · MLE`

## feature crowns the equation full-canvas.

$$ \ell(\beta) = \sum_{i=1}^{n} \left[ y_i \log \sigma(x_i^\top \beta) + (1 - y_i) \log\bigl(1 - \sigma(x_i^\top \beta)\bigr) \right] $$

- $\ell$ — log-likelihood, concave in $\beta$
- $\sigma$ — logistic link, $\sigma(z) = 1/(1+e^{-z})$
- $y_i$ — observed label, $\in \{0,1\}$
- $x_i$ — feature vector for observation $i$
```

### `derivation` — derivation

A proof chain in two columns — the step left, its warrant right.

```markdown
<!-- @meta{layout=math, class=derivation} -->

## derivation walks the steps line by line.

| Step                                                     | Justification             |
| -------------------------------------------------------- | ------------------------- |
| $f(x+h) = f(x) + f'(x)\,h + O(h^2)$                      | Taylor expansion, $n = 2$ |
| $f(x+h) - f(x) = f'(x)\,h + O(h^2)$                      | subtract $f(x)$           |
| $\dfrac{f(x+h)-f(x)}{h} = f'(x) + O(h)$                  | divide by $h \neq 0$      |
| $\displaystyle\lim_{h\to 0} \dfrac{f(x+h)-f(x)}{h} = f'(x)$ | take the limit            |
```

### `theorem` — theorem

Definition, Theorem and Proof as stacked color-coded cards.

```markdown
<!-- @meta{layout=math, class=theorem} -->

## theorem boxes the statement and its proof.

> ### Definition.
>
> A function $f : [a,b] \to \mathbb{R}$ is *continuous* on $[a,b]$ if $\lim_{x\to c} f(x) = f(c)$ for every $c \in [a,b]$.

> ### Theorem.
>
> Let $f$ be continuous on $[a,b]$ and let $y$ lie strictly between $f(a)$ and $f(b)$. Then there exists $c \in (a,b)$ with $f(c) = y$.

> ### Proof.
>
> Set $S = \{x \in [a,b] : f(x) < y\}$. $S$ is non-empty and bounded; let $c = \sup S$. Continuity at $c$ forces $f(c) = y$. $\square$
```

### `compare` — compare

Two or three equations side by side, each under its own label.

```markdown
<!-- @meta{layout=math, class=compare} -->

## compare sets two formulations side by side.

### Frequentist

$$ \hat\theta_{\text{MLE}} = \arg\max_\theta\, p(y \mid \theta) $$

Maximizes the likelihood — no prior. Uncertainty quantified by the sampling distribution of $\hat\theta$ across hypothetical repeats.

### Bayesian

$$ \hat\theta_{\text{MAP}} = \arg\max_\theta\, p(\theta \mid y) $$

Maximizes the posterior — conditions on the prior $p(\theta)$. Uncertainty is the posterior itself, no repeated sampling required.
```

### `canvas` — canvas

A hero equation beside a `functionplot` graph of its shape.

```markdown
<!-- @meta{layout=math, class=canvas} -->

## canvas gives a long derivation the room.

$$ \sigma(x) = \dfrac{1}{1 + e^{-x}} $$

Maps $\mathbb{R} \to (0,1)$. $S$-shaped, $\sigma(0) = 0.5$, steepest slope at the origin.

```functionplot
{
  "data": [
    { "fn": "1 / (1 + exp(-x))" },
    { "fn": "tanh(x)" }
  ],
  "xAxis": { "domain": [-6, 6], "label": "x" },
  "yAxis": { "domain": [-1.1, 1.1], "label": "f(x)" },
  "grid": true
}
```
```

### `matrix` — matrix

A matrix beside a legend of its shape, rank and what rows mean.

```markdown
<!-- @meta{layout=math, class=matrix} -->

## matrix typesets the block structures.

$$
X = \begin{pmatrix}
1 & x_{11} & \cdots & x_{1p} \\
1 & x_{21} & \cdots & x_{2p} \\
\vdots & \vdots & \ddots & \vdots \\
1 & x_{n1} & \cdots & x_{np}
\end{pmatrix}
$$

- shape
  - $n \times (p+1)$
- rows
  - observations
- cols
  - intercept + $p$ features
- rank
  - full-rank for OLS to have a unique solution
- column 0
  - all-ones, absorbs the intercept
```

### `stats` — stats

An estimate with its uncertainty, then a plain-language reading.

```markdown
<!-- @meta{layout=math, class=stats} -->

## stats pairs the estimator with its variance.

$$ \hat\beta = 0.42 \pm 0.03 $$

> 95% CI: $[0.36,\; 0.48]$
> $p < 0.001 \quad\cdot\quad n = 1{,}204$

For every additional unit of exposure, the outcome rises by 0.42 SD — roughly an **8%** shift on the baseline. Effect size is the headline; the $p$-value just rules out chance.
```

### `decompose` — decompose

A factorization as a sequence of matrices, each term named.

```markdown
<!-- @meta{layout=math, class=matrix decompose} -->

## decompose colors the terms it names.

$$
\begin{pmatrix} 2 & 1 \\ 4 & 3 \end{pmatrix}
=
\begin{pmatrix} 1 & 0 \\ 2 & 1 \end{pmatrix}
\begin{pmatrix} 2 & 1 \\ 0 & 1 \end{pmatrix}
$$

- $A$
  - the original matrix being factorized
- $L$
  - lower-triangular, unit diagonal
- $U$
  - upper-triangular
- use
  - solve $Ax = b$ by forward then back substitution
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`code`](./code.md) — the implementation, not the equation, is the argument
- [`diagram`](./diagram.md) — the structure of the model, not its closed form
- [`stats`](./stats.md) — a row of statistical results without a single equation focus
- [`content`](./content.md) — one inline equation inside a paragraph of prose

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/math/math>
