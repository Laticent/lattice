---
---

`npm run card` refuses two kinds of stale or wrong numbers. A 🗺️ plan row that names its PR (`number`, `state`) is checked against GitHub, so the card can't show a merged PR as open. And on any card, a total whose parts don't add up (`162 tests: 143 unit, 45 integration`) is refused.
