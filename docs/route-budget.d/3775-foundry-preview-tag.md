studio: +780
playground: +96
home: +96
getting-started: +96
The Foundry Preview tag (owner's ask, 2026-12-02) reuses the shared Badge component: the Studio launcher now draws
it eagerly (the badge chunk, about 708 gzip bytes), and its new `preview` variant adds 96 bytes to the badge chunk
every route already loads. Given back first: the pre-rename key migration lives in the lazy warm-up chunk and takes
its key as a parameter, which also undid a 1.6KB chunk reshuffle an import had caused.
