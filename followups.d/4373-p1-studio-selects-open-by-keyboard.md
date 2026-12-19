---
origin: 4373
priority: P1
recorded: 2026-12-19
area: website
severity: medium
swimlane: engineering/gotchas/studio-playground.md
deferred: large — 39 call sites in 27 specs, each owing its own failing case, repeat and load (#34); more than doubles #4373
---
# Move the specs that click a Studio select to `openSelect`

why now   — a mouse click on a Radix `combobox` trigger, then on an option, loses the option click under load: Radix's
            opening-press guard arms in an effect, after Playwright reaches the option, and swallows the release
            (`stroke-options.spec.ts`, fixed in #4373). Every spec with that shape carries the same race.
where     — `grep -rn "getByRole('combobox'" docs/e2e/*.spec.ts`: 39 clicks in 27 specs, most on `CatalogSelect`
            ("Choose …"), plus local helpers in `restore-tokens`, `logo-controls`, `image-card-register`,
            `export-fonts-policy` and `card-tag-register`.
done when — no spec clicks a Radix Select trigger and then an option with the mouse; each opens it with
            `openSelect(page, combobox)` from `docs/e2e/studio-fixture.ts`, and the grep above finds only non-Radix
            comboboxes.
evidence  — the forced repro in #4373 (hold the guard's listeners back until an option is pressed): 9 of 9 red before,
            9 of 9 green with `openSelect`.
verify    — per moved spec: the forced repro red before and green after, repeat green alone, green under load.
