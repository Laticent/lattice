---
---

The Studio's crash recorder is now an error log you can copy. Settings → Advanced → Error log keeps the same switch, off by default, and a new **Copy log** button puts every recorded session's errors on your clipboard as plain text, including sessions that closed cleanly. Nothing is sent anywhere; you choose where the log goes. The Privacy page says so.

`formatErrorLog` in `docs/src/lib/crash-sentinel.ts` builds the text from the records this device already keeps; `WorkspaceSheet.tsx` adds the button and the error-log wording.
