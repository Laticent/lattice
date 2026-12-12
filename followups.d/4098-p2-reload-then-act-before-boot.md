---
origin: 4098
priority: P2
recorded: 2026-12-12
area: website
severity: medium
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
source: https://github.com/Laticent/lattice/pull/4098
deferred: off-path — 44 other spec files, none on this red test's path; each needs its own read and its own #34 repeat evidence
---

# Specs that reload the Studio and act before it boots

```text
  P2 · [no ticket] after page.reload(), wait for the Studio (waitForStudioPaint) before the next click
       why now   — #4098 found chat-connect-resume clicking Toggle Chat right after page.reload().
                   reload() returns at the load event, seconds before the island hydrates; under
                   load the click landed mid-boot and timed out at 15 s (F3). These files also call
                   page.reload() and never call waitForStudioPaint or waitReady. Some wait in their
                   own way (first-pane polls the shell's frames; playground specs are not the
                   Studio), so read each before changing it.
       done when — each file either waits for its surface after every reload, or is noted as
                   already waiting on its own signal; a changed spec ships its own #34 evidence
```

Candidates (grep: a `page.reload(` and no `waitForStudioPaint` / `waitReady` in the file):

- `docs/e2e/chat-modes-create-deck.spec.ts`
- `docs/e2e/chat-photos.spec.ts`
- `docs/e2e/chat-transparency.spec.ts`
- `docs/e2e/checkpoint-storage.spec.ts`
- `docs/e2e/compose-pill-editor.spec.ts`
- `docs/e2e/compose-stress.spec.ts`
- `docs/e2e/deck-drop-import.spec.ts`
- `docs/e2e/decline-screen.spec.ts`
- `docs/e2e/device-tier.spec.ts`
- `docs/e2e/diagnostics-overlay.spec.ts`
- `docs/e2e/first-pane.spec.ts`
- `docs/e2e/image-card-register.spec.ts`
- `docs/e2e/key-store-fault.spec.ts`
- `docs/e2e/library-image-metadata.spec.ts`
- `docs/e2e/library-images-durability.spec.ts`
- `docs/e2e/library-refdoc-binary.spec.ts`
- `docs/e2e/library-single-import.spec.ts`
- `docs/e2e/model-spine.spec.ts`
- `docs/e2e/narration-vault.spec.ts`
- `docs/e2e/old-browser.spec.ts`
- `docs/e2e/openrouter-activation.spec.ts`
- `docs/e2e/photo-contrast-coach.spec.ts`
- `docs/e2e/playground-map.spec.ts`
- `docs/e2e/playground-paint.spec.ts`
- `docs/e2e/playground-state.spec.ts`
- `docs/e2e/playground-stress.spec.ts`
- `docs/e2e/playground-tab-switch.spec.ts`
- `docs/e2e/plugin-address-attack.spec.ts`
- `docs/e2e/plugin-fence-ui.spec.ts`
- `docs/e2e/plugin-slots.spec.ts`
- `docs/e2e/pwa.spec.ts`
- `docs/e2e/share-saved-packages.spec.ts`
- `docs/e2e/split.spec.ts`
- `docs/e2e/studio-chat-storage.spec.ts`
- `docs/e2e/studio-dock-sizing.spec.ts`
- `docs/e2e/studio-instant-shell.spec.ts`
- `docs/e2e/studio-map.spec.ts`
- `docs/e2e/studio-read-wide-diagram.spec.ts`
- `docs/e2e/studio-saved-slide.spec.ts`
- `docs/e2e/system-panel.spec.ts`
- `docs/e2e/vault.spec.ts`
- `docs/e2e/web-images.spec.ts`
- `docs/e2e/workspace-api-key.spec.ts`
- `docs/e2e/workspace.spec.ts`
