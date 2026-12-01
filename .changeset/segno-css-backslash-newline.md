---
"@laticent/segno-languages": patch
---

The `/css` tokenizer reads a backslash before a newline outside a string as a lone backslash, as CSS Syntax §4.3.8 does,
not as an escape inside a name.
