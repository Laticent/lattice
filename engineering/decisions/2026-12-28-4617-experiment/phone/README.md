# What a phone does to two tabs (#4641)

A phone stops a tab soon after it leaves the front, often before its save lands. These scripts hold a tab's storage
calls while it is hidden, which does the same in any engine. Serve both builds, port 7501 for the change and 7601 for `main`:
`node arms-server.mjs 40 <dist of the change>:7501:1 <dist of main>:7601:1`.

- `order.mjs`: a line typed in a tab that stops, then a new tab started and typed in, then the first one wakes. The line
  doubles. `ARM=7501 FZ=0,30,100 RUNS=3 node order.mjs`
- `order2.mjs`: the stopped tab is closed, reloaded or woken. `ARM=7501 END=close FZ=0,200 RUNS=3 node order2.mjs`
- `freeze.mjs`: the Simulator's own cases, with random stops.
  `B=webkit ARM=7501 KIND=three FZ=3000 QUICK=4000 STORE=100 RUNS=5 SEED=11 node freeze.mjs` (`KIND`: three, pair)
- `phone-orders.test.ts`: both orders in the merge code, today's way and by F.
- `killed-asleep.test.ts`: a tab stopped as it hides, never woken and killed, while one or two others keep saving.
- `f-model-phone.test.ts`: the random model with that order in it: `PHONE=1`. `PHONE=norecord` leaves out the record
  written in the hide event, and must fail.
- `hidesync.mjs`: is the newest text in localStorage before the hide event returns, in three engines.
