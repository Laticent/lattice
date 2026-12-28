# @laticent/feybon

Feybon follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html) with one explicit
contract: **layouts and palette tokens are stable surfaces.** Breaking changes to either are major
version bumps. New layouts and new themes are additive minor versions. Mermaid CSS overrides are
internal and may change in patch versions.

`changeset version` writes each release's section below. The history before the first npm release
is in [`changelog/pre-release-archive.md`](https://github.com/Laticent/feybon/blob/main/changelog/pre-release-archive.md).

## 1.0.0-rc.2

### Patch Changes

- When a slide clips, the npm-installed `feybon` command now names the `claim` that makes it fit, as a run from source always did. It used to print "grace: not checked" instead. Tab completion of `feybon layouts docs plugin/` from the installed bundle now lists the plugin docs too.
- Text typed in one tab is no longer lost when a second tab edits a starter deck that was never saved.

  A deck nobody has edited yet had no stored text, so the second tab took the first tab's words as its own starting
  point and deleted them with its next save. Each tab now remembers the text it opened and merges against that (#4603).
- The package page on npmjs.com now shows Feybon's README, with its logo and links working.

  npm publish reads the manifest a second time after the pack lifecycle, and the postpack step had already removed the README it staged, so 1.0.0-rc.1 went out with an empty `readme`. The postpack now keeps the README, and the README's images and links are absolute URLs, since relative ones resolve against npmjs.com.

## 1.0.0-rc.1

- Release candidate for 1.0.0, on npm under the `next` tag: `npm install @laticent/feybon@next`. What 1.0.0 does: [release notes](https://github.com/Laticent/feybon/blob/main/release-notes/1.0.0.md).
