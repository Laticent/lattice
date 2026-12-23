studio: +9
A deck's purge now passes whether its kept text is the deck's own (`studio-store.ts` `purgeDeckDelete`), so the Trash
never gets a canonical stand-in written over a real file (#4489). The move's retry itself is in the lazy shelf code.
