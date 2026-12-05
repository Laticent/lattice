---
origin: 3829
priority: P3
recorded: 2026-12-05
area: engine
severity: low
swimlane: engineering/decisions/2026-09-05-diagram-fence-flash.md
source: https://github.com/Laticent/lattice/pull/3829
deferred: off-path — the marp-vscode host's own state at security Disable, on main too; #3829 (the design voice) only changed the label size there
---

# In a marp-vscode preview, a Mermaid fence's source stays on the slide above its drawing

```text
  P3 · [no ticket] hide the source once the runtime has drawn the fence, on the marp-vscode host
       why now   — at preview security Disable (the only level where the runtime draws), the slide can show the
                   author's fence source AND the drawn diagram stacked, and the extra height pushes a diagram
                   slide past its box: the runtime's overflow notice fires on a slide that fits without it.
       evidence  — tools/vscode-preview-probe.mjs --host desktop --level disable, VS Code 1.142.0 +
                   marp-vscode 3.6.1, a copy of examples/design-voice.md on cuoio, 2026-12-05: the flowchart
                   slide overflows by 3 px with the source shown and fits with 34 px to spare with it hidden
                   (probe: the source <pre> set display:none, same drawing, 230 x 45). Whether the source
                   stays is timing-dependent: on main's runtime one run stacked it and one did not, and on
                   both runtimes the harness also reported fences not settled ("hollow"). Related, not the
                   same: the empty-container defect in the decision note §8.
       fix       — find why the source <pre> keeps its box after the drawing lands on this host (the settle
                   attribute the hiding rule keys on, given the host's `data-mermaid-state`), and hide it the
                   same way the Lattice-built previews do.
       done when — the same probe, run three times on main's runtime, shows the source hidden and no
                   overflow on the flowchart slide each time.
```
