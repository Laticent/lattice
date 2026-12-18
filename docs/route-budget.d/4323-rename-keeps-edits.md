studio: +2

The Library's "Use new name in decks" now hands the shell an updater, and the shell's `replaceDeckSource` runs it on
`sourceRef.current` (its latest text) instead of taking a finished string. That call is the fix: renaming the text from
before the checkpoint wait overwrote edits made during it (#4323). Nothing to give back that small without changing what
the shell does.
