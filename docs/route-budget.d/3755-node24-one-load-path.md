studio: +23
playground: +23
home: +23
The stylesheet sanitizer's body is now CommonJS (lib/core/sanitize-style-text.js) behind an ES re-export, so on Node 24
a `require()` of it cannot race an `import()` of it (ERR_REQUIRE_ESM_RACE_CONDITION). The bundler wraps the CommonJS
module in its interop shim: 23 gzip bytes in the sanitize-slide-html chunk, on each route that loads it eagerly.
