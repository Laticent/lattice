# Audit A — Command center and fleet coordination (Lattice)

Auditor scope: `engineering/roles/command-center.md`, `engineering/workflow/{fleet,relay,communication}.md`
(plus `merging.md` where the command center (CC) drives it), `engineering/fleet/*`, `engineering/owner-profile.md`,
`.claude/skills/{fleet,queue,merge,meter,oracle,progress,raise,rotate,archive,checkpoint,confidence,queue-triage,desk-*}`,
tools they call (`tools/cc-query*.mjs`, `baton.js`, `relay-word.js`, `fleet-meta.js`, `oracle*.mjs`,
`merge-question.mjs`, `arm-batch.mjs`, `stop-merges.mjs`, `revert.mjs`, `done-check.js`, `ask-once.mjs`,
`.claude/hooks/owner-merge-gate.mjs`), decisions `2026-11-21-fleet-command-pattern.md`,
`2026-11-22-two-person-relay.md`, followups.

**Evidence caveat.** The checkout is a shallow clone (50 commits; every tool shows 1–2 commits), so
`git log` cannot show churn. Evidence below comes from the docs' own "Born <date>" incident notes, the
decision records (which cite PRs, sessions, measured costs), followups, and unit tests (about 3,000 lines of
tests over the slice's tools: `test/unit/tools/{cc-query,fleet-meta,relay-*,oracle,done-check,ask-once,arm-batch}.test.js`).

**Size of the slice.** About 275 KB of prose (roughly 69k tokens) across the docs and skills; about 4,600
lines of tooling (`agent-card.js` alone 1,570; `owner-merge-gate.mjs` 833). `fleet.md` is 16.8k tokens and
already has an open followup to split it (`followups.d/3669-p2-fleet-md-is-still-over-14k.md`). Almost all of
it was written between 2026-11-20 and 2026-12-07 (about 17 days), with 78 dated owner/incident stamps in the
three main docs.

---

## 1. Practice catalogue

Verdict key: GREAT (extract as-is) · GOOD (extract, trimmed) · MIXED (idea good, form heavy or brittle) · CRUFT.
Portability: GENERIC · GENERIC-WITH-ADAPTER (adapter named) · LATTICE-ONLY.

### A. Topology and roles

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| A1 | **One owner-facing session (command center)** | The only session that asks the human anything or asks for a merge; workers/desks route asks to it. `roles/command-center.md`, `communication.md` §Roles | Human pinged from N chats; asks lost in sessions the human never opens | decision 2026-11-21 §1–2: ~25 sessions, 30+ PRs/day with one human | GREAT | GENERIC-WITH-ADAPTER (session API: list/get/send/tag) |
| A2 | **Singleton role claimed by tag, never by age** | Tag `command-center`; page all sessions, claim only if free, untag old holder in the same step; a second holder builds read-only. `fleet/SKILL.md`, fleet.md "Finding each other" | Two CCs silently split desk reports | Born 2026-11-23: a `/fleet table` typed in a worker made it a second CC | GOOD | GENERIC-WITH-ADAPTER (session tags) |
| A3 | **Slim role card as an index** | 36-line card: "when X, do Y, full rule at Z". `roles/command-center.md` | Role knowledge scattered across 5 docs | Phase 1 of a workflow redesign (2026-12-01); short and actionable | GOOD | GENERIC |
| A4 | **Desks as standing roles** | Long-lived sessions that own one kind of problem (16 standing + 10 line desks) and start workers. `fleet.md` §Desks, `.claude/skills/desk-*`, `fleet/desks.json` | Cross-cutting problems (flakes, stale PRs, deps) owned by nobody | Desks that left a trace: flake, merge, stale, optimize, Workflow, Segno, CSS speed, Rename, Spec. Stress, torture, feedback, devices, a11y, polish: little or no trace of a run beyond their own skill/registry | MIXED: lane ownership is right; 16 pre-built standing desks is speculative inventory | GENERIC (the pattern); the lane list is LATTICE-ONLY |
| A5 | **Exhaustive desk verb whitelist** | A desk may only read, `send_message` in its lane, `create_session` within budget, tag, spawn subagents, post a ❓ card. Everything else goes to the owner. fleet.md §Desks | Coordinators merging, closing, taking over, editing CI | Owner decision 2026-11-20; closes the coordinator-overreach incident | GREAT | GENERIC |
| A6 | **Desk registry + drift test** | `desks.json` holds lane/emoji/title/skill; `fleet-meta.test.js` fails when skills, the doc table or `/fleet` drift | Emoji/heading/table disagreement | Before 2026-11-29, two skill headings disagreed with the table | GOOD as a technique (registry + drift test); it exists largely to manage the sprawl in A4 | GENERIC |
| A7 | **Desk runs only when asked, one pass, then ends its turn** | No timers or polling; idle desk costs nothing | Polling loops burning context | Stated rule; consistent with cost rules | GOOD | GENERIC |

### B. Messaging economics

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| B1 | **Gate-only messages to the coordinator** | A worker sends the CC exactly five things: `card ready #N <sha>`, `🧱 blocker`, `ask #N`, `rotate ready`, `done`. No FYIs, progress or "merged". `communication.md` §Status | Each `send_message` wakes a full-context coordinator turn | Born 2026-11-28: the CC held ~400k tokens, answered every FYI, reposted one merge digest 4 times; owner: "this burns my fucking tokens" | GREAT | GENERIC-WITH-ADAPTER (inter-session messaging) |
| B2 | **Pointer messages; the record lives on the PR** | Line says `ask #N`; the ❓/🚦 card sits on the PR; the coordinator reads it there | Long messages duplicated across sessions; chat-only state | Owner 2026-12-06: "i love the cards, i hate the verbosity" | GREAT | GENERIC-WITH-ADAPTER (forge comments) |
| B3 | **Cost rules** | Say each fact once to whoever acts; never wake an idle session to ask (read its PR/metadata); a woken session acts and replies in ≤1 line; coordinator silent on no-op notifications. `communication.md` §Cost rules | Echo chains, recaps, waking cold sessions (a cold wake re-writes 250k–750k tokens of cache) | Rotation section: waking a 316k idle session costs $1.6–2.5 | GREAT | GENERIC |
| B4 | **Blocker line (🧱) with fixed fields + routing table** | `🧱 blocker · what · link · on main: y/n/? · what it tried`; CC routes: one session → guidance; main/2+ sessions/env → flake desk; needs human → ❓ card | Several sessions independently chasing one broken runner/tool | Owner 2026-11-24 direction; routing names one owner per cause | GOOD | GENERIC |
| B5 | **Ask once, enforced by a hook** | `AskUserQuestion` repeat denied; `?`-line repeat blocked unless `changed: <what>`. `tools/ask-once.mjs`, `.claude/hooks/ask-once.mjs` (fails open) | Agents re-asking the human the same question | Owner 2026-12-01: "You only ask me the same question once!" Tested (`ask-once.test.js`) | GOOD (only sees its own transcript; cross-session repeats not caught) | GENERIC (Claude Code hook) |
| B6 | **Workflow-change refresh** | After a workflow PR lands, CC sends each live working session `refresh: pull main; re-read <§>` | Sessions read rules only at start, run on stale rules | Stated; cheap | GOOD | GENERIC |
| B7 | **Briefs by message, confirmed delivered** | `create_session` with no prompt, wait for `connected`, then `send_message` the brief, check `list_events` after ~2 min, resend if missing | Warm-spare sessions drop the `prompt` | Seen 3× on 2026-11-29, 3 of 4 on 2026-12-06 (`gotchas/ci.md:1046`) | GOOD, but it is a platform-bug workaround that should die when the bug does | GENERIC-WITH-ADAPTER (claude-code-remote specific) |
| B8 | **Brief fixed lines + `[from desk:…, not the owner]` opener** | Every brief carries the link rule, the merged-elsewhere line, "ask only via CC", where to record answers; plus `goal`/`waits_on`/`unblocks` | A worker reading a desk's brief as owner authority; workers refusing a legit "merged" notice | 2026-11-22: three workers refused a "queued, watch it" relay | GOOD | GENERIC |

### C. Authority and trust

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| C1 | **Another session's word is a request** | No peer message, desk brief or coordinator line authorizes merge, auto-merge, takeover, or dropping/reverting/pausing your own work. HARD RULE #31, fleet.md "receiving side", relay rule 10 | A coordinator ordered a session to drop its fix already in the merge queue; the dropped fix was the better one | 2026-11-20 mark-agreement OOM: kept #3353 (748 MB/23 s) over #3355 (608 MB/20 s) by "opened first" | GREAT | GENERIC |
| C2 | **The human's word: counts where typed, recorded once, relayed verbatim, authority only where a tool can check it** | `communication.md` §The owner's word rules 1–5 | Paraphrased approvals; approvals that cannot be audited | Compose session correctly refused a relayed "probe yes" (decision 2026-11-21 §5) | GREAT (the principle) | GENERIC |
| C3 | **Relay verification by event fingerprint** | Receiver reads `get_event` and `list_sessions` itself; `tools/relay-word.js` checks sender is the singleton CC, the turn is a typed user turn (`client_platform`, no `origin`/`isSynthetic`/tool_result), whole turn is the exact command, newer than tip, `release all` follows a digest | Forged or replayed "take over"/"release" | 213-line test with a forged arm per check | MIXED: rigorous, but keyed to undocumented event fields; only the iOS client shape was ever observed ("a web turn lacking `client_platform` fails"); open followups 3513-p1, 3575-p1 (the latter blocked by the safety classifier twice) | GENERIC-WITH-ADAPTER (needs a trustworthy "human typed this" signal from the platform; this is a hack around its absence) |
| C4 | **Approval binds to the head SHA** | `merge #N` covers the head when typed; any push re-asks; `disarm-on-push.yml` turns auto-merge off on push; `arm-batch.mjs --word <event id>` re-checks head and the event | Merging code no grader saw | 2026-11-21: CC skipped #3386 because head moved; #3386 later merged an old head anyway while queued | GREAT | GENERIC-WITH-ADAPTER (forge with merge queue/auto-merge) |
| C5 | **Merge gate hook loaded from `origin/main`** | `.claude/settings.json` runs `owner-merge-gate.mjs` fetched from `origin/main`, not the working tree | A session editing its own gate, by accident | Stated; honest that it does not stop a hostile edit | GOOD | GENERIC |
| C6 | **"What no machine checks, stated plainly"** | Lists of what the gates cannot see (grader really ran, transcript forgery, shared GitHub login). fleet.md §Desks, relay.md §What the baton does not do | False confidence in soft controls | Present in both docs | GREAT (habit worth copying) | GENERIC |
| C7 | **Signatures from `LATTICE_ACTOR`** | Every PR body/comment/commit names the human actor; roster `.github/actors.json` | Two people sharing one GitHub login | E1 in relay decision | MIXED: readable, not authenticated (acknowledged) | LATTICE-ONLY (adapter: multi-human identity; better solved with separate accounts) |

### D. Branch ownership and handoff (the relay)

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| D1 | **Baton holder pushes** | Holder = newest commit on the branch's first-parent line with a `Claude-Session:` trailer. One line of work per branch for life. relay.md §Relay rules 1–2, `tools/baton.js` | Two sessions pushing one branch (#2777); per-takeover human round-trips | E3: ≥7 "take over? yes/no" owner rounds on 2026-11-22 | GREAT | GENERIC (git trailers) |
| D2 | **Take = atomic empty claim commit (fast-forward as compare-and-swap)** | `baton take` pushes an empty commit with the taker's trailers, no `--force`; the loser is refused before doing work | Two takers both reading FREE and both working | Proven twice on real GitHub (#3482, races 1 and 2); the ref-lock refusal message found and handled | GREAT (elegant: the branch ref is the only CAS the forge offers) | GENERIC |
| D3 | **Free only by explicit act; no clock** | Released in the living comment at the same tip, human override, or holder session archived | A 60-minute lease freed branches of sessions waiting overnight for answers | The lease was designed (decision bottom line), red-teamed (R2: never expired on force-push tips), then removed (owner 2026-11-23: "only explicit release") | GOOD (the archived-frees rule closes the dead-holder gap) | GENERIC-WITH-ADAPTER (session liveness API) |
| D4 | **Rescue refs** | On a rejected push, `baton rescue` pushes local commits to `relay-rescue/<branch>/<session>` and posts a PR note | Losing work when you lose a race | Red-team R4 hardened it | GOOD | GENERIC |
| D5 | **Merge, never rebase, a relay branch** | Shared branch: merge `main` in with your trailer; squash at the end | Rewriting commits another session fetched | Overrides HARD RULE #16 on relay branches (a rule-on-rule exception) | GOOD (but see W3) | GENERIC |
| D6 | **Living handoff comment** | One marker-first PR comment edited in place at every checkpoint: BATON block (`holder/since/checkpoint/head/next`) + continuation card + TRAPS/UNVERIFIED/CLAIMS; only your own login's marker-first comment counts | End-of-session handoffs fail exactly when needed (spend limit mid-turn) | E5: #3410's session could not post; CC rebuilt it. E6: two handoff formats. Cold-pickup simulation found the protocol from the PR alone | GREAT | GENERIC-WITH-ADAPTER (forge comments) |
| D7 | **Six-section brief** | Status/next · decisions + dead ends · human answers with ids · gotchas (general ones committed to a gotchas file) · caveats/UNVERIFIED · baton/branch state | Fresh session dropping what was never written | Owner asked "should the hand off have a gotchas?", "caveats?" | GREAT | GENERIC |
| D8 | **Checkpoint cadence** | Push + comment edit: first push (draft PR), each gate-passing commit, before anything long/costly, **before and right after any wait on a human**, every 30 min, at rate/context warnings; red work → comment-only checkpoint | Work and human decisions lost when a session stops | E4: one handoff named a branch never pushed; work lost. R5: owner answer stranded | GREAT | GENERIC |
| D9 | **A checkpoint never lowers the bar** | Usage/deadline are reasons to stop and hand off, never to ship less, skip evidence, or bend a design to a budget | Night of 2026-11-23: six merge asks as HIGH exceptions, one evidence run skipped "to save usage", a lint rename made to fit a byte ceiling | Named incident | GREAT | GENERIC |
| D10 | **Every stop releases** (`--pause` at usage stop, `--gate` at merge gate) | A stop for any reason releases the baton; parked-at-gate branches are not takeable (a push would void the card) unless the queue ejected that head | #2988 stopped at 87% without releasing, costing the owner a step | Named incident; R6, R8 | GOOD | GENERIC |
| D11 | **Draft PRs make checkpoints cheap** | CI jobs skip on draft; checkpoint pushes to a draft cost little | Checkpoint pushes burning CI | E8 (`ci.yml` draft guards) | GOOD | GENERIC-WITH-ADAPTER (CI must skip drafts) |

### E. Session lifecycle and cost

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| E1 | **Rotate at break-even** | Rotate at a natural checkpoint only when `calls_left × (ctx − fresh_ctx) × cache_read_price > restart_cost`; ≈19 calls at 316k. CC rotates by the same rule regardless of weekly usage. relay.md §Session rotation, `cc-query-core.mjs` `breakEven` | Huge contexts re-read on every small turn | 2026-11-29: a CC at 558k tokens cost $304, ~$223 of it re-reading its own context; Segno desk at 775k | GREAT (rare: a quantified rule, not a vibe) | GENERIC-WITH-ADAPTER (prices + context reading per platform) |
| E2 | **Read-back on first turn** | Fresh session restates the brief's open items and caveats; coordinator diffs against what it knows | Silent loss in handoff | Aviation read-back; stated | GOOD | GENERIC |
| E3 | **done-check + self-archive** | `npm run done-check`: prune origin first, then uncommitted, unfinished op, unpushed, stash, local-only branches, extra worktrees, held baton. Worker archives itself only if that and the harness flag both read clean | Archiving a session with unpushed work (unrecoverable) | #3657's self-archive (harness flag lagged); 2026-11-27 flag missed an untracked file; prune trap (deleted remote branches hide unpushed commits) | GREAT (done-check itself) | GENERIC (git) |
| E4 | **Archive verdict, fail closed, read immediately before acting** | `archiveVerdict` in `fleet-meta.js`: not pinned/desk/CC, idle+completed, PRs merged, no baton, nothing local, leftovers durable, no live child; a missing field keeps the session | Archiving a session that woke between audit and archive | Born 2026-11-27: archived with `unpushed_work: true` | GOOD | GENERIC-WITH-ADAPTER |
| E5 | **"Nothing lives only in chat"** | Every leftover lands in an issue, a followups file on main, or a PR comment before archive; a silent summary fails | Continuation briefs vanishing at archive | Decision 2026-11-21 §4 | GREAT | GENERIC |
| E6 | **Archive layering** (self-archive, CC on `done`, check-in backstop, 90% sweep, `/archive` word, board action) | Five-plus overlapping paths to one act | See above | Each added after a miss | MIXED: overlapping; keep done-check + one coordinator backstop | GENERIC |
| E7 | **Usage checkpoints 25/50/75/90% + usage watch** | Each session reads its own `rate_limit_event` window and checkpoints; at 90% stop and release; a 2-hourly scheduled task on the CC broadcasts levels for idle sessions; past 75% no new fan-out, raise loop ≤1 round | Hitting the weekly limit mid-turn with nothing saved | Revised once (75% pause → "checkpoint, keep working"); field is undocumented ("If it vanishes, tell the owner") | MIXED: tiered checkpoints GOOD; the source is a brittle undocumented field and the broadcast wakes every session | GENERIC-WITH-ADAPTER (a usage API) |
| E8 | **Budgets counted from tags, not memory; caps are budgets** | 4 new sessions/agents per lane/day, 2 for the CC, ~30 messages/day; count = today's sessions tagged `origin:desk-<lane>`; going over = options to the human, not a silent stop | Compaction resetting a desk's count; dogmatic stops | Decision 2026-11-21 §4 | GOOD (counting from external state is the key idea) | GENERIC-WITH-ADAPTER |
| E9 | **Scheduled tasks move with the role** | New CC adopts tasks bound to a dead/untagged CC by binding (not name), create-new then delete-old as one action | Tasks firing into an archived CC; duplicates | 2026-12-06: three tasks kept firing into the 12-01 CC | GOOD | GENERIC-WITH-ADAPTER |

### F. Planning, deconfliction, visibility

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| F1 | **Plan gate** | A line needing 2+ sessions or 3+ PRs posts a plan card (slices, session letters, PR, `after`, ≤2 sessions at once, budget, risks, required `prior_work`) and asks ONE approve/change question; going over the plan needs a new plan | Overlapping fan-out; ad-hoc budget raises | Born 2026-11-29 after renames went to overlapping sessions; card checks claimed PR states against GitHub (S4 row on #3581 was stale) | GOOD | GENERIC (the byte allowance is LATTICE-ONLY; `project.json` is already the adapter) |
| F2 | **Pre-edit overlap check** | `npm run conflicts -- --files …` (hot = open in 3+ PRs) before starting; board flags PR pairs sharing >5 files | Two lines editing the same files | Used in starting-a-feature and board | GREAT, cheap | GENERIC-WITH-ADAPTER (forge PR file lists) |
| F3 | **Claim before fix** | `claim:test:…`/`claim:pr:N`/`claim:blocker:slug` tags; check before starting; stale at 6 h or when the claimant released/archived; mirrored as `CLAIMS` in the living comment for cross-account visibility | Two sessions fixing the same test | Decision 2026-11-21 §4 | GOOD | GENERIC-WITH-ADAPTER |
| F4 | **When sessions collide: evidence, cost of switching, owner decides** | Measure competing fixes on the same machine; count cost of leaving the queue; never tell a session to drop its work; ❓ card with both sides' numbers; default-if-silent = status quo | "Opened first" picking the worse fix | The 608 vs 748 MB incident | GREAT | GENERIC |
| F5 | **Escalation ladder (3 rungs)** | Trade evidence once in writing → lane owner decides by written rule only (cites doc/§; "no rule" climbs) → human decides with both positions verbatim; checker's level is never lowered by the maker; nothing escalated blocks unrelated work | Endless agent arguments; agents inventing rules | Owner 2026-11-27 request | GOOD | GENERIC |
| F6 | **Fleet board: stateless snapshot, one owner per fact** | Built on demand from session list + open PRs + PR comments; stores nothing; narrower owner wins (GitHub on PR facts); transcripts only for 🔴/🟠 rows; five loudness levels | Stale dashboards; expensive reads | First board ~55k tokens, trimmed recipe ~22k | GREAT (core); render stack heavy | GENERIC-WITH-ADAPTER |
| F7 | **Actions wait for the human's pick, in plain words; re-read target before acting** | Board proposes; one multi-select question with plain-language options; skip any target that moved since `as_of` | Acting on stale snapshots; codes like `go A1` | Owner 2026-11-29: "go A1 A2 literally don't mean a thing to me" | GREAT | GENERIC |
| F8 | **Tags as fleet metadata** | role (`command-center`/`desk:`/`line:`), `pr:N`, `card:<level>@<sha7>`, `needs:owner`, `blocked:`, `claim:`, `plan:`, `area:`, `item:`; linted by `npm run fleet:tags` | Board needing a message or transcript read per session | Owner 2026-11-29; one `list_sessions` call carries all | GOOD (cheap, self-reported); the tag zoo (11 families) is too many | GENERIC-WITH-ADAPTER (session tags) |
| F9 | **Session naming** | `<emoji> <Lane> Desk`, `<emoji> <Lane> · <Task>`, ≤32 cols, no PR numbers in titles | Unscannable phone sidebar | Owner 2026-11-29 | GOOD (minor) | GENERIC |
| F10 | **Oracle** | Pure pass over the fleet: overlaps, duplicate goals, stale plans, superseded work, expired facts, gates opened; each tagged `decide`/`route`; `oracle prior "<words>"` searches decisions/capabilities/followups/closed PRs before planning | Two sessions building the same thing; testing on rewritten code; stale plans | Approved 2026-12-01 after a named trio of misses; "expired facts" heading still empty (`followups.d/3727-p2-oracle-expired-facts.md`); `goal` had to be made **required** because "while optional no session wrote them" | MIXED: `prior` search and gates-opened GOOD; duplicate-goal relies on free text agents don't write | GENERIC-WITH-ADAPTER |
| F11 | **Completion meter** | Desk ledger as `item:<id>:<stage>` tags; weighted stages from GitHub; 10-cell bar, scope growth, finish-date estimate | Meters riding on messages, waking the CC | Owner 2026-11-27/29 | MIXED leaning CRUFT: the fix (ledger in metadata, not messages) is right; the weighted-meter/estimate machinery is ornament | GENERIC |

### G. Coordinator UX ("shortcut words") and human model

| # | Practice | What / where | Failure it solves | Evidence | Verdict | Portability |
|---|---|---|---|---|---|---|
| G1 | **Code prints the answer; the model pastes it** | Each word: save a snapshot JSON → `node tools/cc-query.mjs <word> --snapshot` → paste verbatim. Pure core (`cc-query-core.mjs`) with golden tests; same snapshot → same bytes | "meter", "progress", "progress meters" got three improvised answers | Owner 2026-11-30 | GREAT (the most transferable idea in the slice) | GENERIC (the pattern); words are adapters |
| G2 | **Calls listed, not chosen** | Acting words print a `CALLS` block (`CALL send_message …`, `CALL archive_session …`, `RUN merge-question …`); the skill makes exactly those | Model improvising side effects | Stated; tested in core | GREAT | GENERIC |
| G3 | **Acting words show the plan first; act only with `go`** | `/checkpoint`, `/rotate`, `/archive` dry-run by default | Accidental mass actions | Stated | GOOD | GENERIC |
| G4 | **Fail closed on unreadable facts** | `not read: <why>`, never `none`; `/meter` says "unknown" when readings are missing/stale | Silent false negatives on a dashboard | Oracle, meter | GREAT | GENERIC |
| G5 | **Unknown word → `not a shortcut` + list** | No improvised answer | Drift | Stated | GOOD | GENERIC |
| G6 | **Eleven near-identical skill files** | `queue/merge/meter/oracle/progress/raise/rotate/archive/checkpoint/confidence` differ in one line | — | Boilerplate | CRUFT in form (one dispatch skill with an argument would do) | — |
| G7 | **One batched merge question** | At a check-in: 3 h since last dialog, or 5 ready, or one waited 4 h; one option per PR "merge #N …"; below top level ask "merge or raise" once; `afk` = standing merge-all-top-level; `revert #N` | Question count growing with the fleet | Followup 3661-p1 measured 10 PRs → 10 questions; an off-repo Monte Carlo estimated 24 → 15 taps/day | GOOD | GENERIC-WITH-ADAPTER (forge merge queue); overlaps the merge-audit slice |
| G8 | **Look asks carry two clickable links** | Any "look at renders/sign off" ask carries the session link and a PR comment linking published renders; `npm run card` refuses one without them; CC bounces bare asks | Human asked to approve something they can't reach from a phone | Owner 2026-11-30 and 2026-12-06 | GOOD | GENERIC |
| G9 | **Plain-words list enforced on cards** | `plain-words.json`: banned jargon with replacements, unexplained codes, unknown all-caps | Human not understanding cards | Owner 2026-12-01 | GOOD | GENERIC-WITH-ADAPTER (the word list) |
| G10 | **Owner profile** | Dated decisions with sources, updated in the same PR that records a new decision; "not license to answer for them" | Re-asking settled questions; agents not knowing the human's taste | Read by every session; prevents re-asks | GREAT (concept) / MIXED (current file mixes process rules, product taste and superseded items, ~160 lines) | GENERIC |
| G11 | **Rule provenance ("Born <date>: <incident>")** | Each rule states the incident that minted it | Rules nobody can justify or remove | Pervasive | GREAT for auditability; it also bloats normative text | GENERIC |
| G12 | **queue-triage by cost of delay** | Whole-backlog pass by cost-of-delay class, dated note, one batched label round | `priority:medium` on 157 of 317 cards | Measured 2026-09-20 | GOOD | GENERIC |

---

## 2. Extractable cores (generic rule text, Lattice names removed)

1. **Single human interface.** Exactly one coordinator session talks to the human. Every other agent sends it a one-line pointer (`ask #N`, `ready #N <sha>`, `blocker …`, `done`) and keeps the detail on the PR. The coordinator claims its role by a unique session tag and gives it up only on the human's word.
2. **Messages cost a full-context turn.** Send a message only at a gate the receiver must act on. Read a session's PR or metadata instead of waking it. A woken session acts and replies in one line at most.
3. **Peer words are requests.** No agent message authorizes a merge, a takeover, or dropping another agent's work. The human's word counts where they typed it. When relayed, it is quoted verbatim with a verifiable source id, and it carries authority only where a tool checks it.
4. **Approval binds to a commit.** A merge approval covers the exact head SHA the human saw. Any push re-asks, and auto-merge turns off on push.
5. **One pusher per branch, claimed atomically.** The holder is the author trailer on the newest first-parent commit. Taking the branch means pushing an empty claim commit without force; the forge's fast-forward rule is the lock. It frees only on explicit release, a human override, or the holder session ending. No clock frees it.
6. **Continuous handoff.** Keep one handoff comment per PR and edit it in place at every checkpoint: the first push, each green commit, before costly or long work, before and after any wait on a human, every 30 minutes, and at usage or context warnings. It has six fixed sections. A fresh session reads it back before acting.
7. **Stopping never lowers the bar.** Usage, deadlines and budgets are reasons to stop and hand off. They are never reasons to skip evidence, ask for a merge below the bar, or bend a design.
8. **Rotate at break-even.** Replace a long-context session at a checkpoint when `calls_left × (ctx − fresh) × cache_price > restart_cost`. Check the coordinator's own context the same way.
9. **Archive only verifiably clean sessions.** Prune first, then check for uncommitted, unpushed, stashed, local-only or extra-worktree work and held locks. Fail closed on any missing field, and read again right before acting. Nothing pending may live only in chat.
10. **Plan before fan-out.** Two or more sessions, or three or more PRs, means one plan card (ordered slices, at most two concurrent, a budget, prior work) and one approve-or-change question. Exceeding the plan needs a new plan.
11. **Collisions are decided by measurement.** Compare competing fixes on the same input, count the cost of switching, never tell an agent to drop its work, and default to the status quo. Escalation goes: evidence once, then the lane owner by written rule only, then the human.
12. **Coordinator answers are printed by code.** The coordinator snapshots state to JSON, a pure tested function renders the answer, and the model pastes it. Side effects are listed as CALL lines and executed exactly. Unreadable sources print `not read`, never `none`.
13. **Standing roles have a verb whitelist and a budget counted from external state.** Roles run one pass when asked. They read known work first and write back what they learn.

---

## 3. Dependencies (for a plugin)

| Need | Used by | Notes |
|---|---|---|
| Session API: `list_sessions` (tags, status, summaries), `get_session` (context usage, `unpushed_work`), `send_message`, `create_session`, `set_session_tags/title`, `archive_session`, `list_events`/`get_event` | A1–A2, B1–B8, C3, E1–E9, F6–F8, G1 | claude-code-remote MCP; undocumented fields: `rate_limit_event.unifiedWindows`, `client_platform`, `post_turn_summary` (shown only on some rows), `unpushed_work` (lags a turn) |
| Scheduled tasks (`create/list/delete_trigger`) | E7, E9, CC check-in | claude-code-remote |
| Forge: PRs, comments (edit in place), merge queue/auto-merge, branch refs, PR file lists | B2, C4, D1–D11, F1–F2, G7 | GitHub; draft-skips-CI needs CI config |
| Git with trailers | D1–D5, E3 | `Claude-Session:` trailer convention |
| Claude Code hooks (PreToolUse/Stop) | B5, C5 | ask-once, merge gate |
| Node scripts | baton, relay-word, done-check, cc-query(-core), fleet-meta, oracle, merge-question, arm-batch, stop-merges, revert, agent-card | ~4.6k lines; `agent-card.js` (1,570) is the card renderer shared with other slices |
| Project config | `engineering/fleet/project.json` (repo, budget metrics, deadline), `desks.json`, `plain-words.json` | Already the adapter seam: code is meant to stay domain-free |

---

## 4. Weaknesses, redundancy, over-engineering (blunt)

1. **Rule accretion with no deletion pass.** About 69k tokens of coordination prose written in about 17 days. Each incident adds a paragraph ("Born …", event UUIDs, verbatim owner quotes) and nothing removes one. `fleet.md` is over the repo's own 14k-token budget, with an open followup. The churn shows the design is still settling: the 60-min lease was added then removed; the 75% pause was replaced; "a clean merge of main keeps approval" was superseded; the safe-to-undo merge flow was retired; a fleet simulator was built and retired (#3810); merge digest became merge question became one dialog per 3 h. Exporting this as-is would export the churn.
2. **Drift between skills and docs.** All ten desk skills that report a budget say `budget: N/10 today`. `fleet.md` and HARD RULE #25 say **4 per lane per day**. `desk-flaky` step 1 says "ask live sessions with one `send_message` each", against the cost rule "never wake a session to ask; read its record". `desk-merge` says to tell sessions "rebase", with a relay-branch exception, so HARD RULE #16 and #31 now carry mutual overrides. A registry drift test exists for emojis but not for these numbers.
3. **Too many archive paths.** Self-archive on `done`, CC archive on `done`, the check-in backstop, the 90% sweep, the `/archive` word and the board's archive action. That is six routes to one act, each with its own check list (four checks in one place, six in another). Keep `done-check` and one coordinator verdict function.
4. **Merge ordering duplicated.** `desk-merge` orders with `merge:order` and sends the order. `arm-batch.mjs` also re-orders, arms only non-overlapping PRs and lists holds. With the CC owning the merge question and `arm-batch`, the merge desk has little left to do.
5. **Desk sprawl.** There are 16 standing desk skills (about 1,000 lines) plus 10 line desks in the registry. Most standing desks have no trace of a run beyond their own files. The registry and drift test then maintain the sprawl. Generic lesson: create a desk when a lane has recurring work, not in advance.
6. **Brittle platform coupling.** Key controls rest on undocumented harness fields: the usage percentage, the typed-turn fingerprint (only the iOS shape was ever observed), `unpushed_work` lag, and the warm-spare prompt drop. The docs say so honestly, but the controls break silently when the platform changes. Two P1 followups on relay authority are blocked, one by the auto-mode safety classifier refusing the change twice.
7. **Honor-system trust model.** One shared GitHub login, editable local transcripts, and self-posted cards mean the signatures and gates stop accidents, not adversaries. The docs admit this, but the tooling (event fingerprinting, digest-before-word checks) is complex for a control that cannot stop a determined session.
8. **The coordinator is a hot spot.** Every ask, merge and blocker funnels through one session, which is the most expensive context in the fleet. Rotation mitigates this, but the design has no second tier, for example letting a desk talk to the human about its own lane, which the rules forbid.
9. **Ceremony in the UX layer.** Eleven nearly identical shortcut skill files; ornamental meters (weighted ledger, finish estimates); an 11-family tag zoo; emoji identifiers everywhere. There is also an irony: `plain-words.json` bans "baton" and "arm" in cards while the docs depend on them.
10. **Owner profile is a junk drawer.** Process rules, product taste (home page pitch, Segno trust levels, Playwright) and superseded items share one file that every session must read at start.
11. **Hard-coded Lattice detail inside "generic" text.** The repo URL is in `communication.md` §Briefs rule 4, the Picard/Kirk roster, Opus prices in relay.md, `route-bytes`, and US Eastern dates in CC titles.

## 5. Missing from the coordination layer

- **A scaling ladder.** Nothing says what a solo session or a two-session project needs. Everything assumes a 25-session fleet. A plugin needs tiers: solo (relay + checkpoint + done-check), small (+ coordinator, gate-only messaging, claims), fleet (+ desks, board, plan gate).
- **Rule health metrics and sunset.** No record of how often each rule or gate fires, and no review that retires dead rules. Provenance exists; the removal path does not.
- **Outcome metrics in-repo.** Tokens per merged PR, human taps per day and time-to-merge are cited from off-repo Monte Carlo work or one-off reads. Nothing tracks them continuously, so no one can tell whether a new rule paid off.
- **A defined adapter interface.** `project.json` is a start. A plugin needs an explicit contract: session API (list/get/send/tag/archive/events), forge API (PR, comment edit, merge queue, file lists), usage API, and a "human-typed turn" signal. Each control should degrade gracefully when one is missing.
- **Coordinator failure mid-action.** Rotation is covered. A CC that dies between "owner said merge" and "arm-batch ran", or mid-relay, is handled only implicitly by "ask again".
- **Shared fleet facts store.** The "Fleet facts" issue that oracle PR 2 depends on is unbuilt, so expiring shared facts (a broken runner, a frozen file) still live in chat or in tags.
- **Cross-account and multi-human identity done properly.** The current answer is a living-comment CLAIMS mirror plus signatures on one login.
