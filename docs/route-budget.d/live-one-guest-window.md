# One guest window per live session (#4701)

studio: +1

The live-session code, which loads only when someone joins or starts a session, now shares a small timeout helper that has its own file. The Studio's startup code names the files that code needs, so its list likely grew by that name. No code moved into startup.
