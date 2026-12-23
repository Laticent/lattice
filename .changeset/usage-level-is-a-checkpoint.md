---
---

A usage level is a checkpoint, never a stop. At 25, 50, 75, 90 and 97% of the weekly limit a session checkpoints and keeps working (`engineering/workflow/relay.md` §Usage checkpoints; before, 90% was a mandatory stop). `npm run checkpoint -- 97` now works, and `npm run handoff -- usage` is for the account's own limit, or for a line with nothing left but work capped until the reset.
