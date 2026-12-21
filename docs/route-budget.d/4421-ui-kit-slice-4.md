studio: +257
playground: +262
home: +253
components: +264
getting-started: +253

ui-kit slice 4 (#4421) makes a dialog hand focus back to what opened it, as a sheet already did, and makes the command palette's list start at the top on each new search. Most of the bytes are that one focus hand-back, now shared: `useFocusHandBack` moved out of `ui/sheet.tsx` (the panel chunk, -223) into `ui/focus-return.ts` (the shared persistent-surface chunk, +148), where `ui/dialog.tsx` reads it too (+42). The palette's scroll reset is `ui/command.tsx` (+82). About 70 B more is the bottom sheet's phone sizing in `ui/sheet.tsx` (its height cap, scroll and edge padding, the owner's requirement on #4421). The proof page /proto/sheet/ adds nothing here: its sheet loads in the end-to-end build only. Measured with check-route-budget's measure() on this PR merged with main eb72800 against main eb72800; the owner approves these bytes with the merge question (the card's fence line).
