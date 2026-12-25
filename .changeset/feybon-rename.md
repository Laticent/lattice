---
"@laticent/feybon": major
---

The product is now called Feybon (#4223). Laticent stays the company. The package is `@laticent/feybon`, the commands are `feybon` and `fey`, and `npx @laticent/feybon` runs it without installing. A deck file is `.feybon` (`application/vnd.feybon+zip`) and its spec is `FEYBON-FILE-1.0`. Every class, attribute, CSS custom property, storage key and environment variable that carried the former name or its short prefixes now says `feybon` or `fey-`. No old name stays as an alias: a script, stylesheet or setting that names one must change.

- **Environment variables.** Rename each variable from the former prefix to `FEYBON_`: `FEYBON_HOME`, `FEYBON_PALETTE` and the rest.
- **Saved data does not move.** The CLI reads its home from `~/.feybon` (or `FEYBON_HOME`), so rename the old home folder to keep your approvals and installed packages. The desktop app opens `~/Documents/Feybon`, so rename the old vault folder to keep its decks. The web Studio stores its work under the new names too, and work saved there before the rename no longer shows.
- **Plugins and lenses ask for approval again.** Their approval text opens with the product's name, so each plugin asks for consent once more, and each approved lens needs approving again.
- **Exports name Feybon.** A PDF names it as its creator and producer, and a PowerPoint or Office file as its company when the deck names none. A PDF or PowerPoint file exported before the rename carries the former deck name, so Open as deck does not reopen it; open its `.feybon` instead.
- **The finish texture** once named after the product is `weave`, shown as Weave in Finish Studio. A saved finish that names the old texture must say `weave`.
