---
---

Restoring a Workspace backup no longer loses the restored deck to a keystroke typed in the moment before the Studio reloads. Before, typing in the editor in the second between "Workspace restored … Reloading…" and the reload saved the deck you had before over the one the restore had just brought back, so the Studio reopened on your old deck and the restored one was gone, with no sign.

A restore now holds the open editor's writes from its start until the reload, as Delete everything already did, after saving your newest edits once so the restore compares against them. A restore that fails lets the editor save again. Every write the editor makes (its text, the slide you were on, the saved slide) passes the same check, so nothing typed, pasted or flushed as the page leaves can reach storage in that window.
