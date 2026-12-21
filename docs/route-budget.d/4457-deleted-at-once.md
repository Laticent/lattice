studio: +196

#4457, Deleted lists a deck at once (Pentimento §5): studio-store gains `stagedDecks`, the staged-set event and the
built-in's text at purge (+159 B), and the shell passes its purge to the Deleted list and lets the notice's Undo open a
deck the list restored (+37 B). The list itself (trash-list.ts, DeletedList.tsx) loads lazily. Measured by CI's
check-route-budget at 004f4b01; every other route +0.
