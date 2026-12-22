studio: +678
playground: +8
Typing-latency S3: the live preview draws each keystroke from the focus hub's frame lane instead of after the shell
re-renders (FocusedPreview's lead, DeckPreview's held lead text and its catch-up check, the hub's `edits` option,
the scheduler's `schedule(now)`). Measured locally against a build of main at d28a1be with
`check-route-budget.mjs --measure`: studio eagerJsGz +678 B (261 B under the ceiling). The playground grows 8 B
because it shares `frame-scheduler.ts`, which gained `schedule(now)` (CI's gate against main 969e56c measured
`_astro/frame-scheduler.*.js` +8). It all runs on every keystroke, so none of it can load lazily.
