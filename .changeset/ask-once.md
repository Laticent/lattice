---
---

Sessions ask the owner each question once. A hook denies an `AskUserQuestion` dialog that repeats an earlier one, and asks a session to rewrite a reply that repeats an earlier question, unless a `changed:` line says what is new. Pending items stay on `/queue`.
