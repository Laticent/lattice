home: +343
playground: +128

PR 3645 resolves lattice.css's font URLs at build time (theme-font-urls.mjs: +216 B in the theme
fetcher's chunk, which every live preview loads) and adds the precomposed preview sheet's plumbing to
the slide renderer (+209 B on home, which bundles it for its live previews; the sheet's own code is a
Studio-only chunk). Measured against 231c668; playground's +128 B is on top of the 298 B declared in
3645-studio-search-words.md. Studio eager JS is -4.3 KB. The owner allowed it as declared (2026-11-29,
command center event 7bfcb5ba).
