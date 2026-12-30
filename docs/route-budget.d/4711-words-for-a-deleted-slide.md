studio: +880
Words typed for a deleted slide are kept in this browser, and the Studio says so when a deck opens with some waiting. That check
has to run at startup: about 700 bytes gzipped, measured (the reader in waiting-words.ts and the notice in StudioShell.tsx), and
the rest is for how gzip drifts as main moves. The fields and buttons load with the slide panel, not at startup.
