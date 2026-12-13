---
"@laticent/lattice": patch
---

Lattice renders with puppeteer 26, which drives Chrome 158.0.8127.91.

puppeteer and puppeteer-core move from 25.19 to 26.0 together, replacing Dependabot's #4093 and #4095. puppeteer 26 needs Node 22.12 or later; Lattice already requires 22.17. One test changed: puppeteer 26 reports a new tab before its URL is set, so the player's poster test now waits for the tab that names the clip.
