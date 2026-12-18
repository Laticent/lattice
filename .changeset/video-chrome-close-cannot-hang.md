---
"@laticent/lattice": patch
---

`lattice video` no longer waits an extra 3 minutes on a Chrome that stops answering. Its browser now closes the way every export's does: a polite close for up to 15 s, then its whole process group is killed. With the video's Chrome frozen mid-capture, the command used to end after 368 s; it now ends after 203 s. The step that was waiting when Chrome froze still takes Puppeteer's 180 s timeout to fail.
