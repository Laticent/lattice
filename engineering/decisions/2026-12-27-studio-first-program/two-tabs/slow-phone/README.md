# Three tabs on a slow phone (#4641, #4660, #4661, #4617)

The iPhone Simulator run on #4641 failed 3 of 6 cases, and `main` 2 of 6. Desktop runs had not shown it. This recipe runs the
Simulator script's own steps (`sim-steps.mjs`, copied unchanged from the PR comment) in Playwright's WebKit at 402x714.

```
node arms-server.mjs 500 <dist of main>:4590:1 <dist of the PR>:4591:1 &
CPU=60 STORE=150 KIND=three RUNS=1 ARM=main PORT=4590 node slow-phone.mjs                          # slowed only
CPU=60 STORE=150 KIND=three RUNS=1 ARM=main PORT=4590 PAUSE=100,300,600,1000,2000 node slow-phone.mjs   # and pausing
```

- `500` on the server: ms before each file is answered. `CPU`: percent of one core for all tabs together (needs root and cgroup v1).
  `STORE`: ms added to each vault write and file read. Together: a first visit of about 27 s.
- `PAUSE`: a tab that leaves the front is told it is hidden, and this many ms later its whole process stops (SIGSTOP) until it is in
  front again. `START=n` picks the n-th value. `DUTY=150/1500` lets a stopped tab run 150 ms in every 1500 ms.
- Each line is one run, with the times of every write that carries a typed word (`log`, ms since the start).
- It stands in for iOS; it is not iOS. Playwright's WebKit never hides or pauses a tab by itself, so a plain run cannot show this.

## Result, 20 runs each, `main` `9f6c7d254`, #4641 `05cfc9c7e`

| Condition | `main` | #4641 |
|---|---|---|
| Slowed only | 1 right, 19 doubled | 20 right |
| Slowed, hidden tabs paused | 10 right, 10 lost a word | 10 right, 10 lost a word |

## How a word is lost

1. The tab writes its unsaved text to the startup copy as it hides (`flushActiveDeck`, `saveSource`), then stops before its vault save.
2. Another tab saves the deck. The vault moves on from the text the first tab's copy names as its base.
3. The first tab closes before its save ends. The next start finds the copy, sees a base that is not the vault's text, takes it for
   "another tab's newer save", and drops it. That copy was the only one with the word.

## My view of the doubled line, written before reading the other session's

Not reproduced yet; this is from the code and the traces above.

1. Tab 2 types and hides. Its text goes to the shared startup copy at once, its vault save starts and is paused.
2. Tab 3, opened earlier but stopped while loading, runs now and starts from that copy. It shows tab 2's unsaved word as its own
   text (seen in the traces: tab 3 shows `1,1,1,0` while no vault write holds the word yet).
3. Tab 3 saves that text from the older vault text, so tab 2's word goes in as tab 3's edit. When tab 2 runs again, its own save puts
   the word in a second time. The merge cannot tell the two apart, because they were made by two tabs.

This is #4661. Pausing makes the gap in step 1 last seconds in place of milliseconds. `main` has the same path.

## Desktop set for #4641

`tabs-desktop.mjs` runs the same cases in a desktop window without touch (`SIZE=desktop`), in WebKit or Chromium (`BROWSER=`).
`set-4641.sh <out>` is the set as it runs: its `add` lines name each case, and `set-4641-sum.py <out>` prints the counts. Both read
builds from `.scratch/p9/arms/<name>`; `main7` is `main` `534d56f31`, `fix6` is #4641 `0a026492c`.

- Deck: the Studio's own starter deck. Link: each file answers 40 ms late, 500 ms in the three-tab cases. No bandwidth limit.
- `cpu` is a percent of one core, shared by the case's tabs. `store` is milliseconds added to every vault write and read.
- Chromium keeps a spare page process ready. The script turns that off, or it would stop the wrong tab.
- **Firefox was never run here.** Its tabs may share one process, so leave `pause` at `off`, or both tabs stop.

## #4701: two windows of one browser in one live session

- `live-pair.mjs` types in two windows and counts every line afterwards. `KIND` picks the pair: `guest2` (two guest windows), `guest1`,
  `guestplain` (a guest's window and an ordinary one), `hostplain`, `plain2` (no live session). `live-pair-sum.py <folder>` prints the counts.
- `one-window.mjs` tests the fix on `fix/live-one-guest-window`. `set-4701.sh` builds that branch and runs the whole set;
  `set-4701-sum.py` prints the counts.

| Runs so far | Browser | Result |
|---|---|---|
| Two guest windows, `main` | WebKit | 13 of 13 doubled lines |
| Two guest windows, `main` | Chromium | 4 of 14 went wrong |
| Two guest windows, the fix's first build | WebKit, Chromium | 0 of 11 and 0 of 10 doubled |
| Guest's window and an ordinary one, `main` (#4710) | WebKit | 5 of 11 lost a whole line |
| Two ordinary windows, `main` | WebKit | 0 of 10 lost a whole line |

Samples are in `samples/4701-*.jsonl`. `samples/4641-preview.jsonl` is a stopped set on #4641's old head: do not count it.

## #4641 at `afa4c90ff` against `main` `534d56f31`: a second tab opened over unsaved text

Desktop size, 10 runs each. Type a word right after opening, open a second tab, type there, go back to the first tab.

| | #4641 right | `main` right |
|---|---|---|
| Chromium, one processor core for all tabs | 10 | 0 (line comes back) |
| WebKit, one core | 5 (line comes back in 5) | 0 (line comes back) |
| Chromium, no limit | 10 | 5 (line lost in 5) |
| WebKit, no limit | 9 (line comes back in 1) | 8 (line comes back in 2) |

- Full logs: `samples/4641-afa4c90ff/`, one run per line, with the time of every write. `order-nostop` is the one-core case, `order-nolimit` the other.
- **Reading the logs:** `deck-file-write` also marks text sent to the slide checker, which is not a save. In `order-nolimit` a `kind` line after it
  says which it is. In `order-nostop` only the writes that hold a tab's word without the older one (`0,1,...`) are sure to be saves.
  `set-4641-saves.py <folder> <case>` uses only those.
- A file path cannot be logged: the message to the storage worker carries a content hash.

## #4701's fix, PR #4727

- Counts and the open comparison: the status comment on #4701. Raw runs: `samples/4701-pr-4727/`.
- `one-window.mjs`: two guest windows, reloads, a slowed browser (`SLOW=`, `N=`) and a frozen one (`HOLD=<ms>`).
- `pairset2.sh` runs `main` and the fix in turn (`live-pair.mjs`, `KIND=guestplain`), then repeats the main checks. It expects both builds
  in `.scratch/p9/arms/` as `main8` and `lock5`. `pairsum.py`, run from `.scratch/p9`, counts it. Its measures were fixed after 4 of 12 runs, before the rest.
- Result of that comparison, 12 runs each (`pair-*.jsonl`): unclear. After a reload the line was missing in 6 runs on `main` and 8 with the fix; at the end in 4 and 3.
- `ronly.sh` then runs only the reload step, 30 per build, and `ronlysum.py` counts it. How to read the result is written at the top of `ronlysum.py`, before the first run.
- Result of the 30 runs (`reload-only-*.jsonl`): level, at the edge of the rule. Missing after the reload: 27 and 27. Gone at the end: 8 on `main`, 11 with the fix.
  The lock wait was 1034 ms in the middle run with five runs side by side, which the rules say to fix. In three runs on a quiet machine it was 22, 91 and 454 ms, and no line was lost.
