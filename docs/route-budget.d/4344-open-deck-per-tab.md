studio: +260
Each tab now keeps its own open deck, so a deck switch in one tab can no longer make another tab's save erase a third
tab's saved edit (a live data loss). `studio-store` +233 gzip bytes, as CI measured on f7f90ae, and a few more from
67ddadb's clear-all line: the tab's own record in sessionStorage with its memory fallback, the deck this page booted
on (cleared when that deck is deleted or every deck is cleared), and `openDeckId`, which the vault's live merge reads.
Nothing to give back: every byte is on the save path a new or reloaded tab runs at startup.
