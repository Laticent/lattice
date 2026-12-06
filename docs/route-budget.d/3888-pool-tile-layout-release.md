studio: +18

A pooled preview tile now releases its frame from a layout effect cleanup as well as the passive one
(`PooledThumbFace` in `_astro/preview-pool`), so a tile that leaves the Add slide gallery hides its frame
in the same paint that removes it. Before, the old picture stood over the tile that moved into its place
for one frame (the nightly's add-slide-gallery.spec.ts:37, run 47657741151). The 18 bytes are the extra
effect; the passive one has to stay, because only it runs after the panel has left the document.
