studio: +46

`resolveSourceSplitMode` (lib/core/resolve-split.mjs) drops one leading byte-order mark before it reads `split:`, as
the engine does, for the Studio readers that hold the author's raw text (Lente's adapter, the part map). Without it a
deck saved with a mark and `split: rule` was cut into heading parts the engine does not draw. The engine's own reader
gets cleaned text, so the strip cannot live inside `resolveSplitMode`; the 46 bytes are the one small function.
