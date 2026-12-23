---
"@laticent/lattice": minor
"@laticent/lente": minor
---

A slide layout is now called a layout everywhere, not a component. This is a clean break before 1.0: nothing reads the old names.

- **Folders and files.** The catalog moved from `lib/components/` to `lib/layouts/`. The package export `@laticent/lattice/components.json` is now `@laticent/lattice/layouts.json`, and the built files are `dist/docs/layouts.json`, `layouts.md` and `layouts.pick.md`.
- **Manifest fields.** `function` is now `purpose`, `form` is now `frame` and `substance` is now `content`. The old prose `purpose` sentence is now the first entry of `whenToUse`, with no title: the layout's lead line. A manifest that still carries `function`, `form` or `substance` fails validation.
- **`layouts.json` schema version 2.** The top-level key is `layouts`, each entry carries `purpose`, `frame`, `content` and `lead`, and the vocabularies are `purposes`, `frames` and `contents`. `grammar.json` lists `layouts` and `stateMarkerLayouts`.
- **CLI.** `lattice layouts --function <f>` is now `--purpose <p>`, and `--json` prints `purpose` and `lead`.
- **Lint.** The rule `deck-wide-component` is now `deck-wide-layout`.
- **Scaffold and scripts.** `npm run new:component` is now `npm run new:layout`, with `--purpose`, `--frame` and `--content`. `npm run docs:components` is now `docs:layouts` (its generator is `tools/build-layout-docs.js`). `npm run test:components` keeps its name: it runs `test/unit/components/`, a folder a CI workflow names.
- **Skills.** `component` is now `layout`, `component-showcase` is now `layout-showcase`, `chart-component` is now `chart-kind` and `theme` is now `palette`, in `design/skills/` and as `lattice-*` Claude Code skills.
- **Docs site.** The catalog moved from `/components/` to `/layouts/`. Every old page redirects to its new one, and the agent kit's `components/` folder is now `layouts/`.
- **Agent files move with no forwarding.** The Markdown and JSON files written for agents are not redirected: `/agents/components/<name>.md` is now `/agents/layouts/<name>.md`, `/agents/reference/components.json` and `components.md` are now `layouts.json` and `layouts.md`, and `/components.md` is now `/layouts.md`. The old URLs return 404.
- **Saved work.** Layouts saved in the Studio before this change lose their `purpose`, `frame` and `content` axes, because the Studio no longer reads `function`, `form` or `substance`. A `.lattice-component.zip` package made before this change fails validation until its manifest uses the new field names.
- **`@laticent/lente`.** `ComponentCatalog` is now `LayoutCatalog`, `ComponentInfo` is now `LayoutInfo` (its fields are `bucket`, `purpose` and `frame`), and `catalogFromComponents` is now `catalogFromLayouts`, which reads `dist/docs/layouts.json`.
