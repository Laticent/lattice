---
origin: 3823
priority: P3
recorded: 2026-12-05
area: website
severity: low
swimlane: engineering/decisions/2026-06-14-read-aloud-kokoro.md (the on-device voice in Present)
deferred: off-path — found by #3823's card grader; #3823 changes only the pill's words, and this is the read's wait, which needs its own fix and evidence
source: https://github.com/Laticent/lattice/pull/3823
---

# An on-device voice's first read waits on OpenRouter's speech catalog, which has no timeout

why now   — A Present read waits for `Promise.all([prepareSelectedVoice(), normalizeVoiceSelection()])`
            (docs/src/components/studio/read-aloud.ts ~1205). `normalizeVoiceSelection` awaits `listTtsModels()`, the
            cached `fetch(OR_TTS_CATALOG_URL)` in docs/src/playground/voice-model.js ~132-156, which has no timeout. With
            the on-device voice already loaded but the catalog slow (over 2.5 s) or blackholed, the read gives up after
            PREPARE_WAIT_MS and reads captions: the grader logged `Captions | Loading voice… 42% | Heart · on-device |
            Captions` 5 of 5 (its scratch spec held the catalog). From the code, but unconfirmed: `stalledVoices` then keeps
            the voice, so later slides also skip the wait while the catalog hangs. An on-device voice should not depend on
            a cloud catalog to speak.
where     — read-aloud.ts `ready` (~1205) and voice-model.js `listTtsModels`: don't gate an on-device selection on the
            OpenRouter catalog, or bound the fetch.
done when — with the speech catalog held, a loaded on-device voice reads the first slide aloud, shown by an e2e test that
            holds `output_modalities=speech` (model-spine.spec.ts `playFirstRead({ holdSpeechCatalog: true })` does).
