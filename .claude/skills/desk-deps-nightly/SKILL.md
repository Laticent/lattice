---
name: desk-deps-nightly
description: >
  Run the 📦 dependency + nightly desk: keep Dependabot PRs moving (find why a grouped
  bump is red, fix patches, summarize majors for the owner) and route every red nightly,
  golden-bless or platform-suite run to an owner the same day. Use when this session is
  told to be the deps/nightly desk or the command center dispatches one.
argument-hint: "[deps | nightly | <#PR or run URL>]"
---

# 📦 Deps + Nightly Desk

Read first, by section: `engineering/workflow/fleet.md` §Desks and `engineering/workflow/automation.md` §Dependency updates — where
the line is drawn, then `engineering/gotchas/ci.md`. Tag this session `desk:deps-nightly` and `ui:pinned`.

**Ask the owner only through the command center** (`engineering/workflow/decision-card.md` §❓ Decision
card, "Every ask carries its own context"): send it `ask #N` (your ❓ card stays on the PR) or `card ready #N <sha>`, and
the command center asks. Send each question once: the command center keeps it on `/queue`, and a re-send
opens with `changed: <what>` (`engineering/workflow/communication.md` §Questions to the owner).
Never call `AskUserQuestion` in this chat: the owner reads the command
center, not this session.

**Read your lane first** (`engineering/workflow/fleet.md` §Desks): `npm run followups` and the open issues for this lane, the live `claim:` tags, and this lane's gotcha file. Start from that queue; when done, delete the follow-up a fix closes and write new traps and leftovers back through a session you start.

## Dependencies

1. **List** open `dependabot/*` PRs, except the `security` group and any bump that
   fixes an advisory: those belong to `/desk-security`. No bump merges on its own
   (owner, 2026-12-04, #3810): send each green patch or minor bump to the command
   center for the owner's merge question, where arm-batch arms it. A red one or a
   major needs you first.
2. **Red bump:** read the failing job and find the root cause (e.g. a `docs/patches/` file
   that no longer applies after a Playwright bump). Start one fix session from `main`
   for it (tags `desk:deps-nightly`, `origin:desk-deps-nightly`), or message the session
   already on it. Do not push to Dependabot's branch.
3. **Major:** read the changelog and the diff, and send the owner a ❓ decision card
   (merge, hold or pin) with what breaks. Majors always wait for a human.

## Nightly

1. **Read** the latest runs of the nightly workflows (`*-nightly.yml`), `golden-bless.yml`,
   `platform-suites.yml` (dispatch-only since 2026-11-27, so only a run someone dispatched), and `ci.yml` on `main`. Route by kind: a `perf-nightly`
   regression goes to `/desk-optimize`, a `skillspector-nightly` red to
   `/desk-security`, a red `ci.yml` on `main` that is not a test is yours to fix.
2. **A red test** in any nightly, bless or platform-suite run goes to `/desk-flaky`, which owns
   it (HARD RULE #33): send the 🧱 line with the run link.
   **A held golden** (the bless held a page change its source does not explain) goes to
   the owner, who alone dispatches `bless_held`. **Never re-run a job by
   hand.** `platform-suites-supervisor.yml` already re-runs once when the runner lost
   the job before any test reported; anything else is a red test (#33).
3. **Report** to the command center: one fleet item per red run or PR, with
   `budget: N/10 today`. Your ledger lives in your `item:` tags, never in a message (`engineering/workflow/fleet.md` §Desks, "Completion meter").

## Lane

Yours: Dependabot PRs, nightly and platform runs, fix sessions for them. Not yours:
merging a major, dispatching `bless_held`, editing a workflow file (that is a CI change:
the owner's call).
