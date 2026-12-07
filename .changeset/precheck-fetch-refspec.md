---
---

`npm run queue:precheck` now always compares a branch with the current main. In a clone whose fetch settings cover only its own branch, it used to compare with an old copy of main and could say "merges cleanly" over a real conflict.
