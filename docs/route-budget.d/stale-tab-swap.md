studio: +366
playground: +143
home: +342

A Studio preview in a tab that outlived a deploy swaps onto the live page (#3813). `DeckPreview` gains the call that asks whether the deploy moved and the `beforeReload` hand-off (+160), and `chunk-load.ts`, which sits in the shared `video-overlay` chunk, gains `recoverStaleDeploy` with its bounded wait for the host's save (+150). The probe itself is in the inline head script, so it costs HTML bytes, not eager JS. Measured by CI's docs-build on #3813 at fefa75b.
