studio: +880
playground: +40
home: +40
components: +40
getting-started: +40
Words typed for a deleted slide are kept in this browser, and the Studio says so when a deck opens with some waiting. That check
has to run at startup: about 700 bytes gzipped, measured (the reader in waiting-words.ts and the notice in StudioShell.tsx), and
the rest is for how gzip drifts as main moves. The fields and buttons load with the slide panel, not at startup.
Every page carries 9 bytes more, measured: its diagnostics list what this browser stores, and that list has one more name in it.
