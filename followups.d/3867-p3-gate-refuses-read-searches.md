---
origin: 3867
priority: P3
recorded: 2026-12-06
area: infra
severity: low
deferred: off-path — two fixes in #3867 each opened a way past the gate (a GET exemption, then a quote parser fooled by `\'`); the false refusal costs agents a retyped command, never the owner, so it waits for a fix proven against real bash
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3867
---

# The merge gate refuses read-only searches that mention "merged" next to a `[`

why now   — `gh api -X GET search/issues -f q="… is:merged …" --jq '.items[] | …'` is refused: the gate
            reads the `[` inside the single-quoted jq filter as a glob, and `-f` as a write flag. An
            agent has to move the command into a file. Seen three times on 2026-12-06.
tried     — #3867 tried (1) exempting all-GET segments: a method the shell supplies (`$A $B` =
            `-X PUT`) slipped a real PUT through; (2) a quote parser that ignores single-quoted text: an
            escaped `\'` opened a fake quote and hid `$N`. Both were regressions against origin/main and
            were removed before merge.
done when — a fix that fuzzes its reading against `bash` itself (generate commands, compare what bash
            expands with what the gate thinks it expands) lands with that fuzz as a test, and no
            write the origin/main gate refuses passes it.
