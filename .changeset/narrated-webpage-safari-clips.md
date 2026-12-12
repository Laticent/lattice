---
---

A narrated Webpage export no longer fails in Safari's engine (WebKit) when the browser is busy. On a long deck, WebKit could file the clips of later slides under slide 1. The export then stopped with "the LTT this deck produced is not valid". Each slide's clips are now built in a scope of their own.

The Webpage panel's Download button now waits for the narration bill. With narration on, it reads "Measuring narration…" and stays disabled until the bill is shown. Before, the bill could arrive after a press began and push the button about 270 px down, so the press missed and nothing exported. A failed export also logs its error to the browser console, not only to a toast.
