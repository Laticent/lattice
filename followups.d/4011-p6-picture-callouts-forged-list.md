---
origin: 4011
priority: P6
recorded: 2026-12-09
area: engine
severity: low
swimlane: lib/core/picture-callouts.js
deferred: off-path — needs an author-markup rename rule, not a change to the callout pass
source: https://github.com/Laticent/lattice/pull/4011
---

# An author's raw `<ol class="picture-callouts">` switches picture callouts off on its slide

why now   — The kernel's idempotency guard matches `class="picture-callouts"` anywhere in the section. A deck that
            writes that list by hand stops a real `@callout` on the same slide from being lifted; the span prints as code.
where     — `applyPictureCallouts` in `lib/core/picture-callouts.js`; host markers an author cannot write live in
            `lib/plugins/author-markup.js`.
done when — `picture-callouts` is a host class `author-markup.js` renames on author markup, so only the engine can write it.
evidence  — The checker's finding #4 on the first build (reading only).
verify    — A slide with a raw `<ol class="picture-callouts">` and a `@callout` draws the callout.
