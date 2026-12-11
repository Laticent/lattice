---
---

The Fuoco library pages now call each widget that follows the reader a "panel", so "view" means only a reader's view of a deck.

Fuoco, the focus library behind the Studio, now filters a reader lens by unit ids instead of positions (`step(…, { only })` replaces `{ view }`), and treats ids as opaque keys the host owns (`UnitId` is `string | number`); `ViewLayout` is renamed `PanelLayout`. A step the hub holds until a render reports now lands on the lens's unit even if an edit moves units in between. The Studio does not reach that case today: every edit there, the author's own or a Live co-editor's, moves the caret and cancels a held step. A host whose edits leave the focus alone would have.
