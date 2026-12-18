studio: +200
Each tab now keeps its own open deck, so a deck switch in one tab can no longer make another tab's save erase a third
tab's saved edit (a live data loss). `studio-store` +194 gzip bytes, as CI measured on 4990e27: the tab's own record in
sessionStorage with its memory fallback, the deck this page booted on, and `openDeckId`, which the vault's live merge
reads. Nothing to give back: every byte is on the save path a new or reloaded tab runs at startup.
