studio: +343

The Studio's diagram check now runs through the plugin contract (#3666 S4): the eager fence extraction reads
`lib/plugins/checks.generated.mjs`, the registry's table of each checking plugin's title, fence names and lazily
imported `check` module, in place of a fixed `mermaid` pattern. The table is its own small chunk, shared with the
lazy runner (+273 bytes gzip); `StudioIsland` grows +70 (the generic extraction and the agent's "not checked"
titles). Measured by CI's own check-route-budget on 05d2bfd (+341 on this machine against `main` 323f0d84). Two
alternatives measured worse: the extraction value-imported by the lazy chat agent (+496), and a `check` flag on
`STUDIO_FENCES` (+816, the Studio table split into its own chunk).
