# Workflow — merging

## Merging

- **The owner merges a PR by saying so** (owner, 2026-12-05, #3810: "I type merge #N or merge N and
  you just merge it ... user events are me, agent events are you"; then "keep head and negation").
  An agent drives the PR to green and asks; it never merges on its own. **Scope: authored work.**
  Four machine-generated PR classes auto-merge themselves through the queue: the backlog mirror
  (`sync-backlog.yml`), the release (`release.yml`, where dispatching the workflow *is* the
  authorization), the nightly golden bless (`golden-bless.yml`) and the Dependabot PRs the dependency
  policy names (`dependabot-arm.yml`: security fixes and the patch group on green, the minor group once
  labeled `deps:reviewed`; owner, 2026-12-14, replacing the 2026-12-04 rule of #3810). Every other
  Dependabot PR (the `reviewed` group, a planned major) joins the merge question like any other PR. None
  of the four needs a pre-merge card (#28): there is no agent's work to grade. See
  `engineering/workflow/automation.md` § Automation vs. the main ruleset and § Dependency updates.
- **The owner's words are checked where they are recorded, and GitHub enforces the rest** (owner,
  2026-12-06: "i type words not commands", then "Go ahead with option A: merges go through arm-batch,
  which checks my \"merge #N\" words, and the text-scanning merge guard is retired", event
  `50bf219e-598d-458e-af02-3405dc11921a`). **`node tools/arm-batch.mjs <N…> --arm --word <event id>`
  is the one merge path.** `--word` names the event of the owner's words in this session, once per
  event; one event can cover several PRs. **To find it, run arm-batch first without `--arm`**: the plan
  lists, per PR, the owner's events that approve it and the `afk` that holds now. A refusal names them
  too. (`list_events` on the session, `kinds: ["user"]`, shows the same ids.) The words cover this
  repository only. Before it queues a PR, arm-batch reads this session's record
  and checks the rules below against that event, using the rules as they are on `origin/main`. The
  merge gate hook, `.claude/hooks/owner-merge-gate.mjs` (generated as one file from the approval core in
  `tools/cabina/`: edit there, then `npm run build`), applies the same rules to GitHub's own merge
  tools (`merge_pull_request`, `enable_pr_auto_merge`), matched by name, and to a Bash command only when
  it begins by running `arm-batch` or `revert.mjs` with `--arm`: it refuses a subagent's run, and a run
  with no `--word` (an old checkout's tool). Nothing else in a Bash command is read: a comment, a commit
  message or a file that mentions a merge is not one. On `main`, GitHub
  refuses a direct push for everyone and merges only through the queue, as a squash, on a green `ci`.
  `node tools/revert.mjs N --arm --word <event id>` is the one revert path, checked the same way. The
  rules:
  1. **The owner's word.** The owner approves #N by typing `merge #N` or `merge N` anywhere in a
     message in the session that runs arm-batch, normally the command center (`merge #N, #M and N`
     names several; the typo `merger` counts, a stray `#` between numbers on the same line, as
     in `merge #4083 # #4116`, does not end the list, and a line break does), or by
     picking an option that reads "merge #N" in a question the session asked. `ship #N` and
     `land #N` count the same. It does not lapse; only a later stop (below) takes it back.
     **Group words** cover the PRs of the latest merge question asked before them, bound to the
     heads it showed (owner, 2026-12-05): `merge all`, `ship them`, `merge everything`, `land them`,
     and `ship it` when that question held one PR. A card level narrows it: `merge all very high`
     (VERY HIGH only), `ship the high ones` (HIGH and VERY HIGH), `merge only high` (HIGH only), and
     `except #N` / `but #N` / `skip #N` / `except low` carves out. The verb opens the sentence (after
     "ok", "yes" or "go ahead") and only those objects follow it, so ordinary speech ("the merge risk is
     very high", "we ship them weekly") approves nothing. As the whole message, a bare reply counts
     too, when the merge question was the last thing the session asked: `all`, `very high`, `high`,
     `only high`. Only a question the owner was really shown and answered counts.
  2. **Negation and hedges.** A delay or a maybe in the same clause approves nothing (owner, 2026-12-06,
     Workflow 1.0): "maybe merge #N", "I'd merge #N", "merge #N later", "merge #N next week", "merge #N
     jk", "the bot said merge #N", and "the merge #N …" (a report, not a request). An explanation after a
     comma or dash still approves ("merge #N, it fixes the broken export"), a carve-out still approves the
     rest ("merge #3811 but not #3823"), and a stop later in the message takes back only what it names.
     A negation, a stop or a condition earlier in the same sentence ("don't merge",
     "stop the merge", "if CI is green, merge"), a condition after it ("merge #N once CI is green"),
     a question ("did you merge #N?", "why did you merge #N"), or quoted text (a code span, "double
     quotes", a `>` line) approves nothing. A picked option counts only when its label starts with
     "merge #N", and binds to the time the question was asked.
  3. **The head.** The approval binds to #N's head when the owner said it. If the head was pushed
     after that (the gate reads the push time as the head's first check suite), the merge is
     refused and the session asks once more about the new head.
  4. **Agent events never approve.** Under `afk` (item 5) the approval is still the owner's own typed
     word; a session's 🚦 card only decides which PRs that word covers. Only a turn the harness stamps `human`, a message the owner
     queued mid-turn, or the owner's own pick in a question counts. A relayed session message, a
     desk brief, a subagent report and hook output never do, and **a subagent never arms**: it reads the
     same session record as the session that started it, so the hook refuses a subagent's arm-batch or
     revert.mjs `--arm` run and its call to GitHub's merge tools (the hook's input names the subagent).
     Words typed in another session, or in a command center before a rotation, do not arm here: ask
     again in the session that arms.
  5. **`afk`: a standing "merge all very high"** (owner, 2026-12-06: "afk just means very high merge ...
     if anything requires my attention it wouldn't be very high").
     - **On:** the owner types `afk` (or "going afk", "I'm afk") as its own sentence, in the command
       center. "not afk", "afk?", a quoted or relayed `afk`, and a dialog answer start nothing.
     - **Off:** `back` ("I'm back, what merged?" counts), any stop that covers everything (in the same
       message too), or 12 hours after it was said. A new command-center session starts with it off.
     - **What it covers:** a PR whose newest comment headed `🚦 Pre-merge — #N` passes the same card
       rules as `tools/merge-eligible.mjs`: posted by the owner's account and never edited, VERY HIGH,
       picking MERGE, graded by a checker, and naming the PR's current head SHA. A card that does not
       name its head is not covered (`/confidence` shows it as stale). Never a bot's PR (a Dependabot PR the policy
       names arms itself through `dependabot-arm.yml`; the rest wait for the owner's word), and never a PR the owner stopped by name, or with "hold them"
       while it was in the merge question, until a new `merge #N`. Never a PR that changes what CLAUDE.md
       keeps for the owner: export and fonts, CI and hooks, the gate and the merge tools, the rule docs,
       security code, or a visual surface (layout and plugin code, any CSS, palettes included, images, fonts
       and the package files; owner, 2026-12-06: "Hold them for me") (`AFK_NEVER` in the gate; each is also on `tools/merge-eligible.mjs`'s
       never-merge list). Those come to the owner in the merge question as before.
     - **How it merges:** only through `node tools/arm-batch.mjs <N…> --arm --word <the afk event id>`
       (or GitHub's auto-merge tool, which the hook checks the same way), so the queue still builds every
       PR. Only a PR opened by the owner's account is covered, as in `tools/merge-eligible.mjs`.
       Arm-batch's refusal names every PR afk does not cover, so the command center re-runs it without
       them.
  6. **`revert #N`** (owner, 2026-12-06): a plain command ("revert #N", "please revert #N", "revert
     #N, the export broke") lets `node tools/revert.mjs N --arm --word <event id>` run, the event being those words; a hedged or reported one ("revert
     #N was a mistake", "the revert #N …") does not. The tool reverts #N's squash commit on
     `origin/main` in a temporary worktree, pushes `revert/pr-N` from the repository root, opens "Revert
     #N: …", and arms it only when its head is one commit whose tree is exactly that revert. A branch or
     PR left by an earlier run is reused on the same check. A revert that conflicts, or a PR that was not
     squash-merged, stops with one line for the command center to pass to whoever fixes #N; that fix
     merges on the owner's word. `merge #N` never approves a revert, and `revert #N` never approves a
     merge. GitHub's own revert button still works.
  7. **Stops.** A later stop takes an approval back (owner, 2026-12-05: "i want to be able to say
     don't merge or stop the merge"):
     - naming PRs: `don't merge #N`, `stop #N`, `hold #N`, `cancel #N`, `not #N yet`;
     - everything before it: a message that opens with a stop and approves nothing (`stop`, `hold`,
       `wait`, `no`, `not yet`, `hang on`, `cancel that`, `scratch that`, `nvm`), or one that says
       all (`stop the merge`, `hold everything`, `stop all merges`, `don't merge anything`), with
       `except #N` keeping that PR;
     - the latest merge question's PRs: `don't merge them`, `hold all of them` (with no question,
       everything).
     **A `don't` before a talk verb is talk** (owner, 2026-12-20, the pick "Merge-gate \"don't\"
     bug"): `don't forget to update the docs`, `don't worry about it` and `tests that don't need the
     toast` take nothing back. The talk verbs are a short list (`forget`, `worry`, `bother`, `need`,
     `come`, `mind`…; `TALK_AFTER_DONT` in tools/cabina/core/words.mjs), and a sentence that talks about
     merging or names a PR keeps its `don't` a stop (`don't forget: no merging until the docs are in`),
     and so does one that says `yet`, `today`, `tonight`, `until`, `till`, `anymore` or `close it`
     (`close this`, `close the PR`…; `HOLD_IN_SENTENCE`), as in `don't bother, I'll close it`.
     Every other `don't` reads as a stop, as before: `don't`, `don't merge`, `don't push it through`,
     `don't know yet`, `don't like it`. Another stop in the same message still counts (`wait, don't
     forget the docs`).
     **A typed stop that names no PR counts only in a merge context** (owner, 2026-12-18, event
     `a062120f-1c6d-4772-9296-4818dddedd8b`: "A: merge context + reader"). Such a "bare" stop names no PR,
     no group, nothing to keep and nothing about merging ("stop!", "hold on, fix the hold gate", "looks
     good. wait."); `stop the merge`, `hold #N` and `stop the queue` say what they stop and
     are never bare (`bareStop` in tools/cabina/core/words.mjs). It counts as the owner's stop when, just
     before it (since the owner's previous words, typed or an answer):
     - `afk` holds; or
     - the session queued a merge (arm-batch or revert.mjs with `--arm`, `gh pr merge`, a GitHub merge
       tool) in the last 3 hours and the owner has not stopped every merge outright since: it may still be
       in the queue, and only a dequeue takes it out (owner, 2026-12-18, "A: make it code"; 3 hours is
       the queue's 120-minute check timeout plus the wait in line, `ARMED_HOURS`); or
     - the session asked a merge question or did merge work (arm-batch, revert.mjs, stop-merges.mjs, a
       GitHub merge tool); or
     - the owner's previous words approved a merge (`merge #N`, `ship them`, a "merge #N" pick); or
     - the message opens with a stop ("stop!", "hold on", "wait, …") and the owner's previous words or
       the session's turn talked about merging or named a PR.
     Anywhere else it goes to the AI reader below, as a borderline stop does: it still holds, and the gate
     and arm-batch refuse with `held: borderline stop word, ask the owner: "<sentence>"`. A time that does
     not parse reads as a merge context. **Any bare stop, in a merge context or not, still dequeues what is
     armed:** the gate holds only new arms, so the command center runs `tools/stop-merges.mjs` for every
     PR that is armed or queued the same turn, then `borderline.mjs read --pr` for those PRs when the stop
     was outside a merge context (a dequeue costs a re-arm; a missed stop merges against the owner's word).
     On #4108's export of the 59 typed owner messages of 2026-12-12, this reads 0 as a stop (the earlier
     rule stopped every merge on 4, none meant as one) and sends the 4 to the reader
     (`test/fixtures/merge-gate-typed-stops-4108.json`). That export kept the session's turns only as the
     PRs they named and whether they asked a merge question, not its tool calls.
     A stop word that is only talked about is not a stop (owner's pick A, 2026-12-14: a design note,
     "save and cancel might make sense", revoked live merge words). In a message that approves nothing,
     each sentence with a stop word reads one of three ways (`stopClass` in tools/cabina/core/words.mjs;
     owner, 2026-12-14: "anything borderline gets put to me for clarification"):
     - **talk**, which holds nothing: every stop word is used as a name, after `called`, `labeled` or
       `word`, before `button`, `option`, `label` or `key` ("the stop button"), or `say X or Y`
       ("say cancel or apply");
     - **borderline**, which holds like a stop: a stop word after `and`, `or` or `say` with `might`,
       `could`, `would`, `makes` or `or` after it, which the words alone cannot call talk or a stop
       ("save and cancel might make sense", "ok and stop would be good"), and a bare stop outside a merge
       context (above). arm-batch and the gate refuse with
       `held: borderline stop word, ask the owner: "<sentence>"`. The command center, and only it, then
       runs `node tools/cabina/borderline.mjs read --pr <N…>` (owner, 2026-12-14: "put them in the loop
       only when it is really necessary"). A small model at temperature 0 reads each borderline sentence
       of that message against a fixed rubric, once; the verdict is recorded by event id with its
       confidence and reason. A PR reads TALK only when every sentence does:
       **STOP** at any confidence is the owner's stop; **TALK** at confidence 0.9 or more means "not a
       stop" and approves nothing, so the PR goes in the next merge question and still needs the owner's
       `merge #N`; anything else **ASKs** the owner once, and
       `node tools/cabina/borderline.mjs answer <key> stop|talk --word <event>` records it. The gate and
       arm-batch never call the model, so they stay replayable; AI never approves a merge;
     - **stop**, which holds: anything else (`hey stop`, `put a hold on it`, `I think cancel might be best`).
     A message is borderline only when nothing else in it stops.
     **An unclear stop is asked about at once** (owner, 2026-12-21, event `4808e17c`: "we should use to
     the question tool to ask for immediate clarification"). `I said no`, `I said no to that` and
     `don't need it` (also with `this`, `that`, `them`, `this one`) may stop a merge or may be talk, so
     they neither stop it outright
     nor pass as talk: they hold, in any message, even one that also says `merge #N` (`don't need it,
     merge 4410`, `merge #4410. don't need it`), and arm-batch and the gate refuse with
     `held: unclear stop, ask the owner now: "<sentence>"` (`UNCLEAR_STOP` in
     tools/cabina/core/words.mjs). The command center puts one AskUserQuestion to the owner the same turn,
     "Did you mean to stop the merge of #N?", with `merge #N` and `stop #N` options; the answer decides,
     and the reader is skipped. A revert is held and asked about the same way. A message is unclear only
     when nothing else in it stops; then the other stop keeps its own reach (`hold #N. I said no` holds
     #N only); beside a borderline stop, the unclear one is asked about. Someone else's no (`the linter
     said no`) is talk; `I said no merges`, opening its sentence, is a plain stop. Like
     any stop of every merge, an unclear stop ends `afk`. It does not dequeue a PR already queued, so the
     question goes out the same turn.
     An answer to a question is the owner's answer to that question only (owner, 2026-12-12, event
     `50f93592`: "the goal is to stop only the prs i say hold. everything else have their own answer").
     Only a merge pick merges: any other answer to a merge question (one that offers a `merge #N`
     option or asks "Merge #N…?", not one that only mentions a merge), "None yet" and "later"
     included, holds that question's PRs (owner, 2026-12-12, event `b1334f9d`: "Yes, any non-merge
     answer holds"). A pick (an answer piece that is exactly an option's label) approves the PR its
     label leads with, and the title after it is never read as a hold or a hedge; typed "merge #N …"
     is read as typed, so "merge #N once CI is green" approves nothing, and typed text beside a pick
     that sets a condition, hedges or defers ("…, after CI", "…, after #M", "…, jk"), or holds
     without naming another PR ("…, not yet"), voids the pick and holds the question's PRs. An answer never holds a PR it approves
     ("merge #N, hold #M" holds only #M). On any question, an answer that
     says hold anywhere ("Hold for iPhone check", "Not now", "Yes, hold", "…, so not
     yet"), defers ("Need to see them first", "let me check", "after I look"), or says "no" / "don't" to a question that asks for a merge in any words ("Merge it?", "Good
     to go?", "Ready to land?"), stops the `#N` PRs its question names
     (in its text, header or option labels) and any it names itself, less any it keeps ("hold, but
     merge #N"). So it never takes back a `merge #N` given for another PR in the same round or before
     it. It stops every PR when what it holds is all of them ("hold everything", "stop all merges",
     "pause the rest", "no more merges", with `except #N` keeping that PR) or when the question names
     no PR; "don't merge them" also reaches the latest merge question's PRs, as typed. Any other
     answer ("i don't understand", "No, drop it" to a question that is not about a merge) stops only a
     PR it names next to a stop ("skip #N"). An answer that stops every PR ends `afk`; one that stops
     some PRs keeps `afk` on and holds those PRs. A typed stop is unchanged. A new
     `merge #N` after a stop approves again.
     The gate refuses a merge the owner stopped, but a PR already armed merges without asking it, so
     the command center runs `node tools/stop-merges.mjs <N…>` in the same turn (owner, 2026-12-06,
     Workflow 1.0). It asks GitHub to take a queued PR out of the queue with `dequeuePullRequest`, turns
     auto-merge off, and converts the PR to a draft as a backup (owner, 2026-12-07, option A on #3868).
     GitHub clears `auto_merge` once it queues a PR, so a bare disarm missed every PR waiting behind the
     build slots (red team, 2026-12-06), and a draft alone does not dequeue: the live test drafted #3899
     7 s after it was queued, and the queue landed it 23 min later. The dequeue is GraphQL, which cloud
     sessions cannot reach, so there the tool hands it to the Stop merges workflow
     (`.github/workflows/stop-merges.yml`); the PR stays queued until that run ends. Proven live on
     #3931 (2026-12-07, run 47744952894): the workflow's token dequeued a PR whose queue build had
     started, 9 s after the stop was asked for, and the PR queued ahead of it kept its build. The
     cloud-session hand-off (`workflow_dispatch`) runs only once the workflow is on main: UNVERIFIED
     until its first stop. If a PR still lands, `revert #N` undoes it. On the owner's
     next merge word, the command center runs `npm run pr:ready -- <N>` for each PR the stop drafted that
     the word covers. A stop does not pause the nightly golden bless (owner, 2026-12-06, on #3867: "No,
     keep it running"), nor the bot PRs that arm themselves (the backlog mirror, the release PR): stop
     those by number.
     A stop reaches only the session it is typed in; a merge that already landed is undone only by a
     revert.

  **What this does not stop, said plainly.** Every session acts through the owner's GitHub account,
  so GitHub cannot tell the owner from an agent. A session that writes its own call to the merge queue
  instead of running arm-batch breaks this rule and nothing on its machine stops it, as with a merge
  hidden in a script before. The queue still holds it to a green `ci`. The checks catch honest mistakes,
  not a hostile agent: one that repoints its local `origin/main` ref or writes a row into its own
  record defeats them too (red team, 2026-12-05). The owner can always merge, or revert a bad merge,
  from GitHub itself. **The word rules that run are the ones on `origin/main`**: the hook entry and
  arm-batch both load them from there, so an edited working-tree copy of the rules never decides.
  The arm-batch code that calls them is the working tree's, so the command center arms from a synced
  `main`. A checkout from before the word check still runs the hook on Bash, and the hook refuses its
  old `arm-batch … --arm` with no `--word` (a rollout guard, deleted once no open branch predates it).
  Both fail closed: an unreadable record, event or GitHub read, or a crash, refuses.
- **Below VERY HIGH, ask once.** The command center merges a PR with a VERY HIGH card on the owner's
  word. For a lower card it asks once: merge it below VERY HIGH, or raise it first? It offers "raise" only
  when the card's ceiling says an agent can and the raise loop has rounds left; when only the owner or a
  device can (`ceiling who: owner` or `device: …`), the choice is merge or hold, asked once, and a device
  check stays on the devices desk's list as UNVERIFIED (owner, 2026-12-06, Workflow 1.0: "raise or merge"
  was asked again and again about PRs no agent could raise). The answer is final; steering is followed.
  Two exceptions ask once more at the same head and level, then never (owner's picks, 2026-12-14):
  after the owner tested the PR themselves, the question is asked right away at the card's current
  level with no regrade round (`"reask": "owner-tested"`); after "raise it", once the session reports it
  could not raise (`"reask": "raise-failed"`). `tools/merge-question.mjs` keeps the one-re-ask record.
- **A HIGH card can go into 1.0.0, and the owner still picks each one** (owner, 2026-12-28, command center
  events `d5159342`: "i think if something is high and we have confidence it should merge?" and `a5de4473`:
  "HIGH can merge, I still pick (Recommended)"). The card names what limits it, and the owner accepts that
  limit by picking the PR. This replaces the bar of 2026-12-27 that let speed work into 1.0.0 only at VERY
  HIGH. **It is not permission to merge**: no HIGH card merges without the owner's word for it, `afk` still
  merges only VERY HIGH cards, and a session still raises what it can before it asks
  (`engineering/workflow/pre-merge-card.md` §The raise loop).
- **One merge dialog per check-in, at most every 3 hours** (owner, 2026-12-06, Workflow 1.0; a Monte Carlo
  on 30 days of real PRs, on the Workflow 1.0 plan page and not in this repository, estimated 24 taps a day
  falling to 15, the 90th-percentile wait still under today's). A `card ready` line opens no dialog: the
  command center asks at a check-in 3 hours after its last merge dialog, or sooner when 5 PRs are ready or
  one has waited 4 hours. After the answer it runs `node tools/merge-question.mjs --answered <every PR the
  dialog asked about, "None yet" ones included>`; a dialog lost to a restart is asked at the next check-in.
  **A side question that asks about merging #N never shares a round with #N's merge question** (owner,
  2026-12-18, event `6b2db52f`). In the same round, its answer ("HIGH is enough") is a non-merge answer
  to a merge question, so it holds #N at the same moment as the "merge #N" pick, and the pick is lost
  (rule 7; seen live on #4300). When its answer could change the merge ("test it first?"), ask it in an
  earlier round. Otherwise word it without "merge" ("Is HIGH enough for #4300?"): then an answer that
  is not a hold ("HIGH is enough", "Test it first") holds nothing and the merge pick decides, while a
  hold or a deferral ("not yet", "let me check first") still holds #N.
- **A worker never asks to merge in its own chat** (owner's decision, 2026-11-29). Green, `queue:precheck`
  passing and the card graded, it posts its 🚦 card on the PR and sends the command center
  `card ready #N <sha>` (`communication.md` §Status). `tools/merge-question.mjs` builds the one question,
  one option per PR reading "merge #N …". The words after `#N` are the title's leading words, ending at the
  first one that holds or stops (`HOLD_WORDS` in `tools/relay-word.js`) or that the gate's own parser would not
  read as approving every answer the question allows ("before", "once", "wait", "maybe"). So the question
  always builds, a label never says the opposite of its title ("stop all merges" asks `merge #N, LEVEL`), and
  the gate is never loosened. Send its labels as built; a recommendation, if any,
  goes in an option's description, never its label.
- **A merge desk feeds the command center; it never asks.** A live `desk:merge` orders the ready PRs
  (`npm run merge:order`) and sends the order. For the approved PRs the command center runs
  **`node tools/arm-batch.mjs <N…> --arm --word <event id>`**, never one arm per PR in answer order.
  Arm-batch reads GitHub fresh: PRs sharing no file arm together; of two that share a file (or one that
  `waits on:` the other in its living comment) the second is held until the first lands, so the queue never
  ejects one for the other (owner, 2026-12-01, event `112a5d59-2c12-4678-81a8-947babd98c14`). Only a PR that
  can land counts as ahead: one in the queue, or armed and queueable (no conflict, no failed `ci` on its
  head, at most a check still running, or a green build in its first 10 minutes while `ci-clear-stale`
  re-runs stale failures). An armed PR that cannot land holds nothing back and is listed under "armed but
  blocked" with the reason (2026-12-04: Dependabot #3767, blocked two days, held #3806, #3787 and #3791 over
  `package-lock.json`). A held PR arms on a later run, after its `#N merged` line or at the check-in; if it
  then conflicts, its session merges `main` in (#16). After each merge lands the command center tells the
  session `#N merged at <sha>`, and it posts its 📋 standup and 🎯 brief.
- **A merge question quotes the overlap order**: run `npm run conflicts` (about 1 s warm) and list PRs in
  its `Merge order` (arm-batch's order): independent first, then each cluster sharing files, smaller first,
  so each conflict is met once. Shared files are a lead, not a conflict; `npm run merge:order` checks the
  real one within a cluster.
- **Stale "head not built" failures clear themselves**: `.github/workflows/ci-stale-sweep.yml` runs hourly
  and, on every open PR whose head already has a green `ci`, re-runs the failed ci.yml runs that built
  nothing (owner, 2026-12-05, #3810: "automated and doesn't involve me"). A real failure is never touched
  (`tools/ci-stale-sweep.mjs`).
- **arm-batch checks before and after it arms.** Before, it re-reads each head and its push time (the later
  of its first check suite and the PR's last force-push): a moved head, or one pushed in the two minutes
  before the run, is not armed. After, a moved head is disarmed, and drafted if already queued. Either way
  it is reported so the command center asks about that head (red team, 2026-12-06: disarm-on-push acts only
  on a PR already armed when the push lands).
- **A push disarms**: a new push to an armed PR turns auto-merge off (`.github/workflows/disarm-on-push.yml`),
  so it merges again only on the owner's word on the new head.
- PRs merge into `main` by **squash-and-merge by default**: one reviewable, revertable commit per PR however
  noisy the branch. Rebase-and-merge only for a deliberately curated series of independently meaningful
  commits; never a merge commit. (This is the merge method, unrelated to rebasing: a PR need not be rebased
  to merge, §Keeping an open PR mergeable.)
- **Land a large migration as *one* squash, not N separately-merged commits**: each merge to `main` is a
  drift event for every open PR (`engineering/decisions/2026-06-14-drift-watch-rebase-thrash.md`).
- **Merge queue (live since 2026-06-30).** Authorization stays human; the queue automates what follows
  approval: arm auto-merge, and it builds the PR on current `main` plus any PRs ahead, re-runs the required
  `ci` on that state, and merges only if green. A PR need not be up to date to enter. Settings: §Merge queue
  — the facts.
- **`auto_merge.merge_method` is NOT the method that will land, and on this repo it reads `merge` on
  essentially every PR.** Where a merge queue governs the branch, the queue's own merge method decides
  (`gh`: *"The merge strategy for main is set by the merge queue."*), so a stored `"merge"` on `main` is a
  stale label, not a breach of "never a merge commit": do **not** disable auto-merge over it. Since the
  queue went live, `git rev-list --count --merges --since=2026-06-30 origin/main` is `0`, #1613 included
  (keep the `--since` and unshallow first: `engineering/gotchas/ci.md`, the merge-count entry). **It can also read `null` while the PR is queued** (#3410, #3414, #3412 on
  2026-11-22, each confirmed armed), so `null` is not evidence nothing is queued: `git ls-remote origin
  'refs/heads/gh-readonly-queue/*'` shows one `gh-readonly-queue/main/pr-<N>-<sha>` per started entry; an
  armed green PR with no branch has not started (the queue builds at most `max_entries_to_build`, 3, at
  once). **On a branch the queue does NOT govern, this field IS what lands**, and defaults to `merge`
  (all three methods are allowed): that is the case worth checking. #1912 reports `enable_pr_auto_merge`
  ignores a passed `mergeMethod`; the evidence cannot tell that from "the queue governs", so pass the method
  explicitly anyway. **Do NOT route around any of this by merging directly**: `merge_pull_request` honors
  `squash` but skips the queue's retest against a `main` the PR has never seen, the protection added after
  #1535/#1547 (on #1870 `main` moved nine times during the PR, twice touching its files).
- **An ejection CLEARS auto-merge, and nothing tells you** (#1535, #1547). The queue tests the PR on a
  `main` it has never seen, so a green PR can go red there and be ejected, then sit green and un-queued
  forever. After any ejection: fix, push, **re-arm auto-merge**, and confirm a fresh
  `gh-readonly-queue/main/pr-<N>-*` run. A green check says the PR *can* merge, never that it *is* queued.
- **What ejects a green PR is usually a COMMITTED GENERATED FILE, not a code conflict.** `build:check`
  byte-diffs every generated artifact, and one built from *all* of something (the decision index, `dist/`)
  is stale once another PR on the same input merges ahead, exactly the state the queue builds. So #16
  resolves those mechanically, and a generated file's freshness check should assert only what one PR can be
  responsible for: the decision index in #1547
  (`engineering/decisions/2026-08-10-decisions-index-merge-queue-race.md`), `CHANGELOG.md` in #1593
  (`engineering/decisions/2026-08-11-changelog-fragments.md`), five more aggregates in #1594
  (`engineering/decisions/2026-08-11-generated-artifact-sweep.md`, §1: replay the merge, don't read the
  code). Ask the same of the next committed artifact.
- **Bind a closing keyword to *every* issue the PR resolves**: `Closes #1, #2, #3` closes **only #1**.
  Write `Closes #1, closes #2, closes #3` or one per line. `pr-closing-keywords.yml` fails a bare
  comma-list and `pr-autoclose-issues.yml` closes the whole list on merge as a backstop; fix the keywords,
  don't hand-close stragglers.
- **Never put a closing keyword before an open PR's number**, in the body or a commit message: GitHub
  closes a same-repo PR the same way it closes an issue (the merge of #4241 closed #4137). Write "see #N"
  or "after #N". `pr-closing-keywords.yml` warns on the PR when a keyword names an open PR, code spans in
  commit messages included, and the `closing-keywords` job in `ci.yml` blocks the merge in the queue.
- **Reconcile each closing issue with what shipped — before the merge.** The merge freezes the issue's text
  as the permanent record, so first make it true: tighten a misleading title, strike dropped or split scope,
  note what was deferred (a pointer, `superseded by the PR — see #N`, is enough). The bar: **no closed card
  describes work that didn't happen** (the issue-side of #13); nothing automates it.
- **Post-merge teardown**, once the merge is confirmed: `git fetch origin`; `git reset --hard origin/main`
  (or cut the next branch from `origin/main`); delete the remote branch (usually automatic; a session
  cannot delete one, so a branch left behind goes to the weekly prune issue, `automation.md` §Branch
  prune) and any worktree; post the standup. No drift watch needs stopping (retired, `open-pr.md` §"Keeping an open PR
  mergeable"). "`main` moved under an OPEN PR" needs nothing unless it conflicts; "my PR merged, `main`
  moved" is just a sync, never a rebase trigger.
- After a squash-merge your **local `main` has diverged** from `origin/main` (it keeps the pre-squash
  commits). Never rebase onto or branch from it: `git fetch origin && git reset --hard origin/main`. The Stop
  hook's "N unverified commits / rewrite history" nag is this divergence (`origin/main..HEAD`); the fix is
  to **sync local `main`**, never to force-push or rewrite shared history. GitHub is the source of truth:
  squash merges are committed by `noreply@github.com` and show **Verified** whatever local `%G?` says.

### Merge queue — the facts

Read this instead of working the queue out again. Every claim here was checked
against the live ruleset and GitHub's docs on 2026-09-28.

**The ruleset** is `Main Merge Queue` (id `18317422`, `refs/heads/main`, no bypass
for anyone). Read it live — the values below can drift from the repo settings:

```bash
curl -sS -H "Authorization: Bearer $GITHUB_TOKEN" \
  https://api.github.com/repos/Laticent/feybon/rulesets/18317422 \
  | python3 -c "import json,sys; [print(r['type'], r.get('parameters','')) for r in json.load(sys.stdin)['rules']]"
```

| Setting | Value when read on 2026-09-28 — re-read live | What it means for you |
|---|---|---|
| `merge_method` | `SQUASH` | Every queued PR lands as one squash commit, whatever `auto_merge.merge_method` says |
| `grouping_strategy` | `ALLGREEN` | A group merges only if every PR in it is green; a red one is removed and the rest re-tested |
| `max_entries_to_build` ("Build concurrency") | 3 (lowered from 5 by the owner 2026-11-21, read from the settings page; `engineering/decisions/2026-11-21-ci-load-plan.md` D4) | Up to three queue entries run CI at once, each on top of the ones ahead. At about 15 jobs each that is about 45 of the Team plan's 60 Linux slots, which leaves room for PR pushes; when one entry fails, at most two behind it are thrown away and re-tested |
| `min_entries_to_merge` / `max_entries_to_merge` ("Minimum / Maximum group size") | 1 / 3 (read 2026-11-21) | A group merges one to three PRs together |
| `min_entries_to_merge_wait_minutes` | 5 | The queue waits up to 5 minutes to fill a group |
| `check_response_timeout_minutes` | 120 (raised from 60 by the owner 2026-10-29, after runner contention pushed queue runs past 60 minutes and ejected PRs that had only been waiting; `engineering/decisions/2026-10-30-ci-pipeline-stages.md`) | A `ci` run that has not reported in 120 minutes fails the entry |
| Required check | `ci` (the aggregate job in `ci.yml`) | The only check the queue waits on — CodeQL is not in it |
| `strict_required_status_checks_policy` | `false` (turned off by the owner 2026-10-06; it was `true` when read on 2026-09-28) | "Require branches to be up to date". Even when it was on, it did **not** stop a behind PR entering the queue: 12 of the last 15 queue entries up to 2026-09-28 were behind `main` (by 1–8 commits) and 11 merged green. It only made GitHub label behind PRs "out-of-date". The queue tests every PR against current `main`, so the setting added nothing. **Ignore an "out-of-date" label if it ever comes back** |

**What the queue does.** It creates a temporary `gh-readonly-queue/main/pr-<N>-*`
branch holding current `main`, every non-failing PR ahead of yours, and your PR.
`ci.yml` runs on it through the `merge_group` event with every tier forced on. If
it passes, that exact tree becomes `main`.

**What that means for an open PR:**

- **A PR does not need to be up to date to enter the queue** ([GitHub docs: Managing
  a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)).
  Do not rebase to make it current (HARD RULE #16).
- **Another PR merging does not turn yours red.** Your PR's own `ci` result stays
  what it was. If the PR page shows red after a merge, it is either a real conflict
  (`mergeable_state: dirty` — rebase) or a check that is not `ci`.
- **A Claude Code hook warns before a needless catch-up**: `.claude/hooks/warn-needless-catchup.sh`
  warns (only) before an agent's `git rebase|merge|pull … main` when the branch merges cleanly. A rebase is
  still right on a real conflict, for a specific commit from `main` (name it in the commit message), or
  after an ejection. GitHub's "Update branch" costs the same CI run.
- **Drafting does not stop a merge-group run already in flight.** #3386, drafted mid-run on 2026-11-21,
  merged its old head anyway (the run held the branch locked; #3409 restores it; its reported auto-merge
  disable left no event in GitHub's log, so whether it took effect is unknown), and #3899, drafted 7 s
  after queueing on 2026-12-07, landed 23 min later. **Removing the PR from the queue does stop an
  in-flight run**: `dequeuePullRequest` took #3931 out mid-build on 2026-12-07 and its queue branch was
  deleted (run 47744952894). Stop a queued PR with `node tools/stop-merges.mjs <N>`, never a draft.
- **Direct merges are refused**: `merge_pull_request` returns 405 "Changes must be made through the merge
  queue". After the owner's typed approval and the head check, arm with
  `node tools/arm-batch.mjs <N…> --arm --word <event id>` (squash).
- **The queue cannot fix a real conflict.** A textual conflict, most often a committed generated file (a
  gallery PDF, a showcase WebP, a bundle, a golden), keeps the PR out or ejects it: the one case that needs
  a rebase. PRs no longer commit PDFs, indexes are not committed and the route budget takes a per-PR file;
  committed generated JS under `lib/` is the one class left, deferred by the owner
  (`engineering/decisions/2026-10-06-conflict-reduction.md` §5).
- **An ejection clears auto-merge.** Re-arm it after the fix (§Merging, above).
- **`golden-diff` and `studio-smoke` run only on `pull_request`, never in the queue**, so on a behind PR
  their images compare against your last push's base and can be a few merges old; `ci` still gates
  correctness. (`studio-smoke` ran in the queue, unread, until 2026-10-29: the queue forces the `docs` tier
  on and its `if` did not check the event.)
- **`unit (node 24)` runs only in the queue, and only when a group changes a dependency or CI path** (any
  `package.json` or `package-lock.json`, `.nvmrc`, `.github/**`; since 2026-11-29, the owner's option 2 on
  #3656); a PR runs `unit (node 22)` alone. In 999 PR runs and 100 queue runs node 24 caught nothing node 22
  did not. A node-24-only break in code that changes no dependency can land; `unit-node24-nightly.yml` runs
  the full suite on 24 nightly and its red goes to the deps/nightly desk
  (`engineering/decisions/2026-10-29-ci-job-tiers.md`).
- **`integration` (the render slice) runs only in the queue** since 2026-11-21 (the owner's D2,
  `engineering/decisions/2026-11-21-ci-load-plan.md`; it was 40% of PR job-minutes). **So before the merge
  ask, a PR that touches the `code` paths runs the slice locally**, with the venue conformance ratchet
  (`integration-venue`, the tier's own ratchet leg beside its five shards): `npm run evidence` lists both as "the PR render slice", and
  `pre-merge-card.md` §The raise loop runs every `local` row before the first grade. Skipped, a render break first shows as an
  ejection that re-tests every entry behind it. In the queue, `ci` fails a run whose `integration` was
  skipped, so the tier cannot drop out of the one place it runs.
