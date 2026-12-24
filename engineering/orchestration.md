# Orchestration — the standard operating procedure for spending agents

**The general SOP for how much machinery any agent task gets: match the machinery to the job,
every time.** A design-competition ask, improvised into ~53 agents when ~17 would have done better
work, exposed the problem (`engineering/decisions/2026-07-05-orchestration-discipline.md`). This is
the canonical doc behind **HARD RULE #25** and the MAKER-CHECKER section of `CLAUDE.md`.

**The three-way balance.** Every orchestration decision trades **speed** (parallel fan-out and warm
context buy it), **cost** (tokens + my GitHub/Claude spend: fewer, better-targeted agents buy it)
and **reliability** (independent eyes and adversarial verification buy it). No axis is free. Ask:
*what is the cheapest machinery that hits the reliability bar this task actually needs?*

**Solo is the default.** An orchestration is a purchase, and it buys exactly one of three things:

- **coverage**: more surface than one context can hold (a 58-component sweep, a whole-gallery
  audit); buys reliability *and* speed at a token cost;
- **independence**: eyes uncorrelated with the maker (a critic, a checker, a red team); buys
  reliability;
- **confidence**: adversarial verification before something expensive or irreversible ships; buys
  reliability at the top of the risk curve.

Otherwise it is waste: do the work yourself. Use the *fewest agents that clear the bar*, escalating
only when the cost of being wrong justifies the spend.

---

## The verification ladder — adversarial effort scales with blast radius

Match the tier to the work; over- and under-shooting are both defects.

| Tier | Applies to | What runs |
|---|---|---|
| **0 — Self-review** | Routine, reversible, well-trodden work | You + the automated gates (lint, tests, `build:check`). No agents. |
| **1 — Maker-checker** | Blast radius but **routine and reversible**: a typical engine transform, shared-kernel edit, hooks/CI tweak, or multi-file refactor that follows an existing pattern and reverts cleanly | One independent checker agent bug-hunts the diff; two (inspection vs. assessment) only for the riskiest changes. `CLAUDE.md` §MAKER-CHECKER. |
| **2 — The adversarial trio** | Blast radius **AND** (irreversible **or** critical **or** genuinely novel) — **mandatory** | Red team + Munger inversion + independent checker, each in its own fresh context, applied to **what will actually ship**. |

**Two questions, in order, decide the tier; the surface does not** (shared kernels and hooks/CI sit
in *both* rows on purpose):

1. **Does it clear tier 0 at all?** Could a mistake break more than the immediate diff (a shared
   kernel, the hooks/CI machinery, the token system, many files at once)? *No* → tier 0. *Yes* →
   continue.
2. **Is it irreversible, critical, or novel?** Irreversible or expensive to walk back (a release,
   export-pipeline *bytes*, a data migration, a security surface, anything touching
   `OPEN_ROUTER_KEY` handling); *critical* (a failure is a real-world loss, not merely a revert);
   or *novel* (no established pattern: first-of-its-kind design, new architecture, tooling with no
   repo precedent). *Any one → tier 2.* *None → tier 1.*

A routine shared-kernel refactor is tier 1; the *same file* touched by a first-of-its-kind
mechanism, or irreversibly, is tier 2. **Once question 2 is yes the trio is mandatory, never
negotiated down for momentum** (you asked for exactly this:
critical, high-blast-radius, and new work always get the three lenses). Equally, don't inflate the
routine majority into tier 2. Torn between "novel" and "routine variant"? Treat it as novel:
under-verifying the genuinely new is the costlier error.

**The trio, defined** (three different questions; never collapse them into one "review" agent):

- **Red team**: a hostile agent tries to break it (adversarial inputs, abuse paths, edge cases, the
  missed exploit). Prompted to attack, not to assess.
- **Munger inversion**: an agent argues the opposite: "how would we *guarantee* this fails?" /
  "steelman the case that this is the wrong design entirely." It catches wrong-problem and
  wrong-frame errors that bug-hunting never surfaces.
