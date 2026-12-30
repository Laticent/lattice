---
origin: 4797
priority: P2
recorded: 2026-12-30
area: website
severity: medium
swimlane: engineering/decisions/2026-11-15-one-side-pane.md
deferred: off-path — these boxes do not make the page behind them inert, so taking `aria-modal` off alone would open that page to a screen reader; each needs both halves, and Present has other windows over it to spare
source: https://github.com/Laticent/feybon/pull/4797
---
# In Present and four smaller full-screen boxes, Safari hides a notice and its button from VoiceOver

why now   — the same fault in the Studio's panels (Settings, Share, Add slide) is fixed in ui/persistent-surface.tsx. Safari
            hides everything outside an `aria-modal` box from VoiceOver, the notices with it.
where     — docs/src/components/studio/PresentOverlay.tsx, SlideOverview.tsx, preview-chrome.tsx (the AI draft and the
            lens file preview) and live/LiveLobby.tsx set `aria-modal` by hand and rely on it alone.
done when — a notice raised over each one is reachable with VoiceOver, and the page behind is not: `inertOthers` from
            ui/persistent-surface.tsx in place of `aria-modal`.
evidence  — WebKit's own answer (`DOM.getAccessibilityPropertiesForNode`, `ignored`) for a button in the toaster while Present
            is open at 1440 px: ignored. Not measured for the other four; from the code.
verify    — the same question on the built Studio with focus inside each box, and `.cm-content` still ignored
