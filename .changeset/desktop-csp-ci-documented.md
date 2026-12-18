---
"@laticent/lattice": patch
---

The requirements page now says what keeps the desktop app honest today: advisory CI jobs build Lattice Studio Desktop and run its Rust tests on Linux, macOS and Windows on a pull request that touches `desktop/`, and the Studio page inside it carries the website's content security policy, though the app window sets none of its own. The desktop README says the same. Refs #4111.
