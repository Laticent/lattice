---
"@laticent/feybon": patch
---

The npm package is about 11 MB smaller to download. `dist/feybon.js` and `dist/feybon-runtime.js` no longer carry an inline source map, which was most of each file. The code in them is unchanged and still readable: function names are kept, and a comment names the source file each part came from.

If you run the command with Node's `--enable-source-maps`, a stack trace now shows positions in `dist/feybon.js` instead of the original files. Traces without that flag are the same as before.
