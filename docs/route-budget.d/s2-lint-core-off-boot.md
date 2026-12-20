studio: +32

The Studio stops evaluating the 256 KB lint core on the main thread at boot (engineering/decisions/2026-12-19-studio-lighthouse.md §S2).
Eager JS grows 20 B gz (637,954 to 637,974): StudioShell's pane-map effect and ComposeView's title field now name
small modules instead of the lint door. Not in this allowance, but declared because they move: engineJsGz +1,242 B
(707,029 to 708,271, under the 713,011 ceiling), because Compose's pill-editor kernels became their own ESM entry,
`esm/inline-editors.js`, and esbuild's code splitting moves a few shared modules into chunks of their own; and
lintCoreGz +714 B (194,637 to 195,351), the interop wrappers for the three modules lint-core now requires
(pane-split.mjs, title-guess.mjs, pill-fit.js). Given back, at boot on the main thread: the whole lint core.
`esm/lint.js` (195 KB gz) is no longer evaluated on the page during startup: the lint worker loads its own copy off
the main thread, and only the idle panel warm-up (Share, Slide settings) evaluates the page's copy, once the Studio is
idle. The kernels' entry adds about 7.7 KB raw beyond the engine's chunks. Measured with the gate's own `measure()`
on main b8479a44 and on this branch.

After main was merged in (2026-12-20), the route-budget gate measured this PR at +32 B against the new main: the same
two pane-map loaders as above, now next to main's later changes. Sharing the two loaders as one hook cost 270 B more
(643,907 against 643,637, measured locally), so they stay inline, and test/quality/baseline.json carries their 2
duplicated lines (studio duplicatedLines 1997 to 1999).
