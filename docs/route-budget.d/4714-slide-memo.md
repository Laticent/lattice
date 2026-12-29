studio: +40
The slide strip, the slide map, its sketches and the class scan share one small memo (`slide-memo.ts`) that forgets a slide
once it leaves the deck, so none of them keeps old versions of a deck in memory while the author types.
CI measured 30 bytes at 391f92c8: the file with the class scan grew by 62, and the Studio's own shrank by 32 because the
strip's and the map's own maps are gone. The rest covers a few bytes of difference in compression when `main` moves.
