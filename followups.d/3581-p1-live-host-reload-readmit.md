---
origin: 3581
priority: P1
recorded: 2026-12-14
area: website
severity: high
swimlane: docs/src/components/studio/live/live-controller.ts
deferred: off-path — found while proving the Live relay fix; reproduced with no content security policy, so it is a Live defect, not the policy's. Reported to the command center as a 🧱 for an owner.
source: https://github.com/Laticent/lattice/issues/3581
---
# Live: after the host reloads, members are not let back in on their own

Found 2026-12-14 while proving the relay fix (`2026-12-11-studio-csp.md` §8) with `tools/live-session-check.mjs`.

**What happens.** Host and two guests in a session. The host reloads the page. The session resumes, but the second
guest shows as "1 waiting" in the host's pill (`Live session with nobody else yet; 1 waiting`) and has to be admitted
again; the script expects them back in without a knock (`host reloaded and the session resumed with Chen in`). After
a manual admit the script runs on, and the next step, the heir badge (`[data-live-heir]`) during a host network drop,
never appears within 30 s. A GUEST that reloads does rejoin without a knock.

**Reproduced** on this branch's built site and on the dev server (`npm run dev`, no policy), identically, 2026-12-14.
Live could not connect anyone on the built site from 2026-12-12 to this fix, so the last time this path passed is
unknown; `live-controller.ts` changed on 2026-12-12 in #4035 (the Drive sign-in's name prefill) and #4055.

**Next.** Bisect on the dev server with `tools/live-session-check.mjs` (it now switches each page to the Markdown
editor itself), fix at the root, and give the host-reload path an e2e: `filo-live.spec.ts` has no host reload.

done when — `node tools/live-session-check.mjs light` against a built Studio runs past "host reloaded and the session
            resumed with Chen in" and the heir step with no manual admit, and an e2e holds the host-reload path.
