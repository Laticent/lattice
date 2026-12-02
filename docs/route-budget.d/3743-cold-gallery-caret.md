studio: +176
playground: +176
home: +176
getting-started: +176

`PersistentSurface` (in the shared `overlay-back` chunk) now carries its focus hand-back across a lazy panel's shell-to-panel swap: a surface unmounted while open passes it to the surface that opens in its place, and one unmounted while closing hands focus back itself. Without it, closing the add-slide gallery from Compose lost the caret on every cold open (compose-stress.spec.ts, red on main). Given back first: the close logic moved into one shared `handBack` that both the close and the unmount call, rather than a second copy.
