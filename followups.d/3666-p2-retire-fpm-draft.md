---
origin: 3666
priority: P2
recorded: 2026-12-07
area: engine
severity: low
swimlane: engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md
source: https://github.com/Laticent/lattice/pull/3918
deferred: large — 122 files cite spec/FPM.md by section, and each citation has to be mapped by hand to spec/FPM-1.0.md (the contract) or lib/plugins/README.md (the host's own API); it is a review of its own, not a slice of the spec PR
---

# Retire spec/FPM.md: repoint every citation, then delete it

why now   — The owner ratified FPM 1.0 on 2026-12-07 (#3918). spec/FPM.md, the 0.19 working draft, stays only because
            code comments, tests, decision notes and docs cite its sections (§3.3, §4.3, §10 and the rest). Two plugin
            documents side by side invite a reader to trust the wrong one.
where     — `grep -rln "spec/FPM\.md" .` outside node_modules and dist/ (122 files); dated decision notes keep their
            citations as written.
done when — every live citation points at spec/FPM-1.0.md (a contract rule) or lib/plugins/README.md (the built-in API),
            spec/FPM.md is deleted, and test/unit/spec/bcp14.test.js no longer lists it.
evidence  — the grep finds spec/FPM.md only in dated decision notes; build:check and the spec tests pass.
