studio: +226

The slide record now reads a bare layout word as the layout (`<!-- @meta{title} -->`, LFM §2.3), so the record
reader (`lib/core/meta-door.mjs`), which the Studio loads eagerly, needs the layout names: the stage catalog's keys
(`lib/core/layout-names.mjs`). The catalog was already on the Studio's startup path inside `lente-host` (−544 B); it
now lands with the door instead (+828 B), so the route grows by the set's own cost and the bare-word branch, 226 B
gzipped. Given back first: the catalog is shared, not copied, and the names are a `Set` over its keys, not a second
table.
