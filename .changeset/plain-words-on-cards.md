---
---

`npm run card` now refuses a 🚦 pre-merge or ❓ decision card that uses shorthand the owner has to decode: a word from the shared list in `engineering/fleet/plain-words.json` (such as "baton", "parked at gate" or D3), a short code the card never explains, or a word in capitals that is not a known acronym. Each refusal names the field and what to write instead. Text in backticks, links and PR numbers are not checked. Contract: `engineering/workflow/pre-merge-card.md` §Plain words.
