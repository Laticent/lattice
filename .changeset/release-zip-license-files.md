---
"@laticent/lattice": patch
---

The release zip on each GitHub Release now carries the license exceptions, the trademark policy and the licensing map, as the npm package does.

`lattice-v<version>.zip` used to ship `LICENSE` alone, so a reader who downloaded it got the bare AGPL without `LICENSE-EXCEPTIONS`, and README §License pointed at files the zip lacked. It now also carries `LICENSE-EXCEPTIONS`, `TRADEMARKS.md` and `LICENSING.md`. A unit test holds the zip to every license file the engine's npm package lists.
