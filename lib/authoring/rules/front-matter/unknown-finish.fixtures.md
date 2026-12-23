# `deck/unknown-finish`

A `finish:` word that is not a finish name (`finishNames`), a strength or a mask (`finishAxisNames`), or a second word on
an axis already set. The deck ignores the word: an unknown lone word draws no finish, and a second word on one axis
does nothing, and nothing says so. Ported from lint-core's `unknown-finish`, through the one reading both share
(lib/authoring/rules/front-matter/finish-words.js). The line is the last column-0 `finish:` line, else the first
indented one.

A typo close to one name is fixed to it.

```md bad typo
---
title: Q3
finish: ⟦haloo⟧
---

# A slide
```

```md fixed typo
---
title: Q3
finish: halo
---

# A slide
```

A typo of a strength or a mask word, beside a name, is fixed the same way.

```md bad axis-typo
---
finish: atrium 40 ⟦claer⟧
---

# A slide
```

```md fixed axis-typo
---
finish: atrium 40 clear
---

# A slide
```

A repeated key is read as its last line, as the engine reads it.

```md bad last-wins
---
finish: atrium
finish: ⟦haloo⟧
---

# A slide
```

```md fixed last-wins
---
finish: atrium
finish: halo
---

# A slide
```

With no column-0 line, the first indented one stands in.

```md bad nested
---
pptx:
  finish: ⟦haloo⟧
---

# A slide
```

```md fixed nested
---
pptx:
  finish: halo
---

# A slide
```

The value is read as the register reads it: quotes and a trailing comment are not part of it.

```md bad quoted
---
finish: "⟦haloo⟧"  # the deck's register
---

# A slide
```

```md fixed quoted
---
finish: "halo"  # the deck's register
---

# A slide
```

A known name, strength and mask, in any case and as a flow list, are quiet.

```md good
---
finish: ATRIUM 40% Clear
---

# A slide
```

```md good flow-list
---
finish: [halo, 60, spot-tr]
---

# A slide
```

A block scalar's body is the author's text, not keys, so a line in it is never read.

```md good block-scalar
---
style: |
  finish: haloo
---

# A slide
```
