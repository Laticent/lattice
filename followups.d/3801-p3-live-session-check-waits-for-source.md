---
origin: 3801
priority: P3
recorded: 2026-12-04
area: infra
severity: low
swimlane: engineering/decisions/2026-10-06-studio-live-collaboration.md §8 (the on-demand live-session check)
deferred: off-path — found while driving #3801's public-relay evidence; the tool is not what #3801 changes, and each step after the join needs its own public-relay run to re-verify
source: https://github.com/Laticent/lattice/pull/3801
---

# The live-session check stops after the join: it waits for the Source editor, and the Studio opens in Compose

why now   — `node tools/live-session-check.mjs light --base http://127.0.0.1:4400/studio/` on 2026-12-04 got through the
            public-relay join (host live, lobby, knock, admitted and bound after 32 s, host→host udp), then failed:
            `locator.click: Timeout 30000ms exceeded` waiting for `.cm-content` (tools/live-session-check.mjs:131). Compose
            is the default editor since 2026-11-10 (compose-first), so the Source editor is not on screen. Every step after
            the join (typing, carets, undo, chat, removal, takeover) is unverified by this tool until it switches editor.
where     — tools/live-session-check.mjs, from line 131: open Source first (the `Source` mode button), or drive Compose.
done when — the check runs end to end on the public relays and its log is kept as the run's evidence.
evidence  — the 2026-12-04 run's log (the join steps above, then the timeout); #3801's PR body.
verify    — one full `live-session-check.mjs light` run.
