# Feybon documentation site

The public docs site for Feybon, built with [Astro Starlight](https://starlight.astro.build)
and deployed to GitHub Pages at <https://lattice.style/>, its custom domain.

## Local development

```sh
cd docs
npm install
npm run dev      # http://localhost:4321/feybon/
```

## Structure

- `src/content/docs/` — the pages (intro, getting started, guides, reference).
- `src/styles/feybon.css` — Feybon branding (indaco accent, the engine's fonts).
- `astro.config.mjs` — `site` + `base` (`/feybon`), sidebar, theme.
- `scripts/sync-portal.mjs` — copies the generated plain-Markdown
  layout reference (`../dist/docs/layouts.md`) into `public/` before
  each build, so it ships as a static download at `/feybon/layouts.md`.
  It is generated from the layout manifests by
  `tools/build-docs-portal.js` in the repo root.
- `src/pages/layouts/` — the browsable layout reference: an index
  (`index.astro`) and a per-layout page (`[bucket]/[name].astro`) built
  from the same manifests, each with a live preview, an in-browser editor,
  and the full anatomy/slots/variants documentation.

## Deploy

`.github/workflows/docs.yml` builds this site and publishes it to Pages
on every push to `main` that touches `docs/` or the generated
portal. The repo's Pages source must be set to **GitHub Actions**
(Settings → Pages → Build and deployment → Source).
