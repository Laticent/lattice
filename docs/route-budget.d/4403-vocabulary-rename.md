studio: +4788
playground: +3126
home: +3
getting-started: +3
The vocabulary rename's own features load at start: `theme:` as the whole look (the theme register and resolve-theme), the read-once fold of the old `backdrop:` key into `finish:`, the finish-word lint rules and the package and library kind conversion. The playground shares the engine and lint pieces; home and getting-started grow by 3 bytes of renamed strings (the site palette picker says "Palette", not "Theme").
Given back first: nothing cheap; loading these on first use was weighed and the owner chose the raise (route-budget.history.md, 2026-12-22).
The engine (every route) and the lint core also passed their ceilings after main merged in, by 0.3–0.4 KB each, after the Studio-only `theme:` rewrite left the engine; the owner raised each by 1 KB (route-budget.history.md, 2026-12-22, event 1544adf9).
The studio eager ceiling rose 2 KB more for main's growth and the PRs queued behind this one, not for this PR's bytes (route-budget.history.md, 2026-12-22, event 550c7f27).
