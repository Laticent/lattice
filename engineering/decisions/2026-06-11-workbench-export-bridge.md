---
status: shipped
summary: Export bridge carrying Workbench library palettes into the Drawing Board and through every export; layouts deferred
---

# Workbench export bridge — library palettes reach the Drawing Board (palettes slice)

> **Superseded in part (2026-11-16).** The Markdown export no longer embeds anything: it is the deck source, byte
> for byte (`2026-11-16-markdown-export-is-the-source.md`). Saved looks travel in the `.lattice` project file; the
> Marp bundle still carries them for Marp.


**Date:** 2026-06-11
**Status:** shipped (palettes end-to-end; layouts deferred)
**Branch:** `claude/workbench-export-bridge`
**Follows:** `2026-06-09-drawing-board-asset-import.md` (the asset model),
`2026-06-10-design-studio-themes-layouts.md` (the two studios + the library).

## The gap this closes

The Workbench library (`lattice-workbench` IndexedDB, `assets` store) persists a
crafted palette, but the asset was an *island*: reusable only back in the Palette
Studio. A deck in the Drawing Board could not pick a library palette, and nothing
a library palette styled could leave the browser. The Faculty-2 PR named this the
deliberate next slice — the **export bridge**.

This slice carries **palettes** the whole way: pick a library palette in the
Drawing Board → it registers with the in-browser engine and renders live →
its `theme:` directive persists in the deck source → every export carries the
palette. Layouts are the harder follow-on (a local layout must vendor its
`styles.css` + class across all three render paths) and are out of scope here.

## Decisions

1. **Per-deck persistence rides the deck's `theme:` front matter — no DB schema
   change.** The Drawing Board already treats `theme:` as the single source of
   truth (`syncThemeControls` reads it; `applyTheme` writes it via
   `__dbConfig.writeFrontMatter`). A library palette is just another value that
   directive can hold. The only unlock needed: admit library palette names into
   the `PALETTES` vocabulary the propagation guards check. This beats a
   `deck.theme` column (no migration, and the choice travels with an exported
   `.md` for free).

2. **Markdown export is self-contained: embed the palette CSS as a Marp global
   `<style>` block, keep the `theme:<name>` directive.** A library palette is not
   in `marp.config.js` `themeSet`, so a bare directive renders palette-less for
   a CLI consumer (the `themeSet` gotcha). We keep the directive (so a Drawing
   Board re-import resolves the palette *by name*) AND inline the saved CSS — which
   already carries `@import 'lattice';` — as a global `<style>` right after the
   front matter. A lattice-configured `marp-cli` run then styles correctly off
   the embedded block even though the directive name is unknown to it (Marp warns
   and falls back, the `<style>` does the work). Idempotent in both consumers.

3. **PDF / PPTX / Print need no bridge code.** They rasterize the *live iframe
   DOM* (`html-to-image` / the browser print engine), which already has the
   library palette baked in once the apply side registers it. The bridge is purely
   (a) apply-side registration + (b) the Markdown embed.

4. **Single-file `light-dark()` palettes need a forced canvas `color-scheme`.**
   Built-in palettes ship paired files (`indaco.css` + `indaco-dark.css`) and the
   preview swaps the whole `@theme` for dark. Studio-derived palettes are one file
   using `light-dark()` pairs (see `serializeTheme`), so the iframe must force
   `:root{color-scheme:dark|light}` for them — the same trick the Palette Studio's
   own preview uses (`theme-studio.js writeFrame`). The Drawing Board's
   `writeFrame` gains a `forceScheme` flag, set only for library palettes so
   built-in rendering is untouched.

## Where the code lands

- **`docs/src/playground/drawing-board-export.js`** — `embedThemeInMarkdown()`
  (pure, unit-tested) + `exportMarkdown(source, name, palette)`.
- **`docs/src/pages/drawing-board.astro`** —
  - a small module `<script>` loads `listAssets('theme')` → `window.__dbLibraryThemes`
    + a `db-library-themes` event;
  - the inline controller merges library names into `PALETTES` + the picker
    `<select>`, registers their CSS in `ensureThemes`, and forces the canvas
    scheme in `writeFrame` for library palettes;
  - the export module resolves the active library palette and passes it to
    `exportMarkdown`.

## Not in this slice

- **Layouts.** Vendoring a local layout's CSS + class into a deck across
  the marp-cli / emulator / runtime paths is its own design pass.
- **Editor autocomplete of library palette names** (the `theme:` completion still
  offers only built-ins) — the picker is the primary surface; low value, skipped.
- **A demo `.md`** — this is a web-UI feature, not a deck-authoring one;
  verified by screenshotting the running docs site, not a static deck.
