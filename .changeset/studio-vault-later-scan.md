---
---

The Studio opens its storage vault without first re-checking every file saved since the last visit. That check now runs about 10 seconds later, when the browser is idle, and until it has run, each photo or deck is checked as it is read, so a damaged file is still refused, never shown with the wrong bytes.

`openVault` takes `scan: 'later'` and `scanAfterMs` (docs/src/lib/vault/core.ts, "A LATER SCAN"). The read check is keyed by blob, decided before the fetch, and a mismatch is marked only after re-hashing under the exclusive lock; the scan hashes without the lock, trusts only bytes it read back, and `trimJournal` runs it first (#3644).
