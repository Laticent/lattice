---
---

Every integration shard weight is now a cold timing: all 214 files were re-timed alone with the render cache off, as CI runs them. With the old weights the merge queue's leg 1 carried 1,877 s of cold work against ~1,455 s for each other leg and hit its 25-minute cap; the new plan puts 1,560 s in each leg. The bless recipe now says to time with `CI=true LATTICE_TEST_NO_CACHE=1`, and a unit test refuses a bless that puts any file over 100 s cold below half its cold time. CI only; nothing ships.
