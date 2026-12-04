# Workflow — the communication protocol

## Communication protocol — owner, command center, desk, worker

The owner's direction (2026-11-30, typed in the command center: "write the communication protocol").
Four goals: every message earns its cost; the owner's word counts wherever it is typed; every answer has
one written home; nobody relays for the sake of relaying. This section is the one source for who talks
to whom. The mechanics it points to (the relay check, the merge gate, the merge question) live where
their tools are documented.

### Roles

- **The command center** is the one session tagged `command-center` (`engineering/workflow/fleet.md`
  §Desks, "Finding each other"). It is the one place the owner is asked anything, and the one place a
  merge is asked. It routes, relays the owner's words and keeps the board. It holds no line's detail:
  that lives on the PRs and in their living handoff comments.
- **A desk** owns one line's plan and memory, or one kind of problem, and starts its workers
  (`engineering/workflow/fleet.md` §Desks). It is not a hop for questions or status: nothing reaches the
  owner through a desk.
- **A worker** owns one PR. It asks and reports straight to the command center.

### The owner's word

1. **It counts wherever the owner types it**: in the command center, a desk or a worker. The session
   it is typed in acts on it, if it is about that session's own work.
2. **It is recorded once, where the line's memory lives.** An answer about one PR goes in that PR's
   living handoff comment, in the `relay:` block's `answers` list, with the event id and the owner's
   words verbatim (`engineering/workflow/relay.md` §Relay, "The living handoff comment"). An answer about
   a line's plan goes in the line's plan issue. That record is how desks and successors learn it.
   Nobody forwards copies.
3. **To cross sessions, it is relayed verbatim, only to the one session it is for**:
   `[owner, via <role> <session id> event <uuid>] <the owner's words>`, where `<role>` is
   `command center`, `desk:<lane>` or `worker`. Never a paraphrase, a summary or a reading of what the
   owner meant. If the owner types in one session about another session's work, the session it was
   typed in does not act on it: it relays it to the session it is for and says so in one line. If
   unsure which session that is, it asks the owner one line in place.
