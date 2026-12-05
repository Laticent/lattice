---
"@laticent/lattice": major
---

**Breaking:** the package's import paths now use one name each: `themes/<name>.css` for a theme's stylesheet, and the root for the engine.

- `@laticent/lattice/themes/<name>.css` and `themes/<name>.slides.css` are the built theme stylesheets (tokens with every `@import` resolved). The `palette/` paths are gone. The theme file itself (with `@theme` and `@import 'lattice'`, what `addThemes` registers) is now `themes/<name>.theme.css`.
- `@laticent/lattice` is the only engine path; `@laticent/lattice/engine` is gone.
- The component catalog is `@laticent/lattice/components.json` (was `dist/docs/components.json`).
- `dist/lattice-emoji.css`, an empty file, is gone. The emoji ship inside `lattice.css`.
- `themes/*` no longer exports every file in a theme's folder: only its three stylesheets and `<name>.manifest.json` (#3776).
