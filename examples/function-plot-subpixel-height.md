---
marp: true
palette: indaco
pagination: true
header: "Lattice · charts in one voice, drawn after the fonts load"
---

<!-- @meta{layout=title, class=silent} -->

`function-plot · fonts first`

# One plot, one size

A plot takes its height from its box, so it waits for the text around it to settle.

---

<!-- @meta{layout=math, class=canvas, footer="The plot fills the box the slide gives it, measured after the fonts swap in."} -->

`Logistic link · sigmoid`

## The curve sits in the box the text leaves it.

$$ \sigma(x) = \dfrac{1}{1 + e^{-x}} $$

Maps $\mathbb{R} \to (0,1)$. $S$-shaped, $\sigma(0) = 0.5$.

```functionplot
{
  "data": [
    { "fn": "1 / (1 + exp(-x))" },
    { "fn": "x / (1 + abs(x))" }
  ],
  "xAxis": { "domain": [-6, 6], "label": "x" },
  "yAxis": { "domain": [-1.1, 1.1], "label": "f(x)" },
  "grid": true
}
```

---

<!-- @meta{layout=math, class=canvas, footer="The note wraps in the deck's own font before the plot measures its box."} -->

`Softplus · smooth ReLU`

## A longer note sits beside the plot.

$$ \operatorname{softplus}(x) = \ln\!\left(1 + e^{x}\right) $$

A smooth stand-in for $\max(0, x)$. Its slope is $\sigma(x)$, so it never stops learning at zero. It tracks $x$ for large inputs and decays to $0$ for small ones.

```functionplot
{
  "data": [
    { "fn": "log(1 + exp(x))" },
    { "fn": "max(0, x)" }
  ],
  "xAxis": { "domain": [-4, 4], "label": "x" },
  "yAxis": { "domain": [-0.5, 4.5], "label": "f(x)" },
  "grid": true
}
```

---

<!-- @meta{layout=math, class=canvas, footer="Three curves on one box: each is drawn at the height the slide settles at."} -->

`Activation functions · compared`

## Three activations share one frame.

$$ \tanh(x) = \dfrac{e^{x} - e^{-x}}{e^{x} + e^{-x}} $$

Zero-centered, with range $(-1, 1)$.

```functionplot
{
  "data": [
    { "fn": "tanh(x)" },
    { "fn": "1 / (1 + exp(-x))" },
    { "fn": "x / (1 + abs(x))" }
  ],
  "xAxis": { "domain": [-5, 5], "label": "x" },
  "yAxis": { "domain": [-1.2, 1.2], "label": "f(x)" },
  "grid": true
}
```

---

<!-- @meta{layout=math, class=canvas, footer="No note at all: the plot still waits for the fonts before it draws."} -->

`Gaussian · density`

## The bell curve.

$$ \varphi(x) = \dfrac{1}{\sqrt{2\pi}}\, e^{-x^{2}/2} $$

```functionplot
{
  "data": [
    { "fn": "exp(-x^2 / 2) / sqrt(2 * PI)" }
  ],
  "xAxis": { "domain": [-4, 4], "label": "x" },
  "yAxis": { "domain": [-0.05, 0.45], "label": "density" },
  "grid": true
}
```

---

<!-- @meta{layout=scatter, class=bubble, footer="The size values beside each bubble take the chart text face, like every axis number."} -->

`[Annual cost, Teams adopting, Seats]`

## The cheapest tools reach the most teams.

- Atlas `{$420k, 18%, size=1200}`
- Borealis `{$310k, 24%, size=640}`
- Cardinal `{$180k, 52%, size=900}`
- Dovetail `{$95k, 61%, size=310}`
- Everline `{$240k, 31%, size=180}`
- Fathom `{$60k, 74%, size=450}`

---

<!-- @meta{layout=funnel, footer="Stage names, values and conversion rates all speak in the chart's own voice."} -->

## Most trials stall before the first invite.

- Trials started `4,800`
- Workspace created `3,120`
- First teammate invited `1,250`
- Weekly active `860`
- Paid `310`

---

<!-- @meta{layout=title, class=silent} -->

`Plugin host · fonts first`

# Same deck, same plot, any machine

A plot now renders the same on the build server and on a laptop.
