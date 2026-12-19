playground: +15

Lente now builds as two entries over one shared chunk (`@laticent/lente` and `@laticent/lente/apply`), so the
playground's island imports the Lente code it uses through one more module: `PlaygroundIsland` +15 gzip bytes, as CI
measured on 577c180. The same split gives the Studio back 2,517 gzip bytes of startup JavaScript: `applyOps` (the
planner, the result check and the receipts) now loads with the first slide op instead of at startup.
