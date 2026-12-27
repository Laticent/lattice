studio: +100
The Studio's deck store now remembers the text a tab opened for a built-in deck nothing had saved, so two tabs on that deck merge instead of one deleting the other's words (#4603). The store loads at startup because a save can happen before anything lazy has loaded, so the record has to live there.
CI measured +57 before the last refactor, and a local build of the final code measured +83 for the store's file, so this figure is a ceiling, not a measurement. Nothing to give back: the record is one map and the few lines that keep it.
