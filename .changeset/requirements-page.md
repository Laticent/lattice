---
"@laticent/lattice": patch
---

The docs site has a new Requirements page, under Reference. It lists what Lattice guarantees, functional and non-functional, each with a stable ID, a value, and links to its source and its test.

The page is generated from `engineering/requirements/requirements.yml` by `tools/build-requirements.js`. Each requirement's label (Gated, Nightly, Documented or Unverified) is worked out from the CI job that runs its test, so the page can't call something gated that CI never runs. `build:check` fails on a missing file, a renamed test, a CI job that stops running a test, or a reused ID.
