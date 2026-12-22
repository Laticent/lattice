---
"@laticent/lattice": patch
---

The Studio now names every deck's exact page count, with no "or more". The deck chip, the deck switcher, the status bar ("16 : 9 · 7 pages") and Version history all count in pages, and each shows the last count it knows. A built-in deck ships the page count its PDF render measured. When the preview splits a slide (an overflowing slide under `fit: pack`, a chart's key insight on a page of its own), that slide counts as the pages it rendered, and the count is remembered for that slide's text. A PDF export stores the deck's page total. Each count is stored in the deck list when the deck saves, so opening the switcher no longer reads every saved deck. A deck saved before this release is counted once, the first time the switcher opens, and the count is stored.
