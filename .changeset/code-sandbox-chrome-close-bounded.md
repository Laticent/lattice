---
"@laticent/lattice": patch
---

A code package's sandbox no longer waits on a Chrome that stops answering. Closing its browser now takes at most 15 s, then the browser's whole process tree is killed, where it used to wait out the protocol timeout: up to a minute for the unprivileged-user browser, longer for the other.
