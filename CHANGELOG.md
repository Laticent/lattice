# Changelog

Feybon publishes thirteen packages to npm, each on its own version line, and each keeps its own
changelog. This file is the index; it gets no entries.

| Package | Changelog |
|---|---|
| `@laticent/feybon` (the engine and CLI) | [`packages/feybon/CHANGELOG.md`](https://github.com/Laticent/feybon/blob/main/packages/feybon/CHANGELOG.md) |
| `@laticent/<library>` | `docs/src/lib/<library>/CHANGELOG.md`, for example `docs/src/lib/battuta/CHANGELOG.md`, written at the library's first release |

Each changelog is written by the release (`changeset version`), never by hand, and each package's
npm tarball carries its own.

> ## Recording a change
>
> **Add a changeset**: `npx changeset`, or a file in `.changeset/` by hand. Its first line is the
> sentence the release notes print. A `changelog.d/<slug>.<category>.md` fragment is still
> accepted, and the release converts it into a changeset for the engine. Never edit a
> `CHANGELOG.md`: two PRs appending to one shared region is what ejected seven PRs from the merge
> queue in one evening (#1593). See [`.changeset/README.md`](https://github.com/Laticent/feybon/blob/main/.changeset/README.md)
> and HARD RULE #10.

> ## History before the first npm release is in [`changelog/pre-release-archive.md`](https://github.com/Laticent/feybon/blob/main/changelog/pre-release-archive.md)
>
> That file holds the pre-1.0 development log (#1735), the hand-written `## 1.0.0` section of the
> August release (since deleted; its commit stays in history), and the 1,674 fragments pending when Changesets took
> over. 1.0.0's own notes are [`release-notes/1.0.0.md`](https://github.com/Laticent/feybon/blob/main/release-notes/1.0.0.md).
> The links are absolute because this file ships in the release zip, where a relative path would
> dangle.
