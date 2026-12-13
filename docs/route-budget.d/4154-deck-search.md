studio: +320
⌘K's deck search (S3 of the search-engine plan, #4118): the Switch deck rows that show a content match, and the
Studio's call that syncs the index when ⌘K opens. CI on eca614d measured +287 B gz on studio (StudioIsland +287);
declared +320 for gzip variation. Given back first: the deck-search client, its stamping and the matched-line code
load on the first ⌘K open (it was +1843 B with them eager, CI on 882fb04), and MiniSearch lives only in the worker.
The docs pages are 318 B lighter each: ⌘K no longer carries Pagefind's loader (NavActions -318).
