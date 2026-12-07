---
---

A cloud session no longer starts with a changed `package-lock.json`: the start-up install now passes `--no-save`, so an npm that writes lockfiles differently cannot rewrite it.
