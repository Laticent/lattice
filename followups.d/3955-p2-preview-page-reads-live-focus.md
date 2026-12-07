---
origin: 3955
priority: P2
recorded: 2026-12-07
area: website
severity: low
swimlane: docs/src/components/studio/StudioShell.tsx (PAIRED WITH THE TEXT THIS RENDER SHOWS)
source: https://github.com/Laticent/lattice/pull/3955
deferred: off-path — #3955 pairs the slide; the section and page inside a slide are a second reader with their own split logic
---

# While `source` trails the editor, the preview's section and page still read the hub's live focus

```text
  P2 · [no ticket] hold the preview's section and page with the slide while `source` trails the editor
       why now   — #3955 holds the shell's focused slide (focusChunk, focusSection) until the editor's newest
                   text reaches `source`, so the preview never draws the old deck at the new slide number.
                   FocusedPreview still reads unitIndex, part and page straight from the hub (useFocus), and
                   its onSplitPage writes hub.get().part. In the held window an edit that keeps the same chunk
                   index on a heading-split or paned slide can show the OLD slide at the NEW text's section or
                   page for one render. SlideRail's highlight (f.flat) and the shell's focusRun also stay live,
                   so the rail and the counter can disagree for that window. Same on main; found by #3955's
                   checker from the code, not reproduced.
       where     — docs/src/components/studio/FocusedPreview.tsx:48-51 (useFocus unitIndex/part/page, onThis);
                   SlideRail.tsx:69; StudioShell.tsx focusRun.
       repro     — a deck whose slide 2 is a heading-split slide (`# A` then `## B`); caret in its second part;
                   on a phone, Source, replace the deck with one whose slide 2 has a single part, Preview; record
                   the frame's headings as docs/e2e/preview-focus-paired.spec.ts does, with the CPU slowed.
       done when — the preview's part and page come from the same paired focus as its slide (pass the held
                   values, or a `held` flag, down from the shell), and a spec like preview-focus-paired fails
                   without it and passes with it.
       evidence  — the recorded headings before and after, throttled, on mobile and desktop.
       verify    — tier 1 checker: it changes what the preview reads on every caret move inside a split slide.
```
