---
"@laticent/lattice": patch
---

The privacy page now lists everything that leaves your device, and who gets it, in one table. It covers cloud AI, where your keys are kept, gift links, on-device model downloads from third-party CDNs, the offline copy, pictures and videos in a deck, crash reports and feedback, OpenRouter's price list, and the desktop app's update check. It says that cloud AI also sends the slides and photos the assistant looks at, and that a crash report reaches GitHub when you click, before you post.

It used to cover only Live sessions and Google Drive. Each new section names its source: `docs/src/components/studio/ai/direct-providers.js` and `mastro-model.js` for the providers, `docs/src/lib/openrouter-key.js` for keys, `lib/core/gift-link.mjs` for gift links, `IMPORTED_RUNTIMES` in `docs/scripts/csp.mjs` for the downloads, and `docs/public/sw.js` for the offline copy. Refs #4111.
