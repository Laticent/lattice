---
"@laticent/feybon": patch
---

Joining one live session from two windows of the same browser no longer writes every line twice.

Both windows saved the session into the same deck, and everyone in the session got the doubled lines. The second window now says the session is already open in another tab, and stays out of it.

A guest who reloads the page on a poor connection also gets back in. The host's browser could still see the old page for about ten seconds, and told the guest that the host didn't let them in. The guest now waits those seconds and is let back in, without the host having to do anything.
