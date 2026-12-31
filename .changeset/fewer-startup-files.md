---
"@laticent/feybon": patch
---

The Studio starts from about half as many files, so a poor connection stops it less often.

A lost file can stop the start, and the Studio page loaded about 195 script files for it. Files that every page starts with together are now one file, which leaves 109. The Playground goes from 76 to 62 and the home page from 41 to 28. No page loads more than before.
