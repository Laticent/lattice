studio: +102

The lint card's second button, "Fix all N in this deck" (`findingsToDiagnostics` in
`docs/src/lib/editor-diagnostics.js`): a count of fixable findings per rule and one more action on
each card whose rule has two or more. It is eager because the card is built where the diagnostics
are, on every lint pass; the fixes themselves still load on the first press (lint-core
`loadFixDriver`). Measured by the gate on PR 3928.
