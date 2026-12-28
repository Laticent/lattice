### Declared before it starts: one iPhone Simulator run on `27bea25f6` (claims 1, 3, 6 and 7)

_This replaces the version for claim 7 alone, which was never run. The independent checker wrote the rule; the one change since is marked in D._

**What counts as clean.** Each case starts from empty storage. "Whole" means `Decks/<id>.md`, read from the vault, is letter for letter the expected text, and the editor shows each expected word exactly once, within 20 seconds.

**A. Ordinary use (claim 6), twice upright and twice turned.** Save, close, reopen, reload, delete, Undo, type again, reopen: whole after each step. After Delete the deck is off the list; after Undo it is back under the same id.
- Turned: a word is typed and the phone turned at once. Its save is held back until the phone has turned, and the word then reaches the vault while the phone is sideways; the slide shows the deck before and after a sideways reload; switching deck and back sideways shows the right deck.
- Upright: the deck is also restored from Deleted after its Undo notice has gone, and is whole.

**B. Files that need each other (claim 1), once upright and once turned.** The files are planted, not typed, and the three windows that wrote them count as still open. The deck is whole after the first save and after a reload. Turned: it is first opened sideways, then turned back and saved.

**C. A deck already cut short (claim 3), once upright and once turned, as in B.** After one save every line is back once, beside the line typed since the cut. A second save doesn't bring them back again.

**D. Three tabs (claim 1), once.** On B's files, three tabs open one after another, each once the last has saved, and each saves for the first time. Whole after every save, and at the end in all three. _Changed: the checker asked for two tabs typing in turn and a third after them. On a phone that loses the first tab's word on `main` too (22 of 24 on `main`, 21 of 23 here, WebKit on Linux), so it isn't new here (probably #4618)._

**E. Drive sync (claim 7), once upright and once turned, against a stand-in for Drive.** Two sites on the phone are the two devices. An edit on each side reaches the other once. Turned: one device's requests to the stand-in wait until the phone has turned, and its edit then goes up while the phone is sideways. With 66 update files planted (33 edits), tidying up leaves fewer files and the same text.

**Control:** case B on `main` (`63d3d816b`), once. The deck must open whole, and its first save must drop all 11 lines and keep the word just typed. If it doesn't, claim 1 isn't proven here, whatever the branch did.

**Clean, claim by claim:** a claim passes only if all its cases pass, plus the control for claim 1. A case that fails, runs out of time or doesn't turn is not a pass. The run is clean only if all four claims pass.

**Repeats:** none after a case's first edit or planted file. If the phone or the site never starts, the whole run may be repeated once. Both are posted.

**Limits**
- Letters and presses come from a script, so the on-screen keyboard and real touches are not tested. ⌘K sideways stands for a hardware keyboard.
- A phone held sideways has no editor, by design, so nobody can type there.
- Two windows visible at once isn't possible on an iPhone. Nobody types in turn in two windows here: B, C and D start from the files that leaves behind.
- Restoring from Deleted is tried upright only.
- For Drive sync, the server changes Google's addresses in two built files so they point at the stand-in. Everything else is as built.
- The script waits for a deck's real text before typing. Typing sooner can replace the whole deck, on `main` too (#4725).
- A real iPhone, a real iPad and Google Drive itself stay UNVERIFIED.

**Artifact:** the run link, every CASE line, and screenshots sideways, after Delete and at the end of each case.

