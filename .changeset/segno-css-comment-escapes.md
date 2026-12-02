---
"@laticent/lattice": patch
---

The theme and component gates now read CSS comments the way the browser does. A backslash before `/*` escapes the
slash, so no comment opens there, but the gates' comment reader opened one and hid everything after it:
`.x\/*{} section{background:url(https://evil.example/leak.png)}` passed with no finding, and the browser fetched the
remote image. The reader now uses the same CSS tokenizer as the rest of the engine, and that sheet is refused.

The CSS tokenizer in `@laticent/segno-languages/css` no longer reads a backslash before a newline as an escape inside a
name, which CSS does not. It read `\<newline>url(` as one function, so a `/*` after it hid a later remote image from the
same gates. The Studio's Mermaid diagram sanitizer now drops a diagram style sheet that fetches anything off the device
(a remote `url()`, `image-set()`, `@font-face`); Mermaid's own sheets fetch nothing.

The theme and component gates and the Studio's diagram sanitizer now refuse a malformed unquoted `url(…)` (a quote, a
parenthesis or a space inside the address), whatever it names. Chromium and the spec read what follows one differently,
and `url(#")")` kept a later remote image live in Chromium while every reader here saw it inside a string.
