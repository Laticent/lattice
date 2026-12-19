# Workflow — the OpenRouter budget

## OpenRouter budget — our key stays cheap (HARD RULE #24)

We have a paid `OPEN_ROUTER_KEY` in the environment. Prevent two **separate** failure modes:

1. **Don't expose it to the site.** The docs site is a **static** bundle shipped to the browser; the
   Playground connects to the user's **own** OpenRouter account via OAuth (bring-your-own-key: their
   wallet, their spend limit). Our server-side key has no business in `docs/**`: a reference there
   would *leak* it into the shipped bundle and *drain our budget on the live site*. The gate fails on
   any `OPEN_ROUTER_KEY` in `docs/src`.
2. **Don't abuse it in tests/dev.** The automated suite never spends *our* budget: no `test/**` file
   reads `OPEN_ROUTER_KEY`, no CI workflow injects it, no `test`-family npm script invokes a spender.
   **Playwright e2e / integration tests are welcome**: they MOCK the endpoint
   (`page.route('**/openrouter.ai/**', …)`) or drive the Playground on the user's own or a dedicated
   test key, never ours. The gate keys on the key NAME, not the `openrouter.ai` endpoint, so mocking
   never trips it. The match also covers OpenRouter's documented spellings (`OPENROUTER_KEY`,
   `OPENROUTER_API_KEY`, `OPEN_ROUTER_API_KEY`), whole names only, so an endpoint constant like
   `OPENROUTER_KEY_URL` passes. **Throwaway prototype tests** that hit the live API go in `.scratch/`
   (gitignored, not scanned, not shipped) or run as an on-demand tool. Only a *committed* `test/**`
   file reading our key is barred: it would spend on every CI run.

**Sanctioned spend is fine — but validate and budget first.** A tool that really needs the key (each one
is listed in `SANCTIONED_OPENROUTER_SPENDERS`, `tools/check-ownership.js`) is:

- **on-demand + opt-in**: it prints its planned spend and *refuses to run* without
  `OPENROUTER_ALLOW_SPEND=1`, so it never fires by accident or in CI;
- **validated small first**: run `--limit 1` to confirm the prompt, model and parse on one call before
  spending on the whole set;
- **capped at the source**: set a hard per-key spend limit at `https://openrouter.ai/settings/keys` so
  a bug can't run away with the wallet.

A NEW server-side key consumer follows the same shape (opt-in flag + printed cost + `--limit`) and
goes on `SANCTIONED_OPENROUTER_SPENDERS` in `tools/check-ownership.js` with a one-line justification;
the gate fails on a stale sanction, so the list can't rot.

**Live E2E in CI — yes, but nightly, never per-PR.** A real-browser test that spends the key (the
Studio live-AI tier, `docs/e2e/**` driven by `.github/workflows/studio-e2e-nightly.yml`) stays **off
the PR critical path**: a `schedule`/`workflow_dispatch` workflow that self-skips when the secret is
unset, with a tiny per-run budget (~a cent a night) and a hard cap at the key. It goes on
`SANCTIONED_OPENROUTER_WORKFLOWS`; the gate **rejects it if it triggers on `pull_request`/`push`**
(spend on every PR: the exact hole). Per-PR CI stays mock-only.

**A nightly that cannot raise an alarm is not a gate — it is a color.** Every nightly-family job opens
or appends ONE rolling tracking issue on failure, found by EXACT title client-side
(`--search "in:title [marker]"` tokenizes on brackets and hyphens and will append to a human-authored
issue). `studio-e2e-nightly.yml`'s `e2e-ai` job was the last holdout: it failed eight nights running on
a real regression with a red X on a scheduled run as the only signal (#1743). The shape to copy: `tee`
the run into a report file and keep the STEP green so later steps run; carry the verdict in an output;
put the step timeout BELOW the job's (a job-level timeout kills every later step, even one on
`always()`); gate the issue step on `always() && (outputs.failed == 'true' || outcome != 'success')`.

