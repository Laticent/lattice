---
origin: 4681
priority: P3
recorded: 2026-12-28
area: docs
severity: low
swimlane: engineering/pipeline.md §4a
deferred: off-path — engineering docs, the requirements registry and a comment in the command-line tool; #4681 changes only the website and the README
source: https://github.com/Laticent/feybon/pull/4681
---

# Three stale statements about export output: two docs disagree, and a code comment claims a pixel match

why now   — the false "every format is pixel-identical" claim on /features/ and in the README
            matched a comment in `feybon.js`, and a fact-checker found two more statements beside
            it that the code no longer backs. A doc writer who trusts them repeats them.
where     — (1) `feybon.js` near line 1051: "so every format is byte-for-byte the same pixels". No
            test compares formats, and the PDF is not a picture. (2)
            `engineering/requirements/requirements.yml` NFR-REL-001 (published at
            docs/src/content/docs/reference/requirements.md) says a busy machine makes Chrome
            number a PDF's accessibility tags differently; `engineering/pipeline.md` §4a names one
            measured exception, a 4K deck's photo. The command line no longer prints its PDF with
            Chrome by default (§4a0), so the first may hold only for `--chrome-pdf` and the
            fallback. (3) `engineering/pipeline.md` §4a0 lists borders among what stays in the
            photo; `lib/core/pdf-compose/read-slide.mjs` draws solid borders as vectors.
done when — the comment says what the code does (the pictures come from the same Chromium layout
            the PDF is made from, and no test compares formats); the requirement and §4a name the
            same exceptions, checked against the code; §4a0's list matches `read-slide.mjs`.
evidence  — lib/export/pptx-export.js:1-5; engineering/gotchas/export.md, "A 4K deck's PDF changes
            bytes from run to run when the machine is busy"; lib/core/pdf-compose/read-slide.mjs:693-766.
verify    — a fact-checker confirms the three corrected statements; `npm run build:check` passes
            (the requirements page is generated).
