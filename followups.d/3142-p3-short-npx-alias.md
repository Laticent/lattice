---
origin: 3142
priority: P3
recorded: 2026-11-11
area: infra
severity: low
swimlane: RELEASE.md §The distribution contract
deferred: blocked — the owner has not decided whether to publish a second, unscoped package; it is an npm publishing call only they can make
source: https://github.com/Laticent/lattice/pull/3142
---
# Decide on a short no-install command, and reserve the names on npm

why now   — `fey` ships as a short command, but only after an install: npm's unscoped `fey`
            belongs to another publisher, so the no-install form stays `npx @laticent/feybon`.
            A second, unscoped package would give a short no-install command. The short name
            first proposed here, a cut of the former name, was free on npm on 2026-11-11 (so
            were `laticent` and `create-laticent`); unscoped `feybon` is free as of 2026-12-25.
how       — If the owner says yes: publish an unscoped package (`feybon` is the obvious name)
            whose bins include `fey` and one named after the package: npx runs the bin that
            matches the package name, so that bin is required. Have it depend on `@laticent/feybon` and point every bin at that
            package's `dist/feybon.js`.
            Either way: confirm Laticent owns the `@laticent` scope on npm.
done when — the owner has decided; if yes, `npx <name> --help` works from an empty folder.
verify    — `npx <name> --help` in an empty folder prints the Feybon help.
