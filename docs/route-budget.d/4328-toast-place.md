studio: +1680
playground: +2040
home: +380
components: +380
getting-started: +380

Toasts now sit where the owner asked (bottom-right on desktop and tablet, bottom-center on a phone) and never cover
a control, so the toaster ships its placement logic eagerly: the one lift token over the strip, the New slide door
and the walk bar (`studio/toast-lift.ts`); the reach an open sheet pads its bottom by, with the press tracking that
keeps the control the reader used in view (`ui/toast-reach.ts`); and the keyboard measured on the toaster's own fixed
layer (`ui/keyboard-inset.ts`). The sheet room classes (`ui/panel.tsx`, `ui/sheet.tsx`) are the 300-odd bytes every
route with a panel pays. Given back first: QuickScroll's own copy of the toast geometry went (it imports
`toastBoxes`), the debug overlay's toast row stays in its lazy chunk, and the sheet-open observer the first cut
carried is gone. Measured by CI on 79a8592 (studio +1603, playground +1985, the three panel routes +343 each), rounded
up for 54aa257's panel helper.
