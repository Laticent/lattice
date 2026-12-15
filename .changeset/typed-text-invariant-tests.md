---
---

Tests now hold the Studio to one promise: text you typed is never lost. Six end-to-end tests type a sentence, do one risky thing (reload, delete another deck, delete the open deck, switch decks before the save lands, edit in a second tab, run out of storage), and check the sentence is still in its deck and no other deck changed.

`docs/e2e/typed-text-invariant.spec.ts`, on the shipped storage vault, on desktop Chromium, Firefox and WebKit at a phone's size; tagged `@smoke` and `@phone-smoke`, so every pull request runs them. The persistent-profile fixture the vault specs need moves into `docs/e2e/vault-profile.ts`, which `deck-vault.spec.ts` now uses too.
