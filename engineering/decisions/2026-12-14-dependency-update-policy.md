---
status: shipped
summary: Dependabot cost 65 PRs, 10 merged, and about 26 owner merge words in 60 days, because the weekly patch-and-minor group was red 37 times in 39. The owner picked a new policy (A on all four questions) - security fixes and patches merge on green, minors merge once the deps desk labels them, export and sanitizer packages wait for sign-off, and majors come as a quarterly brief.
---

# Dependency update policy — 2026-12-14

**Date:** 2026-12-14 · **Status:** SHIPPED · By the 📦 dependency-policy audit session, for the owner, through
the command center. The page the owner read: https://claude.ai/artifact/KFBMwu1BAnBratVgPQgiqX.

## 1. The question

The owner, verbatim in part: "I'm focused on dependency upgrade more than I am on developing features and fixing
flaky things ... maybe we take that approach of updating dependencies instead of a nightly basis weekly or biweekly
or monthly ... security fixes on a weekly basis ... minor changes on a monthly basis and major upgrades on a
quarterly basis." Measure what bumps cost, then propose a policy.

## 2. What it cost, Oct 15 to Dec 14

Measured with `gh api search/issues` (author `app/dependabot`) and the check runs on each PR's last head.

| Measure | Value |
|---|---:|
| Dependabot PRs opened | 65 |
| Merged | 10 |
| Security PRs: opened / green / merged | 12 / 11 / 6 |
| Weekly patch-and-minor group: opened / red / merged | 39 / 37 / 1 |
| Majors: opened / red / merged | 12 / 9 / 3 |
| Closed as replaced (35 by Dependabot, 6 when a session landed the bump by hand) | 41 of 53 closed |
| Session PRs that landed a bump by hand or changed the policy | 17 |
| Deps-only sessions, Nov 30 to Dec 14 | 7 |
| Owner merge words on deps work | about 26 |
| Days a green security PR waited for a merge word | 0 to 9, median 3 |

Not measured: sessions before Nov 30, agent runs inside each session, and owner minutes. "Red" means at least one
failed check run on the last head.

**Why bumps needed people:** one minor that needs code turned the whole group red (Biome's new rules, React 19.3's
size, 0.x API rewrites); committed export bundles that Dependabot cannot rebuild failed `build:check` on every
`esbuild` or `dompurify` bump (fixed separately: the four export bundles are now built, not committed); Dependabot's
lockfile writer drops optional peers (`engineering/gotchas/ci.md`); coupled majors (puppeteer and Chromium, vitest
and jest-dom); and since #3810 every green PR waited for a merge word.

## 3. What the owner picked (2026-12-14, A on all four)

1. **What merges without the owner:** security fixes and the patch group on green; the minor group once the deps
   desk has read its release notes and labeled it `deps:reviewed`; never the `reviewed` group (export bytes, the
   sanitizer) or a major.
2. **Cadence:** security when the advisory lands; patch and minor monthly in separate groups, with a 3- and 7-day
   cooldown; majors as one breaking-change brief a quarter, with Dependabot's major PRs turned off.
3. **Changelog summaries:** the deps desk's monthly digest, read from Dependabot's own PR body. Copilot code
   review was not chosen: GitHub's docs do not say it fetches release notes, some lockfiles are excluded from it,
   and it bills about $1.50 a review to the organization.
4. **Arming:** a scheduled workflow with `AUTOMATION_PAT` (`dependabot-arm.yml`), covering the new CI job, the
   afk and #28 carve-out, and CLAUDE.md's bot classes going from three to four. Merges it arms are recorded under
   the PAT's account.

## 4. What shipped

`.github/dependabot.yml` (monthly, cooldown, `security` / `reviewed` / `patch` / `minor` groups, a `"*"` major
ignore, in the GitHub Actions entry too, whose monthly `actions` group stays on the owner's word because it changes CI), `.github/workflows/dependabot-arm.yml` and `tools/dependabot-arm.mjs` (tested in
`test/unit/tools/dependabot-arming.test.js`), the `deps:reviewed` label, and the rule text in CLAUDE.md,
`engineering/workflow/automation.md` §Dependency updates, `merging.md`, `operating-mode.md` and the deps desk's
skill. `disarm-on-push.yml` changes only its comment: it still disarms a Dependabot PR whose head moves, and the next arm
run judges the new head afresh. That is stricter than the change the owner allowed, and costs at most four hours.
The armer arms each head once, bound to that head, so an owner's `stop` or `hold` is never undone, and a
`deps:reviewed` label counts only for heads committed before it was added. A live dry run on 2026-12-14 held all 9
open Dependabot PRs, each for the right reason (four majors, a puppeteer bump, the retired `routine` group, a PR
with no metadata). Whether the merge queue takes a PR this workflow arms is unverified until its first real run.

## 5. Open

Whether the `"*"` major `ignore` also suppresses a security update whose only fix is a major. If it does, that fix
still raises a Dependabot alert, and the security desk takes it from there. Check on the first such alert.

## 6. After merge (2026-12-15)

- The first manual dry run stopped at "the AUTOMATION_PAT secret is not set": the job was not in the
  `automation` environment that holds the token. #4254 added `environment: automation`; the next dry run on
  `main` read the token and would have armed #4233 (the root patch group).
- The workflow's own schedule (`23 */4 * * *`) made no run in its first 5 slots, while other scheduled
  workflows fired. The owner picked starting it from the backlog nightly, which is proven to fire daily.

