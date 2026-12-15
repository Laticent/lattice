---
origin: 4138
priority: P2
recorded: 2026-12-15
area: website
severity: medium
swimlane: engineering/decisions/2026-09-24-lattice-studio-desktop.md
deferred: blocked — no CI job builds the desktop app, and the owner chose to check on the first release build (2026-12-15, devices backlog #1956)
source: https://github.com/Laticent/lattice/pull/4138
---

# Print from the Mac and Windows apps on the first release build

why now   — #4138 makes Print build the designed PDF for every layout and open it in the system PDF viewer
            (`openPdf`, `open_pdf`). It was driven in the real Linux app; macOS and Windows are UNVERIFIED.
where     — the first release build of Lattice Studio Desktop for macOS and Windows.
done when — on each system: Share → Print deck, 2-up with handout notes on, Print; the system PDF viewer opens the
            designed pages (deck title on every page, notes beside each slide), and printing from it works.
evidence  — a screenshot of the viewer on each system, linked from #1956.
