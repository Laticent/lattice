studio: +200
playground: +50
The slide strip, the slide map, its sketches and the class scan share one small memo (`slide-memo.ts`) that forgets a slide
once it leaves the deck, and the title reader keeps a flat copy of each title, so none of them keeps old versions of a deck
in memory while the author types.
Most of it is the shared `flatCopy` module, which the first load now carries. The rest covers a few bytes of difference in
compression when `main` moves.
