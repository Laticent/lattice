---
name: desk-deps-nightly
description: >
  Run the 📦 dependency + nightly desk: run the monthly minor review and digest, fix or
  hold a red batch, and write the quarterly major brief; and route every red nightly,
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

Routine bumps never reach the owner (owner, 2026-12-14; `engineering/workflow/automation.md`
§Dependency updates has the table). `dependabot-arm.yml` arms security fixes and the `patch` group on
green by itself. Your work comes in three rhythms.

1. **Monthly, the day the batch opens (the 1st).** For each `minor` group PR, read the release notes
   in its body and grep our use of each package. If nothing changes behavior we rely on, add the
   `deps:reviewed` label and the next arm run merges it on green. If something does, leave it unlabeled
   and list it. Then post one digest on the minor PR, and send it to the command center as a single
   fleet item: what landed, what is held and why, and what is new that we might want. The `reviewed` group
   (export bytes, the sanitizer) goes to the owner as one ❓ card with dark and light renders of a demo
   deck. Never label it.
2. **Red batch.** A group that stays red is yours, not the owner's. Read the failing job, find the
   package, and either start one fix session from `main` (tags `desk:deps-nightly`,
   `origin:desk-deps-nightly`) or, if the next version needs real code, add an `ignore` entry for that
   step with a comment saying why. The owner rules on ignore entries, so send it as a ❓ card. Do not
   push to Dependabot's branch.
3. **Quarterly (Jan, Apr, Jul, Oct).** Dependabot opens no majors. Run `npm outdated` at the root and
   in `docs/`, read each major's changelog, and send the owner one breaking-change brief as a ❓ card:
   what breaks for us, what we gain, the cost, and a recommendation per major. Each major the owner
   picks gets one planned PR.

The `security` group and any bump that fixes an advisory belong to `/desk-security`. A security fix
red for 3 days, or one only a major carries, is that desk's ❓ card to the owner.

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

Yours: Dependabot PRs, the `deps:reviewed` label, nightly and platform runs, fix sessions for them.
Not yours: merging a major or the `reviewed` group, dispatching `bless_held`, editing a workflow file (that is a CI change:
the owner's call).
