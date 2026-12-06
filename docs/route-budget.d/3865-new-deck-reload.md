studio: +75

A new empty deck is where a reload lands (PR #3865, followups 3853-p2): the reload-pointer effect saves an empty
deck once its text has loaded, and a reload onto an empty deck places the caret and the phone's edit pane as New
deck does. Both live in StudioShell's boot path, so the bytes are eager; nothing to give back, since the fix reuses
New deck's own caret path (`focusNewDeckRef`) instead of adding one. The storage warning's boot check also reads a deck's text as its own only when it is non-empty (+3), and an empty
deck is judged by the store's text too, so a vault deck mid-load is never mistaken for empty (+11). Measured by CI's
docs-build: StudioIsland +75.
