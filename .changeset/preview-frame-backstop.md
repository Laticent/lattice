---
---

The Studio's preview no longer stops following your edits when the browser pauses animation frames, as every browser does in a hidden tab and WebKit does for a page it treats as occluded. A queued render now waits at most 250 ms for its frame, then draws anyway.
