studio: +8
No startup code changed. The export code this PR edits loads only when an export starts. Its files have new hashed names, and the startup chunks that link to them compress a few bytes differently: CI measured +3, spread over four chunks at -2 to +2. Declared with 5 bytes of headroom, because every rebuild moves the hashes again.
