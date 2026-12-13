---
origin: 4138
priority: P1
recorded: 2026-12-13
area: website
severity: high
swimlane: engineering/decisions/2026-09-24-lattice-studio-desktop.md
deferred: blocked — the owner makes the updater key pair and sends only the public half (❓ card on #4024)
source: https://github.com/Laticent/lattice/issues/4024#issuecomment-7677182883
---

# Put the owner's updater public key into the desktop app

why now   — tauri.conf.json carries the placeholder OWNER_PUBLIC_KEY_PENDING; `npm run version:from-tag`
            refuses to start a release until plugins.updater.pubkey holds the owner's key.
where     — desktop/src-tauri/tauri.conf.json plugins.updater.pubkey; the private half and its password go in
            the desktop-release environment secrets (TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD).
done when — `node desktop/scripts/version.mjs lattice-studio-desktop-v0.1.0` stamps without the placeholder error.
evidence  — the release workflow (D4) builds a signed AppImage and latest.json.
verify    — node --test test/unit/tools/desktop-version.test.js
