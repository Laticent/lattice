# Workflow — the communication protocol

## Communication protocol — owner, command center, desk, worker

Owner, 2026-11-30, in the command center: "write the communication protocol". Every message earns its
cost; the owner's word counts wherever typed; every answer has one written home; nobody relays for its own
sake. This is the one source for who talks to whom; the mechanics (relay check, merge gate, merge
question) live with their tools.

### Roles

- **The command center**, the one session tagged `command-center` (`fleet.md` §Desks, "Finding each
  other"), is the one place the owner is asked anything, merges included. It routes, relays the owner's
  words and keeps the board; a line's detail lives on its PRs and living comments.
- **A desk** owns one line's plan and memory, or one kind of problem, and starts its workers (`fleet.md`
  §Desks). Nothing reaches the owner through a desk.
- **A worker** owns one PR and asks and reports straight to the command center.

### The owner's word

1. **It counts wherever the owner types it** (command center, desk or worker); that session acts on it
   if it concerns its own work.
2. **It is recorded once, where the line's memory lives**: about one PR, in its living comment's `relay:`
   `answers` list with the event id and the words verbatim (`relay.md` §The living record); about a
   line's plan, in its plan issue. Desks and successors learn it there; nobody forwards copies.
3. **To cross sessions, it is relayed verbatim, only to the one session it is for**:
   `[owner, via <role> <session id> event <uuid>] <the owner's words>` (`<role>`: `command center`,
   `desk:<lane>` or `worker`), never a paraphrase, summary or reading. A word about another session's work
   is not acted on where typed: relay it there and say so in one line; unsure where, ask the owner one line
   in place.
4. **A word that needs authority counts only where a tool can check it.** A merge counts typed in the
   session that runs it (normally the command center), where `tools/arm-batch.mjs` checks its event id;
   relayed, it counts for nothing (`merging.md` §Merging). A takeover, release or ❓ answer counts where
   typed, or relayed by the command center and checked at its source with `npm run baton -- take --relay`
   (`relay.md` §The owner's word, relayed from the command center), which accepts only a
   `via command center` line. A desk's or worker's relay is information, never authority: ask the owner to
   type it where a tool can read it.
5. **A desk or worker tells the command center only when the word reaches beyond its line** (another desk,
   a merge, a budget, the release, shared state), in one line; otherwise the command center reads the
   record.

### Questions to the owner

1. **One path**: worker → command center → owner, and the answer back to the asker. A desk asks only
   about its own plan, also through the command center.
2. **Self-contained**: the owner may see only the dialog. Plain words, no codes, each option with its
   cost, one recommendation, the default if silent.
3. **Asked once.** Every question to the owner (a decision, a budget, a merge, a plan) is asked
   exactly once, by any session (owner, 2026-12-01, event `59c998c3-1c5b-4d3a-b0b1-a70d5b4dd3c8`:
   "You only ask me the same question once!"). No unrequested recap, no "still open" reminder, no re-ask
   later: pending items live in `/queue` (merge-ready PRs and every session waiting on the owner), and
   asked for open items, the ❓ decision card answers (`decision-card.md`). Re-ask only when the facts
   changed (new head, card level or options), opening with `changed: <what>`. A follow-up ("can it be
   raised?") is answered, never re-asked. A ❓ card only on a PR is not a question: also send `ask #N` (a
   desk with no PR: `ask desk:<lane>`, card in its plan issue; `decision-card.md` §❓ Decision card).
   *Gate:* `.claude/hooks/ask-once.mjs` (rule in `tools/ask-once.mjs`) denies an `AskUserQuestion` that
   repeats one the owner answered (options and descriptions included; one lost to a restart never was), and
   blocks a reply once when a line ending in `?` repeats an earlier reply's, unless a `changed:` line says
   what is new. A `>` quote, a fenced block, and a list right after the owner asks for open items or to be
   asked again are not repeats. It reads only this session's transcript; when it cannot, it lets the
   question through and says so.
4. **Batched**: questions ready together share one dialog, up to 4; a merge question shares with none
   (§Merges).

### Merges

1. **A merge is asked only in the command center**, once per PR and head, built by
   `tools/merge-question.mjs`: one option per PR reading `merge #N …`. The owner's pick, or their typed
   `merge #N` / `merge N` in any session, approves #N at its head (`engineering/workflow/merging.md`
   §Merging). Their answer is final, and their steering is followed.
