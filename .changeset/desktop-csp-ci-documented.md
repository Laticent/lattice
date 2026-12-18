---
"@laticent/lattice": patch
---

The requirements page now says what keeps the desktop app honest today: an advisory CI job builds Lattice Studio Desktop and runs its Rust tests on a pull request that touches `desktop/`, and the Studio page inside it carries the website's content security policy, though the app window sets none of its own. The desktop README says the same. Refs #4111.
