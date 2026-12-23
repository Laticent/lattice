---
---

The Studio no longer stalls the first time it stores a large deck. Moving a deck into the vault wrote its history one line at a time, so the cost grew with the square of the deck's size: about 3 s for a 1,000-slide deck on a desktop, and far longer on a slow phone, where a reload before it finished started it over. Each run of new lines now goes in at once, which takes a few milliseconds even for a 1,000-slide deck. The stored history is byte for byte the same, so devices on older versions still sync with it. Pasting many lines at once takes the same path.
