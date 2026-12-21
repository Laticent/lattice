studio: +237
The open deck's local save moved out of StudioShell.tsx into its own hook (#4278) with no change in behavior. The bytes
are the module boundary: the hook's named inputs object, whose keys a minifier cannot shorten, plus two small stable
callbacks (`cancelAutosave`, the `liveShared` getter). Positional arguments would give most of it back at the cost of a
call site no one can read, so the bytes are declared instead.
