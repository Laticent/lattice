studio: +440

A deck's delete is now remembered until its file is in the Trash (#4888). Hiding the deck, its Undo and the finish of a delete left
over from the last visit all run from the Studio's startup code, before the vault has loaded. About 402 compressed bytes were measured; the rest is
room for the hash and rounding. The move itself, its lock and the Trash check load later, with the vault.
