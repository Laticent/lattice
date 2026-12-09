# <Project> — agent index

<One paragraph: what this project is, who uses it, and the one or two facts an agent gets wrong
without being told.>

This file is an index. Each line is the operative rule plus a pointer; **the pointed-to text is
binding**. Read large docs by section: list the headings, then read the one you need.

## Default operating mode

| When | Do, without being asked |
|---|---|
| Work is complete, verified, pushed | Open the PR from the template |
| A PR is open | Drive CI green; fix every red at its cause |
| Green | Get a checker-graded pre-merge card, raise it up to two rounds, post it, ask "merge or hold" |
| A decision is the human's | Post a decision card; keep working on what it does not block |
| Stopping with work pending | Edit the PR's handoff comment |

Stop and ask only for: shared state outside the branch, CI or hooks or gates, a number the human
gave, a rule's meaning, anything irreversible or external. Batch questions into one round.

## Rules (full text: docs/rules.md)

- **R1** — A verification claim names its surface and carries an artifact from it.
- **R2** — A gate failure is a root cause to fix; never skip a hook or loosen a gate.
- **R3** — A test proves it can fail (failing arm, repeat, load) before it lands; no retries.
- **R4** — The maker never grades its own change; a checker does.
- **R5** — Rebase an open PR only when it conflicts with the base.
<!-- Add R6 "one changelog file per PR" once the project keeps a changelog. -->

## Read first

| Working on | Read |
|---|---|
| A project rule | docs/rules.md |

<!-- Add a row only once its file exists; an index that points at nothing teaches agents to ignore
it. Later rows: any session at start, docs/owner-profile.md; something behaving strangely,
docs/gotchas/; why something is the way it is, docs/decisions/; security-relevant code, SECURITY.md. -->

## Commands

The commands live in `.agentic/project.json`. Install: `<cmd>`. Fast loop: `<cmd>`. Full gate: `<cmd>`.
