---
origin: 4797
priority: P2
recorded: 2026-12-30
area: website
severity: medium
swimlane: engineering/decisions/2026-11-15-one-side-pane.md
deferred: off-path — main does the same for anything typed in a slide at the moment someone deletes it; the fix belongs in the session's shared text, not in the slide panel
source: https://github.com/Laticent/feybon/pull/4797
---
# Words saved in a slide at the same moment someone deletes it land on the slide before

why now   — found while proving #4711. The author leaves a slide panel field, which saves, and the other person deletes that
            slide before either has heard of the other's change. The shared text (Yjs) keeps the inserted words and removes
            the slide around them, so they end up on the slide before. Nothing is lost and nobody is told. The window is the
            network's delay, usually well under a second. The same holds for typing in Source or Compose.
where     — docs/src/components/studio/live/live-controller.ts (where a co-editor's change arrives)
            How long: the network's one-way delay plus about 15 ms, before or after the save (measured in Chromium: 18 ms,
            62 ms and 163 ms with 0, 50 and 150 ms added). From the code, not tried: a dropped connection makes it as long as the drop.
            Order, agreed with the session that holds this code: after #4769, before slice L3 of #4759. Reuse
            `TextCarry.changed` from #4769, which sees each change with who made it.
done when — own words inserted inside a slide that a co-editor deleted at the same time do not stay on another slide: they
            wait for their author, as words typed for a deleted slide do (waiting-words.ts). Undo right after the delete
            does not bring them back twice.
evidence  — a two-person test with both sides' data-channel messages held back: red on main in Chromium, Firefox and WebKit.
verify    — hold RTCDataChannel.send on both pages, save a field on one, delete its slide on the other, release both

The same happens when the other person MOVES the slide at that moment: to the shared text a move is a delete and a new
slide. Seen within about 30 ms of leaving the field, on `main` and on #4797. Words that replaced an old note can then be on
no slide.
