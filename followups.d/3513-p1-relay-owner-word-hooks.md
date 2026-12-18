---
origin: 3513
priority: P1
recorded: 2026-11-24
area: infra
severity: medium
swimlane: engineering/workflow/relay.md §Relay
deferred: blocked — the owner chose rules text now and the hook work after the 2026-11-29 usage reset
source: https://github.com/Laticent/lattice/pull/3513
---

# Make the command-center relay and the merge gate checkable by tools

why now   — #3513 lets the owner free branches (`release #N`) and answer decision cards in the
            command center, relayed to each session. Today the receiver checks the event by hand.
where     — .claude/hooks/owner-merge-gate.mjs; tools behind `npm run baton`.
status    — narrowed 2026-12-13 (backlog pass 3): item (2) is done: `tools/relay-word.js` and `baton take --relay`
            (`tools/baton.js:26`). Left: (1) no hook gates `release #N`, and (3) the merge gate still reads the
            whole transcript (`.claude/hooks/owner-merge-gate.mjs`, `readFileSync`).
done when — (1) a hook accepts `release #N` / `release all` only as the owner's typed turn right
            after a `🔓 Release digest`, as the merge gate does for `merge #N`;
            (2) done: `npm run baton -- take --relay` runs the checks (tools/relay-word.js);
            (3) the merge gate reads only the end of the transcript, so a 342 MB one (the old
            #2988 session) no longer breaks it.
evidence  — each with a failing arm: a desk brief tagged command-center, a synthetic turn, a hedge
            ("don't release #12 yet"), a replayed old release, `release all` with no digest, a
            huge transcript.
verify    — node --test on the hook and baton tests; one real relay end to end.
