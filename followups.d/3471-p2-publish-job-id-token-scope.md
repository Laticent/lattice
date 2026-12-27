---
origin: 3471
priority: P2
recorded: 2026-12-27
area: infra
severity: medium
swimlane: .github/workflows/release-publish.yml
deferred: off-path — narrowing which steps can mint an id-token changes the release job's shape, a CI change the owner rules on (SECOND FILTER); PR #4575 only adds the npm upgrade
source: https://github.com/Laticent/feybon/pull/4575
---
# Keep install scripts away from the id-token once trusted publishers exist

why now   — `id-token: write` covers every step of the publish job. Today the id-token only signs
            provenance; once a package has a trusted publisher, any step (dependency install scripts in
            `npm ci`, the global npm install) can trade it for a publish token for that package. NPM_TOKEN
            was scoped to the publish step alone. npm's own example also turns off the npm cache in
            release builds; this job uses `cache: npm`.
where     — release-publish.yml: `npm ci` (consider `--ignore-scripts`), setup-node `cache: npm`, or split
            the install into an earlier job without `id-token: write`.
done when — the owner has ruled, and the publish job's id-token is reachable only from steps the ruling allows.
evidence  — the workflow diff and a green Release (publish) run.
verify    — tier 1 checker, because it changes the release job.
