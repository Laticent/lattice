# Experiment for #4617: one Yjs client per page load

**Never to be merged.** It holds the test code behind the numbers on
[#4617](https://github.com/Laticent/feybon/issues/4617), so another session can repeat them. No product code.

- `f-model.test.ts`: random orders of saves, crashes, a second device, full storage, a frozen tab, compaction, with
  and without Web Locks. Copy it to `docs/src/components/studio/zz-f.test.ts`, then from `docs/`:
  `N=2500 HOW=F OUT=/tmp/f.txt npx vitest run src/components/studio/zz-f.test.ts`. Without `HOW` it also runs three
  ways that must fail.
- `seven-orders.test.ts`: the seven orders that broke the earlier design or `main`, one by one, the old way and by F.
  Copy it to `docs/src/components/studio/zz-seven.test.ts`.
- `ids.test.ts`: client ids up to 2^53 - 1 through every Yjs format. `first-version.test.ts`: two first visits to one deck.
- `close-browser.mjs`: is the last word in localStorage after a tab closes, in three engines, on `main`'s build.
- `cost-node.ts`, `memory-node.ts`: size, load time and memory after 10,000 saves. Bundle with esbuild.
- `cost-browser.entry.ts`, `cost-browser.mjs`: how long one save takes in Chromium at 1x, 4x and 6x.
- `earlier-designs.test.ts`: the reviewer's model of the earlier designs, which fail.

The absolute paths point at the sandbox they ran in.
