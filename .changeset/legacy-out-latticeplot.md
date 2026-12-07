---
"@laticent/lattice": patch
---

The function plot draws only from a ```` ```functionplot ```` fence. Its pre-1.0 name, ```` ```latticeplot ````, is no
longer an alias: it renders as a plain code block, and `lint:deck` reports it as `latticeplot-fence`, an error whose
fix renames the fence. A lint fix may now edit a fence's opening line; the code inside stays out of reach.
