---
---

Fixed a Studio that never synced decks between tabs in a browser where its storage database had been created empty, for example by a test or a script that opened it by name first. The vault now makes an empty database again with its stores, instead of failing to open and keeping every deck in this tab alone. It also says in the console why the vault did not open.

`docs/src/lib/vault/idb-open.ts`, used by the vault's index and blob store; found on Microsoft Edge (#4252) and the iPhone journey probe (#4232).
