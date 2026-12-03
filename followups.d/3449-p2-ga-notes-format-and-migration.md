---
origin: 3449
priority: P2
recorded: 2026-12-02
area: docs
severity: medium
swimlane: RELEASE.md
deferred: blocked — the owner ships rc.1 with the notes as they are and adds these two sections at 1.0.0 GA
---

# Two sections for the 1.0.0 GA release notes

why now   — the owner decided on 2026-12-02 (command center, event 833035b9-75b8-4f3a-969f-32935d58d8da)
            that rc.1 ships the notes as they are, because the owner is the only user before GA, and
            that both sections below go into the notes for 1.0.0 GA.
where     — `release-notes/1.0.0.md`.
done when — both sections are in `release-notes/1.0.0.md` before 1.0.0 GA is dispatched, with every
            command checked against the CLI on that day's `main`.
evidence  — the diff to `release-notes/1.0.0.md` and the CLI output for each command it names.
verify    — a prose-checker pass on the notes.

## Draft text

> **Your deck is a written format.** A deck is LFM 1.0 (Lattice-flavored Markdown), specified in `spec/LFM-1.0.md`. Put `lfm: 1.0` in the front matter to pin it. If a deck was written for a major version this Lattice can't read, Lattice shows a notice instead of rendering it wrong. A deck with no `lfm:` line reads as 1.0.

> **Coming from the August v0.9.0 tag.** Slide settings now live only in `<!-- @meta{…} -->` records, and some deck keys were renamed (`cover:` is now `cover-layout:`, `progress-rail:` is now `progress-track:`, and others). Run `lattice migrate meta deck.md`, then `lattice lint --fix deck.md`. To fix decks that used bold for card titles, run `lattice lint --fix --rule bold-lead`.
