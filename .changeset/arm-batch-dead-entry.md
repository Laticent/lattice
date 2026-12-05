---
---

`node tools/arm-batch.mjs` no longer holds a batch behind an armed PR that can never land. Only a PR in the merge queue, or an armed PR that GitHub can queue (no conflict, no failed `ci` on its head, at most a check still running), counts as ahead. An armed PR that cannot land holds nothing back, and the plan lists it under "armed but blocked" with the reason: a `ci` failure on its head (GitHub counts every run, so a stale head-not-built failure counts), no build at all, a conflict, a draft, or a missing approval. On 2026-12-04, Dependabot #3767 had been armed and blocked for two days and was holding back #3806, #3787 and #3791 over `package-lock.json`. Contract: `engineering/workflow/merging.md` §Merging.