**A green step must not leave a green JOB.** That green run step also made the run read green: three
Guide specs sat red on `main` for days while every Studio E2E run passed, and a `spec:` dispatch files
no issue. So `studio-e2e-nightly.yml`'s `e2e`, `security`, `firefox-webrtc` and `player-parity` jobs
end with `if: always() && steps.<id>.outputs.failed == 'true'` → `exit 1`, placed LAST so every report
and issue step has run (owner's pick, 2026-10-08).

**And an alarm that cannot STAND ITSELF DOWN is a ratchet, not a signal.** Until 2026-09-01 five of the
six nightly workflows could open a rolling issue and none could close one. After a first firing (likelier
a harness failure than a regression) the thread read as "the flaky nightly", and a real regression
months later landed as a comment on a thread nobody reopens. Every filing job now carries a stand-down
step, and `test/unit/tools/nightly-alarm-contract.test.js` holds the shape. Four rules, each a mistake
already made:

- **Key on `outcome == 'success' && output == 'false'`, never `!= 'true'`.** `!= 'true'`, like a bare
  output test, **is true for the empty string**, and the output is empty whenever nothing was
  measured: a cancellation, a step timeout, an earlier step that died. Acting there reports NOT
  MEASURED as health, this family's cardinal sin; `perf-nightly.yml` records four instances in one file.
- **Look the issue up the same way the filing step does** (the client-side marker match above). Two
  searches in one job file to one thread and recover another, each looking right alone.
- **Comment before acting, naming the run.** A silent close looks the same as an alarm someone quietly
  triaged away.
- **Prove the check actually RAN.** `ai-mastro.spec.ts` opens with `test.skip(!LIVE_KEY, …)`, so with
  the secret unset Playwright prints "N skipped" and **exits 0**: outcome and output say green, nothing
  tested. All four `studio-e2e-nightly.yml` jobs require a non-zero passed count in the report before
  they close anything.

**Whether a green night licenses a CLOSE depends on the check; only three of the eleven jobs qualify**
(the lists in `nightly-alarm-contract.test.js` are the count). A first cut got this wrong, in the
direction that matters.

- **Absolute**: scored against the commit, nothing in the tree editable into a pass. The gallery paints
  or not (`preview-e2e`); an island is in `ENTRIES` or not, and adding the entry IS the fix, not a bless
  (`modulepreload-coverage`). One measured-green night proves it cleared: the thread closes.
- **Baseline-scored**: compared against a COMMITTED baseline a bless script rewrites:
  `test/oracle/family-*.json`, `player-contrast.json` and the golden PDFs (`integration-nightly`); the
  per-deck clip counts the overflow tool calls a ratchet (`overflow-nightly`); the per-component clip,
  unreadable and lost counts in `test/fit/baseline.json` (`fit-nightly`); the `toHaveScreenshot`
  snapshots under `docs/e2e/visual.spec.ts-snapshots` (`studio-e2e`). A bless greens it with nothing
  fixed, and **the run cannot tell the two apart**: green means "matches the baseline", not "fixed".
  Comment, leave the thread open.
- **Absolute but intermittent**: `studio-e2e`'s `security` job runs the two sandbox specs
  (`code-packages`, `web-images`) on three engines, no retries, against a live loopback server. Nothing
  is blessable, but a leak may show one night in three, so one clean night proves nothing. Comment,
  leave it open.
- **Absolute but network-dependent**: `studio-e2e`'s `firefox-webrtc` job runs the live-session spec in
  Firefox in Playwright's container, no retries. Its cause is the runner's network
  (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md), which passes one night and fails the
  next. Comment, leave it open.
- **Absolute but deck-dependent**: `studio-e2e`'s `player-parity` job compares the Studio's and the
  CLI's player files for the 27-deck corpus, in two parts (the 234-slide deck runs alone); matching decks
  do not prove a new runtime stamp is absent from a deck outside it. Comment, leave it open.
- **Differential**: `perf-nightly` compares head against a base ~24h old, so a regression landing on
  day 0 fires on night 1 and reads clean on night 2 (the base carries it too), on a still-broken site.
  `engine-perf` closes only a thread whose LATEST FIRING was a HARNESS failure (one clean measurement
  settles a false alarm); `watch`, which emits no such marker, comments and never closes. **Latest
  firing, not the issue body:** `gh issue create` writes the body once and later firings are comments,
  so the body is the FIRST firing forever. Under the old reading, a harness-failure night, then a real
  regression, then one clean night closed a live regression, no adversary required.

**The near-miss inverts the whole change.** Four jobs were first written as absolute, closing on a
measured green; three scored against baselines known to be stale (`integration`'s step comment: the
stand-down will not fire "until the corpus is re-blessed"). **The re-bless would have been the
trigger**, posting "measured green, closing" right after someone lowered the bar: the lie this section
removes, in the opposite costume.

**Commenting is not a consolation prize.** A thread of only failures reads as the flaky nightly; a
comment naming the run, the commit and what was measured is the counter-evidence a human needs. Closing a baseline-scored alarm properly needs a bless-aware condition (the baseline files'
history against the issue's creation date), deliberately not attempted: it needs full git history in
jobs that may be shallow, and a `git log` that silently returns nothing would close on no evidence.

`test/unit/tools/nightly-alarm-contract.test.js` pins every job's posture in both directions, so no new
alarm joins without someone deciding which of the three it is.

### Three things a stand-down must prove before it acts

Standing down is the destructive direction (a wrong comment is noise, a wrong close destroys the
thread), and each of these was a live defect an adversarial pass found.

- **WHOSE thread is it.** The lookup matches a title prefix, which anyone filing an issue picks. On
  title alone it closes a squatted thread stamped "Recovered … measured green" about nothing measured,
  and while open the squat absorbs every filing, so the real thread is never created. Every lookup therefore also requires the filing identity, in **both spellings**: REST
  reports `github-actions[bot]`, `gh --json author` (GraphQL) reports `github-actions`. Match one and
  the lookup finds nothing, and `[ -n … ] || exit 0` exits ZERO: silently dead, not loudly broken.
  `startswith` is no shortcut: `github-actions-evil` is registrable.
- **WHICH ref measured it.** None of these workflows pins a ref, so `--ref <branch>` runs the branch's
  file on the branch's code. Unguarded, a neutered check dispatched from a throwaway branch closes the
  live alarm and records `main@<sha>` for a sha never on `main`. Stand-downs require
  `github.ref == 'refs/heads/main'`, which also makes that `main@` literal true. The guard sits on the
  steps that write to the issue, not the job: a branch dispatch must still RUN the checks, and reports
  in its own run (job summary, artifacts, or both). Since #3269 every issue-WRITING step carries it,
  filing steps included: on 2026-11-15 and 16, branch dispatches proving nightly fixes stamped
  `main@<branch sha>` on the fit (#2989), overflow (#2060) and integration (#1845) issues. The guard
  must be a top-level `&&` part of the `if:`, with no top-level `||` anywhere
  (`a && <guard> || b` is `(a && <guard>) || b`, which binds nothing); `nightly-alarm-contract.test.js`
  checks that on every issue-writing step of every scheduled workflow, however it writes (`gh issue …`
  or `gh api … /issues`). It is a safety rail, not a lock: a branch dispatch runs the branch's copy, so
  a branch cut before the guard, or one that edits it, still files. Exceptions: the aggregate
  platform-suites alert (`platform-suites.yml`) files on manual runs by design and names its ref; its
  supervisor (`platform-suites-supervisor.yml`) also files from a branch run without naming the ref
  (`followups.d/3269-p3`); `preview-e2e-nightly.yml` still publishes a branch run's screenshots to the
  shared screenshot branch (`followups.d/3269-p4`).
- **THAT it measured anything.** `uncovered=false` / `failed=false` is each check's evidence of health
  and also what a run that examined NOTHING produces. Both absolute closers gate on a count (`islands`,
  `cases`) the script emits and the step parses, and the contract test pins producer to consumer:
  deleting the `console.log` alone would leave the parse yielding `0` and the stand-down dead forever.

### What the stand-down does NOT fix: the silent night

**The alarms can say "measured green", not always "something broke", and `always()` is not the fix;
recording it as one is worse than nothing.** A filing step on `steps.X.outputs.Y == 'true'` is not
rescued by `always()`: a skipped step's output is the **empty string**, not `'true'`.
`perf-nightly::engine-perf` already has `always()` on its filing step and is still silent here: the proof.

The working shapes are `overflow`'s `always() && … != 'false'` and `studio-e2e`'s
`always() && (… == 'true' || outcome != 'success')`: an exhaustive condition, not a status function.
Making the rest exhaustive is deliberately **not** done here: it changes when the alarms FILE, so
silent nights would start opening issues at an unmeasured volume. That changes what the automation
produces, not how it reports, and wants its own decision.

The sharpest instance: in `perf-nightly::watch`, `Build — base` is `continue-on-error` and the
alternated collect skips any failed base run, so when the base arm dies `compare` runs head-only,
scores nothing and writes `regressed=false`. Filing needs `'true'` and does not fire; the stand-down
correctly declines on `basebuild`'s outcome and `base_ok` (carried by the compare step from the
collect, true only when every form factor got a base run); the job concludes **success**. A green
nothing. The contract test now requires every `continue-on-error` step BEFORE the measurement to be
outcome-guarded by the stand-down, so that state is never read as health; it still cannot make the
job speak.

**A live-key job owes one more thing: redact before you publish.** Actions masks secrets in the LOG,
but `tee` writes the report to disk unmasked and `gh issue create` posts it verbatim, so one echoed
`Authorization` header would publish our key in an issue. `e2e-ai` does a literal (non-regex)
replacement via `python3` before building the body, reads the key from the environment so it never
appears in `argv`, and is guarded on the key being non-empty, because replacing `''` rewrites every
position in the file.

*Scope of the gate: it scans `docs/` code (incl. `.astro` build-time frontmatter and the astro/build
config), `test/**`, CI workflows, and `test`-family npm scripts for the key NAME. It is **name-based**,
not a secret-scanner: it won't catch a raw key VALUE pasted as a literal, and can't follow a key read
through an imported helper. So any code that reads the key must be a sanctioned, opt-in spender, never
a quiet `lib/` helper a test could import.*
