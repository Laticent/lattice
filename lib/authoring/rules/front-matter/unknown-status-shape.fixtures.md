# `deck/unknown-status-shape`

A `status-shape:` value that is not one of the register's names (`statusShapeNames`). The deck renders as if the key were unset, so the
author's choice does nothing and nothing says so. Ported from lint-core's `unknown-status-shape`; the reading is
`pick: 'loose'`, `value: 'bare'` (lib/authoring/rules/front-matter/register-value.js says what each means).

A typo close to one name is fixed to it.

```md bad typo
---
title: Q3
status-shape: ⟦stripee⟧
---

# A slide
```

```md fixed typo
---
title: Q3
status-shape: stripe
---

# A slide
```

A repeated key is read as its last line, as the engine reads it.

```md bad last-wins
---
status-shape: stripe
status-shape: ⟦stripee⟧
---

# A slide
```

```md fixed last-wins
---
status-shape: stripe
status-shape: stripe
---

# A slide
```

With no column-0 line, the first indented one stands in.

```md bad nested
---
pptx:
  status-shape: ⟦stripee⟧
---

# A slide
```

```md fixed nested
---
pptx:
  status-shape: stripe
---

# A slide
```

The old word `rail` is now `stripe`, so it is the fix outright. `key-renamed` rewrites an old `tone: rail` line whole,
so under the new key the word is this rule's to report, at column 0 and indented alike.

```md bad rail
---
status-shape: ⟦rail⟧
---

# A slide
```

```md fixed rail
---
status-shape: stripe
---

# A slide
```

```md bad nested-rail
---
pptx:
  status-shape: ⟦rail⟧
---

# A slide
```

```md fixed nested-rail
---
pptx:
  status-shape: stripe
---

# A slide
```

The value is read as the register reads it: quotes and a trailing comment are not part of it.

```md bad quoted
---
status-shape: "⟦stripee⟧"  # the deck's register
---

# A slide
```

```md fixed quoted
---
status-shape: "stripe"  # the deck's register
---

# A slide
```

A known name, in any case, is quiet.

```md good
---
status-shape: STRIPE
---

# A slide
```

A value that is not a bare name reads as none, as the engine reads it.

```md good not-a-name
---
status-shape: two words
---

# A slide
```

A block scalar's body is the author's text, not keys, so a line in it is never read.

```md good block-scalar
---
style: |
  status-shape: stripee
---

# A slide
```
