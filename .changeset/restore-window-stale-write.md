---
---

Restoring a Workspace backup no longer loses the restored deck to a keystroke typed in the moment before the Studio reloads. Before, typing in the editor in the second between "Workspace restored … Reloading…" and the reload saved the deck you had before over the one the restore had just brought back, so the Studio reopened on your old deck and the restored one was gone, with no sign.

Once a restore starts writing decks, the open editor stops saving decks until the reload, as Delete everything already did. It saves your newest edits first, so the restore keeps them beside the backup's copy. An edit made while the backup is still being read is saved as before. A restore that fails after it has written decks now says so ("Restore stopped partway. Your decks are restored.", with the reason below it) and reloads onto them, instead of leaving the editor free to write its old deck back.
