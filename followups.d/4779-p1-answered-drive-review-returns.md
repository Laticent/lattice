---
origin: 4779
priority: P1
recorded: 2026-12-29
area: website
severity: medium
swimlane: engineering/decisions/2026-11-22-local-first-drive-storage.md
deferred: off-path — the Drive sync engine, found by a tests-only PR; a change there needs its own review
source: https://github.com/Laticent/feybon/pull/4779
---

# An answered Drive question comes back after a reload at the wrong moment

why now   — a deck edited in Google Drive makes the Studio ask which side to keep. Reload the page while that question's
            record is still uploading, answer it, and resume sync: the next time the deck opens, it asks again. No text
            is lost, and answering again changes nothing already put back.
where     — `docs/src/lib/drive-sync/engine.ts`. The record reaches Drive, and the reload comes before `store.put` notes
            it as this device's (`state.files`). The answer removes the local copy. The next `pull` finds a file in Drive
            that it does not know, and downloads it. Any other file uploaded and then removed here could come back the
            same way; that is not checked.
done when — a question answered on this device stays answered after such a reload, with an engine test that cuts the push
            off between the upload and `store.put`.
evidence  — on 2026-12-29, 10 runs in Chromium and Firefox: the record was not in Drive yet at the reload in 2, and both
            asked again; it was there in 8, and none did.
verify    — in `docs/e2e/drive-sync.spec.ts`, take the `syncedFiles` wait out of "a Drive review still open at a reload"
            and repeat it: it fails now and then today, and must not once this is fixed.
