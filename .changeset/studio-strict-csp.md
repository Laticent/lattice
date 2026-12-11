---
---

The Studio now runs under a strict content security policy, and its PDF, PowerPoint and Webpage exports, and Calco's PowerPoint demo, work under it.

The glyph subsetter's WOFF2 decoder builds code from strings, which the policy refuses on a page, so the PDF, the editable office files and the Webpage player now subset fonts in a same-origin worker. The Webpage export's prune opens the assembled player through a same-origin frame shell (`lattice-player-frame.html`), so the player's own per-deck script runs under its own policy instead of the page's. The on-device model runtimes are pinned to exact versions (transformers.js 4.3.2, web-llm 0.2.89, kokoro-js 1.2.1), and the policy admits exactly the package paths each was measured to load. `composeDeckPdf` now takes its subsetter from its host (`host.subsetter`); the CLI's bundle supplies it from `harfbuzzWasm` as before.
