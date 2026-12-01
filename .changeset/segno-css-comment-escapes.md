---
"@laticent/lattice": patch
---

The theme and component gates now read CSS comments the way the browser does. A backslash before `/*` escapes the
slash, so no comment opens there, but the gates' comment reader opened one and hid everything after it:
`.x\/*{} section{background:url(https://evil.example/leak.png)}` passed with no finding, and the browser fetched the
remote image. The reader now uses the same CSS tokenizer as the rest of the engine, and that sheet is refused.
