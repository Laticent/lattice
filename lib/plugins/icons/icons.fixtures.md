# icons — conformance fixtures

The plugin harness (`test/unit/plugins/conformance.test.js`) runs every case below. Each `##`
heading is one case: the ` ```markdown ` fence is the input, rendered by the engine, and each
bullet is an assertion about that render:

- `renders` — the HTML contains the quoted text
- `omits` — the HTML does not contain it
- `detect true` / `detect false` — what `detect(source)` must answer

## an inline icon draws

```markdown
Raw files land in `^{bucket, c4}` S3.
```

- renders `class="fey-icon" data-icon="bucket"`
- renders `data-c="c4"`
- renders `<svg class="fey-icon-svg" viewBox="0 0 24 24" preserveAspectRatio="xMidYMid slice" aria-hidden="true"`
- renders `</svg><span class="fey-icon-glyph" aria-hidden="true"><span data-glyph="&#xE019;"></span></span></span>`
- omits `<code>^{bucket`
- detect true

## an alias draws the canonical icon

```markdown
The `^{db, lg, bare}` primary.
```

- renders `data-icon="database"`
- renders `data-size="lg"`
- renders `data-frame="bare"`
- detect true

## a pill leads with its icon

```markdown
- `{S3, icon=bucket, c4}` raw uploads
```

- renders `class="fey-pill"`
- renders `<svg class="fey-pill-icon" viewBox="0 0 24 24" preserveAspectRatio="xMidYMid slice"`
- renders `</svg><span class="fey-pill-glyph" aria-hidden="true"><span data-glyph="&#xE019;"></span></span>S3</span>`
- detect true

## a vendor name stays literal

```markdown
Use `^{s3}` here.
```

- renders `<code>^{s3}</code>`
- omits `fey-icon`
- detect true

## the escape keeps the literal

```markdown
Write `\^{database}` to show the notation.
```

- renders `>^{database}</code>`
- omits `class="fey-icon"`
- detect true

## a deck with no icon is untouched

```markdown
Regex anchors like `^foo` and `^{` alone are code.
```

- omits `fey-icon`
- detect true

## TeX accents and superscripts are not icons

```markdown
An accent `\^{o}` and a power `^{2}` stay as written.
```

- renders `<code>\^{o}</code>`
- renders `<code>^{2}</code>`
- omits `fey-icon`
- detect true

## an icon-only pill takes its option words as options

```markdown
- `{icon=gateway, c2}`
```

- renders `data-c="c2" role="img" aria-label="gateway"`
- omits `</svg>c2`
- detect true

## hostile: an attribute breakout in the name stays code

```markdown
A `^{bucket" onmouseover="alert(1)}` b.
```

- renders `<code>^{bucket&quot; onmouseover=&quot;alert(1)}</code>`
- omits ` onmouseover="`
- detect true

## hostile: a script breakout in the name stays code

```markdown
A `^{</span><script>alert(1)</script>}` b.
```

- renders `&lt;script&gt;`
- omits `<script`
- detect true
