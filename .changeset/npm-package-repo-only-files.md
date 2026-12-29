---
"@laticent/feybon": patch
---

The npm package is smaller: it no longer carries files that only Feybon's website and kits are built from. Gone are the ui kit's demo site (`dist/ui-kit/site/`), the VS Code and Marp source sheets (`dist/feybon-vscode*.css`, `dist/feybon-marp-min.*`) and the website's preview runtime (`dist/feybon-runtime-preview-min.js`, `dist/feybon-glow-bake-min.js`). The ui kit itself is still there, in `dist/ui-kit/ui/`. No import path changes, and every export format works as before.
