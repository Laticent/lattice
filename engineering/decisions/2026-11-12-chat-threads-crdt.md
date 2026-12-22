---
status: shipped
summary: Chat threads will merge across tabs with a CRDT, and the owner chose Yjs (2026-11-12) (already a dependency, the live sessions' model) over a library of our own. Each tab's author and AI are separate writers, so a save today is last-writer-wins and can drop another tab's messages. A bake-off (§10) against Accordo, a zero-dependency list CRDT written for it, passed both on a 4,500-session property gate after four independent audits of Accordo (the first three found defects in its merge; the fourth found none there, and its last round is unaudited). Accordo opens a fresh thread 1.5–3.4x faster in browsers, uses half the heap and split fewer replies from their questions; Yjs stores an aged thread 8.6x smaller, a gap of encoding that Accordo has not closed. Yjs costs about 23 KB gz in lazily loaded chat code and nothing at boot. It retires #3138's fingerprint and merge apparatus. Decks are out of scope.
---

# Chat threads across tabs: merge them with a CRDT

**Date:** 2026-11-12 · **Status:** DECIDED, option B (Yjs), by the owner on 2026-11-12 (§7); the build is §8 · **Scope:** Studio chat threads only.
Deck text is out of scope (§6).
**Trigger:** the owner, reviewing #3138: "chat is two people in a sense, the author and the AI", and "once we introduce
multiple tabs we are essentially talking about multiple people". Data loss is the serious concern.

Builds on `2026-11-11-studio-storage-pointer-records.md` §11 (added by #3138, still open), which moves chats to IndexedDB, and on
`2026-10-06-studio-live-collaboration.md`, which brought Yjs into the repo for live sessions.

## 1. The answer

A chat thread has several writers: in each open tab, the author (send, Apply, Discard, regenerate, compaction) and
the AI (a reply arriving). Today a save writes the tab's whole thread over the stored one, so the last tab to save
wins and another tab's messages can be lost (§2). The fix is a data type that merges every writer's changes into the
same result in any order: a CRDT (conflict-free replicated data type).

**Decision: Yjs (option B), the owner's choice after the bake-off (§10).** It is already a dependency (`yjs` 13.6.33) and the model live sessions use
(`docs/src/components/studio/live/live-controller.ts`). It costs about 23 KB gz in the chat's lazily loaded code and
nothing at boot. It retires the merge rules #3138 had to write by hand: `mergeThreads`, the fallback fingerprints,
`ownMarks` and `fromDb`. Those rules took five review rounds, and every round found a defect in the previous round's
fix. A merge we write ourselves is the part most likely to be wrong; Yjs's merge is proven and used widely.

## 2. What goes wrong today

#3138 made two things safe: a tab still on an older build, and a save that falls back to localStorage. The ordinary
case is not safe:

1. Tab A and tab B both show deck D's chat.
2. In tab A you send a message; the reply arrives and is saved.
3. Tab B's panel still shows the thread without tab A's turn.
4. In tab B you send a message. Tab B saves what it shows plus its new turn.
5. Tab A's turn is gone from storage.

This is last-writer-wins, as it was when chats lived in localStorage. #3138 does not make it worse; it does not fix
it either. Within one tab, #3138 fixed the same shape between the author and a streaming reply (Apply during a reply
was undone when the reply landed).

## 3. What a fix must guarantee

1. **No writer's message is lost**, whichever tab or order the saves come in.
2. **Deliberate removals hold.** A regenerate (a reply replaced), a compaction (early turns replaced by a briefing), a
   discarded edit and the 60-message cap must not be undone by a tab that still holds the old messages.
3. **Changed fields converge.** An edit applied in one tab and a different card answered in another both stand.
4. **A reply stays next to its question**, even when another tab adds turns while it streams.
5. **The open panel shows other tabs' turns live**, so the author does not build on a stale view.
6. **Backups, restores and the localStorage fallback keep working**, and an older build's legacy key still merges in.
7. **Bounded cost**: nothing added to the boot path (the Studio route is over its soft budget), storage near today's.

## 4. Options, measured

Measured on this machine against `yjs` 13.6.33 (esbuild minify, gzip; a 60-message thread of about 600 characters
each, every fourth reply carrying a proposal; reproduce with `node ../engineering/decisions/2026-11-12-chat-threads-crdt/measure.mjs` from `docs/`):

| | A. Purpose-built CRDT | B. Yjs | C. Yjs for chats and decks |
|---|---|---|---|
| What it is | Messages keyed by a permanent id, ordered by a hybrid clock, each changeable field last-writer-wins, removals kept as tombstones | One `Y.Doc` per deck's chat: a `Y.Array` of `Y.Map`, one map per message | B, plus deck text as `Y.Text` (the live sessions' model) |
| Code we own | The merge itself, about 200–300 lines, and its proof | The data mapping and persistence; the merge is Yjs's | B, plus moving deck storage |
| Added bytes | 0 | about 23 KB gz, loaded with the chat, 0 at boot if `chat-store.ts` imports Yjs dynamically (§5.3) | B, plus Yjs on the boot path (decks load at boot) |
| 60-message thread (ids included) | 45,360 B (+7.8% over JSON's 42,096) | 44,844 B (+6.5%) | as B |
| After 30 flag edits and a compaction | grows with tombstones until collected | 16,545 B (JSON: 14,987) | as B |
| Open a 60-message thread | 0.15 / 0.24 / 0.18 ms | 0.27 / 0.47 / 0.53 ms | Accordo, 1.8–3.0x |
| Removals | our tombstones, and a rule for collecting them | built in, collected by Yjs | built in |
| Stored form | readable JSON | binary updates (base64 in a backup) | binary |
| Cloud sync later | possible: a state merge | ready: ship Yjs updates | ready, and decks too |
| Risk | the merge is ours; our track record on #3138 is five defective rounds | a dependency's semantics (§5.6); a one-way format change | B, plus the largest migration in the Studio (decks), on the boot path |

**Why B over A.** A is smaller and keeps JSON readable, but its correctness rests on us, and #3138 is the evidence
of what that costs. B's merge is proven, its removals are native, it is already in the repo and in the live sessions,
and its bytes stay out of boot. **Why not C now.** Decks load at boot (Yjs would cost the boot path 23 KB gz on a route
already over budget), the migration is far larger, and deck text across devices is the cloud-workspace problem; it
belongs in that design, starting from the live sessions' `Y.Text` model.

## 5. The design (option B)

### 5.1 Data model

- One `Y.Doc` per deck's chat, a `Y.Array('messages')` of `Y.Map`s.
- Each map holds one message: `id` (a random 128-bit id), `role`, `content` and the existing optional fields
  (`proposed`, `applied`, `autoApplied`, `autoHeld`, `appliedCount`, `refused`, `action`, `activity`, `usage`, `compacted`, `trace`, `photos`, `videos`; `ChatMessage` in `studio-store.ts`). Fields that never change after
  creation (`content`, `role`) are written once; fields that change (`applied`, `proposed`, `action.state`) are keys
  set in place, so concurrent changes to different keys both stand.

### 5.2 Every author and AI action, as an operation

| Action | Operation |
|---|---|
| Send | push a message map |
| A reply lands | insert after its question's item (a Yjs relative position), not at the end, so a turn another tab added meanwhile cannot split question and answer |
| Apply, Discard, answer a card | set a key on that message's map |
| Regenerate | delete the reply item, insert the new reply after the question |
| Compaction | delete the summarized range and set `compacted` (the briefing) on the first kept message, as `applyCompaction` (`chat-compact.ts`) does today |
| Undo compaction | re-insert the saved messages before the first kept one and delete its `compacted` key |
| 60-message cap, old traces | delete the oldest items, carrying a deleted message's `compacted` onto the new first one (as `saveChat` does today); delete the `trace` key of older replies |

Two tabs capping or trimming the same items converge, because a Yjs delete of an item already deleted does nothing.

### 5.3 Storage and saving

- **Yjs stays off the boot path.** `chat-store.ts` is imported at boot (through `studio-store.ts`), so it loads `yjs` with `import()` when a chat is first read, never statically. The synchronous reads that exist today (`readChat`, used by the backup, the stats and the panel's first render) read a plain JSON view the store keeps of each loaded document, so they stay synchronous; `hydrateChat` / `hydrateAllChats`, already asynchronous, are where Yjs loads.
- The `chats` store keeps `{ deckId, v: 2, update }`, where `update` is the document's encoded state.
- **A save never replaces.** It reads the stored update, merges it with the tab's changes (`Y.mergeUpdates`), and
  writes the result, in one IndexedDB transaction. Merging is commutative and idempotent, so the save order between
  tabs does not matter and a repeated save changes nothing.
- **Fallback**: when IndexedDB refuses, the tab's update goes to localStorage (base64), and the next load merges it
  in like any other update. The fingerprint machinery is not needed: merging an update twice is harmless.

### 5.4 Across tabs

The tab broadcasts each change (`BroadcastChannel`, the update bytes). Another tab applies it to its document, and
the open panel re-renders from the document, so it never shows a stale thread (requirement 5). A reply streaming in a
tab is unaffected: it lands as an insertion after its question.

### 5.5 Migration from today's records

- A v1 record (`{ deckId, messages: [...] }`, #3138) converts to a v2 document **inside the readwrite transaction that
  reads it**, so two tabs cannot each convert it into two documents with duplicated messages (Yjs would keep both).
  The first transaction to see v1 converts it; the other sees v2.
- A legacy localStorage key from an older build converts to messages and merges by content once, the rule #3138
  already has (`mergeThreads`), kept only for this one-way door, then the key is deleted after commit.
- Backups keep chats as readable JSON (`toJSON()`), and a restore builds a document from them and merges it into the
  stored one: the "only where this browser has none" rule goes away, because merging cannot lose either side.

### 5.6 What to watch in Yjs's semantics

- **Concurrent inserts at the same place** are ordered by Yjs's client id, not by time. Two tabs' turns may interleave
  in either order; each turn stays together, because a question and its reply are tied by relative position (§5.2).
- **Concurrent writes to the same key** resolve deterministically, not by time. Only one key per action changes, and
  the same author rarely sets the same flag two ways in two tabs at once; either result is a valid state.
- **Document growth**: deletions leave small tombstones; measured, a thread after 30 edits and a compaction is 16.5 KB
  against 15 KB of JSON. Garbage collection is on by default and must stay on.
- **Upgrades**: Yjs's update format is stable across 13.x; a major upgrade needs its own check.

## 6. Out of scope: deck text

Two tabs editing the same deck is also last-writer-wins today, and the cloud workspace ("synced, coming soon" in
Workspace → Data) will need decks to merge across devices. That is option C, and it is a larger decision: decks load
at boot, so Yjs would reach the boot path, and the migration touches every deck. It belongs to the cloud-workspace
design, which should start from the live sessions' `Y.Text` model. §6 of the 2026-11-11 note lists what moving deck
text out of localStorage requires either way.

## 7. Decision

**The owner chose B, Yjs, on 2026-11-12**, after the bake-off (§10) measured it against A, a library of our own.
With it goes Yjs's roughly 23 KB gz in the chat's lazily loaded code (it never reaches boot).

Accordo is kept in reserve, not thrown away (the owner, 2026-11-12). It stays in `experiments/accordo/` with its gate,
mutants and benches, and `followups.d/3147-p2-accordo-next-round.md` records what its next round needs and when to pick it
up. The Yjs build is §11 (it was `followups.d/3147-p1-yjs-chat-store.md`).

## 8. Plan, once chosen

One PR, on top of #3138 once it merges (HARD RULE #17: not stacked while #3138 is open):

1. `chat-store.ts` on Yjs (§5.1–5.4), with `import('yjs')` so nothing reaches boot (checked by the route budget); the v1 migration in its transaction (§5.5).
2. `MastroChat.tsx` (then `ArchitectChat.tsx`) reads from and writes operations to the document; the panel observes it.
3. Tests that wait on signals, not time (HARD RULE #32):
   - a `fast-check` property test (a dependency already): random interleavings of sends, replies, applies, regenerates,
     compactions and caps across 2–4 simulated tabs, delivered in random orders, must converge to one thread that
     keeps every surviving message and every deliberate removal, seed printed;
   - real-browser two-tab and three-tab tests on Chromium, Firefox and WebKit: concurrent sends, a reply streaming in
     one tab while another sends, a regenerate in one tab while another applies;
   - the two-build test (`2026-11-11-studio-storage-pointer-records/old-new-tab.cjs`) against the v1 store;
   - the iOS suite `ios-safari-chat-storage` extended to a v2 document.
4. Verification at the trio tier (HARD RULE #25): it migrates user data a second time and replaces the merge rules.

## 9. What it retires from #3138

`mergeThreads` (kept only for the one-way legacy-key door), the fallback fingerprints and `ownMarks`, `fromDb`, the
"write the whole thread" save, and the restore's "only where empty" rule. What stays: the IndexedDB store, the idle
migration, the localStorage-fill warning, the error notices, and the panel's wait-for-load gate.

## 10. Bake-off: Yjs against a library of our own

The owner asked for metrics before choosing, and would rather write a dependency-free library for general use than
fit Yjs where it does not belong. So we wrote one, **Accordo** (`experiments/accordo/accordo.ts`,
about 330 lines, no dependencies, no DOM), and ran both through one interface (`contender.ts`), one correctness gate
and one set of workloads. Everything below reproduces from `docs/` or the `experiments/accordo/` folder (commands in each file's
header).

### 10.1 The two contenders: five rounds of Accordo, four audits

- **Accordo.** An ordered list of records. Order is a tree (the RGA scheme: each record names the record it went in
  after). Each change carries a per-replica sequence number with no gaps, so a lost broadcast is asked for again;
  fields are last-writer-wins on a Lamport clock; a delete is final. An append yields to a concurrent insert after
  the same record, so a reply stays next to its question. JSON on disk.
- **Yjs 13.6.33**, used as a careful integration would: a `Y.Array` of `Y.Map`, an id index kept current by an
  observer, a fast path for appends, each turn in one transaction, the V2 update encoding.

Each round of Accordo went to an independent auditor, and each audit found real defects:

| Round | Design | The audit found |
|---|---|---|
| 1 | fractional position keys | concurrent turns interleaved; every delta carried the whole deleted set; one lost broadcast diverged a tab for good; the harness was unfair to Yjs (V1 encoding, a scan per write, no transactions) |
| 2 | RGA tree, gap-free sequences | a change overwritten or wiped by a delete was never resent, so a receiver's version vector stalled below it and every later pull resent everything above (903,876 B to an up-to-date peer); reopening under the same replica id reused an id and crashed; `NaN` and shared references leaked through `encode`; the gate could catch none of these; the aged-sync timing was noise |
| 3 | round 2, fixed | **two tabs deleting the same reply concurrently could leave it alive on a third tab for good**, with every version vector equal (each tab kept the first delete to arrive, so their superseded ranges pointed at each other); reopening under the same id from an OLDER save reuses ids; applying a large state was quadratic; "perfect placement" held only for the stated seeds; the gate missed the first finding at 24,000 sessions |
| 4 | round 3, fixed | no defect in the merge: about 440,000 random sessions across two harder searches (3–7 tabs, concurrent deletes and writes on shared records, partial-row broadcasts, whole states onto non-empty tabs) found no divergence, and a reasoned argument backs it. But the gate could not catch a revert of the actual delete fix (both fixed scenarios started the third tab empty); a wire with children before their origins still applied in quadratic time; and `mutants.mjs` wrote mutants over the tracked file while it ran |
| 5 | round 4, fixed | not audited; its one code change (apply) was checked equal to round 4's on 3,000 replayed inputs |

Round 3 fixed round 2's findings: a delta names the sequences the sender holds but no longer stores (superseded), so
a receiver holds them too; a stored state carries the sender's version vector; a replica reopened under its own id
from its latest state resumes its sequence; values are copied as JSON. Round 4 fixes round 3's: every replica keeps
the LATER of two concurrent deletes, and a whole row always carries its delete; applying a state rebuilds its waiting
list once per pass instead of splicing each row. Reopening under the same id from an older save is documented as
unsafe on `RecordList.decode`, as for any replica id (a session must never reuse an id with an older history). Round 5
fixes round 4's: a third fixed scenario (the third tab already holds the reply) that fails without the later-delete
rule, a mutant aimed at that rule alone, apply in linear time in any row order (a waiting row is released when its
origin arrives; 20,000 reversed rows load in about 0.1 s, against 13 s), and mutants run on a temporary copy.

### 10.2 Correctness gate (`property.ts`, `mutants.mjs`)

fast-check, 1,500 random sessions per seed on seeds 42, 7 and 1234: 2–4 tabs send, reply, apply, discard,
regenerate, answer cards, compact, sync partially, resend stale deltas, broadcast with random drops and **reload from
storage**; then they fully sync. Afterwards every tab must hold the same thread, nothing may be lost, nothing deleted
may come back, and **a pull between two synced tabs must be as small as a tab's pull from itself** (no stalled
version vector). Replica ids are seeded, so every count below reproduces exactly.

| | Accordo | Yjs |
|---|---|---|
| All tabs agree, nothing lost, nothing deleted comes back, nobody owes anybody | pass, 4,500 sessions | pass, 4,500 sessions |
| Two tabs answer one card differently, any sync order | pass | pass |
| Reopened under its own replica id from its latest state, then edited (Accordo only) | pass | not applicable |
| Two tabs delete the same reply; a third learns of it by broadcast and pull (3 fixed scenarios; random search missed this) | pass | pass |
| A reply split from its question by a concurrent turn (measured, not a failure) | **0 in 4,500** | 9 in 4,500 (0.2%) |

`mutants.mjs` proves the gate can fail. It removes one safeguard at a time, on a temporary copy, and runs the gate:

| Mutant | Result |
|---|---|
| no gap detection (the vector jumps over a missing change) | caught |
| no superseded ranges (round 2's stall) | caught |
| no sequence resume (round 2's crash) | caught |
| the first delete to arrive wins (round 3's divergence) | caught |
| no append yield | measured: 2 of 1,500 replies misplaced (0 with it) |

### 10.3 Performance (`bench.ts`, `browser-bench.mjs`; `results/`)

Medians. A "turn" is a 200-character question and a 600-character reply; every fourth reply carries a proposed edit.
"Aged" is a thread after 10,000 random actions under the 60-message cap (60 messages live). Browser figures are
Chromium / Firefox / WebKit; Firefox and WebKit clamp the clock, so their smallest figures are coarse.

| Workload | Accordo | Yjs | Better |
|---|---|---|---|
| Store a 60-message thread, raw / gzip | 35.4 KB / 8.5 KB | 30.6 KB / 7.3 KB | Yjs, by 13% / 14% |
| **Store an aged thread, raw / gzip** | **904 KB / 181 KB** | **105 KB / 16.3 KB** | **Yjs, 8.6x / 11x** |
| Open a 60-message thread | 0.15 / 0.24 / 0.18 ms | 0.27 / 0.47 / 0.53 ms | Accordo, 1.8–3.0x |
| Open a 600-message thread | 1.4 / 2.8 / 1.6 ms | 2.1 / 4.5 / 5.5 ms | Accordo, 1.5–3.4x |
| Open an aged thread | 13 / 27 / 24 ms | 10 / 21 / 14 ms | Yjs, 1.3–1.7x |
| One turn | 0.02 / 0.04 / 0.03 ms | 0.03 / 0.06 / 0.05 ms | even (all far under a frame) |
| Apply, regenerate, compaction | 0.03–0.17 ms | 0.03–0.18 ms | even |
| Broadcast after one turn (fresh / aged) | 1,115 B / 1,171 B | 979 B / 997 B | Yjs, by 12–15% |
| A pull with nothing new, aged | 15 B | 41 B | both negligible |
| A tab one turn behind pulls and applies it, aged | 1.2 / 2.3 / 2.4 ms | 0.7 / 2.0 / 1.3 ms | Yjs, 1.1–1.8x |
| Four tabs, 50 offline actions each, full merge | 4.3 / 6 / 7 ms, 340 KB sent | 11.4 / 18 / 11 ms, 286 KB sent | Accordo on time, 1.6–3.0x; Yjs on bytes, 16% fewer |
| Heap per open 60-message thread (Node) | 82 KB | 163 KB | Accordo, 2x |

Round 2's "Yjs syncs an aged thread 6x to 200x faster" was the stall bug and a noisy measurement (a difference of two
timings); the sync row is now timed directly. Round 2's four-tab bytes (621 KB) were the stall bug too.

### 10.4 What the numbers say

With its bugs fixed, Accordo is as fast as Yjs or faster everywhere but on an aged thread, uses half the heap, and
split no reply from its question on the three stated seeds (on other seeds it split up to 2 in 3,000, and none on some, so this is a
lower rate than Yjs's, not zero). Yjs wins one thing by a wide margin: **an aged thread's stored size, 8.6x
smaller.** That gap is encoding, not algorithm. Both libraries keep a small marker for every deleted list entry (Yjs
replaces a deleted item's content but keeps the item); Yjs writes those markers in a binary, run-length form, while
Accordo writes each as a JSON row of about 83 bytes. The aged thread holds 10,477 such markers in about 3,400 runs, so
a run-length binary encoding should bring Accordo near Yjs's size. That is an estimate; nobody has built it.

So the choice is not "a proven merge against a weaker one". It is:

- **B, Yjs:** ready now, smaller on disk today, and maintained by others. It costs about 23 KB gz in the chat's lazy
  code, and splits a reply from its question in about 0.2% of concurrent sessions unless the design stores a turn (a
  question and its replies) as one `Y.Map` (unmeasured).
- **A, Accordo:** zero dependencies and general-purpose, faster on fresh threads and lighter in memory, with fewer
  replies split from their questions than Yjs. Before it could ship it needs a compact encoding, and an audit of round 5 and of that.
  Each of the first three rounds passed this gate as it stood and still had defects an auditor found, the third a
  divergence, so the maintenance and review cost is the real price of A.

**Recommendation, and the owner's choice (§7): B (Yjs)**, for these reasons: the storage gap is real today, closing
it is unbuilt work, and three audits in a row found defects in our own merge after it passed every test we had (the fourth found none in
the merge, but a gap in the test that guarded the third's fix). Should
a library of our own come back, the next round is the compact encoding plus an audit; the gate, the mutants and the
benchmarks here are ready to judge it, and the gate becomes the Yjs chat store's property test (§8).

## 11. As built (2026-12-20)

The build of §8, where it refines §5. An adversarial trio (red-team, inversion, checker; HARD RULE #25) read the first
draft of this section before any code; what it changed is marked *(trio)*.

### 11.1 Every save is a change, never a whole thread

The panel keeps building arrays, as today, but every save names the view it started from:
`saveChat(deckId, next, base)` (chat-store.ts `writeChat`, chat-doc.ts `applyDiff`). Only the difference from `base` to
`next` is applied to the deck's `Y.Doc`, in one Yjs transaction:

- **Insert** a message of `next` that is new to this tab: not in `base` and not in the document *(trio: an id `base`
  held that the document no longer does was deleted elsewhere, and a stale tab must not put it back)*. It goes right
  after the nearest message before it in `next` that the document still holds; nothing before it: at the start;
  everything before it gone: at the end.
- **Delete** a message of `base` missing from `next`, by id. A message `base` never had (another tab's turn) is never
  deleted.
- **Change** only the top-level keys that differ between `base` and `next`, so another tab's change to another key
  stands.
- **No `base`** (a restore, a new deck's first line): add-only. A message with no id (a backup from before ids) merges
  by content, tail only (11.4).

**A reply is its own operation** *(trio)*: `addReply(deckId, questionId, reply, replacing)` inserts it right after its
question and stores `replyTo`, and the view keeps every reply under its question even when another tab's turn went in
at the same place concurrently (Yjs orders those by client id, §5.6). Regenerate passes the replaced reply in
`replacing`, deleted in the same transaction. A reply whose question the document never held (the thread was cleared
while it streamed) is dropped.

**Removals hold** *(trio)*. Every delete records the id, with a hash of its words, in the document's `gone` map.
An add-only write never inserts a `gone` id; a copy of a `gone` id (another tab inserted the same id concurrently) is
hidden by the view and removed by the next local write; Undo compaction clears the ids it puts back. The property
gate found the concurrent-copy case (a restore in one tab while another compacted) before it shipped.

### 11.2 Ids

`ChatMessage.id`: 128 random bits, base64url, set where a message is created (send, reply, a new deck's first line);
the store stamps any message that reaches it without one, and every converted message gets one. The model's history
is built from role and content only, so the id never reaches it.

### 11.3 The panel shows the store

`messages` in `MastroChat.tsx` is only ever a view the store handed out: the stand-in, the loaded thread, or the thread
after any change. `subscribeChat(deckId, fn)` fires after every change, this tab's or another's, and the panel adopts
`readChat(deckId)`. No save calls `setMessages`, and the old save-on-change effect is gone. Card actions (apply,
discard, answering a card) find their message **by id** in the current view *(trio: an index shifts when another tab's
turn arrives)*. A view reuses the object of every unchanged message, so a past turn does not re-render. Undo
compaction stays offered while the view right after the compaction is on screen. A dev build warns when a save's
`base` is not a view the store handed out.

### 11.4 Storage

- **A new database**, `lattice-studio-chats-v2` *(trio: instead of bumping the old one's version)*:
  `{ deckId, v: 2, update }`, the document's V2 state. The previous build's database is read, never written, so a
  rollback still opens its own and sees the chats as they were when they moved. A record there merges in by content
  when it is new or an older tab changed it since (its fingerprint is kept in the v2 record, in the same transaction).
  The previous database is never created when it does not exist.
- **Legacy threads merge tail only** *(trio)*: from an older build's key, the previous database or a backup with no
  ids, only the messages after the last one both threads share go in, and a message whose words match a `gone` entry
  never does. So a regenerated reply or a compacted run that an older tab still holds does not come back.
- **Load** is one readwrite transaction (v1 conversion and the legacy merges inside it, so two tabs cannot each
  convert a record). **Save** is one readwrite transaction: apply the stored state (other tabs' saves), write the
  merged state. `yjs` is loaded before either opens, because WebKit ends a transaction at the first await. Saves of a
  deck run one at a time, and a save asked for while one runs is folded into the next.
- **Drop and Clear all leave a record** *(trio)*: a dropped deck's `{ dropped: true }` and a Clear all counter. A save
  from a tab that loaded the deck before either is refused, so a tab that missed the broadcast (a frozen iOS tab)
  cannot write the thread back; only an add-only write (a restore) may revive one. Both also clear the previous
  database, so it cannot merge back in.
- **The cap and old traces** are trimmed by the store on the merged document after each local change, the same way in
  every tab, so tabs that trim converge.
- **Fallback**: when IndexedDB refuses, the document's state goes to localStorage under `lattice-studio-chatdoc-<deck>`
  (a prefix an older build never reads as a thread; in `DECK_CONTENT_PREFIXES`, so Clear all and the stats see it),
  merged with what another tab put there first. When that is refused too, traces are cut to 3, then 0. The cut is
  made on a copy, but the copy carries it as Yjs deletions, so once the key is merged the traces are gone in every tab:
  a full disk costs traces, as it always did, never a reply. (The trio asked for more; the grader showed a copy cannot
  give it, so this says what happens.) The next load merges the key and removes
  it while it still holds what was read. Without IndexedDB at all, the key is the store.
- **Growth, measured, and linear** *(trio)*: every page load is a new Yjs client, and the state keeps about 100 B for
  each, for good: 140 KB at 1,000 sessions, 241 KB at 2,000, 443 KB at 4,000 (60 messages, 30 K characters as JSON).
  In IndexedDB that is cheap. Without IndexedDB (the localStorage store, base64) 4,000 sessions on one deck would be
  about 590 KB of a 5 MB allowance; reusing a tab's client id would end the growth, at the price of a lock between
  tabs, and is not built. The record of deleted ids keeps its newest 1,000 (`CHAT_GONE_KEEP`), numbered so every tab
  prunes the same ones (a Y.Map does not iterate in the order keys were set). `chat-doc.growth.test.ts` fails past
  192 KB at 1,000 sessions or past the bound.
- **A save in flight when the page goes away** (a reload right after a reply lands) is written to the fallback key on
  `pagehide`, synchronously, since the transaction reads before it writes and the page can end in between; the next
  load merges it in.
- **A thread deleted or cleared under an open panel** (another tab, or a save refused for that reason) makes the panel
  reload it, and the author is told the save did not land, instead of the next message vanishing.
- **A read that fails** gives the deck an in-memory document: the panel works, saves are refused, the author is told
  once.
- **The restore keeps "only where this browser has none"** for a deck that already exists *(trio: the earlier plan to
  drop it is withdrawn; `gone` backs it up)*.

### 11.5 Across tabs and in memory

`BroadcastChannel('lattice-studio-chat-docs')` *(trio: a new name; the previous build's channel carries another
message shape)* carries `{ deckId, update }` for each of this tab's changes, and `{ drop }` and `{ all }`. Only this
tab's own changes are trimmed, stored and broadcast: a change heard from another tab is shown and nothing else *(trio:
no echo writes)*. An update heard while the deck is still loading is held and applied after the load (#4088's race).
Documents loaded only for a backup or the storage stats are released afterwards (`releaseBulkChats`).

**Nothing new reaches the boot path.** `chat-store.ts`, which every caller imports and studio-store.ts loads at boot,
is a small face: the stand-in read, the listeners, the error queue and the idle migration check. The store itself
(`chat-engine.ts`), `chat-doc.ts` and `yjs` load together with `import()` (the cap's two numbers sit in
`chat-limits.ts` so the boot path can name them); once loaded, every call goes to the engine synchronously.
`yjs` and the store reach no eager bytes. They load when a chat is first read: when the chat panel opens (its shell starts the load
while the panel's own code downloads), and at idle when a legacy thread is waiting to move (`scheduleChatMigration`).
No pane opens at boot (`StudioShell.tsx` `activePane` starts empty and is not stored), so the boot path never waits for
it; the bench measures boot, and the time from opening the chat to a thread on screen *(trio)*.

### 11.6 What the PR proves (proof plan)

| # | Claim | Surface | Ceiling |
|---|---|---|---|
| 1 | Two tabs both add turns and neither is lost, in Chromium, Firefox and WebKit; the same browser test fails on main (last writer wins) | browser | VERY HIGH |
| 2 | Another tab's turn shows in an open panel without a reload, in Chromium, Firefox and WebKit | browser | VERY HIGH |
| 3 | Three tabs: a reply streams in one while another sends and a third regenerates; all agree, nothing lost | browser | VERY HIGH |
| 4 | Random sends, replies, applies, regenerates, compactions, caps and restores across 2–4 stale tabs, in any delivery order, converge with nothing lost, no removal undone and every reply under its question (`chat-doc.property.test.ts`, seeds 42, 7, 1234); every mutant in `scripts/chat-doc-mutants.mjs` is caught and the control passes | unit | VERY HIGH |
| 5 | A v1 record converts once inside its transaction; an older tab's later turns merge tail only; the previous database is never written or created | unit | VERY HIGH |
| 6 | A previous-build tab and this build side by side lose nothing (`2026-11-11-studio-storage-pointer-records/old-new-tab.cjs`, rerun on two builds) | live | VERY HIGH |
| 7 | A restore, a frozen tab after Delete or Clear all, and a stale tab after a regenerate bring nothing back | unit | VERY HIGH |
| 8 | Backup, Clear all (the `chatdoc` key included), deck delete, the localStorage fallback and a failed read keep working | unit, browser | VERY HIGH |
| 9 | `yjs` adds zero eager bytes to the Studio route (`check:route-budget`; no modulepreload for its chunk in the built HTML) | live | VERY HIGH |
| 10 | Boot is unchanged in time and bytes (`perf:startup`, main's build against this one), and opening the chat shows the thread no later | live | VERY HIGH |
| 11 | Every new test passes repeatedly and under load (#34) | unit, browser | VERY HIGH |
| 12 | Two tabs chatting, side by side, after each sends and after a regenerate: screenshots in the PR | browser | VERY HIGH |
| 13 | A changeset records the change (#10) | review | VERY HIGH |
| 14 | The iOS chat-storage platform suites (iPhone and iPad simulators on a macOS runner) pass on a v2 document | macOS | HIGH |
| 15 | Two tabs on a real iPhone: a turn in one shows in the other, both kept after a reload (the owner's steps; UNVERIFIED until run) | iPhone | HIGH |
| 16 | Interaction: studio ui × ci: the two iOS chat-storage suites watch the store's new files (chat-engine.ts, chat-doc.ts, chat-limits.ts), so a dispatch runs them on any change to the store; no job or step changes | review | VERY HIGH |

A desktop and a phone over sync is not claimed: chats do not reach Drive in this PR. That is storage slice 8, which
this store unblocks. Built 2026-12-22: each deck's chat syncs as `.lattice/chats/<id>.yjs` and merges into this store
(`chat-engine.ts` `mergeSyncedChat`; `docs/src/lib/drive-sync/README.md` §Chats and settings).

Plan reviewed by: checker (the trio's lens 3, 2026-12-20): added rows 3, 6, 7, 8 (the `chatdoc` key), 10, 13 and 14, the
three engines on rows 1 and 2, and the split of route budget and bench.
