---
origin: 4681
priority: P3
recorded: 2026-12-28
area: docs
severity: low
swimlane: engineering/pipeline.md §4a
deferred: off-path — the requirements registry and an engineering doc's section on reproducible bytes; #4681 changes neither, and settling it needs a measurement under load
source: https://github.com/Laticent/feybon/pull/4681
---

# The requirements registry and the pipeline doc name different busy-machine exceptions for a reproducible PDF

why now   — /features/ now says "On a busy machine a few bytes can differ", and the two records
            behind that sentence disagree on which bytes. A doc writer who trusts either one
            repeats it.
where     — `engineering/requirements/requirements.yml` NFR-REL-001 (published at
            docs/src/content/docs/reference/requirements.md) says a busy machine makes Chrome
            number a PDF's accessibility tags differently. `engineering/pipeline.md` §4a names one
            measured exception, a 4K deck's photo. The command line no longer prints its PDF with
            Chrome by default (§4a0), so the first may hold only for `--chrome-pdf` and the
            fallback.
done when — the requirement and §4a name the same exceptions, each measured on the path it
            names (the shared writer, `--chrome-pdf`, the fallback) under load.
evidence  — engineering/gotchas/export.md, "A 4K deck's PDF changes bytes from run to run when the
            machine is busy"; test/integration/export/pdf-reproducible.test.js.
verify    — a fact-checker confirms both statements; `npm run build:check` passes (the
            requirements page is generated).
