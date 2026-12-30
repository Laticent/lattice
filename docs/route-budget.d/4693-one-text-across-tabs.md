studio: +1376
playground: +13
home: +13
components: +13
getting-started: +13
The Studio now keeps, in localStorage, the lines typed before a tab's save lands, and gives them back when that tab was closed or reloaded first (`typed-early.ts`, and the record keeping in `studio-store.ts`). It must be in the startup code: a line typed before the deck store has loaded is one of the cases that lost text. The merge itself stays in the deck store's own chunk, which loads later. The 13 bytes on every page name the two new storage keys in the storage report, so they are counted as deck text.
