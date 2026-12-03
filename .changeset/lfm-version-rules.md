---
"@laticent/lattice": major
---

**Breaking:** a deck whose `lfm:` line is not a version (`lfm: two`) is now refused, with a message naming the line, instead of being read as LFM 1.0; write it as `lfm: 1.0`, or delete the line. That includes `lfm: v1` and `lfm: 1.x`; an empty line, `lfm: ~` and `lfm: null` still state no version.

The spec now says how versions evolve (EXTENDING-1.0 §3, §6–§8; LFM 1.0 §2.1, §3.4, §9; SEGNO 1.0 §8): no version changes what existing text means, a major ships only with the owner's consent, a retired name is reserved forever (`spec/conformance/registry/reserved.json`) and a name a major removes is a tombstone (`tombstones.json`), and an older major is upgraded before it renders (new EXTENDING §8, Upgrades). `lattice lint` reports a malformed `lfm:` line as an error, and a Marp render or the VS Code preview now shows the same refusal as the command line and the Studio, for a malformed line or another major. RELEASE.md promises that no published version is unpublished.
