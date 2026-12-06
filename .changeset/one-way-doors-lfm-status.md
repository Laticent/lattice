---
"@laticent/lattice": patch
---

LFM 1.0 is now a release candidate, and becomes Stable at Lattice 1.0.0. The 1.0 name registry (`spec/conformance/registry/1.0.json`) no longer lists the 29 retired deck keys that never shipped on npm, such as `lift:`, `marks:` and `tone:`. They stay reserved, so no later key can take their names (#3776).
