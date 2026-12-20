---
"@laticent/lattice": patch
---

Studio's dialogs, menus, popovers, selects and tooltips now open on a sharper ease-out curve and close faster than they open: menus 200 ms in and 150 ms out, dialogs 250 ms in and 200 ms out, tooltips 150 ms in and 100 ms out (the first tooltip in a run fades in; the next ones appear at once, where before no tooltip faded in). With reduced motion on, they fade without zooming or sliding. The Studio header and deck actions bar now close at once instead of animating their height, so nothing under them reflows frame by frame; reopening, they fade and lift in.
