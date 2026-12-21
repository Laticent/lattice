---
origin: 4448
priority: P2
recorded: 2026-12-21
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-21-lente-code-complete-plan.md
source: https://github.com/Laticent/lattice/pull/4448
deferred: off-path — found by the checker on #4451 while proving the chat lens and the splice agree; the spans are #4448's (lib/core/lente-host.mjs `writtenSlideSpans`), not the chat's
---

# A slide that opens with indented code loses its first line's indent in the written view

```text
  P2 · lib/core/lente-host.mjs writtenSlideSpans: `start` skips the slide's leading whitespace
       why now   — the chat reads a slide through these spans (ai/mastro-edits.js `slideTexts`, and the `chat`
                   lens, which matches it). A slide that opens with an indented code block reads
                   "code first\n    more" for "    code first\n    more": the first line is no longer code. A
                   chat edit that writes that text back turns the code block into a paragraph.
       repro     — writtenSlideSpans("# One\n\n---\n\n    code first\n    more\n\n---\n\n# Three\n")
                   → slide 2 reads "code first\n    more" (checked 2026-12-21, main 1d134c1f)
       where     — lib/core/lente-host.mjs `writtenSlideSpans` (`start`, from the chunk's trimmed start);
                   docs/src/components/studio/ai/mastro-edits.js `slideTexts`; docs/src/lib/chat-read.ts
       done when — a slide's text keeps the indent of its first line when that line is indented code (start
                   at the line's start, trim only blank lines), the chat lens and the splice still agree on
                   every repo deck, and a test pins the repro above
```
