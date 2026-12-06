studio: +814
playground: +221

S8 of the plugin contract (#3666, PR #3875) takes Mermaid's name out of the Studio and the playground, so
what those surfaces knew as literals now comes from the plugin manifests. The Studio's Plugins tab builds its
search keywords from every fence plugin's name and label, which makes `lib/plugins/studio.generated.mjs` an
eager import of the shell (+745 of the 814). The playground's style scan marks every fence the registry says a
browser draws instead of naming `mermaid`, so it imports `lib/core/fence-refs.generated.js` (+425), offset by
the arrow table that moved out of the eager path (-224). Both numbers are the gate's own measurement on CI
(docs-build, head 1cfc977); the chart kernel is unchanged by this PR.
