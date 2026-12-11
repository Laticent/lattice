studio: +60
playground: +40
The Studio warm-up loads the chart kernels of the deck on screen (#4032), so the reading view opens offline for a deck with a chart past its first slide. The warm-up chunk reaches `ensure-charts.ts` through a dynamic import, so the eager chunk that already holds that module now exports its two loaders by name: 42 gzip bytes in that shared chunk, plus a few bytes of renamed references in the chunks that import it. The warm-up code itself stays in its lazy chunk.
