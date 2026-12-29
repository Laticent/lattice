studio: +40
The slide rail, the slide map and the class scan now share one small memo (`slide-memo.ts`) that forgets a slide once it
leaves the deck, so typing on a photo slide no longer keeps old versions of the whole deck in memory.
CI measured 15 bytes: the file with the class scan grew by 46, and the Studio's own shrank by 31 because the rail's and the
map's own maps are gone. The rest covers a few bytes of difference in compression when `main` moves.
