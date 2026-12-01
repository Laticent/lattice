---
"@laticent/segno-languages": minor
---

The `/css` tokenizer reads five things as CSS Syntax 3 does, and each change closes a way a remote `url()` slipped past
the engine's CSS gates:

- a backslash before a newline outside a string is a lone backslash, not an escape inside a name;
- a digit run and the name after it are one `other` token (a dimension), so `10px` is now ONE token where it was `other`
  plus `ident`, and `1url(` is never a `url(`; a `.` joins the run only before a digit;
- a name holds a non-ASCII character (`éurl(` is a function);
- `#` takes the name after it (`#url(` is a hash);
- `<!--` is one token.

New: `cssBadUrls(css)` lists the malformed unquoted `url(…)` tokens (a quote, a `(`, a non-printable character or inner
whitespace in the body), and `isBadUrlToken(css, from, to)` judges one. Browsers and the spec read what follows such a
url differently, so a reader that decides what CSS may reach a document refuses a sheet holding one.
