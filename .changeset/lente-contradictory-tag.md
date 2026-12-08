---
"@laticent/lente": patch
---

A slide whose lens tags name one lens both ways (`brief -brief`) is now left out of that lens, whatever the lens starts with. Before, a lens that starts with no slides showed it. The spec (LFM-1.0 §6.1) says such a slide MUST be left out; the validator's `tag-contradiction` warning now says so.
