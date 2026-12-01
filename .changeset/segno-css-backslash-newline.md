---
"@laticent/segno-languages": patch
---

The `/css` tokenizer reads a backslash before a newline outside a string as a lone backslash, as CSS Syntax §4.3.8 does,
not as an escape inside a name.

It also reads a digit run and the name after it as one dimension (`1url(` is never a `url(`), and lets a name hold a
non-ASCII character (`éurl(` is a function), both as CSS does. Each old reading made a phantom `url(#")` whose leftover
quote hid a later remote `url()` from the engine's CSS gates.

A `#` takes the name after it (`#url(` is a hash) and `<!--` reads as one CDO token, in the reader the engine's CSS gates
use as well. Each old reading also let a later remote `url()` slip past those gates.
