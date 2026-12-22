---
origin: 4416
priority: P2
recorded: 2026-12-20
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §7
deferred: off-path — #4416 fixed the same retention on Lente's keystroke path; this memo's fix moves the meta-memo bench tier's blessed copy count, so it needs its own bless
source: https://github.com/Laticent/lattice/pull/4416
---

# `meta-record`'s chunk memo keys by the caller's slice, so each entry can keep a whole deck alive

why now   — `lib/core/meta-record.mjs` `entryOf` stores `chunkMemo.map.set(text, entry)` with the text the caller handed
            it, and re-inserts a hit under the caller's text too. A caller that slices a slide out of the deck (the
            linter, the class editor, the notes panel) hands it a V8 view of the whole deck, so each of up to 512
            entries can keep a deck revision alive: about 512 MB at 1,000 slides in the worst case. The records
            `remembered()` returns (`comments`, `commentBlocks`) are slices of that text too. #4416 fixed this for Lente's
            keystroke path (Lente's deck facts now hand this memo a flat copy) and for `meta-memo.mjs`'s `memoGet`.
where     — `lib/core/meta-record.mjs` `entryOf`, `remembered`, `modelOf` (`lastModel.text`).
done when — the memo keys by `flatCopy(text)` and reads from it, a hit re-inserts the stored key, and a heap test like
            `test/unit/core/lente-host-memory.test.js` fails on the old code and passes; the meta-memo tier's
            `copiedPerKey` re-blessed with the PR saying why.
evidence  — the heap retained after N renders of a large deck through `commentBlocks`, before and after.
verify    — `node --test test/unit/core/lente-host-memory.test.js` plus the new case; `npm run bench:check`.
