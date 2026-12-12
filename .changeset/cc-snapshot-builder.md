---
---

`npm run cc:boot` now builds its snapshot from the session tools' saved results first, and refuses to print a board when a part is missing (a session page, the scheduled tasks, the open questions, or the summary of a session that is not working), naming the call that fills each gap. The command center no longer has to read its whole session history: it may stop at the first page where every session is archived, and the snapshot then asks for a direct read of each session it knows of that no page showed, so a long-running desk is never dropped; a PR whose session no longer exists shows as "holder gone" instead of blocking the boot.
