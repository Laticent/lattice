---
group: Test & verify
---
Visual regression gate (LOCAL spot-check): render every committed deck fresh and pixel-diff it against its golden PDF; fails on unblessed drift. Covers BOTH scopes — the 75 gallery goldens under lib/ (light+dark) plus the showcase decks in examples/ (`examples/<id>-gallery.md`, both moods) and the 185 single-artifact deck goldens under examples/, exemplars/, design/, palettes/ and the CI baseline deck (#1379). `--scope galleries|decks|all` (default all), `--only <gallery-stem|deck/path>`, `--bless`, `--jobs N|auto` (one child process per gallery or deck golden, N at a time; default 1), `--promote` (keep the fresh render of every golden that drifted, a gallery per mood: what the nightly bless runs, with `--jobs auto`).
