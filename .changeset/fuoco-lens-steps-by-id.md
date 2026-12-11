---
---

In the Studio, stepping through a reader view while editing no longer jumps to a slide outside the view.

The focus library behind the Studio (Fuoco) now filters a reader lens by slide ids instead of positions, so a step it holds until a slide finishes rendering still lands on the lens's slide after an edit moves slides. Fuoco's ids are now opaque (`string | number`), `step(…, { only })` replaces `{ view }`, its docs call each widget that reports to the hub a "panel", and `ViewLayout` is renamed `PanelLayout`.
