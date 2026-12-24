/**
 * The brand, in one place (#4223, plan v2 §3, S0). Every surface that names the product reads it from here: the site
 * title, `og:site_name` and the schema.org records (docs/), the PDF's Creator and Producer
 * (lib/core/pdf-compose/write-pdf.mjs) and the CLI's banner and version line. Two files cannot import it, the PWA
 * manifest (docs/public/site.webmanifest) and the desktop app's config (desktop/src-tauri/tauri.conf.json), so
 * test/unit/core/brand.test.js holds each of them equal to it.
 *
 * The company is not the product: the desktop app is never called by the company's name
 * (engineering/decisions/2026-12-06-brand-names.md, held by the brand gate, tools/rename-feybon-gate.mjs).
 *
 * Pure: no imports, so the CLI (`require` of ESM), the Studio (Vite) and the site (Astro) all load it as is.
 */
export const BRAND = Object.freeze({
  /** The product, and the engine. */
  product: 'Lattice',
  /** The editor, on the web. */
  studio: 'Lattice Studio',
  /** The editor, as the desktop app. */
  desktop: 'Lattice Studio Desktop',
  /** The company that makes them. */
  company: 'Laticent',
  /** The command a terminal types. */
  command: 'lattice',
});

/** The PDF's Creator (the application that made the document) and Producer (the library that wrote its bytes). */
export const PDF_CREATOR = BRAND.product;
export const PDF_PRODUCER = `${BRAND.product} pdf-compose (pdf-lib)`;
