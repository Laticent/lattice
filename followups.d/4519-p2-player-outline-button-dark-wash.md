---
origin: 4519
priority: P2
recorded: 2026-12-23
area: engine
severity: medium
deferred: off-path — needs the owner's say, because it changes bytes in every exported player, and PR 4519 only touches the ui kit
swimlane: engineering/decisions/2026-07-13-native-widget-shadcn-ownership.md
source: https://github.com/Laticent/lattice/pull/4519
---

# The exported player's outline button is still hard to read on onyx in dark mode

why now   — PR 4519 took the border-color wash off the ui kit's outline button, because no palette promises text on it:
            body text is 3.49:1 at rest and 2.16:1 on hover on onyx dark (the floor is 4.5:1). The exported player
            paints the same wash, so its outline buttons now also differ from the Studio's.
where     — lib/ui/controls.css (the two `[data-variant='outline']` dark rules), lib/ui/controls.tokens.css
            (`--ctl-wash`, `--ctl-wash-hover`), then `npm run build` for lib/ui/controls.generated.mjs.
done when — the player's outline button has no dark wash and both tokens are gone, or the owner decides to keep it.
evidence  — light and dark renders of an exported player on onyx and carbone, sent to the owner before merge.
verify    — export a deck to the player on onyx, switch it to dark, and read an outline button at rest and on hover.
