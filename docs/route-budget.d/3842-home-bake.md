home: +600
studio: +80

The home page's close now preloads once the page is idle (`when-idle.ts`, +157) and its demos load the build's
baked slides instead of the engine (`LiveDemos`, +363; `SlideExpand`, +11). In exchange the home page no longer
loads the engine and its 1.4 MB sheet for its six framed slides: about 35 KB gzipped of bake and palette instead
(engineering/decisions/2026-12-05-home-bake.md). The Studio's +54 is DeckPreview exporting `createFrameMotion`,
the one motion host the baked slides share with it. CI measured +531 and +54 at c9b39c0; the declaration leaves room for the shared `timeoutSignal` (`src/lib/timeout-signal.ts`), added after that measure.
