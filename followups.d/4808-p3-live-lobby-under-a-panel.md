---
origin: 4808
priority: P3
recorded: 2026-12-31
area: website
severity: low
swimlane: engineering/decisions/2026-10-06-live-collaboration-roadmap.md
source: https://github.com/Laticent/feybon/pull/4808
deferred: off-path — `main` has it for the keyboard; it is about the live lobby, not about notices
---

# The live lobby can be reached while an open panel covers it

```text
  P3 · [no ticket] keep the live lobby out of reach while a panel covers it
       why now   — read from the code on 2026-12-31, not tried in a browser. LiveLobby.tsx is a
                   modal box inside the page. If it appears under an open panel, the panel leaves
                   other dialogs alone, so a keyboard can reach a box nobody can see. `main` has
                   this for the keyboard. #4808 takes `aria-modal` off the panel, so VoiceOver can
                   reach it too.
       where     — docs/src/components/studio/live/LiveLobby.tsx and the list of what stays free in
                   docs/src/components/ui/persistent-surface.tsx.
       done when — with a panel open over the lobby, focus stays in the panel, or the panel closes
                   as the lobby opens.
       evidence  — a browser test in WebKit and Chromium that fails before the fix.
       verify    — tier 1 checker.
```
