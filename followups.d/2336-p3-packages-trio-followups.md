---
origin: 2336
priority: P3
recorded: 2026-09-24
area: engine
severity: medium
swimlane: engineering/decisions/2026-09-23-portable-packages.md
source: https://github.com/Laticent/lattice/pull/2336
---

# Portable packages: what the adversarial trio found and PR #2336 did not fix

Spec: `engineering/decisions/2026-09-23-portable-packages.md` (§10 lists what WAS fixed).

```text
why now   — found by the red team, inversion and checker on #2336; each is pre-existing,
            off that PR's path, or a design call, so it was recorded rather than folded in.
where     — see each item.
done when — each item is fixed or explicitly declined in the decision note.
evidence  — a failing test before the fix, per item.
verify    — unit + the package e2e specs.
```

1. **A name is not an identity over time.** Every shipped name a release adds silently
   changes how existing user work renders: a saved theme that later becomes a shipped name
   is hidden from the menus, and the CLI prefers the shipped theme over an installed one.
   **The CLI half now warns** (PR for the portable-packages continuation): a render that
   resolves a shipped theme, or uses a shipped component, that an installed package also
   names says so on stderr with the re-add fix, and `packages list` marks the installed row
   "hidden by the shipped … of this name". **Still open, and the owner's call:** the Studio
   half (the Library still lists a hidden saved theme, but the menus drop it without a word)
   and a user namespace as the long-term fix.

Items 2 (gallery gating), 3 (motion art's remote references), 4 (the streaming inflate), 9
(escaped selectors), 12 (the workspace restore), 13 (the resolver rule's test), 14 (relative
scripts), 15 (the workspace backup's size caps), 16 (the unreadable scene's key) and 17 (the
parse cost of what the caps admit, and the export warning) 18 (a malformed `workspace.json`) and 11 (remote images) are fixed, and item 6 is declined; the decision note's §10 says how and why. The numbers are kept so a
reference to item 5 still means item 5.

5. **`rgb(from …)` is the repo's first relative-color syntax** (the finish BOTTOM-LAYER
   RULE). It needs Chrome 119+ / Safari 18+; on an older engine (an old WebKitGTK behind
   the desktop wrapper) the export-face variable fails and prints no wash at all — no worse
   than before #2336, but nobody has decided that browser floor.
7. **Studio theme exports carry `type`/`format`**, which `themes/theme.schema.json` does not
   accept yet; phase 5 (themes into folders) must accept or strip them.
8. **A Studio Markdown export with a saved theme embeds that theme's CSS, but the CLI ignores
   it.** Since #3919 the CLI no longer fails: it warns "theme not found" and renders in cuoio,
   so the deck opens but without its saved theme. The CLI could register an embedded theme block.
10. **Studio e2e specs that fail on `main` itself.** Re-run 2026-09-24 on a current build: the
    four below that were re-run still failed. `studio-reserved-slots.spec.ts:122` and `:144`
    are now FIXED (they read
    page-wide locators while the pre-paint shell was still mounted, so each found two
    elements; they now wait for the shell to go, as the first test in the file does). The
    others stay open (`split.spec.ts:206` still fails its collapsed-preview assertion, and
    the `minfont` parity arm is still 21px off). Originally (found by a full local run for #2336; each
    reproduced against `main` at the merge base, so none is that PR's): `split.spec.ts:206`,
    `studio-reserved-slots.spec.ts:122` and `:144`, and the `minfont` project's
    `studio-shell-parity.spec.ts:160` at 1280px/Craft ("Previous slide" 21px off). The three in
    #2035 fail too. `studio-instant-shell.spec.ts:539` is flaky on both (1 of 2 on `main`, 1 of
    4 on the branch: "shell 0 vs app 16"; a test-setup race, fixed 2026-09-27 with #2070). WebKit and Gecko projects were not run: this sandbox
    has Chromium only.
