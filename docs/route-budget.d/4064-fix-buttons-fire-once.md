studio: +212
playground: +14

Fix buttons fire once and disable on the first press (the owner, 2026-12-12: "the button needs to be disabled after
touch or click. this type of guard needs to be global"; the owner granted about 1 KB of eager JS for it the same day,
in session). Studio: `FireOnceButton` (components/ui/fire-once-button.tsx) on the buttons the shell itself renders, the
toolbar's "Fix all issues" and the Coach's Fix all, Apply all and Draft all, and the editor's `fixAll` returning its
promise so the two Fix all buttons come back when their run ends. Playground: the editor's import of the guard; the guard
itself (lib/fire-once.js) is a lazy chunk on both routes. Given back first: the button lived in ui/button.tsx (+228 on
every route) and then in a chunk the Coach card shared (a preload link 27 bytes past the Studio's HTML ceiling); the
Coach card now uses the DOM guard, so StudioShell is the button's only importer and the HTML gains nothing. Measured
locally against origin/main with measure-route-base.sh and the gate's own check.
