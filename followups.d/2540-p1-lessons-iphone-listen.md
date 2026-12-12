---
origin: 2540
priority: P1
recorded: 2026-10-05
area: website
severity: medium
swimlane: engineering/decisions/2026-10-05-studio-lessons.md
source: https://github.com/Laticent/lattice/pull/2540
---

# On a real iPhone, a deep-linked lesson speaks after the first tap, and the @webkit-phone lessons tests pass

why now   — #2540 verified the voice on the real Studio in Chromium (desktop and 390px, audio captured)
            but iOS Safari is out of the sandbox's reach. The gesture unlock is the iOS-specific risk.
where     — docs/src/components/studio/use-studio-lesson.ts (§THE VOICE), lessons/lesson-voice.ts;
            docs/e2e/lessons.spec.ts `@webkit-phone` through the nightly workflow's `spec` input.
status    — narrowed 2026-12-12 (backlog pass 2): open issue #2843 owns the real-iPhone voice pass,
            including "a lesson started from search speaks". This note keeps the two checks #2843 does not list.
done when — on an iPhone, a deep-linked lesson (`/studio/?lesson=export-pdf`) speaks after the first tap;
            the @webkit-phone lessons tests pass. The rest of the device pass is #2843's.
evidence  — a screen recording with sound from the phone; the nightly run link.
verify    — on-device.
