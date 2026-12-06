---
"@laticent/lattice": patch
---

`no-finish` is the one way to take a slide out of the deck's finish. Its pre-1.0 spelling `no-backdrop`, and
`with-backdrop`, which drew nothing, are gone: `lint:deck` reports each as an `unknown-class` error whose fix writes
`no-finish` or `with-finish`, and the old `backdrop-none` fixes straight to `no-finish`.
