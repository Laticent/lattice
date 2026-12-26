---
"@laticent/feybon": major
---

The product is now called Feybon (#4223). Laticent stays the company. The package is `@laticent/feybon`, the commands are `feybon` and `fey`, and `npx @laticent/feybon` runs it without installing. A deck file is `.feybon` (`application/vnd.feybon+zip`) and its spec is `FEYBON-FILE-1.0`. Every class, attribute, CSS custom property, storage key and environment variable that carried the former name or its short prefixes now says `feybon` or `fey-`. No old name stays as an alias: a script, stylesheet or setting that names one must change.

- **Environment variables.** Rename each variable from the former prefix to `FEYBON_`: `FEYBON_HOME`, `FEYBON_PALETTE` and the rest.
- **Saved data does not move.** The CLI reads its home from `~/.feybon` (or `FEYBON_HOME`), so rename the old home folder to keep your approvals and installed packages. The desktop app opens `~/Documents/Feybon`, so rename the old vault folder to keep its decks. The web Studio stores its work under the new names too, and work saved there before the rename no longer shows. A workspace backup made before the rename restores once its `manifest.json` says `"format": "feybon-workspace/1"`; an asset package made before the rename does not import.
- **Plugin files.** A project lists its plugins in `feybon-plugins.json`, and a plugin's default bundle is `feybon-plugin.js`.
- **Plugins and lenses ask for approval again.** Their approval text opens with the product's name, so each plugin asks for consent once more, and each approved lens needs approving again.
- **Exports name Feybon.** A PDF names it as its creator and producer, and a PowerPoint or Office file as its company when the deck names none. A PDF, PowerPoint or project file saved before the rename carries the former name, so it does not reopen as a deck: render it again from its Markdown.
- **The finish texture** once named after the product is `weave`, shown as Weave in Finish Studio. A saved finish that names the old texture must say `weave`.
- **The plot fence.** A function plot draws only from a ```` ```functionplot ```` fence. The fence's pre-1.0 name
  renders as a plain code block, and `feybon lint` no longer reports it: rename the fence to `functionplot`.
