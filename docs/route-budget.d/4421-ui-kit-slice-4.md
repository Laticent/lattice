studio: +187
playground: +192
home: +183
components: +194
getting-started: +183

ui-kit slice 4 (#4421) makes a dialog hand focus back to what opened it, as a sheet already did, and makes the command palette's list start at the top on each new search. Most of the bytes are that one focus hand-back, now shared: `useFocusHandBack` moved out of `ui/sheet.tsx` (the panel chunk, -223) into `ui/focus-return.ts` (the shared persistent-surface chunk, +148), where `ui/dialog.tsx` reads it too (+42). The palette's scroll reset is `ui/command.tsx` (+82). Measured by CI's check-route-budget on f4ddb423; the owner approves these bytes with the merge question (the card's fence line).
