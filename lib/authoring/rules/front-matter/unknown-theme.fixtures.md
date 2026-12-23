# `deck/unknown-theme`

A `theme:` value that is not one of the register's names (`themeNames`) but is close to one: a misspelled look. The deck
renders as if the key were unset, so the author's choice does nothing and nothing says so. A word close to no theme, or a
palette name, is the old color key, which `key-renamed` moves to `palette:` instead. Ported from lint-core's `unknown-theme`; the reading is
`pick: 'top'`, `value: 'scalar'` (lib/authoring/rules/front-matter/register-value.js says what each means).

A typo close to one name is fixed to it.

```md bad typo
---
title: Q3
theme: ⟦classicc⟧
---

# A slide
```

```md fixed typo
---
title: Q3
theme: classic
---

# A slide
```

A repeated key is read as its last line, as the engine reads it.

```md bad last-wins
---
theme: classic
theme: ⟦classicc⟧
---

# A slide
```

```md fixed last-wins
---
theme: classic
theme: classic
---

# A slide
```

The value is read as the register reads it: quotes and a trailing comment are not part of it.

```md bad quoted
---
theme: "⟦classicc⟧"  # the deck's register
---

# A slide
```

```md fixed quoted
---
theme: "classic"  # the deck's register
---

# A slide
```

A known name, in any case, is quiet.

```md good
---
theme: CLASSIC
---

# A slide
```

A block scalar's body is the author's text, not keys, so a line in it is never read.

```md good block-scalar
---
style: |
  theme: classicc
---

# A slide
```

The register is read at column 0 only, so a nested key is not it.

```md good nested
---
pptx:
  theme: classicc
---

# A slide
```

A palette name, in any case, is the key's old meaning: `key-renamed` moves it to `palette:`, so this rule leaves it.

```md good palette-name
---
theme: Indaco
---

# A slide
```

A word close to no theme is the old color key (`theme: verde`), which `key-renamed` moves to `palette:`, so this rule
leaves it: one line, one fixer.

```md good far-word
---
theme: verde
---

# A slide
```
