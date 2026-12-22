studio: +130
playground: +130
home: +130
components: +130
getting-started: +130

The shared ui/ motion cleanup (#4439): a persistent surface's dimming now stays until its own fade ends and picks a
sheet's or a dialog's timing (`persistent-surface.tsx` +91 B, `panel.tsx` +18 B), the button names the properties it
eases instead of `transition-all` (+16 B), and the dialog overlay takes `lx-dialog-motion` (+5 B). Measured by CI's
route-budget check on 3ea89253 against main: eagerJsGz +130 B on each of these routes, nothing else.
