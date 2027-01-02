---
"@laticent/lastra": patch
---

`encodePng` takes about a third less time on slide pictures, with the same bytes: a row that repeats the one above is no longer searched for the best filter.
