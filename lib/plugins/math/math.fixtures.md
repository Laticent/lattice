# math — conformance fixtures

The plugin harness (`test/unit/plugins/conformance.test.js`) runs every case below. Each `##`
heading is one case: the ` ```markdown ` fence is the input, rendered by the engine, and each
bullet is an assertion about that render:

- `renders` — the HTML contains the quoted text
- `omits` — the HTML does not contain it
- `detect true` / `detect false` — what `detect(source)` must answer

On every case the harness also checks that `detect` finds whatever the parser turned into this
plugin's tokens — it may find more, never less — and that the render does not throw.

## inline math typesets

```markdown
The area is $\pi r^2$ for a circle.
```

- renders `class="katex"`
- renders `<annotation encoding="application/x-tex">\pi r^2</annotation>`
- detect true

## display math is a centered block

```markdown
$$
E = mc^2
$$
```

- renders `class="katex-display"`
- detect true

## currency prose stays text

```markdown
Revenue hit $400M, up 28% YoY, ahead by $18M.
```

- omits `class="katex"`
- renders `$400M`

## a matrix body is opaque — the lone `=` is TeX, not a heading

```markdown
$$
\begin{pmatrix} 2 & 1 \\ 4 & 3 \end{pmatrix}
=
\begin{pmatrix} 1 & 0 \\ 2 & 1 \end{pmatrix}
$$
```

- renders `class="katex-display"`
- omits `<h1`
- detect true

## an escaped dollar is not an opener

```markdown
It costs \$5 and \$6.
```

- omits `class="katex"`

## malformed TeX degrades inside the formula, never the deck

```markdown
Broken: $\frac{1}{$ and fine: $x^2$.
```

- renders `katex-error`
- renders `<annotation encoding="application/x-tex">x^2</annotation>`
- detect true

## an unclosed display block stays prose

```markdown
$$
x^2 with no closer
```

- omits `class="katex-display"`
- detect true

## a math fence is a display equation

```markdown
~~~math
\sigma(x) = \frac{1}{1 + e^{-x}}
~~~
```

- renders `class="katex-display"`
- renders `<annotation encoding="application/x-tex">\sigma(x) = \frac{1}{1 + e^{-x}}</annotation>`
- detect true

## a math fence inside a blockquote or a list item is still found

````markdown
> ```math
> e^{i\pi} + 1 = 0
> ```

1. A step

   ```math
   x^2
   ```
````

- renders `<annotation encoding="application/x-tex">e^{i\pi} + 1 = 0</annotation>`
- renders `<annotation encoding="application/x-tex">x^2</annotation>`
- detect true

## hostile: a huge rule is held to the size limit

A hostile formula asks for a box a million em wide. KaTeX clamps any size an author sets by hand
to the host's `maxSize` bound for typeset math (the manifest's `limits`, never above the ceiling in
`lib/core/content-policy.js`), on every render path. The source itself
stays in the MathML annotation, so the bullets test the drawn width, not the text.

```markdown
$\rule{1000000em}{1em}$
```

- renders `class="mord katex-rule"`
- omits `border-right-width:1000000em`
- detect true

## hostile: a huge kern or hspace is held to the size limit

```markdown
$a\kern1000000em b\hspace{1000000em}c$
```

- renders `class="mspace"`
- omits `margin-right:1000000em`
- detect true

## hostile: an expansion bomb stops as KaTeX's own error

A macro that doubles itself on every expansion. KaTeX stops it at its expansion limit and draws its
own error, in milliseconds. The `katex-error` shows KaTeX stopped it, not the wall: a formula the
wall has to stop (memory, stack or time) shows its escaped source with no error class.

```markdown
$\def\a{\a\a}\a$
```

- renders `class="katex-error"`
- renders `Too many expansions`
- detect true

## hostile: 600 expansions pass KaTeX's default and stop at the declared limit

KaTeX's own default allows 1000 expansions; the manifest's `limits.maxExpand` allows 500. This formula runs
600, so it renders under the default and errors under the declared limit.

```markdown
$\def\z{x}\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z\z$
```

- renders `class="katex-error"`
- renders `Too many expansions`
- detect true

## hostile: a javascript link stays inert

`trust` is off, so `\href` draws as error text and no link reaches the slide.

```markdown
$\href{javascript:alert(1)}{click}$
```

- renders `class="katex"`
- omits `<a `
- omits `href=`
- detect true

## hostile: a span-closing script in the source stays text

```markdown
$\text{</span><script>alert(1)</script>}$ and $x</span><script>alert(2)</script>$
```

- renders `&lt;/span&gt;&lt;script&gt;alert(1)&lt;/script&gt;`
- omits `<script`
- detect true

## hostile: an attribute breakout in text stays text

`\text{}` takes the author's characters as text; a quote cannot end an attribute KaTeX writes.

```markdown
A $\text{" onmouseover="alert(1)}$ b.
```

- renders `&quot; onmouseover=&quot;alert(1)`
- omits ` onmouseover="`
- detect true

## hostile: a class-setting command stays inert

`\htmlClass` and its siblings need `trust`, which the host holds off for every typeset.

```markdown
A $\htmlClass{x" onclick="a}{y}$ b.
```

- renders `\htmlClass`
- omits ` onclick="`
- detect true
