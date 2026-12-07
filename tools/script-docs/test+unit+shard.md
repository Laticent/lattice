---
group: Test & verify
---
The unit suite dealt into two time-balanced shards from committed per-file seconds (test/unit/shard-weights.json). SHARD=K/2 runs one leg, as CI's node 22 unit job does; unset runs every file. `--file-timeout 6,120,180` fails a leg when one test file runs past max(120 s, 6x its weight) (180 s with no weight), and `--idle-timeout 720` when its output stops or cannot be delivered for 12 minutes; either names the test files still running, so a hung file fails before the job cap and says which file. `node tools/shard-tests.js --bless TIMES.tsv --weights test/unit/shard-weights.json` re-blesses.
