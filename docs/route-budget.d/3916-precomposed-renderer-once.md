studio: +16

The Studio's preview builds its precomposed-sheet renderer once per renderer and reuses it
(`single-slide-render.ts`, `preparedRenderer ??=`), instead of re-importing preview-sheet and
building a new renderer on every render. That per-render rebuild cost each rail click 20 to 60 ms at
4x CPU (#3916). Given back first: the first cut added a separate builder function (+31 B gzip at the
gate); the cache is now one `??=` on the existing expression, +8 B measured locally with gzip -9
against `main`. The allowance leaves room for the gate's own level-6, fixed-hash measure.
