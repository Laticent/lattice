---
origin: 4150
priority: P3
recorded: 2026-12-15
area: website
severity: medium
swimlane: engineering/decisions/2026-09-14-the-keyboard-is-the-other-occluder.md
deferred: blocked — needs a real iPhone; the devices desk owns it (#1956)
source: https://github.com/Laticent/lattice/pull/4150
---

# A real iPhone keyboard over Compose's "Title · not shown" field is unverified

why now   — #4150 added an inline title field on the slide for quote and big-number slides. Its behavior with an iPhone's soft keyboard open over the phone sheet has only been checked in WebKit iPhone emulation, so the claim is UNVERIFIED (HARD RULE #23).
where     — docs/src/components/studio/ComposeView.tsx (the title field), on the phone sheet.
done when — on a real iPhone, tapping the field on a quote slide opens the keyboard, the field stays visible above it, typing lands in the record's `title=`, and dismissing the keyboard leaves the slide where it was. A screen recording from the device is attached to the closing PR.
evidence  — none from a device yet; #4150's e2e covers desktop, mobile, webkit-phone and gecko.
verify    — the devices desk runs it on the iOS Simulator suite or the `/harness` runner, then on a real device.
