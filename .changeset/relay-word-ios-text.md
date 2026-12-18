---
---

A relayed owner word typed on the iOS app now counts. The iOS client sends a turn as a list of text blocks; `tools/relay-word.js` reads that list as typed text, and still refuses a list with a tool result, an image or any other block.
