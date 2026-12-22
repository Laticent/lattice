---
---

Typing in the Studio reaches the preview sooner, most on a big deck, because the preview starts drawing a keystroke as soon as the editor has it instead of after the rest of the Studio catches up.

The live preview subscribes to the focus hub's frame lane and draws the editor's newest text when every input it reads is the one the shell would hand it for that text; otherwise it waits for the shell's commit, as before (engineering/decisions/2026-12-22-preview-from-hub.md). Fuoco's `subscribe` gains an `edits` option: a subscriber that passes it also hears an edit that leaves the focus in place, which otherwise refreshes the focus silently.
