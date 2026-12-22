---
"@laticent/lattice": patch
---

The Studio's deck switcher now counts every deck in pages. A saved deck's row reads "N pages or more", where it used to read "N slides". Each deck's page count is stored with its entry in the deck list when the deck is saved, and kept across reloads, so opening the switcher no longer reads every saved deck to label it. A deck saved before this release is counted once, the first time the switcher opens, and its count is stored; so is a deck whose text changes anywhere else: a backup, an import, another tab or another device.
