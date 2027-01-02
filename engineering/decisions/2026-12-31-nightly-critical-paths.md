---
status: in-progress
summary: >
  The Studio nightly runs only the specs that guard a critical path: 344 of the suite's 932 test-minutes, in 8 legs, with
  a trace of each failed test. Everything else runs on Sundays in 13 legs, without recording. One line in the
  spec marks it critical: `// @critical: <what a person does>`. The cost: most of the weekly checks run nowhere else in a browser.
---

# Critical paths every night, the rest weekly

**Asked.** The owner, 2026-12-30: "we record critical paths only. this means we need to identify what is critical. I would move
the rest to weekly tests". The suite had grown by about 97 test-minutes in ten nights, most of it new tests. The owner then approved the
list below with "yes. let's include basic deck and slide settings too". It lands after 1.0.0.

## What is critical

It loses work, blocks starting, or fails in front of an audience. The owner added security, narration and basic settings.
Minutes are from run 52747721885 (2026-12-29), all browsers together; `deck-settings-basics.spec.ts` came later and is not in them.
The files of a path: `grep -rl "@critical: present$" docs/e2e`. All of them, by path, are in the body of #4856.

| Path | Files | Minutes |
|---|---:|---:|
| Open the Studio, also offline or after an update | 9 | 30 |
| Type, reload or close, and keep the text | 11 | 21 |
| Undo and redo | 2 | 5 |
| Switch, rename, delete and bring back a deck | 3 | 17 |
| Edit in two tabs | 4 | 16 |
| Host or join a live session | 4 | 49 |
| Present to an audience | 7 | 13 |
| Export a PDF | 6 | 5 |
| Export PowerPoint or a web page, and share | 5 | 6 |
| Bring in a deck or a picture | 5 | 15 |
| Google Drive sync | 5 | 40 |
| Earlier versions, backup and restore | 6 | 21 |
| Security and privacy | 20 | 47 |
| Present: details and narration | 34 | 36 |
| Basic deck and slide settings | 11 | 17 |
| Two more files that hold a core journey | 2 | 7 |
| **Total** | **134** | **344** |

## What the split costs

About nine in ten of the weekly checks run in no PR job: a PR runs the `@smoke` specs in Chrome and a few on Safari at phone size.
A break in one can stay on `main` for up to a week, and the red Sunday run then has a week of merges to search. A spec that
turns out to matter more gets the line.

## Basics that had no direct test (2026-12-31)

Found by reading the specs. #4827 added `deck-settings-basics.spec.ts`: dark mode and a footer seen on the slide and after a reload, and
Undo of the header, the page numbers and the size. Still open: settings on a phone held sideways, where the keyboard hides the field
(#4819). Its fix brings a test, `sideways-panel-field.spec.ts`, which gets the critical line when it lands.

## Three files the first list missed (2026-12-31)

The review found specs that test an approved path and had no line: `checkpoint-storage` (a saved version survives a reload),
`new-deck-ready` (a new deck takes typing) and `pwa` (the Studio opens offline). They have it now, 4 minutes together.

## Trial runs on the branch (2026-12-30)

- Nightly scope, run 52879171210: all 8 legs green, 23 to 34 minutes each.
- Weekly scope, run 52879208168: 10 of 13 legs green, 20 to 28 minutes each. Five tests failed; none came from this change, and
  each went to the session that owns it.

## Who reports where

The nightly keeps its rolling issue. The weekly specs have one of their own, and a hand-run of the whole suite on `main` reports
there too. So a green night never answers for a weekly spec it did not run. The Sunday run waits in a group of its own: GitHub keeps one waiting
run per group, and a hand-run on `main` would have replaced it.

The requirements page and the Trust pages say Weekly for a test that only the Sunday run has. A release starts with a green run of the
whole suite on `main`, because the release PR merges by itself.

## Not done: running filo-live once

`filo-live.spec.ts` is the largest file, 47 minutes, and runs twice on desktop: once with Source stored, once with the shipped
default, Compose. Only nine of its tests open the same editors themselves in both runs. Dropping their second run
would save about 3 minutes a night and need a tag of its own, so it was left out.
