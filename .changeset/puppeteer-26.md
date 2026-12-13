---
"@laticent/lattice": patch
---

Lattice renders with puppeteer 26, which drives Chrome 158.0.8127.91.

puppeteer and puppeteer-core move from 25.19 to 26.0 together, replacing Dependabot's #4093 and #4095. Lattice already requires Node 22.17, above puppeteer 26's 22.12. One test changed: puppeteer 26 reports a `tab` target for every tab, with an empty URL, ahead of the page target, so the player's poster test now waits for a new page target that names the clip.
