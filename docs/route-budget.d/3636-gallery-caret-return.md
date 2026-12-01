studio: +467
playground: +467
home: +467
getting-started: +467

`ui/focus-return.ts` gains `caretWithin` and `returnFocus`, which `PersistentSurface` and `SheetContent` use to give an
editor its caret back when a sheet closes (#3636). Before, the close refocused the editor alone, and the caret came back
only if the browser's reset reached ProseMirror within 200 ms of the focus; under load it landed at the start of the
first slide. The helpers keep the selection's two ends and their offsets, and watch the editor with a MutationObserver
while the sheet is open: the caret goes back only when the editable content held still (the review's guard, after a
stale element offset could throw), and dispatch `lattice:focus-return` first, so an editor that can restore its own
selection (Compose's ProseMirror view) does. Both surfaces are on every route's shared overlay chunk
(`_astro/overlay-back`, 5,481 to 5,943 B), so each route grows by 465 to 467 bytes. components grows too, but it sits under its soft target and
owes no line.
