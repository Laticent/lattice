---
origin: 3696
priority: P3
recorded: 2026-11-30
area: website
severity: low
swimlane: docs/src/components/studio/read-aloud.ts
deferred: large — a new feature (recording, storage as user-owned audio, binding to a slide's say text, playback in Present and export), named by the owner as a future feature on 2026-11-30 (command center event 3df0e037-c96d-40c1-af5d-64414df83ab5)
source: https://github.com/Laticent/lattice/pull/3696
---
# Record your own narration, per slide

why now   — The owner's reasoning for #3696: generated narration (the TTS cache) and audio a person owns are distinct
            things that happen to share storage. The audio a person will own first is their own voice: record a
            slide's narration, keep it in the Library, and tie it to the slide's `@say{…}` text, so read-aloud and the
            export speak the recording instead of a synthesized voice.
where     — docs/src/components/studio/read-aloud.ts and narration-bake.ts (what speaks); the vault's
            `Library/Audio/` (where it is kept, beside but apart from the generated cache); SlideContext.tsx's say
            field (where it is tied to a slide).
done when — a person can record a slide's narration, see it under Media → Audio, and hear it in Present and in an
            exported deck in place of the generated voice.
evidence  — e2e of record, keep, present and export on chromium, webkit-phone and gecko; a real recording on a
            device, otherwise UNVERIFIED.
verify    — the read-aloud and export e2e, and the #34 arms.
