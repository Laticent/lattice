---
"@laticent/segno-languages": minor
---

`@laticent/segno-languages/css` is new: one CSS tokenizer, for a whole stylesheet or one value inside a larger text, with the readers built on it.

`eachCssToken` and `cssTokens` read CSS Syntax 3 tokens as spans that cover the text exactly, in the host text's offsets. `cssUrls`, `rewriteCssUrls`, `cssImports`, `cssCommaParts`, `cssStringValue` and `cssUnescape` read what CSS reads: a `url(` or `@import` inside a comment or a string is not one, and a name spelled with escapes is. Zero dependencies, no DOM, no Node. The Lattice engine reads the same code through a CommonJS copy that the build writes and holds byte for byte to this package.
