---
---

In the Studio's Source editor, replacing a selection that runs to the end of the deck now leaves exactly what you typed. Since the CodeMirror 6.44 update (#3787), select all and type `x` left `x` plus a new line in Chrome and WebKit (the engine behind Safari, checked in Playwright's WebKit), and a selection from the middle of a line to the end did the same in Firefox too.

CodeMirror 6.44.2 read the one line the browser kept as if the lines it used to be followed by were still there. A patch in `docs/patches/` restores 6.43's rule for the end of the document, and `docs/e2e/editor-select-all-replace.spec.ts` holds both sides of it. This also turns the Studio E2E's `compose-empty-deck` tests on `webkit-phone` green again.
