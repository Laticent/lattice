---
origin: 4533
priority: P3
recorded: 2026-12-24
area: website
severity: low
deferred: large — resolving a heading id or a section id needs the rendered deck's ids on the parent side for every one-slide frame (Studio and Present), a new index the previews do not build today
swimlane: engineering/decisions/2026-12-20-preview-link-taps.md
source: https://github.com/Laticent/lattice/pull/4533
---

# Slide links in a one-slide preview: heading ids, and `#N` after a split or hidden slide

```text
  P3 · [no ticket] resolve slide links by the rendered deck's ids in the Studio preview and Present
       why now   — #4533 opens links from the Studio preview and Present. A slide link to a heading's id
                   (`#costs`) moves nothing there and shows no label: each frame holds one slide, so a heading
                   on another slide is not there to find. And `#N` maps to the author's slide N (Studio
                   viewChunks, Present lens pairs), while the exported player resolves `#N` by section id,
                   which moves once a split or hidden slide comes earlier. Never unsafe: a slide link only
                   moves the deck.
       also      — any other page-level `mailto:`/`tel:` in the Studio UI fires `beforeunload` too; #4533's
                   `guardHandOff` covers only `handOffLink`, so trystero's room leave may hear the others.
       where     — docs/src/components/studio/StudioShell.tsx `slideLinkRef`; PresentOverlay.tsx link taps;
                   lib/core/link-open.mjs `handOffLink` / `guardHandOff`
       done when — a heading-id and a `#N` link land on the same slide in the Studio, Present and the player,
                   on a deck with a split and a hidden slide; every Studio mail/phone hand-off goes through
                   `handOffLink`
```
