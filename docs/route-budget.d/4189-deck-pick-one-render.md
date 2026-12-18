studio: +17
A deck pick closes the deck menu in the same commit as the switch: `pickDeck` in StudioShell (a named handler and its
call, 17 gzip bytes in StudioIsland). That saves a whole Studio render per pick. Nothing to give back: inlining the
two calls in the item's `onSelect` drops the comment that says why the order matters, and saves only the name.
