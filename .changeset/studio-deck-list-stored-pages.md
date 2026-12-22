---
"@laticent/lattice": patch
---

The Studio's deck switcher now counts every deck in pages. A saved deck's row reads "N pages or more", like the open deck's, where it used to read "N slides". Each deck's page count is stored with its entry in the deck list when the deck is saved, so opening the switcher no longer reads every saved deck to label it. A deck changed outside the Studio, or saved before this release, is counted once, the first time the switcher opens, and its count is stored.
