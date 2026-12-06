---
---

A plain `.html` export now always keeps the styles for its overflow marks: the ring, the "Content clipped" tab, and the illegible mark. The page's own overflow watcher adds these marks after its fonts load, but the CSS trim from #3817 reads the page before that. So a slide that the watcher marked later could show an unstyled tab. The plain page's prune connector now keeps them whatever the trim saw (`lib/export/player-prune.js` `PLAIN_PAGE_CONNECTOR`). That adds about 13 rules (3 KB) to a trimmed sheet. The player, `--fluid` and `--read` exports are unchanged.
