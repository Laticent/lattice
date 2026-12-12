# Workflow — the OpenRouter budget

## OpenRouter budget — our key stays cheap (HARD RULE #24)

We have a paid `OPEN_ROUTER_KEY` in the environment. Two failure modes to prevent, and
they are **separate**:

1. **Don't expose it to the site.** The docs site is a **static** bundle shipped to the
   browser; the Playground connects to the user's **own** OpenRouter account via OAuth
   (bring-your-own-key — their wallet, their spend limit). Our server-side key has no
   business in `docs/**`, and a reference there would both *leak* it into the shipped
   bundle and *drain our budget on the live site*. The gate fails on any `OPEN_ROUTER_KEY`
   in `docs/src`.
2. **Don't abuse it in tests/dev.** The automated suite must never spend *our* budget: no
   `test/**` file reads `OPEN_ROUTER_KEY`, no CI workflow injects it, no `test`-family npm
   script invokes a spender. **Playwright e2e / integration tests are welcome** — they MOCK the
   endpoint (`page.route('**/openrouter.ai/**', …)`) or drive the Playground on the user's own /
   a dedicated test key, none of which is our key. The gate keys on the key NAME, not the
   `openrouter.ai` endpoint, so mocking it never trips the gate. The name match covers the
   spellings OpenRouter documents too (`OPENROUTER_KEY`, `OPENROUTER_API_KEY`,
   `OPEN_ROUTER_API_KEY`), so our key under another name is caught; whole names only, so an
   endpoint constant like `OPENROUTER_KEY_URL` is not. **Throwaway prototype tests**
   that hit the live API go in `.scratch/` (gitignored, not scanned, not shipped) — or run as an
   on-demand tool. The only thing barred is a *committed* `test/**` file reading our key, which
   would then spend on every CI run.

**Sanctioned spend is fine — but validate and budget first.** A tool that really needs the
key (today only `tools/component-gen-eval.mjs`, the component-generation eval) is:

- **on-demand + opt-in** — it prints its planned spend and *refuses to run* without
  `OPENROUTER_ALLOW_SPEND=1`, so it can never fire by accident (or in CI);
- **validated small first** — run `--limit 1` to confirm the prompt/model/parse assumptions
  on one call before spending on the whole set;
- **capped at the source** — set a hard per-key spend limit at
  `https://openrouter.ai/settings/keys` so a bug can't run away with the wallet.

Adding a NEW server-side key consumer? Follow the same shape (opt-in flag + printed cost +
`--limit`), and add it to `SANCTIONED_OPENROUTER_SPENDERS` in `tools/check-ownership.js`
with a one-line justification — the gate fails on a stale sanction, so the list can't rot.

**Live E2E in CI — yes, but nightly, never per-PR.** A real-browser test that actually spends
the key (the Studio live-AI tier, `docs/e2e/**` driven by `.github/workflows/studio-e2e-nightly.yml`)
belongs **off the PR critical path**: a `schedule`/`workflow_dispatch` workflow that self-skips
when the secret is unset, with a tiny per-run budget (~a cent a night) and a hard cap at the key.
Such a workflow goes on `SANCTIONED_OPENROUTER_WORKFLOWS`; the gate **rejects it if it triggers on
`pull_request`/`push`** (that would spend on every PR — the exact hole). Per-PR CI stays mock-only.

