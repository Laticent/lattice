studio: +96

A Workspace restore holds the open editor's deck writes from the moment it writes decks until the reload, so a keystroke
in that window can no longer save the old deck over the restored one: the hold and its check in the store
(`holdShellWrites`, `shellWritesHeld`, studio-store.ts) and the one `writesStopped()` the shell's write guards read
(StudioIsland). CI measured +54 on 17c8a5b, +62 on 27da5e4 (after the rebase onto #4381) and +79 on 455e93e (studio-store
+51, StudioIsland +28, after #4405 landed on main): the same code, with gzip's chunk boundaries moving as main moves.
Rounded up to +96 so the next move on main does not fail the build again.