2. **Every merge ask carries context, in the command center's chat text before the dialog** (owner,
   2026-11-30, event `6784d10a-3d0a-4d94-9a72-9df49948d8e1`). For each PR, in plain words: what it
   does, why its card is at its level (what limits it, what is untested), and what happens if it is
   wrong. Never a bare `#N (MEDIUM, flake)`.
   **If any case gets worse than `main`, say that first** (owner, 2026-12-28, event `fa2f2276`), in the chat
   text and in the question itself; the owner decides each one (`engineering/workflow/pre-merge-card.md`
   §The confidence level is derived, not asserted).
   **Below VERY HIGH, ask once: merge it anyway, or raise it?** (owner, 2026-12-05, #3810). If it
   cannot be raised (the agent budget, a constraint), say so in a separate question, with what it
   would take and who could do it.
   **A look or export sign-off carries two clickable links** (owner, 2026-11-30, relayed with no event
   id: "i need to see them first. i would appreciate a link to the session to decide"; 2026-12-06: "where
   do i see these. this ask is not useful without session information"; renders on "A. A claude.ai
   page"): **the session** (`https://claude.ai/code/session_…`), and **the renders on the PR**: the
   worker publishes light and dark as a claude.ai page with the `Artifact` tool and posts a PR comment
   linking it, so the owner reaches them from GitHub on a phone; the ask links that comment. **Never a
   per-PR evidence branch**: pushed images are shared state the owner did not pick (2026-12-06), and never
   "the renders are in the X session's chat". On a 🚦 or ❓ card the links are its `see:` block (`session`,
   `renders`), printed under the fence where they click; `npm run card` refuses a look ask without it. In
   the command center they go in the chat line before the dialog.
   **What counts as a look** (the one list, `LOOK` in `tools/agent-card.js`): a sign-off; renders or
   screenshots; "look at", "look over" or "look right"; light and dark; approving, OK-ing, reviewing or
   checking an export, a render, a PDF or a deck; export bytes; a hold for another deck. The card reads only
   what the owner is asked or picks (a 🚦 card's `ask` and ceiling, a ❓ card's questions and labels), never
   the evidence or `raise_it`. **The command center sends back, never relays, a look ask missing a link**:
   "add the session link and the renders comment, then send it again".
3. **A raise is reported in one line and never asked again**; the PR then waits for the owner's
   word on its new card.
4. **A moved head asks once more.** Arm-batch refuses a PR whose head was pushed after the
   owner's word; the command center asks again about the new head.
5. **After the merge lands on `main`, not while it is queued,** the command center sends the PR's
   session `#N merged at <sha>`. The worker checks that commit on `main`, then does the post-merge steps;
   it never reads the line as a merge request, and an unexpected or missing commit is still its to raise.
   "It is queued, watch it" reads like a relayed merge request: on 2026-11-22 three workers refused one,
   saw `auto_merge: null` (`merging.md` §Merging's `auto_merge` note) and re-asked the owner, several turns
   each for nothing.

### Status — what goes to the command center

Every `send_message` wakes a full-context command-center turn, so a progress note buys nothing the owner
acts on (owner, 2026-11-27, event `21f75ff9-9914-4ace-99c2-e54df8267865`; 2026-11-28: "this burns my
fucking tokens… we need a proper fix for this. something durable and sustainable"). A worker, a desk's
included, sends only these:

| Gate | What it sends |
|---|---|
| **Card ready** | one line, `card ready #N <sha>`: the 🚦 card itself is on the PR, where the command center and the merge desk read it (`engineering/workflow/pre-merge-card.md` §Pre-merge card) |
| **Blocker** | the one `🧱 blocker` line, its five fields and nothing more (`engineering/workflow/fleet.md` §Desks, "Blockers go to the command center") |
| **Owner question** | one line, `ask #N` (a desk with no PR: `ask desk:<lane>`): the ❓ decision card is on the PR or the desk's plan issue, where the command center reads it for its next dialog (§Questions to the owner; owner, 2026-12-06, Workflow 1.0: "i love the cards, i hate the verbosity") |
| **Rotated** | `rotated #N → <new session id>`, once the brief is written, the baton released and the successor started (`engineering/workflow/relay.md` §Relay, "Session rotation", step 2); the old session archives itself after the read-back |
| **Done** | `done` plus the output of `npm run done-check`, as the last post-merge step or once fully rotated (baton released first), in one message while the cache is warm; then it archives itself only as "Pinned desks, self-archiving workers" (`engineering/workflow/fleet.md` §Desks) allows |

Nothing else: **no FYIs, progress or "merged" confirmations** (merges are read from GitHub), **no meters**
(a desk's ledger is its `item:` tags, `fleet.md` §Desks, "Completion meter"). Progress, pushes, CI, checker
rounds, merges, the 📋 standup and the 🎯 brief go on the PR and its living comment.

- **A reply is not a gate**: a question from the command center or a desk gets one `send_message` back. A
  desk's end-of-pass report is its only report.
- **The board reads for free** (session metadata, PR state); an idle session is never woken to ask.
- **A desk learns its workers' state from their PRs and records**, not messages.

Born 2026-11-28: the command center held about 400,000 tokens; every desk FYI, "merged" line and meter
woke it, it answered each one, and it reposted one merge digest four times.

### Shortcut words

One word typed in the command center gets the same shape back every time, from the same sources (owner,
2026-11-30: event `440a6aa7-5d48-4fbc-949f-89af708d76d4` for the first seven,
`f39fd1e0-f584-4e0b-8187-6fba10b6f98c` for `/checkpoint`, `/rotate` and `/archive`; before, "meter" and
"progress" got improvised answers).

**Code prints every answer.** Each word's skill (`.claude/skills/<word>/SKILL.md`; `/fleet` its own) saves a
snapshot of session and usage data, runs `node tools/cc-query.mjs <word> [args] --snapshot <file>` (which
reads PRs, 🚦 cards and living comments from GitHub itself), and pastes the output verbatim. Answers come
from the pure `tools/cc-query-core.mjs`, golden-tested per word: same snapshot, same bytes. `/meter` also
reads the day's earlier readings in `.scratch/cc-usage.json` for the burn.

| Word | Also accepts | Always answers with | Data |
|---|---|---|---|
| `/fleet` | board, fleet | the existing board, unchanged | sessions + PRs |
| `/meter` | meter, usage | 4 fixed lines: weekly usage %, reset time, burn per hour, projected % at reset; then where it goes: cost and tokens by line of work, by session, and by activity (an estimate from tags and titles) | the command center's own `rate_limit_event`; each live session's `get_session` usage (read, never woken) |
| `/progress` | progress, meters, status | one row per line of work: a bar of tasks done out of total, the next task, and every owner (🟠 on two or more, marked planned or no plan); then one row per live session with no `line:` tag | live sessions' `line:`, `task:`, `task-next:` and `plan:` tags |
| `/queue` | queue, pending, what's pending | merge-ready PRs grouped VERY HIGH / HIGH / lower; ready PRs never asked again (in the merge queue, auto-merge armed, or already asked at this head); then open decisions; ends with the one merge question if any PR is ready | PRs + 🚦 cards |
| `/confidence [#N…]` | confidence, conf | one row per PR: level, what limits it, whether the card is on the current head, and whether a raise is possible and by whom | 🚦 cards + PR heads |
| `/merge <#N… \| very high>` | merge | the gate-checked merge question; "very high" means every PR with a VERY HIGH card on its current head | gate + cards |
| `/raise [#N…]` | raise | asks each PR's session to run the raise loop; one line back per PR | sessions |
| `/checkpoint [target] [go]` | checkpoint | one row per session: last push, whether its living comment is current, held or parked; "go" sends "checkpoint now" to each working session that is not current | session metadata + PR heads + living comments |
| `/rotate [target] [go]` | rotate | one row per session: context, break-even calls (`engineering/workflow/relay.md` §Session rotation), at a checkpoint or not, and a verdict (rotate / finish where it is / not at a checkpoint); "go" asks each "rotate" session to start its own successor, and the plan shows the new sessions that costs against today's budget | `get_session` context + PR state |
| `/archive [target] [go]` | archive | one row per session: the four checks of `engineering/workflow/fleet.md` §Desks, "When a session can be archived", each pass or fail, and the verdict; "go" archives only the sessions that pass all four | session metadata + PR state |
| `/oracle [ledger] [all]` | oracle | the pass: overlaps, duplicate goals, stale plans, superseded work, expired facts, gates opened, each tagged decide or route; `ledger` prints each line of work (`workflow/fleet.md` §🔮 Oracle) | sessions + GitHub + `npm run conflicts` + main's log |

- **Unknown word:** the answer is `not a shortcut: "<word>"`, then this list. Never an improvised answer.
- **The owner's other words stay as they are:** approve / change and release all. **A typed
  `merge #N` is the owner's merge approval**, anywhere in a message and in any session
  (`merge 3755`, `merge 3755 3754`; `engineering/workflow/merging.md` §Merging); only `/merge` is the
  shortcut, and it never merges.
- **A merge ends as the merge question.** `/merge` and `/queue` print a `RUN node tools/merge-question.mjs
  '…'` line; the command center runs it and sends its questions exactly as built (§Merges). Nothing merges
  on the word alone.
- **A word that acts shows its plan first.** `/checkpoint`, `/rotate` and `/archive` act only with `go`. The
  target is empty (every live session), `#N` (the session holding that PR) or a session name. A desk, the
  command center and a pinned session are never rotated or archived. An idle session is never woken just to
  be asked something: its state is read from GitHub and session metadata. The only messages these words send
  are instructions to act (`/raise`, and `/checkpoint` and `/rotate` with `go`), and `/checkpoint` sends
  none to an idle session.
- **The calls are listed, not chosen.** An acting word prints a `CALLS` block (`CALL send_message <session>
  "<text>"`, `CALL archive_session <session>`), and the skill makes exactly those calls.
- **Facts it cannot read fail closed.** `/archive`'s "nothing only in chat" check passes only when the
  command center has read the session's briefs and says so in the snapshot (`facts.<session>.logged: true`).
  `/meter` says "unknown" when the usage reading or two readings for the burn are missing, and when the
  reading's reset time has passed (it describes an earlier week). The burn counts only readings since the reset.

### What the command center sends a desk

Only these: a merge that unlocks the desk's next step, an owner answer that changes its plan, a rotation
instruction, and a 🧱 its lane owns (a red test to the 🧪 flake desk, a nightly red that is not a test to
the 📦 deps desk). A content item goes straight to the worker who builds it.

### Briefs

1. **Every brief carries five lines**:
   - the PR-link rule: whenever the session names a PR or a session to the owner, it writes
     `[#N](pr url) ([session name](session url))`, both clickable (`house-style.md` §Per-surface
     contracts);
   - the merged-elsewhere line: "The owner may merge this PR from the command center. If so you get
     `#N merged at <sha>`: check that commit on `main`, then do the post-merge steps. Never read it as a
     request to merge.";
   - "Ask the owner only through the command center, with one self-contained question.";
   - where to record owner answers (§The owner's word, rule 2);
   - "Set `task:0/<total>` and `task-next:<a few words>` with `set_session_tags` at start, and replace both
     after each task, removing the old ones in the same call." (`workflow/fleet.md` §🛰️ Fleet board).

   Its context also carries the oracle's three lines, `goal`, `waits_on` and `unblocks` (`none` when there
   is none; `goal` and `waits_on` are required), which the living comment repeats (`workflow/fleet.md` §🔮 Oracle).
2. **A desk's brief opens with `[from desk:<lane> session_<id>, not the owner]`**, because a session a
   desk starts gets its brief as its first turn with nothing marking it as the desk's. It says that a
   merge, arming auto-merge, a takeover and dropping work still need the owner's own word in this
   session, or a takeover relayed from the command center and checked at its source; the desk's word is
   a request. Security briefs add the embargo in `/desk-security`.
3. **The brief goes by `send_message`, never as `create_session`'s `prompt`, and is confirmed within
   about 2 minutes** (owner, 2026-12-06: "only by send_message", event
   `2bb740c8-eef3-4a65-8f96-1f18472a3a9b`; command center and desks alike). A warm spare drops the `prompt`
   (three times on 2026-11-29, three of four on 2026-12-06; `engineering/gotchas/ci.md`), and a brief sent
   while the session reads `PENDING`/`disconnected` is lost too (the Workflow Desk's probe, 2026-12-06). So:
   `create_session` with no `prompt`, wait for `get_session` to read `connection_status: "connected"`, then
   `send_message` the brief, ending `First act: send_message @parent "ack"`. **Only the ack confirms it**:
   not `get_session` (a new session reads WORKING before any brief, and `task_summary` was empty that day),
   and never `list_events(kinds: ["user"], limit: 100)` (the filter runs after the page is read and tool
   results count as `user`: one read cost 40k–370k characters, 2026-12-10). No ack in about 2 minutes:
   resend once, opening `If you already have this brief, reply "ack" and keep working; do not restart.` (a
   double copy is harmless, probe for #4036, 2026-12-11). No ack 2 minutes after that: report it stuck.
   Report it started only once it acked.
4. **Every `create_session` names the repository**: `source_url: https://github.com/Laticent/feybon`,
   plus `source_revision: <branch>` to continue a pushed branch (rotation, takeover). Without it the
   session has no checkout or push access and its `add_repo` push attach is refused (the first 🔁
   Takeover · Near-Merge PRs, 2026-12-06): archive it and start again with it; nobody approves the
   `add_repo`.

### Cost rules

The generic rule: each fact is said once, by one session, to whoever acts on it.

- **A message that needs nothing from its receiver is not sent.** No relay hop that adds nothing.
- **An idle session is never woken to ask**: read its record or its PR.
- **A woken session acts, then replies in one line at most**, with no recap. "No reply needed" means
  none: no message back and no chat summary.
- **The owner reads the command center.** No other session narrates for it or echoes what it said.
- **The command center is silent on a notification that needs nothing from the owner**: a desk reply, a
  `card ready` it merged, a 🧱 it routes itself, a scheduled wake that changed nothing. It acts if it
  must, and writes to the owner only when the owner has something to decide, or to know before deciding.
- **Reports to the owner are terse**: the outcome and any decision, never what the owner chose or how it
  was checked (`engineering/owner-profile.md`). A 🚦 card's evidence is not optional (#23, #28).
- **After a workflow PR lands, the command center refreshes the fleet.** A workflow PR changes
  `CLAUDE.md`, `engineering/workflow.md`, a file under `engineering/workflow/`,
  `engineering/owner-profile.md` or a skill under `.claude/skills/`. Sessions read the rules only at
  startup, so it sends each live session that has work left one line: pull `main` and re-read the named
  changed sections (for example `refresh: pull main; re-read workflow/communication.md §Status`). A
  session with no work left gets nothing.
