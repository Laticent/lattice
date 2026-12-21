studio: +1116
playground: +1116
home: +1093
components: +1087
getting-started: +1078

ui-kit slice 4 (#4421) makes a dialog hand focus back to what opened it, as a sheet already did, and makes the command palette's list start at the top on each new search. Most of the bytes are that one focus hand-back, now shared: `useFocusHandBack` moved out of `ui/sheet.tsx` (the panel chunk, -223) into `ui/focus-return.ts` (the shared persistent-surface chunk, +148), where `ui/dialog.tsx` reads it too (+42). The palette's scroll reset is `ui/command.tsx` (+82). About 70 B more is the bottom sheet's phone sizing in `ui/sheet.tsx` (its height cap, scroll and edge padding, the owner's requirement on #4421). About 850 B more is the proof page /proto/sheet/, which no route loads: a page that mounts the kit's sheet sends Rollup's shared-chunk split another way (`aria-hidden` +12,532, `dist` -11,914, `sheet` +2,319 B), lazily loaded or not. The owner chose to pay it so a real iPhone can check the sheet on the PR preview (claim 13). Measured with check-route-budget's measure() on this PR merged with main ef72aaa against main ef72aaa; every route stays under its ceiling (studio 634.1 of 634.9 KB); the owner approves these bytes with the merge question (the card's fence line).
