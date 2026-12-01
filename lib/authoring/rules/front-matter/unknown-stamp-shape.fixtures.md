# `deck/unknown-stamp-shape`

A `stamp-shape:` value that is not one of the register's names (`stampShapeNames`). The deck renders as if the key were unset, so the
author's choice does nothing and nothing says so. Ported from lint-core's `unknown-stamp-shape`; the reading is
`pick: 'loose'`, `value: 'bare'` (lib/authoring/rules/front-matter/register-value.js says what each means).

A typo close to one name is fixed to it.

```md bad typo
---
title: Q3
stamp-shape: ⟦tabb⟧
---

# A slide
```

```md fixed typo
---
title: Q3
stamp-shape: tab
---

# A slide
```

A repeated key is read as its last line, as the engine reads it.

```md bad last-wins
---
stamp-shape: tab
stamp-shape: ⟦tabb⟧
---

# A slide
```

```md fixed last-wins
---
stamp-shape: tab
stamp-shape: tab
---

# A slide
```

With no column-0 line, the first indented one stands in.

```md bad nested
---
pptx:
  stamp-shape: ⟦tabb⟧
---

# A slide
```

```md fixed nested
---
pptx:
  stamp-shape: tab
---

# A slide
```

The old `bar` (renames decision Q2) is a `key-renamed` error at column 0, which reports it there. Indented, where that
rule does not look, it stays this rule's warning, with `stroke` as its fix, so it is never quiet.

```md bad nested-bar
---
pptx:
  stamp-shape: ⟦bar⟧
---

# A slide
```

```md fixed nested-bar
---
pptx:
  stamp-shape: stroke
---

# A slide
```

The value is read as the register reads it: quotes and a trailing comment are not part of it.

```md bad quoted
---
stamp-shape: "⟦tabb⟧"  # the deck's register
---

# A slide
```

```md fixed quoted
---
stamp-shape: "tab"  # the deck's register
---

# A slide
```

A known name, in any case, is quiet.

```md good
---
stamp-shape: TAB
---

# A slide
```

A value that is not a bare name reads as none, as the engine reads it.

```md good not-a-name
---
stamp-shape: two words
---

# A slide
```

A block scalar's body is the author's text, not keys, so a line in it is never read.

```md good block-scalar
---
style: |
  stamp-shape: tabb
---

# A slide
```
