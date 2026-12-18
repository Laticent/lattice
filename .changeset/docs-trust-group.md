---
---

The docs site has a new **Trust** group in the sidebar, after Reference. It holds the Privacy page, moved from Reference, and three short new pages: **Security**, **Accessibility** and **Support** (where Lattice runs: Node.js, browsers, platforms and offline).

Each new page lists the requirements of its slice of `engineering/requirements/requirements.yml`: the guarantee, the value, how it is enforced, and what is missing when it is not gated. Each ID links to its full entry, with tests and the record that set it, on the Requirements page. `tools/build-requirements.js` writes them with the Requirements page, from the same source, and `build:check` fails when one is stale. The Accessibility page says that the five accessibility palettes' dark side is not checked yet (issue #1878). Issue #4111, slice T1; plan #4109, option A.

No package changes, so this changeset bumps nothing.
