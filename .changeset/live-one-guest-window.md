---
"@laticent/feybon": patch
---

Joining one live session from two windows of the same browser no longer writes every line twice.

Both windows saved the session into the same deck, and everyone in the session got the doubled lines. The second window now says the session is already open in another tab, and stays out of it.
