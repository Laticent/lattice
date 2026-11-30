---
origin: 3581
priority: P2
recorded: 2026-11-27
area: website
severity: low
swimlane: docs/src/components/studio/Library.tsx
deferred: blocked — the owner keeps Media → Audio for audio a person owns, and there is none yet: generated narration is a cache, not Library audio (owner, 2026-11-30, command center event 3df0e037-c96d-40c1-af5d-64414df83ab5, on #3696). It waits on followups.d/3696-p3-record-own-narration-per-slide.md
source: https://github.com/Laticent/lattice/issues/3581
---
# Audio under the Library's Media section, for audio a person owns

why now   — Design §7 puts Audio beside Images and Videos under Media. Slice 2b (#3696) moved narration into the
            vault and first built Media → Audio listing those clips; the owner removed it before merge: generated
            narration (the read-aloud and export cache) and audio a person owns share storage but are different
            things, and Media → Audio is for the second. The first user-owned audio is narration recorded in one's
            own voice (followups.d/3696-p3-record-own-narration-per-slide.md).
where     — docs/src/components/studio/panel-shells.tsx `LIBRARY_KINDS.media`; Library.tsx. #3696's first version
            (AudioShelf.tsx, commit 240c97e9) is a starting point: play, delete, 100 rows at a time.
done when — Media's kind menu offers Audio, listing every clip a person owns with play and delete, and "All media"
            counts it. Generated narration stays out of it.
evidence  — e2e on chromium, webkit-phone and gecko; screenshots at 1440, 820 and 390.
verify    — the Library e2e and the #34 arms.
