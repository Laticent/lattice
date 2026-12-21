studio: +443

#4457, Deleted lists a deck at once (Pentimento §5): studio-store gains `stagedDecks`, the staged-set event and the
built-in's text at purge (+159 B), and the shell passes its purge to the Deleted list and lets the notice's Undo open a
deck the list restored (+37 B). Opening the deck switcher now fetches the Deleted list's code ahead of a tap, so the
first open shows rows at once (+247 B: the effect and its dynamic import). The list itself (trash-list.ts,
DeletedList.tsx) still loads lazily. Measured by CI's check-route-budget at 57a4521; every other route +0.
