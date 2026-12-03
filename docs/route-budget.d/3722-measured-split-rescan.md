playground: +146
The Playground's style loader now scans the slides the measured split (`fit: pack`) mounts, and renders again for
the sheet when they need a module the first scan did not ask for (social-grid.md lost card-tag's `.verdict` rule
without it). Given back first: folding the bridge's four render calls into one helper made the gzipped file 4 bytes
larger, so the change stays as written. The route keeps 17.1 KB under its ceiling.
