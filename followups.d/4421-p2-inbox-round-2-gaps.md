---
origin: 4421
priority: P2
recorded: 2026-12-21
area: website
severity: medium
swimlane: docs/src/components/ui/SKILL.md
deferred: off-path — new parts and cross-cutting fixes the ui-kit plan's next slices own (typography, then slice 5); none blocks building an app, which inbox round 2 did
source: https://github.com/Laticent/lattice/pull/4421
---

# Route the gaps inbox round 2 found that slice 4 did not fix

Inbox round 2 (#4421): one fresh agent built the whole inbox brief from the published `ui/` folder alone, with 33 kit
parts, and reported 27 gaps. None of round 1's nine fixed gaps came back. #4421 fixed the ones on its own path (the app
menu's Escape, alignment, level heading and phone shortcut hints; the stale keyboard and S3 notes in the input,
textarea and sheet manifests). The rest, each with where it goes:

| # | Gap | Goes to |
|---|---|---|
| 1 | A toolbar has no plan for a narrow screen: at 390px the icon buttons overflowed | slice 5, with the list row |
| 2 | No part for the list-and-detail pattern SKILL.md prescribes; `settings-window` holds the same logic privately | slice 5 (selectable list row), shared with `settings-window` |
| 4 | Muted text on the hover surface (`--ctl-hover`) measures 3.8:1 in the palette's selected row | typography slice (it sets text roles and their contrast floors) |
| 5 | `<Stack as="fieldset" disabled>` does not type-check | slice 5 |
| 6 | Slider drops unlisted props (`aria-describedby`, `aria-valuetext`, `name`) | slice 5 |
| 7, 8 | The toast action is 28px on a phone; the toaster's phone layout starts at 600px, the kit's at 768px | slice 5 |
| 9 | SKILL.md does not show the dark palette's selector | typography slice's SKILL.md pass |
| 12 | Resizable sizes: the manifest's percent format disagrees with the component | slice 5 |
| 13 | No manifest names `clsx`, `tailwind-merge` or `tw-animate-css` (SKILL.md does) | slice 5 |
| 16–22 | settings-window's host, dialog and sheet title color, pill-tabs as folders, toolbar roving, `alt+` shortcuts on macOS, CommandDialog on a phone | typography (18), slice 5 (the rest) |
| 23 | Portaled menus trip axe's `region` rule (moderate) | slice 5 |
| 24 | Badge has no category or color variant | slice 5 |
| 25–27 | Internal references in kit comments, mixed code style, Vite's TypeScript 7 template | the showcase slice's polish pass |

done when — each row above is fixed with a test, or recorded as a decision in SKILL.md, and the showcase inbox's
build reports none of them.