- **Independent checker**: a fresh context verifies the load-bearing claims against reality (does
  the cited file exist, does the mechanism work as described, do the numbers reproduce). Prompted to
  refute, with "refuted" the default on uncertainty.

**Harden only what ships.** In a generate-then-pick flow the trio runs on the *winner*, after the
human pick, right before implementation, never on every candidate (that discards (N−1)/N of the
spend with the losers). Top-2 only when the pick is genuinely close.

**Exploration is tier 0 — the ladder gates what SHIPS, not what you TRY.** Prototypes, spikes,
anything in `.scratch/` or thrown away after: **tier 0, no ceremony.** "Novel" escalates to tier 2
only when you make a thing *real and depended-upon* (merge it, build on it, ship it), when it
becomes irreversible. The trio is a *ship gate on the winner*, never a *permission slip to
experiment*. If this rule ever feels like "I can't just try things," it is being misapplied.

---

## Cost controls — every orchestration, no exceptions

1. **Estimate before launch, and count cumulatively.** State the expected agent count and rough
   token/wall-clock cost before spawning. **Once a task's *cumulative* agent count (every fan-out
   in the session so far, plus the one you're about to launch) passes ~10, get an explicit OK
   first** (one `AskUserQuestion` round, bundled with any other open decisions). **Cumulative, not
   per-fan-out:** two serial 8-agent sweeps sum to 16 and trip the gate; you cannot chain sub-10
   fan-outs under it, as the founding 53-agent run would have.

   **The only exemptions are pre-registered:** a fan-out CLAUDE.md *already mandates* without
   asking (the QUALITY BAR's large visual sweep; its canonical layout audit is 22 agents, 11 makers
   + 11 checkers); a **named workflow that ships in `.claude/workflows/` with a hard agent cap
   declared in its `meta`** (today: `design-competition`); or the **cap carried in a continuation
   brief** (`workflow/post-merge.md` §Post-merge standup; today 8 agents), because this gate
   assumes a human is reachable and that card is for when he is not. A cap you can read off a
   committed file is the exemption; a name you coin in a `log()` line is **not** ("I'll call this
   the audit shape" does not self-authorize). An exempt shape still `log()`s its cap and still
   counts toward the session cumulative for the *next* decision. No hard cap, no exemption:
   estimate it and apply the gate.

   **Tighter caps for lines of work and desks** (owner's decision, 2026-11-29, "plan-gated,
   tighter caps"). A line of work that needs 2+ sessions or 3+ PRs posts a one-question plan first
   (`workflow/fleet.md` §🗺️ Plan gate) and runs at most 2 sessions at once. A desk starts at most 4
   new sessions or agents a day, the command center 2 plus 3 for new lines of work. A PR's proof plan gets one checker at low
   effort; its card gets one checker that reviews the code and then grades, continued with
   `SendMessage` rather than respawned; and the raise loop, only for what the plan missed, stops
   after 2 rounds (`workflow/pre-merge-card.md` §Proof plan first).

   **A cap is a budget, not a wall** (owner, 2026-11-29). Put an overrun to the owner as options, each with its speed, cost and risk (for example: one more agent now;
   finish inside the cap and log the gap; split the work into a second line), never a flat stop and
   never a silent overrun.

   **Checkpoint before a big fan-out** (the owner's direction, 2026-11-23). Before launching more
   than about 5 agents at once, or any workflow, checkpoint: push what passes the hooks and update
   the handoff in place (`workflow/relay.md` §Relay, checkpoint rules). A large fan-out can reach the
   weekly limit between two ticks of the 2-hourly usage watch, and that limit can cut the session off
   before it saves.
2. **Hard budget every workflow run.** Launch with a token target; guard loops with
   `budget.remaining()`. Never an unguarded `while`.
3. **Iterate warm; buy fresh contexts only for fresh eyes.** Revision rounds stay *inside one agent
   session* (warm context, cache reuse, no re-grounding). A fresh agent is justified only where
   independence is the product: critique, verification, judging. Re-grounding a fresh agent every
   round was the biggest cost in the 53-agent retro.
4. **Kill diminishing returns structurally.** Plan the proof before the code, so the first grade is
   usually the last; the raise loop stops at 2 rounds; other refine loops
   default to ~3 rounds, or loop-until-dry (stop when a round changes nothing material), never a
   fixed high count for its own sake. The retro's rounds 4–5 corrected nothing.
5. **Tier effort — the one lever left.** Mechanical stages (formatting, extraction, dedup, folding a
   critique in) run at low effort; reserve high effort for adversarial verify/judge stages, where
   reasoning depth changes the verdict. Opus 5 is unusually strong at `low` and `medium`, so this
   saves without a quality trade. **The model is not a lever**: every agent runs on Opus; tiering was
   retired because a downshifted agent here fails silently (**`engineering/model-policy.md`**, HARD
   RULE #27). Save with *fewer* agents at the *right effort*, never a cheaper model.
6. **Prefer `pipeline()` to `parallel()` barriers.** A barrier idles fast tracks behind the slowest.
   Use one only where a stage needs ALL prior results at once: dedup across findings, a shared
   fact-check, comparative judging.
7. **Machine gates before agent judgment.** On bulk work, build and run the automated checks
   (coverage, counts, lint, word budgets) *before* the sweep so they police the writers; spend agent
   review only on what machines can't judge (visual quality, prose fit).
8. **Log dropped coverage.** Any top-N cap, sampling, or no-retry choice gets a `log()`: "covered
   everything" must never be silently false.

---

## Named shapes — start here, don't improvise

### Design competition ("redesign X", "N candidate designs")

The parameterized workflow **`.claude/workflows/design-competition.js`** (args: brief, tracks,
iterations, judges):

1. **N designer tracks (default 5), each iterating INTERNALLY (default 3 rounds)** in one session,
   self-selecting its best version. One agent per track: warm context, no repeated grounding.
2. **One fresh-eyes critic per design, once**, to break self-review's blind spots; a cheap
   low-effort pass folds the critique back in.
3. **One shared fact-checker across all candidates** verifies load-bearing claims (file paths,
   field names, mechanisms) against the repo: the only hardening before the pick, so no design wins
   on fabrications.
4. **Comparative judging in one context** (1–3 judges max, all candidates side by side):
   comparative scoring beats isolated scoring.
5. **Present → human picks → the adversarial trio on the winner only**, right before
   implementation.

Defaults: ~17 agents for 5 tracks (designer + critic + fold per track, + fact-check + judge) versus
the retro's 53, with the expensive trio on one design.

*(`.claude/workflows/*.js` scripts run inside the harness's async wrapper with injected globals
(`agent`, `pipeline`, `parallel`, `log`, `phase`, `budget`, `args`) and a top-level `return`, so
they cannot parse as Node modules; `biome.jsonc` excludes the directory under the `unparseable:`
class (house source in a non-standard dialect, #1223). `parallel(thunks)` takes an array of
`() => Promise` thunks and barriers on all of them; `budget.total` / `budget.remaining()` expose the
run's token target. Both are harness contract.)*

### Bulk content sweep (many files, one voice — e.g. 55 manifests' copy)

1. Write **one shared style spec first**; every writer works from it.
2. **Sharded writer agents** by family/bucket (coverage is the purchase).
3. Verify in cost order: **automated gates first** (built before the sweep), agent review only for
   machine-blind quality; rendered-slide review goes through the `engineering/visual-review.md`
   fan-out.

"1 writer + trio verification" fits a *single high-stakes document*, not a 55-file sweep: there the
gates do the scaling.

### Visual review sweep

Already canon: `engineering/visual-review.md`. Split by whole deck / bucket / breakpoint, never by
carving a slide; maker pass then checker pass.

### Understand / research / audit sweeps

Fan out readers by subsystem or search modality, then synthesize. Same cost controls; a
completeness critic ("what's missing?") replaces the trio unless the audit's *output* is itself
tier-2 (e.g. it gates a release).

---

## The additive trio — discovery, not verification

`seam-census` · `blast-radius` · `contradictions`: three roster agents that ask **"what is here
that nobody has named?"**, the opposite of the adversarial trio's "is this claim true, and where
does it break?"

**This is NOT a rung on the verification ladder.** It *generates* the claims a tier would check;
never run it where the adversarial trio is mandatory: the wrong trio produces confident,
well-formed, useless output.

> **"The trio" on its own means the adversarial trio. The additive trio must be
> named in full. When a request is ambiguous, ask — the two do opposite work.**

|  | **Adversarial trio** | **Additive trio** |
|---|---|---|
| direction | subtractive | additive |
| asks | is this claim true? where does it break? | what is here that nobody has named? |
| lenses | `red-team` · `inversion` · `checker` | `seam-census` · `blast-radius` · `contradictions` |
| input | a claim, a design, a diff | a system, a corpus, a question |
| output | attacks, refutations, verdicts | joins, dependencies, refused tradeoffs |
| status | **mandatory** at tier 2 | **never mandatory** — a shape you reach for |

**When to reach for it.** When you don't yet have the claims: mapping an unfamiliar system, writing
positioning, deciding what is load-bearing before a refactor, asking "what is this thing" rather
than "is this thing right."

**When NOT to.** When you hold a change, design or diff and ask whether it holds: that is the
adversarial trio's job.

**Why both exist.** The adversarial trio cannot generate claims; on work whose *framing* is wrong it
hands back a better-defended wrong argument (observed: a full trio pass hardened an executive
briefing built on the wrong thesis, and a different instrument found the right one). Complementary,
not ranked.

**The lenses:**

1. **`seam-census`**: enumerate the JOINS, not the parts. For each A→B, what does the join produce
   that neither side does alone? Kill anything that is one feature with two names.
2. **`blast-radius`**: delete one thing; what dies? Real `require`/`import` edges,
   reverse-dependency closures, ranked by user-visible capabilities lost. A piece whose removal
   kills nine things is load-bearing however it scores on a per-item rubric, which per-item scoring
   cannot see.
3. **`contradictions`**: which forced tradeoffs does the system refuse, by what mechanism, at what
   price? Then the ones it does **not** resolve; that second list is the more valuable half.

**Two requirements every card carries, both from observed failures.** *(a)* A **kill list**: a pass
that kills nothing has probably not looked hard enough; in the pilot the kill lists were worth more
than the findings, and three refusals became tickets (#1854, #1578, #1867). *(b)* **"Not traced" is
never reported as "false"**, and load-bearing claims are verified against **source, not prose**:
in #1867 a lens inherited retired wording from a stale skill file months after the correction was
recorded.

**Cost.** Three agents, one parallel phase, feeding a synthesis a human owns. It counts
session-cumulatively against HARD RULE #25's ~10-agent line like any other fan-out; with no
committed workflow, it has no pre-registered exemption.

---

## Anti-patterns (each one is a line item from a real bill)

- **Fresh agent per iteration round**: re-grounds every round; iterate warm.
- **Hardening all N candidates** when only the winner ships.
- **Fixed high iteration counts** past the point rounds stop correcting.
- **One "review" agent standing in for the trio** on tier-2 work: the three questions (break it /
  invert it / verify it) find different failures.
- **A barrier where a pipeline would do**: fast tracks idling on slow ones.
- **Silent caps**: sampling or top-N without a `log()`.
- **Improvising a shape a named workflow already covers**: start from the saved default and vary
  the args.
