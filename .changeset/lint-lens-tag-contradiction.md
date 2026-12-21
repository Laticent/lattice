---
"@laticent/lattice": minor
"@laticent/lente": minor
---

`lattice lint` now warns when a slide's `lens` field names one lens both ways (`lens="brief -brief"`): `tag-contradiction`.

Every reader leaves such a slide out of that lens (LFM-1.0 §6.1), so an audience the author also tagged it for never sees it. The warning names the lens and asks the author to keep one tag. It shows wherever the linter runs: the CLI, the Studio and the Playground. Lente's `validateRegistry` no longer reports `tag-contradiction`; Lattice's linter is the rule's one home, and `memberOf` still leaves the slide out.
