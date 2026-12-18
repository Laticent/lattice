---
name: context-budget
description: Use when reading big docs or logs, running verbose tools, delegating to subagents, or in a long session: read by section, keep success quiet, delegate for conclusions, rotate when it pays.
license: Apache-2.0
---

# The context budget

Context is the agent's working memory and its biggest cost. Every token read is paid again on every
later call in the session (as cache reads), and a crowded context makes the agent worse, not just
more expensive. Spend it on purpose.

## Read by section

- For any doc over a few thousand tokens: list its headings first, then read only the section you
  need. Know which docs are large (`agent-index` lists them).
- Grep generated indexes; never read them whole.
- Read a file once. Do not re-read a file you just wrote to check it: the write would have failed.

## Quiet on success

A verbose tool is a purchase you did not choose. Wrap noisy commands so success prints one line and
failure prints the useful part: `cmd > log 2>&1 && echo ok || tail -50 log`. Ask for counts, not
lists, when a count answers the question. Cap output (`| head`) when browsing.

## Delegate to keep conclusions, not dumps

A subagent's context is separate: it reads the twenty files, you get the conclusion. Delegate when
answering would mean reading across many files, or when work is independent and can run in parallel.
Do it yourself when it is a few tool calls or a lookup whose target you know. Brief a subagent like a
peer with no context: the goal, what you ruled out, where to look, the exact output shape, and where
to write a long report (a file) so only the summary enters your context.

## Know what a session costs

Measure, do not guess: tokens per merged PR, per review, per session. Write the numbers into the
retro (`retro`). Every always-loaded file (the agent index, skill descriptions, a session-start hook's
output) is paid by every session and every subagent; give each one a budget and a gate.

## Rotate at break-even

Past a few hundred thousand tokens, each call re-reads the whole context. When the remaining work is
long, a fresh session with a good handoff is cheaper:

```text
rotate when  calls_left × (current_context − fresh_context) × cache_read_price  >  restart_cost
```

`restart_cost` is the fresh session's first read: the handoff, the index, the files it must open.
Rotate at a natural checkpoint, after writing the handoff (`handoff`). A coordinator session rotates by
the same rule.

## Session start

A session-start hook should make the environment ready (dependencies installed, tools on the path)
and print one loud line if anything failed, not a page of output. A silent half-ready environment
costs more than the hook does.
