---
---

The Chat's Actions button now hints "Or type / in the box". A screen reader no longer hears "Actions" twice, once as the name and again at the start of the hint. The Library's loading frame now draws the Deleted button beside Backup and restore, so the header row stays put when the Library finishes loading.

`components/studio/SlashMenu.tsx` (the `title` on the `/` button, #4258); `components/studio/panel-shells.tsx` (`LibraryShell` matches the Library header that #4236 changed).
