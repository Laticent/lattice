playground: +645

The drawn-fence scan now runs through the plugin contract (#3666 S4 PR 3b): `remote-ref.js` reads the forbidden
constructs from `lib/core/fence-refs.generated.js`, the registry's table of each runtime-drawn plugin's rows and fence
tests, and merges them onto the host's floor (`mergeFenceRefs` in `web-ref-readers.js`), in place of Mermaid's fixed
list. The table, the merge and the pattern loop that reads every plugin's rows land in the playground's eager
`remote-ref` chunk. Measured by CI's own check-route-budget on d282646 against `main` 8739afd5.
