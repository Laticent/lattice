studio: +135

The Live start card's default name (storage slice 5, ruling 14): when the person never typed a name, `storedLiveName()`
falls back to the connected Google account's name, and `saveName` does not save that default, so Disconnect leaves no
copy of it. `live-store.ts` reads the account record inline (`driveAccountName`, two keys and one guarded JSON read)
rather than importing `drive-auth/account-store`: that import split the module into a chunk of its own, and its preload
hint put the Studio page over its HTML ceiling, which has 0.5 KB left. The read is already the smallest form that keeps
the record's version and length checks.
