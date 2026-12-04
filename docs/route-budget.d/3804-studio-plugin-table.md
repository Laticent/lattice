studio: +31
playground: +10
home: +10

The Studio now reads what it offers from the plugins' manifests (#3666 S2): the Insert menu, the language
picker and the chat's figures import `lib/plugins/studio.generated.mjs`, the frozen table of each plugin's
fences and Insert entries, in place of the hand lists they carried. The table is a little larger than the
lists it replaces: +21 bytes gzip in `StudioIsland`. `lib/core/code-shape.mjs` now reads its drawn-fence
class stems from the same table: +10 in `video-overlay`, which every route that loads the code door's
shape check carries. Measured by CI's own check-route-budget on 96eda57.
