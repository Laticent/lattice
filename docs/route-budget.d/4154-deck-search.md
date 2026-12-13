studio: +1843
⌘K's deck search (S3 of the search-engine plan, #4118) adds the Switch deck rows that show a content match and the
Studio's call that syncs the index when ⌘K opens. CI on 882fb04 measured +1843 B gz on studio. Given back first: the
deck-search client, its stamping and the matched-line text code load on the first ⌘K open, not with the Studio, and
MiniSearch itself lives only in the worker; this number is declared before that give-back and is a ceiling, not the
final count.
