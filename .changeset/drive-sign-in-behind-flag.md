---
---

The Privacy page now says what Lattice keeps when you connect Google Drive: your name, a small copy of your photo, your account's Drive id and your Google email (used only so Google picks the same account next time, never shown), in this browser only, until you disconnect or 7 days pass without use. The Studio can sign in to Google Drive behind a tester's flag: the Library gets an account button with your name and photo, a Live session's "Your name" field starts with that name, and Disconnect cancels the sign-in at Google and deletes them. When the hour-long sign-in runs out, the button reads "Sync paused · tap to resume" and nothing pops up until you tap it. The sign-in is held in a separate background worker and never saved, and nothing is synced yet.
