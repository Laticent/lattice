---
---

An edit made just before you switch decks is no longer lost when you reload or close the Studio right after the switch. The Studio keeps a copy of the edit until it is saved, and saves it again when the Studio opens.

The switch saves the deck you leave, but that save is written in the background, and the boot cache, the only copy that survives a reload, moved to the next deck at once. Now, when the boot cache moves off a deck whose save is still in flight, that deck's copy goes to `lattice-studio-unsaved` (`studio-store.ts`). A save that lands in that tab removes it, since the text it carried was typed over the copy, and the next boot saves it again when the vault still holds the text it started from (`deck-shelf-io.ts` `hydrate`). Two limits stay, the same as the boot cache's: a deck never saved before has no text to start from, and an edit another tab saved over first is not merged in. Found by the studio watch: 3 losses in 100 runs on Firefox under load (`typed-text-invariant.spec.ts` on #4219).
