---
---

In the Studio, reloading a tab whose deck is not the one you used last now shows that deck's text and slide shape at once, and keeps an edit typed just before the reload. Each tab now caches its own deck's text for its next reload, so another tab switching decks no longer leaves it waiting for storage, painting a 16:9 box for a square or portrait deck, or losing an edit whose save the reload cut off.

Each Studio tab's address now names the deck it shows (`https://feybon.studio/?deck=<id>`). After Safari on iPhone or iPad is closed and reopened, or reloads a tab in the background, each tab reopens its own deck in its own slide shape, instead of every tab opening the deck you used last. A bookmark reopens that deck. The id is a key stored only on your device, so the same address on another device opens the normal start.
