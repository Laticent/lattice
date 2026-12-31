studio: +3914
playground: +13
home: +13
components: +13
getting-started: +13
The Studio now keeps, in localStorage, the lines typed before a tab's save lands, and gives them back when that tab was closed or reloaded first (`typed-early.ts`, and the record keeping in `studio-store.ts`). It must be in the startup code: a line typed before the deck store has loaded is one of the cases that lost text. The merge itself stays in the deck store's own chunk, which loads later. The 13 bytes on every page name the two new storage keys in the storage report, so they are counted as deck text. The last 97 bytes keep, with the startup copy of a deck, the state its text came from (`originOf` in `studio-store.ts`): without it, an edit on another tab's unsaved text was lost when the tab closed at once. Another 20 bytes keep the same for the text still on the screen while the editor does not listen yet: the next keys stand on that one. Another 2.4 KB is `text-steps.ts`, which works out the letters that changed from one text to the next. An early edit has to be written down as letters too: written down as whole lines, a line typed on in two tabs came out twice.
