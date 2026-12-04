---
origin: 3765
priority: P2
recorded: 2026-12-02
area: website
severity: medium
swimlane: engineering/decisions/2026-12-02-home-redesign.md §15
deferred: off-path — the growth is on main too; the redesign shrinks it but did not cause it
source: https://github.com/Laticent/lattice/pull/3765
---

# Every palette flip on the home page leaves DOM nodes, listeners and heap behind

why now   — a visitor who tries palettes from the header grows the page each time: on `main`, 11 DOM
            nodes, 11 listeners and about 2.7 MB of retained heap per flip, never released. After the
            redesign (#3765) it is 8.5 nodes, 8.6 listeners and about 1.2 MB per flip: smaller, not gone.
where     — the islands that re-render on `data-palette` / `data-mode`: `FieldCardsLive.tsx` (its
            MutationObserver re-renders every shown room slide), the hero's `DeckPreview`, and
            `RestyleShowcase`, all through `single-slide-render`. Which one holds the nodes is not
            yet known; `--snapshot` names the retaining constructor.
            Since the home story (#3783) the room slides, the carousel and the hero's live slide are gone:
            the only islands left that re-render on a flip are the venue scene's three `DeckPreview`s,
            so a re-measure there isolates `DeckPreview`/`single-slide-render`.
done when — a palette-only cycle reads `flat` for nodes, listeners and retainedHeap at `--k 16`.
evidence  — `npm run torture -- --scenario studio --cycle landing --k 16` with `LANDING_CYCLE` cut to
            the palette flip alone, run 2026-12-02 against each build:
            main 1b8c0c43+: nodes 6584 → 6760, listeners 1909 → 2086, heap 39.2 → 91.1 MB (RISING);
            #3765 at 515e5ee: nodes 5217 → 5353, listeners 1895 → 2031, heap 41.3 → 75.3 MB (RISING).
            The journey switch alone adds only the one-time first render of each room (8 nodes in 16).
verify    — the same run with `--snapshot`, then flat after the fix; `--cycle landing --k 24`
            (journey and palette together) reads flat too.
