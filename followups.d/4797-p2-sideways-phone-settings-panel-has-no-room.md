---
origin: 4797
priority: P2
recorded: 2026-12-30
area: website
severity: medium
swimlane: engineering/decisions/2026-11-15-one-side-pane.md
deferred: off-path — main does the same; it is the panel's height on a sideways phone, not the words it holds
source: https://github.com/Laticent/feybon/pull/4797
---
# On a sideways phone, a notice leaves the settings panel no room for its fields

why now   — found while rehearsing #4797's phone check. The panel keeps clear of a notice by growing its bottom padding. On a
            phone held sideways (734 x 343) that takes all of the space: the fields' area is 0 px high until the notice goes,
            about 6 seconds. With no notice it is 95 px, less than one field and its label. Same on main (WebKit, iPhone 15 box).
where     — the phone drawer in docs/src/components/ui/sheet.tsx and the space it reserves for notices; the panel's three
            fixed rows (title, Slide/Deck, slide line) in SlideContext.tsx
done when — sideways, a field and its buttons can be seen and tapped, with a notice up and without one.
evidence  — the height of the panel's scrolling area at 734 x 343, before and after, and a picture of each.
verify    — open Slide settings on a phone, turn it sideways, read the scrolling area's clientHeight while the tip is up