**A nightly that cannot raise an alarm is not a gate — it is a color.** Every job in the nightly
family opens or appends ONE rolling tracking issue on failure, found by EXACT title client-side
(`--search "in:title [marker]"` tokenizes on brackets and hyphens and will append to a
human-authored issue instead). `studio-e2e-nightly.yml`'s `e2e-ai` job was the family's only
holdout, and it failed eight nights running on a real regression while the red X on a scheduled
run was the only signal (#1743). The shape to copy: `tee` the run into a report file and keep the
STEP green so later steps run, carry the verdict in an output, put the step timeout BELOW the
job's (a job-level timeout kills every later step, including one guarded by `always()`), and gate
the issue step on `always() && (outputs.failed == 'true' || outcome != 'success')`.

**A green step must not leave a green JOB.** The shape above keeps the run step green so the
artifact and issue steps fire, and that also left the run reading green: three Guide specs sat red
on `main` for days while every Studio E2E run passed, and a `spec:` dispatch files no issue, so
nothing said red at all. `studio-e2e-nightly.yml`'s `e2e`, `security`, `firefox-webrtc` and
`player-parity` jobs therefore end with one more step, `if: always() && steps.<id>.outputs.failed == 'true'` → `exit 1`, placed LAST so
every report and issue step has already run (owner's pick, 2026-10-08).

**And an alarm that cannot STAND ITSELF DOWN is a ratchet, not a signal.** Filing was only half
the mechanism. Until 2026-09-01 five of the six nightly workflows could open a rolling issue and
none of them could close one, so after a thread's first firing — statistically likelier a harness
failure than a real regression — it read as "the flaky nightly", and a genuine regression months
later arrived as a comment on a thread nobody reopens. Every filing job now carries a stand-down
step, and `test/unit/tools/nightly-alarm-contract.test.js` holds the shape. Four rules, each one
a mistake somebody already made:

- **Key on `outcome == 'success' && output == 'false'`, never `!= 'true'`.** `!= 'true'` — and a
  bare output test — **is true for the empty string**, and the output is empty in every state
  where nothing was measured: a cancellation, a step timeout, an earlier step that died. Acting
  there reports NOT MEASURED as health, which is this family's cardinal sin; `perf-nightly.yml`
  records four separate instances of it in one file.
- **Look the issue up the same way the filing step does.** Both use the client-side marker match
  above. Two different searches in one job means the step that files appends to one thread while
  the step that recovers acts on another, and each looks right on its own.
- **Comment before acting, naming the run.** A silent close leaves the next reader unable to tell
  a recovered alarm from one somebody quietly triaged away.
- **Prove the check actually RAN.** `ai-mastro.spec.ts` opens with `test.skip(!LIVE_KEY, …)`,
  so with the secret unset Playwright skips every test, prints "N skipped" and **exits 0** —
  outcome and output both say green while nothing was tested. All four `studio-e2e-nightly.yml` jobs
  therefore require a non-zero passed count in the report before they will close anything.

**Whether a green night licenses a CLOSE depends on the check, and only three of the eleven jobs
qualify** (the lists in `nightly-alarm-contract.test.js` are the count). This is the part a first cut got wrong, in the direction that matters.

- **Absolute** — scored against the commit in front of it, with nothing in the tree that could be
  edited to make it pass. The gallery paints or it does not (`preview-e2e`); an island is covered
  by `ENTRIES` or it is not, and adding the entry IS the fix rather than a bless
  (`modulepreload-coverage`). One measured-green night is evidence the condition cleared, so the
  thread closes.
- **Baseline-scored** — the check compares the tree against a COMMITTED baseline that a bless
  script rewrites: `test/oracle/family-*.json` and `player-contrast.json` and the golden PDFs
  (`integration-nightly`), the per-deck clip counts the overflow tool itself calls a ratchet
  (`overflow-nightly`), the per-component clip, unreadable and lost counts in `test/fit/baseline.json`
  (`fit-nightly`), the `toHaveScreenshot` snapshots under `docs/e2e/visual.spec.ts-snapshots`
  (`studio-e2e`). Blessing turns the check green without fixing anything, and **the run cannot
  tell the two apart** — so a green night means "the tree matches the baseline", not "the finding
  is fixed". These comment and leave the thread open.
- **Absolute but intermittent** — `studio-e2e`'s `security` job runs the two sandbox specs
  (`code-packages`, `web-images`) on three engines with no retries against a live loopback
  server. Nothing can be blessed, but a leak can show on one night in three, so one clean night
  does not prove it gone. It comments and leaves the thread open.
- **Absolute but network-dependent** — `studio-e2e`'s `firefox-webrtc` job runs the live-session
  spec in Firefox inside Playwright's container, with no retries. The cause it exists for is the
  runner's network (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md), which can pass one night and fail the next, so it
  comments and leaves the thread open.
- **Absolute but deck-dependent** — `studio-e2e`'s `player-parity` job compares the Studio's and the
  CLI's player files for the 27-deck corpus, in two parts (the 234-slide deck runs alone). Matching decks do not prove a new runtime stamp is
  absent from a deck outside it, so it comments and leaves the thread open.
- **Differential** — `perf-nightly` compares head against a base ~24h old, so a regression landing
  on day 0 fires on night 1 (the base predates it) and comes back clean on night 2 (the base
  carries it too), on a still-broken site. `engine-perf` closes only a thread whose LATEST FIRING
  was a HARNESS failure — a false alarm IS settled by one clean measurement — and `watch`, which
  emits no such marker, comments and never closes. **Latest firing, not the issue body:** the body
  is written once by `gh issue create` and every firing after the first is a comment, so
  discriminating on the body reads the thread's FIRST firing forever. A harness-failure night, then
  a real regression, then one clean night (the base is now old enough to carry it) closed a live
  regression under the old reading — no adversary required.

**The near-miss is worth keeping in mind, because it inverts the whole change.** Four jobs were
first written as absolute and closed on a measured green. Three of them score against baselines
that were, at the time, knowingly stale — `integration`'s own step comment says the stand-down
will not fire "until the corpus is re-blessed". **The re-bless would have been the trigger**: the
first time any of them ever fired would have been the night after somebody lowered the bar, and
it would have posted "measured green, closing". A lowered bar reported as a recovery is the same
lie this section exists to remove, wearing the opposite costume.

**Commenting is not a consolation prize.** The ratchet was never really "it does not close", it
was "nothing ever argues the other side": a thread that only accumulates failures reads as the
flaky nightly. A comment naming the run, the commit and what was measured is the counter-evidence
a human needs to make the call the run cannot. Closing a baseline-scored alarm properly needs a
bless-aware condition — compare the baseline files' history against the issue's own creation date
— and that is deliberately not attempted: it needs full git history in jobs that may be shallow,
and a `git log` that silently returns nothing would close on no evidence at all.

`test/unit/tools/nightly-alarm-contract.test.js` pins the posture of every job in the family, in
both directions, so a new alarm cannot join without someone deciding which of the three it is.

### Three things a stand-down must prove before it acts

Standing down is the destructive direction — a wrong comment is noise, a wrong close destroys the
thread — so each of these was a live defect found by an adversarial pass, not a precaution.

- **WHOSE thread is it.** The lookup matches a title prefix, and anyone who can file an issue picks
  the title. Keyed on the title alone it selects a squatted thread, closes it, and stamps it
  "Recovered … measured green" about something nobody measured; and while the squat is open it also
  absorbs every filing, so the genuine thread is never created. Every lookup therefore also requires
  the filing identity. **Both spellings are required** — REST reports `github-actions[bot]`,
  `gh --json author` resolves through GraphQL where a Bot actor's login is `github-actions`. Match
  one and the lookup finds nothing, and `[ -n … ] || exit 0` then exits ZERO: silently dead rather
  than loudly broken. `startswith` is not a shortcut — `github-actions-evil` is registrable.
- **WHICH ref measured it.** None of these workflows pins a ref, so `--ref <branch>` runs the
  branch's file against the branch's code. Without a guard, neutering a check on a throwaway branch
  and dispatching closes the live alarm and records `main@<sha>` for a sha never on `main`. The
  stand-downs require `github.ref == 'refs/heads/main'`, which is also what makes that `main@`
  literal true. The guard is on the steps that write to the issue, not on the job: a branch dispatch
  must still be able to RUN the checks, and it reports in its own run (the job summary, the
  artifacts, or both). Since #3269 every step that WRITES to the issue carries the same guard, the
  filing steps as well as the stand-downs. Filing from a branch used to look loud and recoverable,
  but it stamped `main@<branch sha>` on the live thread: on 2026-11-15 and 16, branch dispatches
  that proved nightly fixes posted that way to the fit (#2989), overflow (#2060) and integration
  (#1845) issues. The guard has to be a top-level `&&` part of the `if:`, with no top-level `||`
  anywhere (`a && <guard> || b` is `(a && <guard>) || b`, which binds nothing), and
  `nightly-alarm-contract.test.js` checks that structure on every issue-writing step of every
  scheduled workflow, however it writes (`gh issue …` or `gh api … /issues`). The guard is a
  safety rail, not a lock: a branch dispatch runs the branch's own copy of the workflow, so a
  branch cut before the guard, or one that edits it, still files. The aggregate platform-suites
  alert (`platform-suites.yml`) is the exception: it files on manual runs by design and names the
  ref it ran on. Its supervisor (`platform-suites-supervisor.yml`) also files from a branch run
  and does not name the ref (`followups.d/3269-p3`), and `preview-e2e-nightly.yml` still publishes
  a branch run's screenshots to the shared screenshot branch (`followups.d/3269-p4`).
- **THAT it measured anything.** `uncovered=false` / `failed=false` is each check's evidence of
  health and equally what a run that examined NOTHING produces. Both absolute closers gate on a
  count (`islands`, `cases`) emitted by the script and parsed by the step, and the contract test
  pins the producer to the consumer — deleting the `console.log` alone would leave the parse
  yielding `0` and the stand-down dead forever.

### What the stand-down does NOT fix: the silent night

**The alarms can now say "measured green". They still cannot always say "something broke", and
`always()` is not the fix — recording it as such is worse than recording nothing.** A filing step
whose condition reads `steps.X.outputs.Y == 'true'` is not rescued by `always()`, because a skipped
step's output is the **empty string**, which is not `'true'` either. `perf-nightly::engine-perf`
already carries `always()` on its filing step and is still silent in this gap, which is the proof.

The two shapes in the tree that DO work are `overflow`'s `always() && … != 'false'` and
`studio-e2e`'s `always() && (… == 'true' || outcome != 'success')` — an exhaustive condition, not a
status function. Making the rest exhaustive is deliberately **not** done here: it changes when the
alarms FILE, so nights that were silent would start opening issues, and the volume is unmeasured.
That is a change to what the automation produces, not to how it reports, and it wants its own
decision.

The sharpest instance, worth naming because a reader will otherwise assume it is covered: in
`perf-nightly::watch`, `Build — base` is `continue-on-error` and the alternated collect skips any
base run that fails, so when the base arm dies `compare` runs head-only, scores nothing, and writes
`regressed=false`. Filing needs `'true'` and does not fire; the stand-down correctly declines on
`basebuild`'s outcome and `base_ok`, which the compare step carries from the collect (true only when
every form factor got a base run); the job concludes **success**.
Nothing filed, nothing commented, nothing red — a green nothing. The contract test now requires
every `continue-on-error` step that runs BEFORE the measurement to be outcome-guarded by the
stand-down, so that state can never be read as health; it still cannot make the job speak.

**A live-key job owes one thing the others do not: redact before you publish.** Actions masks
secrets in the LOG, but `tee` writes the report to disk unmasked and `gh issue create` posts that
text verbatim — so one echoed `Authorization` header would publish our key in an issue. `e2e-ai`
does a literal (non-regex) replacement via `python3` before building the body, reading the key
from the environment so it never appears in `argv`, and guarded on the key being non-empty
because replacing `''` rewrites every position in the file.

*Scope of the gate: it scans `docs/` code (incl. `.astro` build-time frontmatter and the
astro/build config), `test/**`, CI workflows, and `test`-family npm scripts for the key
NAME. It is **name-based**, not a secret-scanner: it
won't catch a raw key VALUE pasted as a literal, and can't follow a key read through an
imported helper — which is exactly why any code that reads the key must be a sanctioned,
opt-in spender, never a quiet `lib/` helper a test could import.*
