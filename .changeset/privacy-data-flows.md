---
"@laticent/lattice": patch
---

The privacy page now lists everything that leaves your device, and who gets it, in one table. It covers cloud AI, where your keys are kept, gift links, on-device model downloads from third-party CDNs, the offline copy, pictures and videos in a deck, and crash reports and feedback.

It used to cover only Live sessions and Google Drive. Each new section names its source: `docs/src/components/studio/ai/direct-providers.js` and `mastro-model.js` for the providers, `docs/src/lib/openrouter-key.js` for keys, `lib/core/gift-link.mjs` for gift links, `IMPORTED_RUNTIMES` in `docs/scripts/csp.mjs` for the downloads, and `docs/public/sw.js` for the offline copy. Refs #4111.
