---
origin: 4403
priority: P3
recorded: 2026-12-21
source: https://github.com/Laticent/lattice/pull/4403
area: website
severity: low
swimlane: engineering/decisions/2026-12-16-vocabulary-rename.md
deferred: blocked — the line's voice clip must be recorded again, which needs the paid speech service and the owner's word
---

# The Studio tour still says "preset" for the whole look

why now   — #4403 renames the deck key `preset:` to `theme:`. The tour line at
            docs/src/components/studio/tours/lines.ts:85 ("theme, preset, …") still names the old words, and its
            recorded clip must match the text (`lesson-voice.test.ts`), so the text cannot change alone.
where     — docs/src/components/studio/tours/lines.ts:85 and its voice clip.
done when — the line says "palette, theme, …" and its clip is recorded again to match.
evidence  — `lesson-voice.test.ts` green with the new text and clip.
verify    — tier 2: play the tour step in the Studio and hear the new words.
