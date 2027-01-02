---
"@laticent/feybon": patch
---

Two tabs on one deck no longer lose or double each other's text. Each page now keeps what you typed in the browser at once, before it reaches the deck's file, so a tab that is closed or put to sleep in the middle of a save keeps its last words, and the next page that opens the deck puts them in. A new deck typed in from two tabs in its first seconds keeps the lines of both. When two tabs type in the same line at the same moment, the line has the words of both, once. When the same change comes to both tabs, as with one live session open twice, it is there once. When they change neighboring lines, each line stays where you put it.

In a live session, a guest who reloads right after typing in a second tab keeps that line (#4710), and a guest who may only view keeps what they type in their own copy of the deck. A slide that a co-editor's Undo brings back just after a guest reloads is in the deck once (#4884), and so is a word that came in while the guest's page stood still. When your typing can't go into the session, it goes into a deck of its own, and that deck now keeps its last letters when you reload or close the tab at once. If the browser has no room left to keep them, the Studio says so.
