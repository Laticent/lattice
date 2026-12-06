---
origin: 3852
priority: P2
recorded: 2026-12-06
area: website
severity: medium
swimlane: docs/patches/README.md
deferred: off-path — a second 6.44 regression with its own cause (a bare top-level text node, not the stale breakAfter #3852 fixes); it needs its own reader change and gecko arms
source: https://github.com/Laticent/lattice/pull/3852
---

# Firefox: replacing a selection that ends at a line's end drops the newline after it

why now   — a second @codemirror/view 6.44 regression (from #3787) in the same reader #3852 patches, found
            by #3852's independent review and NOT fixed by it. In Source on Firefox, deck `ab\ncd\nef`:
            Ctrl+Home, Shift+Down, Shift+End (selection 0..5), type `x`. The deck becomes `xef`; it should be
            `x\nef`. Text is lost. Chromium and WebKit give `x\nef`. 6.43.15 gives `x\nef` on all three.
where     — @codemirror/view 6.44.2 `DOMReader.readRange`. Firefox leaves the DOM as `x<div>ef</div>`: a
            bare text node at the top level, with no tile. `domBoundsFor` sets `to = after.posAtStart`, so the
            range includes the break before `ef`. 6.44 emits a break only when it climbs out of a line tile,
            so the bare node reaches `next == end` with no break. 6.43 handled it with `isBlockElement(next)`.
            Reproductions: the review's harness at /tmp/claude-0/s/881821812565/scratchpad/cmp/run2.cjs (case
            L), lost with the session's scratch, so re-derive it from the steps above.
done when — that edit gives `x\nef` on gecko, through a fix in our CodeMirror patch or an upstream release.
            A Firefox test runs the keys above with both arms: red unpatched, green fixed, and the three
            `editor-select-all-replace.spec.ts` tests still green.
evidence  — the gecko e2e arms, plus desktop and webkit-phone runs showing no change there.
verify    — HARD RULE #34 on gecko; tier 1 checker, because it changes a third-party input reader.
