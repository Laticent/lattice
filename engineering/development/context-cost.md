# Development — context cost

## Context cost — what a turn actually bills

Measured on a real session's own transcript (`~/.claude/projects/**/*.jsonl` records a
`usage` block per assistant message), not estimated.

**The charge tracks what ENTERS the conversation, not how long the session runs.**
Correlating the budget counter against real usage across 23 turns, the charge came to
roughly `0.7 x (new tokens + output tokens)`. The cached prefix — 150,087 tokens by turn
23, re-sent on every single turn — added almost nothing. Cache reads are close to free.
New context is not, and output bills at about the same weight as new context.

Two consequences, and they are the whole of the discipline:

1. **Every token you pull into context is paid once, at roughly full weight.** A read is
   not amortized away by caching. It is a purchase.
2. **A verbose tool is a purchase you did not choose.** `npm test` used to print 657,806
   tokens of TAP to report 256 lines' worth of facts.

### The numbers worth knowing

| | tokens | note |
|---|---:|---|
| Session baseline, before any work | 86,790 | tool schemas ~36,700 · `CLAUDE.md` ~13,400 · harness prompt ~7,400 · skill/agent/MCP listings ~5,900. Read off one session's `prompt_snapshot`; the parts sum to ~85% of the measured total, so treat them as a breakdown rather than an audit. |
| Subagent baseline | 30,074 | 35% of the main thread — it gets ~3k of tool schemas, not ~36,700. `CLAUDE.md` is 44% of it, so the router is paid again per agent. |
| `npm test`, TAP (the old default) | 657,806 | 70,172 lines of TAP bookkeeping; the other 256 are mostly runtime debug dumps, and only 8 are the counters that say whether it passed |
| `npm test`, dot reporter | 1,182 | 1,371 with one seeded failure — diff, stack and exit 1 intact |
| `npm run lint:deck -- examples/*.md` | 72,422 | 190 files — use `--json`, or one file |
| `npm run build` | 1,848 | |
| `npm run build:check` | 544 | |
| `npm run lint` | 34 | |
| `engineering/workflow.md`, whole | 29,507 | its §Pre-merge card alone is 1,204 |

### What to do about it

- **Read sections, not files.** `grep -n '^## ' <doc>` then `sed -n 'A,Bp'`. Fourteen documents
  reachable from `CLAUDE.md`'s routing table are 14k tokens or more (o200k, measured
  2026-12-11) — the largest being `lib/base/base.registers.docs.md` (35.5k),
  `engineering/mermaid.md` (32.2k) and `lib/base/base.docs.md` (30.8k), and that last is a
  HARD RULE #6 mandated read carrying no "don't open it whole" guidance anywhere. Don't work from a list of names; measure, or just
  open the section.
- **Delegate any read over ~10k tokens.** A subagent's context never enters yours — only
  its report does. Measured: a probe agent captured a 2.4 MB test log across 20 tool calls
  for 55,951 subagent tokens and handed back ~1,200. In-thread that is 657,806 tokens, and
  they stay for the rest of the session.
- **Batch independent tool calls into one message.** Each turn re-bills its own overhead;
  two greps in one message cost one turn's worth, not two.
- **Let `microcompact` run.** It drops stale tool results in place and is on by default.
  `DISABLE_MICROCOMPACT` turns it off, which you do not want. Full auto-compaction is a
  context-WINDOW tool rather than a budget one: under this billing the re-reads it saves
  were nearly free, while the summary it writes is not.
