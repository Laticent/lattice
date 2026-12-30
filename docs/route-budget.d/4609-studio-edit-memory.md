studio: +58
The Studio no longer keeps a whole past deck for each edit (#4609). Undo, the session and the vault copy the words they save instead of holding the deck they were cut from, and a few callbacks take their values from outside the render.
CI measured +40 for the copies (the shared editor chunk) and +18 for the callbacks (`StudioIsland`). Nothing to give back: the copies are one shared helper, and both parts are the fix.
