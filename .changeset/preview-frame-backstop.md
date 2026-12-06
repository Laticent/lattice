---
---

The Studio's preview no longer stops following your edits when the browser pauses animation frames, as WebKit does for a page it treats as hidden or busy. A queued render now waits at most 250 ms for its frame, then draws anyway.
