---
status: in-progress
summary: >
  A key typed in Compose no longer waits for the whole Studio to redraw. Compose's ordinary typing now reaches the shell
  as a React transition with the same echo list Source has used since 2026-10-29. On a 40-slide deck at 4x CPU the
  letter's median falls from about 160 to about 103 ms. Two paths stay synchronous on purpose: a live session, and a step
  with its own Undo notice. The profile does not support the larger change (taking `source` out of the shell's render).
---

# Compose typing is a transition

**Asked.** The owner wants the Studio much faster with the same results for the user. The optimization desk measured Compose,
the default editor, at about twice Source's time per key (item 3 of its plan, 2026-12-27).

## Where a Compose key's time went

Measured with `EDITOR=compose CPU=4 node tools/typing-latency-census.mjs 40 chromium` on `main` at 2b990f84. The profile
splits the time from the key to the preview's change (median about 104 ms while profiled):

| Stage | Before | After |
|---|---:|---:|
| React | 27.1 | 1.2 |
| Browser style, layout, paint | 17.3 | 16.8 |
| ProseMirror and Compose's emit | 14.4 | 14.2 |
| Preview render bridge | 12.7 | 13.0 |
| Studio shell and slide rail | 13.9 | 0.7 |
| Autosave | 3.8 | 0 |
| Sanitizer | 3.3 | 3.3 |

Compose called `setSourceRaw(text)` synchronously, so React rendered the whole shell before the browser could paint
the letter. Source stopped doing that on 2026-10-29 (`2026-10-29-studio-activity-audit.md` §2).

## What changed

- **`setSourceFromCompose` (`StudioShell.tsx`)** takes ordinary typing as Source's path does: the text joins the echo list,
  the undo history takes it at once, and the shell renders it in a transition.
- **`catchUpEditor`'s key listener** counts Compose's own surface as typing. Without that, every key would force the
  render of the key before it. A press, a shortcut, and a key in a note field still catch up first.
- **`ComposeView.tsx` takes `latestValue`**, as the Markdown editor does. A render that trails the typing is not an outside
  change, so it is skipped. A view built while `source` trails starts from the newest text.
- **The live preview's lead** (`2026-12-22-preview-from-hub.md`) now serves Compose too, because it reads the same echo list.

## What stays synchronous, and why

- **A live session.** Compose's text reaches the shared text from a render, not at the key as Source's does. A
  co-editor's change landing before that render would replace the author's last letters. Typing in Compose in a live
  session is as fast as before, no faster.
- **A step of its own** (a slide delete, a pane pick, a panel's write). Its Undo notice compares itself with the rendered
  `source`, so a trailing `source` would dismiss the notice as it appeared.

## The larger change: not done

Taking `source` out of the shell's render was the planned second step. After this change, React work before the letter is
painted is about 10 ms of about 110 (profiled, 4x), all of it in slices that yield. That is the most it could save. What
is left is the browser's own style, layout and paint (about 41 ms), ProseMirror (about 16) and the preview drawing in the
letter's frame (about 20).

## The guard

`docs/e2e/compose-typing-transition.spec.ts` asserts the cause, not a time: when the letter is in the editor, the
shell's copy of the text is still pending, and the next plain key does not force it. It fails on the build before this
change. The same file covers fast typing, a paste then typing, undo steps, switching editors, leaving the page, and an IME
composition. `ComposeView.commit-sync.test.tsx` covers the trailing render, and fails without each guard.