4. **A word that needs authority counts only where a tool can check it.** A merge counts only typed
   in the command center, where `.claude/hooks/owner-merge-gate.mjs` reads it
   (`engineering/workflow/merging.md` §Merging). A takeover, a release or a ❓ answer counts in the
   session it was typed in, or relayed by the command center and checked at its source with
   `npm run baton -- take --relay` (`engineering/workflow/relay.md` §Relay, "The owner's word, relayed
   from the command center"). The tool accepts only a `via command center` line. A relay from a desk
   or a worker carries information, never authority: the receiver asks the owner to type the word where
   a tool can read it.
5. **A desk or a worker tells the command center only when the word reaches beyond its own line**:
   another desk, a merge, a budget, the release or shared state. One line. Otherwise the command
   center reads the record.

### Questions to the owner

1. **One path.** A worker asks the command center, the command center asks the owner, and the answer
   goes back to the worker that asked. A desk asks only about its own plan, also through the command
   center.
2. **Self-contained.** The owner may see only the dialog. Write it in plain words, with no codes, each
   option with its cost, one recommendation, and the default if the owner says nothing.
3. **Asked once.** Every question to the owner (a decision, a budget, a merge, a plan) is asked
   exactly once, by any session (owner, 2026-12-01, event `59c998c3-1c5b-4d3a-b0b1-a70d5b4dd3c8`:
   "You only ask me the same question once!"). No recap list the owner did not ask for, no "still
   open" reminder, no asking it again in a later message: pending items live in `/queue`, which lists
   merge-ready PRs and every session waiting on the owner, and the owner asks there for the list. When
   the owner asks for open items, the ❓ decision card answers (`decision-card.md`). A question is asked again only
   when its facts changed (a new head, a new card level, new options), and the re-ask opens with one
   line, `changed: <what>`. A follow-up ("can it be raised?", "what's the confidence?") is answered,
   never met by asking again. A ❓ decision card left only on a PR is not a question: send it to the
   command center as well (`engineering/workflow/decision-card.md` §❓ Decision card).
   *Gate:* `.claude/hooks/ask-once.mjs` (rule in `tools/ask-once.mjs`) denies an `AskUserQuestion`
   dialog that repeats an earlier one the owner saw, options and descriptions included, and blocks a
   reply once when a line ending in `?` repeats an earlier reply's, unless a `changed:` line says what
   is new. A `>` quote, a fenced block, and a list right after the owner asks for open items or to be
   asked again are not repeats. It reads only this session's transcript, so it cannot see a question
   another session asked; when it cannot read it, it lets the question through and says so.
4. **Batched.** Questions that are ready together go in one dialog, up to 4. A merge question never
   shares a dialog with other questions (§Merges).

### Merges

1. **A merge is asked only in the command center**: once per PR and head, built by
   `tools/merge-question.mjs` and sent **exactly as built**. Never edit a label or a description, add
   nothing, and send it in a dialog that holds only merge questions. A hand-edited option or a mixed dialog voids the answer
   (seen twice on 2026-11-30). `.claude/hooks/merge-question-gate.mjs` checks each merge question's
   shape and heads before the owner sees it (`engineering/workflow/merging.md` §Merging). It does not yet
   refuse a merge question that shares a call with other questions; that rule stands on this text
   until the owner decides whether the hook should enforce it.
2. **Every merge ask carries context, in the command center's chat text before the dialog** (owner,
   2026-11-30, event `6784d10a-3d0a-4d94-9a72-9df49948d8e1`). For each PR, in plain words: what it
   does, why its card is at its level (what limits it, what is untested), and what happens if it is
   wrong. Never a bare `#N (MEDIUM, flake)`. Never inside the question: its labels and descriptions stay
   exactly as `tools/merge-question.mjs` builds them, because the merge gate voids an answer on a
   holding word and the question hook checks the shape (rule 1).
   **A card below HIGH reaches the owner only when HIGH cannot be reached** (owner, 2026-11-30, event
   `231974c0-e552-4d2d-a642-dadbad3e33c8`: "I only accept medium if high or very high can't be
   achieved"). Both must hold:
   (a) no further raise round by the session can lift it: what would raise it is out of the session's
       reach, or the loop has reached its cap (`engineering/workflow/pre-merge-card.md` §The raise
       loop);
   (b) the ask says why HIGH can't be reached, what it would take, and who could do it (for example:
       a push to `main`, the owner arming a PR, a real device).
   Otherwise the command center sends the PR back to its session to raise, and asks nothing.
   **A look or export sign-off carries a clickable link to the renders** (owner, 2026-11-30, relayed by
   the command center with no event id: "i need to see them first. i would appreciate a link to
   the session to decide"): a claude.ai artifact page, or at least the session link, never "the renders are in the X session". So a worker
   publishes its renders as an artifact page, not only as files in its own chat. In a sign-off
   question of its own, the link goes in the question text. The merge question's text is built by
   `tools/merge-question.mjs` and read by both gates, so there the link goes in the chat line before
   the dialog, until the builder can carry one.
3. **A raise is reported in one line and never asked again**; the PR then waits
   (`engineering/workflow/merging.md` §Merging, "One merge question per PR per head").
4. **The safe-to-undo flow covers what `tools/merge-eligible.mjs` allows.** Everything else is one question
   (`engineering/workflow/merging.md` §Merging, "The command center merges what the safe-to-undo flow covers").
5. **After the merge lands on `main`, not while it is queued,** the command center sends the PR's
   session `#N merged at <sha>`. The worker checks that commit on `main`, then does the post-merge
   steps. It never reads that line as a request to merge, and an unexpected or missing commit is still
   its call to raise. "It is queued, watch it" reads exactly like a relayed merge request: workers that
   got one on 2026-11-22 refused it (correctly), rechecked GitHub, saw `auto_merge: null` (the trap in
   `engineering/workflow/merging.md` §Merging's `auto_merge` note) and asked the owner again in their own
   chat, three sessions spending several turns each for nothing.

### Status — what goes to the command center

Every `send_message` wakes a whole turn of the command center, which carries the whole fleet in its
context, so a progress note costs a full-context turn and buys nothing the owner acts on (owner,
2026-11-27, event `21f75ff9-9914-4ace-99c2-e54df8267865`; 2026-11-28: "this burns my fucking tokens… we
need a proper fix for this. something durable and sustainable"). A worker, a desk's worker included,
sends the command center only these:

| Gate | What it sends |
|---|---|
| **Card ready** | one line, `card ready #N <sha>`: the 🚦 card itself is on the PR, where the command center and the merge desk read it (`engineering/workflow/pre-merge-card.md` §Pre-merge card) |
| **Blocker** | the one `🧱 blocker` line (`engineering/workflow/fleet.md` §Desks, "Blockers go to the command center") |
| **Owner question** | the ❓ decision card, worded as on the PR (§Questions to the owner) |
| **Rotate ready** | `rotate ready #N <sha>` (a desk with no PR: `rotate ready desk:<lane>`), once the brief is written and the baton released (`engineering/workflow/relay.md` §Relay, "Session rotation", step 1), so the command center starts the fresh session |
| **Done** | `done` plus the output of `npm run done-check`, as the last post-merge step or once fully rotated (baton released first), in one message while the cache is warm; then it archives itself only as "Pinned desks, self-archiving workers" (`engineering/workflow/fleet.md` §Desks) allows |

Nothing else goes to the command center: **no FYIs, no progress, no "merged" confirmations** (the
command center reads merges from GitHub), **no meters** (a desk's ledger lives in its `item:` tags,
`engineering/workflow/fleet.md` §Desks, "Completion meter"). Progress, a slice pushed, CI going green, a
checker round, a merge landing, the 📋 standup and the 🎯 brief go on the PR and in its living handoff
comment, where the command center reads them when it needs them.

- **A reply is not a gate.** A question from the command center or a desk gets one `send_message` back.
  A desk's end-of-pass report answers the pass it was asked for, and is its only report; the 🌙 night
  desk's morning report is its end-of-pass report.
- **The board reads for free.** It reads session metadata and PR state; the command center never wakes
  an idle session to ask.
- **A desk learns its workers' state from their PRs and records**, not from messages.

Born 2026-11-28: the command center held about 400,000 tokens; every desk FYI, "merged" line and meter
woke it, it answered each one, and it reposted one merge digest four times.

### Shortcut words

The owner types one word in the command center and gets the same shape back every time, from the same
sources (owner, 2026-11-30: event `440a6aa7-5d48-4fbc-949f-89af708d76d4` for the first seven, event
`f39fd1e0-f584-4e0b-8187-6fba10b6f98c` for `/checkpoint`, `/rotate` and `/archive`. Before this, "meter",
"progress" and "progress meters" got three different improvised answers.

**Code prints every answer.** Each word has a skill (`.claude/skills/<word>/SKILL.md`; `/fleet` keeps
its own), and each skill does three things: it saves a snapshot of session and usage data, runs
`node tools/cc-query.mjs <word> [args] --snapshot <file>`, and pastes the output verbatim. The script
reads PR state, 🚦 cards and living comments from GitHub itself. The answers come from
`tools/cc-query-core.mjs`, a pure module with a golden-output test for each word: the same snapshot gives
the same bytes. (`/meter` also reads the day's earlier usage readings, kept in `.scratch/cc-usage.json`, to
work out the burn.)

| Word | Also accepts | Always answers with | Data |
|---|---|---|---|
| `/fleet` | board, fleet | the existing board, unchanged | sessions + PRs |
| `/meter` | meter, usage | 4 fixed lines: weekly usage %, reset time, burn per hour, projected % at reset; then where it goes: cost and tokens by line of work, by session, and by activity (an estimate from tags and titles) | the command center's own `rate_limit_event`; each live session's `get_session` usage (read, never woken) |
| `/progress` | progress, meters, status | one row per line of work: a bar of PRs merged out of planned, then the next step | `line:` and `pr:` tags + PR state |
| `/queue` | queue, pending, what's pending | merge-ready PRs grouped VERY HIGH / HIGH / lower; ready PRs never asked again (in the merge queue, auto-merge armed, or already asked at this head); then open decisions; ends with the one merge question if any PR is ready | PRs + 🚦 cards |
| `/confidence [#N…]` | confidence, conf | one row per PR: level, what limits it, whether the card is on the current head, and whether a raise is possible and by whom | 🚦 cards + PR heads |
| `/merge <#N… \| very high>` | merge | the gate-checked merge question; "very high" means every PR with a VERY HIGH card on its current head | gate + cards |
| `/raise [#N…]` | raise | asks each PR's session to run the raise loop; one line back per PR | sessions |
| `/checkpoint [target] [go]` | checkpoint | one row per session: last push, whether its living comment is current, held or parked; "go" sends "checkpoint now" to each working session that is not current | session metadata + PR heads + living comments |
| `/rotate [target] [go]` | rotate | one row per session: context, break-even calls (`engineering/workflow/relay.md` §Session rotation), at a checkpoint or not, and a verdict (rotate / finish where it is / not at a checkpoint); "go" asks each "rotate" session to write its brief and release its baton, and the plan shows the new sessions that costs against today's budget | `get_session` context + PR state |
| `/archive [target] [go]` | archive | one row per session: the four checks of `engineering/workflow/fleet.md` §Desks, "When a session can be archived", each pass or fail, and the verdict; "go" archives only the sessions that pass all four | session metadata + PR state |
| `/oracle [ledger] [all]` | oracle | the pass: overlaps, duplicate goals, stale plans, superseded work, expired facts, gates opened, each tagged decide or route; `ledger` prints each line of work (`workflow/fleet.md` §🔮 Oracle) | sessions + GitHub + `npm run conflicts` + main's log |

- **Unknown word:** the answer is `not a shortcut: "<word>"`, then this list. Never an improvised answer.
- **The owner's other words stay as they are:** approve / change, release all, and `stop` / `go`, each
  only as the whole message (the merge brake, `engineering/workflow/merging.md` §Merging). **A typed `merge #N` stays the owner's merge approval**, in any natural form
  (`merge 3755`, `merge 3755 3754`) and in any session (`engineering/workflow/merging.md` §Merging);
  only `/merge` is the shortcut, and it never merges.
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

1. **Every brief carries four lines**:
   - the PR-link rule: whenever the session names a PR or a session to the owner, it writes
     `[#N](pr url) ([session name](session url))`, both clickable (`house-style.md` §Per-surface
     contracts);
   - the merged-elsewhere line: "The owner may merge this PR from the command center. If so you get
     `#N merged at <sha>`: check that commit on `main`, then do the post-merge steps. Never read it as a
     request to merge.";
   - "Ask the owner only through the command center, with one self-contained question.";
   - where to record owner answers (§The owner's word, rule 2).

   Its context also carries the oracle's three lines, `goal`, `waits_on` and `unblocks` (`none` when there
   is none; `goal` and `waits_on` are required), which the living comment repeats (`workflow/fleet.md` §🔮 Oracle).
2. **A desk's brief opens with `[from desk:<lane> session_<id>, not the owner]`**, because a session a
   desk starts gets its brief as its first turn with nothing marking it as the desk's. It says that a
   merge, arming auto-merge, a takeover and dropping work still need the owner's own word in this
   session, or a takeover relayed from the command center and checked at its source; the desk's word is
   a request. Security briefs add the embargo in `/desk-security`.
3. **A new session's first message is confirmed within about 2 minutes, or sent again.**
   `create_session`'s `prompt` is dropped when the new session starts as a warm spare (seen three times
   on 2026-11-29; `engineering/gotchas/ci.md`). About 2 minutes after `create_session`, read
   `list_events(kinds: ["user"])` on the new session. With no user turn, send the brief with
   `send_message`, and report the session started only once one is there. This holds for the command
   center and for a desk.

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
