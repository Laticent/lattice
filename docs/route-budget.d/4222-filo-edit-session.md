studio: +771

Filo gains an edit session (#4222, engineering/decisions/2026-10-27-filo-undo-history.md §2.1): `begin`, `done` and
`cancel` on the history, and `session.ts`, the tracker that knows which text a session wrote so Escape can put back only
that. Filo loads with the Studio and an undo must stay synchronous, so the tracker cannot load on demand; the growth is
the whole of `_astro/dist`'s +771. The next PR wires the link editor and the slide editor popup to it.
