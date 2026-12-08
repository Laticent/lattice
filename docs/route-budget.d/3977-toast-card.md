The Studio toast is a card (ui/sonner.tsx): the theme's surface with a 3:1 edge, a raised dark surface, a 20px icon on a
square tinted by its tone, a close X on a sticky only, and the bottom-right / top-center place by width. The card's
classes are +278 gzip bytes in `lazy-panel`. `lib/notify.ts` is +110: `toast.info` / `toast.error` by tone, the per-kind
`closeButton`, and record mode's "Close" press. Given back first: the phone rule that lifted a toast over a panel's dock
and the eight sticky "OK" buttons that did nothing.
studio: +391
playground: +388
