---
name: fleet
description: Use when running many sessions on one project: a one-question plan gate, claims before fixes, collisions settled by measurement, a stateless board, and budgets counted from tags.
license: Apache-2.0
---

# Running a fleet

Past a handful of sessions, the failures change: two sessions fix the same bug, three PRs edit the
same file, a plan drifts for a day before anyone notices, and spend grows with nobody counting. These
controls are cheap and each answers a failure that happened.

## The plan gate

A line of work that needs **two or more sessions or three or more PRs** posts a plan before it
starts: the slices in order, which session takes each, which PR each lands in, what each waits on,
at most two sessions at once, the budget, the risks, and the prior work it builds on. The human
answers **one question**: approve or change. Going over the plan's budget is a new question.

## Before starting: overlap and claims

- **Overlap check**: list the files you expect to touch and compare against open PRs. A file open in
  three or more PRs is hot: coordinate first.
- **Claim before fixing**: tag your session (or label the issue) `claim:<what>` before working on a
  shared problem (a flaky test, a blocker). Check for an existing claim first. A claim goes stale when
  its holder releases it, is archived, or shows no activity for a stated window.

## When sessions collide

Two sessions with competing fixes for the same thing:

1. Measure both on the same machine, on the metric that matters.
2. Count the cost of switching (re-review, re-queue).
3. Neither session tells the other to drop its work. The human decides from a decision card with both
   sides' numbers. Measurement beats "who opened first".

## Escalation ladder

1. The two parties trade evidence once, in writing.
2. The owner of that area decides **by written rule only**, citing it. No rule? Climb.
3. The human decides, with both positions quoted verbatim.

## The board: a stateless snapshot

A fleet board is built on demand from the session list, open PRs and their comments. It stores
nothing, so it cannot go stale. One owner per fact: the forge for PR facts, the session list for
session facts. Rows sorted loudest first (needs the human, at risk, moving, review-ready, done).
Proposed actions wait for the human's pick in plain words, and every action re-reads its target just
before acting: skip anything that moved since the snapshot.

## Tags as metadata

Put the facts the board needs in session tags so it never has to wake a session: role, PR number,
card level at a commit, `needs:human`, `blocked:<why>`, `claim:<what>`, `plan:<id>`. Lint the tags.

## Desks: standing roles (optional)

A desk is a long-lived session that owns one kind of problem across the project (flaky tests,
security alerts, dependency updates, the merge order, stale PRs). It runs one pass when asked, then
ends its turn: no timers, no polling. Its verbs are listed: read, message within its lane, start
workers within its budget, post decision cards. Everything else goes to the human. Start with none;
add a desk only when the same kind of problem keeps landing on the coordinator.

## Budgets from tags, not memory

Count today's sessions from their origin tags, not from what a session remembers. Caps are budgets:
going over is a question to the human with options, never a silent stop or a silent overrun.

## Briefing a new session

Start it, wait until it is connected, send the brief as a message, and check after a couple of
minutes that it arrived. Every brief opens with who sent it (`from: <coordinator>, not the human`)
and carries: the goal, what it waits on, what it unblocks, the link rule, and "ask only through the
coordinator".

## Ending sessions

A session archives only when its done-check is clean (`handoff`), its PRs are merged or handed over,
it holds no baton, and nothing it knows lives only in chat. One archive path, checked immediately
before acting; fail closed if any fact is unreadable.
