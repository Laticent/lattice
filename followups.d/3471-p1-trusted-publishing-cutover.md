---
origin: 3471
priority: P1
recorded: 2026-12-27
area: infra
severity: medium
swimlane: RELEASE.md § Trusted publishing: the owner's npmjs.com steps
deferred: blocked — a trusted publisher can be attached only to a package already on npm, and it proves itself only in a real release from main; no PR can run it
source: https://github.com/Laticent/feybon/pull/4575
---
# Move all twenty-two packages to trusted publishing, then retire NPM_TOKEN

why now   — release-publish.yml now upgrades npm to 11.21.3 (PR #4575), so OIDC can publish. The bootstrap
            token is a granular token with an expiry that publishes without 2FA; until each package has a
            validated publisher, losing the token breaks that package's next release.
where     — npmjs.com (the owner, per package), the `automation` environment's NPM_TOKEN.
done when — `npm view @laticent/<pkg>@<version> _npmUser` shows a `trustedPublisher` entry for a release
            of every package in tools/release-packages.js PUBLISH_SET, and NPM_TOKEN is deleted from the
            environment and revoked on npmjs.com.
evidence  — the `_npmUser` output per package and the Release (publish) run logs.
verify    — tier 1 checker, because it changes how the registry credential works.
