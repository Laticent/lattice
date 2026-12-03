---
origin: 3649
priority: P2
recorded: 2026-11-29
area: infra
severity: medium
deferred: off-path — #3649 changes no render input; the drift shows on a clean `main` worktree too
swimlane: engineering/decisions/2026-11-16-blessing-invariants-attribution.md
source: https://github.com/Laticent/lattice/pull/3649
---

# `npm run regress` drifts past the documented host band in the cloud sandbox

why now   — On 2026-11-29 a full `npm run regress` in the cloud sandbox drifted on 99 goldens. The worst was 1.57%
            (`examples/plugin-sandbox-tour`, `examples/plugin-system-phase-b`). The documented host band is
            0.10–0.30% (`tools/regression-gate.mjs:22-26`). The run also hit `wait-for.sh`'s 3600s cap before it
            covered the whole corpus. A clean `origin/main` worktree drifted the same way on `plugin-system-phase-b`.
            Host: Chrome for Testing 158.0.8127.36, Intel Xeon @ 2.30GHz, 4 cores. `--control` could not run because
            the clone is shallow.
where     — `tools/regression-gate.mjs` (the band and `--control`), the deck goldens.
done when — either the band is re-measured for this sandbox and `--control` works on a shallow clone, or `main`'s
            unblessed drift is found and blessed; and a full regress fits its cap.
evidence  — a regress run here that is green, or whose drift `--control` explains.
verify    — `git fetch --unshallow && node tools/regression-gate.mjs --only examples/plugin-system-phase-b --control`.