- **`/context`** prints the live breakdown when you want to know where a session went.
- **Cap thinking on routine turns — but expect little.** Thinking is output and bills
  like output. `MAX_THINKING_TOKENS` sets a ceiling, and it is a lever a human pulls for
  a session, never a default anyone inherits. Measured over 69 turns, thinking is **37% of
  output and about 6% of the bill** — new context outweighs output 4.5x, so deleting
  thinking entirely saves around a fifteenth of a session. A cap at 4,096 saves 0.14% of
  the bill; a cap at 512 saves 2.7% and truncates the nine turns that were reasoning
  hardest, because thinking concentrates rather than spreads (a third of turns emit none at
  all, and the `checker` subagent in that sample ran at 64.8% against roughly 32% for the
  two that were not reviewing). `effort` is the better instrument and already the policy
  (HARD RULE #27): it is per-agent, which one repo-wide number cannot be. Numbers, method
  and the priced options:
  `engineering/decisions/2026-09-22-thinking-is-a-third-of-output.md`.
- **Do not leave a big session idle past the prompt-cache TTL.** When the prefix expires,
  the next turn re-enters at full input price instead of the cached rate. It is the same
  reason `tools/wait-for.sh` bounds every wait under an hour (`engineering/development/ci.md` §Waiting for a slow job).

### Cold start

A fresh session's first job is to learn where things stand, and reading the process docs for it is
the costliest way to do that. Print the state instead: `npm run cc:boot` for the command center,
`npm run pickup -- <branch>` for a worker (#4058). `node tools/cold-start-eval.mjs` measures both
ways. `reading` gives each role's reading set; `transcript <jsonl>` gives the process docs a real
transcript read and its first action; `planted` checks that boot still catches a card on an old head,
a "tested" claim with no artifact and an expired approval.

Measured on 2026-12-12. Each figure names its commit; the eval transcripts are summarized, with
their `transcript` output, in a comment on #4062.

| | today's docs | boot path |
|---|---:|---:|
| command center's reading set (`reading`) | 61,342 at 49359d7 | 1,769 at this PR's head (role card + `cc:boot`) |
| worker's reading set | 17,505 at 49359d7 | 1,198 (`pickup` on #4013, 2026-12-11) |
| fresh agent as command center: API calls to its answer | 18 | 7 |
| its process-doc tokens read | 25,368 | 1,376, plus 471 of boot output |
| its context when it answered | 120,389 | 78,921 |
| planted claims caught | 3 of 3 | 3 of 3 |

The two agents got the same task and the same planted snapshot. One worked from a copy of main at
49359d7; the other from #4062 at 17a6181 with the test, the fixture and the eval tool removed. Both ran as
subagents, about 30k of which is the subagent's own baseline. The run from today's docs also followed
the one-command-center rule (another live session held the tag, so it stayed read-only). The boot path
missed it, so `cc:boot` now prints a ROLE line and puts that rule first. This PR's own role-card row
grows the same reading set to 61,482.

**The role cards (#4058 S3, 2026-12-18).** `reading` now compares the full docs with the card route:
the owner profile, the `/fleet` skill (command center only), the role card and the boot command. The
cards are generated by `npm run role-cards` from the cabina core plus the Lattice overlay; each row cites
the rule that binds it, and the drift gate in `build:check` fails when a cited rule's section (to the next
heading of its level, subsections included) changes until someone re-reads it and stamps
(`tools/script-docs/role-cards.md`). Measured on the PR's head: the command center's route is 11,342
tokens (goal: under 30k; `cc:boot` on the planted snapshot), the worker's 5,716 plus `pickup`, about 6.9k
with a full living record (goal: under 10k).

### Re-measuring

Counts come from `gpt-tokenizer/encoding/o200k_base`, already a dependency — the router
budget gate uses it:

```bash
node -e 'const{encode}=require("gpt-tokenizer/encoding/o200k_base");const fs=require("fs");
  console.log(encode(fs.readFileSync(process.argv[1],"utf8")).length)' <file>
```

For a command, capture stdout and stderr together and count the capture. Every figure here
moves with the tree, so quote the commit when you publish one.

**For a command**, capture stdout and stderr together and count the capture only AFTER the
command has exited. A figure read off a half-written capture is how #2298 published 477
where the real number was 1,182.

**For thinking**, none of the above works: the transcript stores a `thinking` block's
encrypted `signature` and an EMPTY `thinking` string, so there is no text to tokenize.
Measure the residual — billed `output_tokens` minus the output you CAN see — and read the
first three lines of the output before anything under them. Five traps are commented where
each bites; every one produced a plausible wrong number first, and three of them pointed the
same way, making the lever look cheaper than it is
(`engineering/decisions/2026-09-22-thinking-is-a-third-of-output.md` §2). Keep the file
inside the repo, or Node cannot resolve `gpt-tokenizer` — it resolves from the script's
directory, not the cwd.

```js
// node .scratch/thinking-share.cjs ~/.claude/projects/**/*.jsonl
const fs = require('node:fs');
const { encode } = require('gpt-tokenizer/encoding/o200k_base');
const tok = (t) => (t ? encode(t).length : 0);
const turns = [];
for (const file of process.argv.slice(2)) {
  const byId = new Map(); // TRAP 2: one API message is written as SEVERAL records, one
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) { // content block each,
    if (!line.trim()) continue;                                   // each repeating the
    let d; try { d = JSON.parse(line); } catch { continue; }       // WHOLE message usage.
    if (d.type !== 'assistant' || !d.message?.usage || !d.message.id) continue;
    if (!byId.has(d.message.id)) byId.set(d.message.id, { out: 0, vis: 0, think: 0, sig: 0 });
    const t = byId.get(d.message.id);
    // TRAP 3: a mid-stream record carries a PARTIAL output_tokens. Take the max, never the
    // first — the main thread writes the final count on every record and the subagent
    // transcripts do not, so reading the first understated two of them 2.4x and 17x.
    t.out = Math.max(t.out, d.message.usage.output_tokens ?? 0);
    for (const b of d.message.content ?? []) {
      if (b.type === 'text') t.vis += tok(b.text);
      else if (b.type === 'tool_use') t.vis += tok(JSON.stringify(b.input));
      // TRAP 1: b.thinking is ALWAYS ''. Tokenizing it answers "thinking is 0% of output",
      // which is a lever looking free rather than a lever being free.
      else if (b.type === 'thinking') { t.think += 1; t.sig += b.signature?.length ?? 0; }
    }
  }
  turns.push(...byId.values());
}
// TRAP 5: some turns record an output_tokens BELOW their own visible content — a 347-token
// tool call billed as 3. Taking the max does not repair those; they are not measurements.
const usable = turns.filter((t) => t.out - t.vis >= 0);
const noT = usable.filter((t) => !t.think);
const withT = usable.filter((t) => t.think);
const sum = (rs, f) => rs.reduce((a, t) => a + f(t), 0);
// TRAP 4: o200k counts ~70.5% of what the meter counts for the same content, so the gap is
// PROPORTIONAL, not constant. Subtracting the calibration's MEAN residual under-corrects
// large turns and over-corrects small ones — and thinking turns skew large. Fit instead.
const n = noT.length, mx = sum(noT, (t) => t.out) / n, my = sum(noT, (t) => t.vis) / n;
const cov = sum(noT, (t) => (t.out - mx) * (t.vis - my));
const b = cov / sum(noT, (t) => (t.out - mx) ** 2);
const A = my - b * mx;
const r0 = cov / (Math.sqrt(sum(noT, (t) => (t.out - mx) ** 2)) * Math.sqrt(sum(noT, (t) => (t.vis - my) ** 2)));
const est = (t) => Math.max(0, t.out - (t.vis - A) / b);
console.log(`calibration: visible = ${b.toFixed(4)} x out ${A.toFixed(1)}, r=${r0.toFixed(4)}, n=${n}`);
// THE SELF-CHECK. Over turns that did no thinking, the estimator must find ~nothing. This
// is the line that catches TRAP 4; the cross-check below does not (it is scale-invariant).
console.log(`leakage on calibration turns: ${Math.round(sum(noT, est))} (must be small)`);
console.log(`dropped ${turns.length - usable.length} of ${turns.length} turns as unusable`);
console.log(`thinking ${Math.round(sum(withT, est))} of ${sum(usable, (t) => t.out)} output tokens`);
// CROSS-CHECK: the signature is an encryption of the thinking, measured independently of
// output_tokens. It validates the SHAPE — that the residual tracks thinking and not turn
// size — and cannot set the level.
const p = withT.filter((t) => t.think === 1 && t.sig > 0);
const sx = sum(p, (t) => t.sig) / p.length, sy = sum(p, est) / p.length;
const rr = sum(p, (t) => (t.sig - sx) * (est(t) - sy)) /
  (Math.sqrt(sum(p, (t) => (t.sig - sx) ** 2)) * Math.sqrt(sum(p, (t) => (est(t) - sy) ** 2)));
console.log(`cross-check r = ${rr.toFixed(3)} over ${p.length} turns`);
```
