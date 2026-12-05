studio: +389
playground: +393
home: +355

The previews now read a plugin's document stylesheets (KaTeX's) from beside the runtime instead of being
handed `katexUrl` by every page (#3666 S3): `lib/plugins/plugin-assets.mjs`, the reader, and
`assets.generated.mjs`, its one-row table, ride in the preview builders' eager chunk (+380 bytes gzip in
`deck-preview-attrs`, shared by all three routes). Given back first: the table had shared
`studio.generated.mjs`, which carried every fence's words into the same chunk (+802); it is its own module now,
as the drawn library's is. The rest is each page's props losing `katexUrl` (−6 to −27). Measured by CI's own
check-route-budget on 716f7e5.
