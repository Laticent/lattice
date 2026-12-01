---
"@laticent/segno-languages": minor
"@laticent/calco": minor
---

`@laticent/segno-languages/css` is new: one CSS tokenizer, for a whole stylesheet or one value inside a larger text, with the readers built on it.

`eachCssToken` and `cssTokens` read CSS Syntax 3 tokens as spans that cover the text exactly, in the host text's offsets. `cssUrls`, `rewriteCssUrls`, `cssImports`, `cssCommaParts`, `cssStringValue` and `cssUnescape` read what CSS reads: a `url(` or `@import` inside a comment or a string is not one, and a name spelled with escapes is. Zero dependencies, no DOM, no Node. The Lattice engine reads the same code through a CommonJS copy that the build writes and holds byte for byte to this package.

`@laticent/calco` reads computed CSS with that same reader: `readSlide` takes `css`, and `isContinuousTone` a second argument, each the name of the page global where the host installed the reader (`captureOfficeSlides` passes `css` on). A mask whose SVG holds double quotes is now read decoded and lifts as a native shape, where it stayed a picture. A slide that needs a CSS read with no reader installed is an error, never a quiet fallback.
