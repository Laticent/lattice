---
origin: 3908
priority: P3
recorded: 2026-12-06
area: infra
severity: low
swimlane: engineering/decisions/2026-07-11-biome-safe-fix-backlog.md
deferred: off-path — 48 sites in 43 files, some in exported bytes, each needing a semantic audit
source: https://github.com/Laticent/lattice/pull/3908
---

# Biome 2.4.16 reports 48 more `useOptionalChain` warnings

why now   — Biome 2.4.16 widens `complexity/useOptionalChain`: a full `biome check` over the
            same tree reports 125 warnings for the rule, against 77 on 2.4.15. No other rule or
            severity changed. They are warnings, so `npm run lint` and every gate stay green.
where     — the 48 new sites (path:line, measured 2026-12-06 on main ea91a4f plus the bump):
              docs/e2e/plugin-slots.spec.ts:101
              docs/src/components/studio/ComposeView.tsx:1447
              docs/src/components/studio/StudioShell.tsx:4616
              docs/src/components/studio/card-ink-sampler.ts:135
              docs/src/components/studio/chat-compact-run.ts:18
              docs/src/components/studio/editor-complete.ts:323
              docs/src/components/studio/flag-src.ts:10
              docs/src/components/studio/live/live-controller.ts:2272
              docs/src/components/studio/media-edit.ts:141
              docs/src/components/studio/media-exif.ts:120
              docs/src/components/studio/media-store.ts:376
              docs/src/components/studio/shipped-scenes.test.ts:49
              docs/src/lib/battuta/encode.ts:129
              docs/src/lib/battuta/position.ts:158
              docs/src/lib/filo/snapshot.ts:133
              docs/src/lib/filo/snapshot.ts:177
              docs/src/lib/ordito/sections.ts:368
              docs/src/lib/trama/pipeline.ts:346
              docs/src/playground/context-sources.js:421
              docs/src/playground/narration-store.js:61
              docs/src/playground/single-slide-render.ts:1579
              docs/src/playground/single-slide-render.ts:388
              docs/src/playground/slide-context.js:358
              lib/core/coda.js:180
              lib/core/flowchart-html.js:187
              lib/core/pdf-compose/read-slide.mjs:1147
              lib/core/pdf-compose/read-slide.mjs:2359
              lib/core/pdf-compose/write-pdf.mjs:138
              lib/core/prose-code.js:60
              lib/core/split-envelope.js:1588
              lib/export/player-prune.js:259
              lib/export/player-prune.js:635
              lib/forms/tile/progress/progress.transform.js:522
              lib/packages/fs.js:207
              lib/plugins/host-browser.mjs:417
              lib/plugins/mermaid/mermaid.hydrate.js:682
              lib/plugins/pills/pills.inline.js:245
              lib/runtime/index.js:898
              lib/palette/contrast.js:41
              lib/palette/contrast.js:75
              test/helpers/decks.js:302
              test/integration/export/draw-frame-mermaid.test.js:128
              test/integration/invariants/finish-canvas-matrix.test.js:289
              tools/audit-reading-size.js:136
              tools/build-gotchas-index.js:142
              tools/check-model-ids.mjs:58
              tools/queue-eject.js:55
              tools/relay-word.js:71
done when — each site is converted where `a && a.b` and `a?.b` agree for every value `a` can
            hold (they differ when `a` is `0`, `''` or `false`), or kept with a reason; the
            exported-byte sites (`lib/export`, `lib/runtime`, `lib/plugins/*`) go through export
            sign-off, as the 2026-07-11 pass did.
evidence  — `biome lint --only=complexity/useOptionalChain .` count before and after; golden-diff.
verify    — tier 1 checker on the conversions, as the 2026-07-11 pass had.
