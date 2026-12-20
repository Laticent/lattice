studio: +62

A Workspace restore holds the open editor's deck writes from the moment it writes decks until the reload, so a keystroke
in that window can no longer save the old deck over the restored one: the hold and its check in the store
(`holdShellWrites`, `shellWritesHeld`, studio-store.ts, +51 gzip bytes) and the one `writesStopped()` the shell's write
guards read (StudioIsland, +11). Measured by CI on 27da5e4, after the rebase onto #4381.
