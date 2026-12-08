---
"@laticent/lattice": patch
---

The `image` layout reads only its compositions (`clean`, `split`, `statement`, `gallery`, `full-bleed`). The pre-1.0
modes `full`, `contain` and `museum` no longer map onto them. On an `image` slide `lint:deck` reports each as an
`unknown-class` error whose fix writes `full-bleed` or `gallery`.
