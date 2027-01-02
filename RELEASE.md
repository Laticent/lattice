# Releasing `@laticent/feybon` and its libraries

> **Status: Changesets, manually triggered, cut in two phases across a merge.**
> A release publishes up to twenty-two packages to npm: `@laticent/feybon`, the
> nineteen libraries, each on its own version line, and the unscoped `feybon` and
> `faybon` names, which share the engine's version (all in
> `tools/release-packages.js` `PUBLISH_SET`). **Release (prepare)**
> (`.github/workflows/release.yml`, `workflow_dispatch`) runs `changeset version`
> and puts the result up as a **pull request with auto-merge already on**, so the
> merge queue lands it unattended. **Release (publish)** (`release-publish.yml`)
> then fires on `main`, runs `changeset publish` for every package npm does not
> have yet (in dependency order, with provenance), tags what it published, and
> creates the engine's GitHub Release with the notes and the showcase zip.
>
> **Why two phases:** `main` takes no direct pushes — the `Main Merge Queue`
> ruleset requires a PR, the queue, and a green `ci`, for bots and humans alike
> (#1439). A release is exactly the change that should go that route: the tags
> end up naming a tree the required check actually passed on. The same phases run
> locally — `npm run release:prepare` / `npm run release:publish`.
>
> **Where the human is:** dispatching **Release (prepare)** *is* the
> authorization to ship — from there nothing waits on a click. That is a
> deliberate narrowing of "a human authorizes every merge" (`CLAUDE.md` rule 7).
> To stop a release mid-flight, disable auto-merge on the PR or close it before
> the queue takes it.
>
> Decision: `engineering/decisions/2026-10-07-first-npm-release.md` (§11 is the
> Changesets build). Weekly automatic releases (slice F) come after 1.0.0, in their
> own PR; today every release starts with a dispatch.

## What a release is

A release is a set of npm versions plus one git tag per package,
`<name>@<version>` (`@laticent/feybon@1.0.0`, `@laticent/battuta@0.1.0`), each on
the merged release commit. When the engine is among them it also gets
`v<version>` (`v1.0.0`), which names its GitHub Release and the showcase zip.
**npm is the source of truth**: Release (publish) publishes whatever is missing
from it and tags whatever is untagged, so a re-run after a partial failure picks
up exactly where the last one stopped.

What a release contains comes from the **changesets** pending on `main`
(`.changeset/*.md`, HARD RULE #10, contract in `.changeset/README.md`), plus any
legacy `changelog.d/` fragment, which the release converts into an engine
changeset first. All nineteen public libraries publish. To hold a new one back, put it in
`IGNORED` (`tools/release-packages.js`) and in `.changeset/config.json` `ignore`; it never
publishes until a PR moves it into `PUBLISH_SET` and adds a changeset for it.

## The distribution contract

What ships is defined entirely by `packages/feybon/package.json`, the
engine's publish folder — don't special-case it at release time.

**Where the package lives.** The repository root `package.json` is a private
workspace root: npm scripts, `devDependencies`, `workspaces` and `overrides`.
`packages/feybon/package.json` carries every field the engine publishes
(`name`, `version`, `bin`, `main`, `exports`, `files`, `dependencies`,
`optionalDependencies`, `engines`, `license` and the metadata), and nothing
else of the source moved: `feybon.js`, `lib/`, `palettes/` and the docs stay at
the root. Its `prepack` runs `npm run build` at the root, then
`tools/stage-engine-package.js`, which hard-links every `files` entry (and the
`design/README.md` npm adds from a packed folder) into `packages/feybon/`;
its `postpack` removes them again, all but `README.md`. The staged paths are gitignored.
The README stays because `npm publish` reads the manifest a second time AFTER
`postpack` (npm's `lib/commands/publish.js`, through `@npmcli/package-json`
`prepare()`) and sends that second read to the registry, whose `readme` field is
the page npmjs.com shows. With the README removed, `1.0.0-rc.1` went out with no
README on npmjs.com. The next `prepack` replaces the kept copy, so a publish never
sends a stale one (`test/unit/tools/engine-publish-readme.test.js`). That README is
the root `README.md`, so every image and link in it is absolute: a relative path
resolves against npmjs.com and breaks. The folder
exists so Changesets can version `@laticent/feybon` as a workspace
(`engineering/decisions/2026-10-07-first-npm-release.md` §8, option A). The
dev CLI and the installed one read the version through
`lib/core/pkg-root.js` `engineManifestPath`. Bump a runtime dependency in
`packages/feybon/package.json`; bump `puppeteer` in both manifests, because
the root's `$puppeteer` override needs a root dependency of the same range
(`test/unit/tools/stage-engine-package.test.js` holds them equal).

- **`exports`** — the public entry points, and at 1.0 every one of them is
  a promise. The root import (`.`) is the engine's ES entry,
  `lib/engine/index.mjs`, the same module as `/engine`. It names every
  engine export for `import`, and `require` returns the engine object
  itself (its `'module.exports'` export). `main` still names the CommonJS
  `lib/engine/index.js`, the same object, for a tool that ignores
  `exports`. Importing the
  package must never run the CLI, which parses the host's argv and calls
  `process.exit`. The CLI is reachable only as the `feybon` bin, and its
  minified twin `dist/feybon-min.js` is not exported.
  `test/integration/export/installed-package.test.js` fails if a
  `require` or `import` of the root does not return. Consumers reach the
  engine's other surfaces through named subpaths (`/css`,
  `/runtime`, `/palettes/<name>.css`, `/palettes/<name>.palette.css`, `/palettes/<name>.manifest.json` and
  `/layouts.json`). The root is the only engine path. There
  is deliberately no `./lib/*` or `./dist/*` wildcard: a wildcard makes
  every internal file public API.
- **`files`** — the allowlist. Ships engine source, `dist/`, `palettes/`,
  and the authoring docs (`design/skill.md`, `design/design-system.md`,
  `design/skills/`). PDFs and `*.gallery.md` are excluded via negation —
  they're regression baselines and reviewer deliverables, kept in git but
  never shipped. So are `dist/marp-kit/` and `dist/agent-kit/`, which
  ship in the Laticent/kits repository and in the release zip instead, and
  `dist/command-center-kit/`, the fleet's process kit, which is bound for its
  own Laticent/cabina repository (`tools/build-kit-repos.mjs`, held back by
  `CABINA_PUBLISHED`). Build output that only the website and the kits read stays
  out too: the ui kit's demo site, the VS Code and Marp source sheets, and the
  website's preview runtime. `test/integration/export/installed-package.test.js`
  fails if an internal fleet path or one of those files reaches the packed file list. The
  tarball is ~26 MB packed, ~81 MB unpacked, 2,488 files (measured 2026-12-28); the
  largest parts are the engine source, the built JavaScript, the Mermaid libraries and
  the fonts. The same test fails when it passes 27.2 MB or a shipped file carries an inline source map.
- **`dependencies`** — everything shipped code loads at run time, and
  nothing else. That includes the workspace libraries the engine imports
  (thirteen of the nineteen: `@laticent/battuta`, `cadenza`, `calco`, `cartiglio`, `fluido`, `lastra`, `lente`, `mosaico`, `ordito`, `segno`, `segno-languages`, `squadra`, `trama`).
  The bundled CLI inlines nine of them (`INLINE_PACKAGES` in `tools/build-cli.js`); it
  still `require`s the other four (`@laticent/cartiglio`, `lente`, `ordito` and `segno-languages`),
  so the CLI needs those four installed like any other dependency. A library a plugin keeps a committed copy of
  (Mermaid and its CLI render page, ZenUML, KaTeX, function-plot) is a
  `devDependency`: the build refreshes the copy from it, and no install
  needs it. `test/unit/cli/shipped-imports-resolvable.test.js` fails when
  shipped code loads a package an install would not provide; a loader
  that survives the absence is sanctioned there with its reason.

Verify before any release:

```sh
npm pack --dry-run -w @laticent/feybon   # builds, stages, lists; no .pdf should appear
```

That listing is the root tarball's, file for file: on 2026-11-22 both shipped
2,202 files, 34.2 MB packed and 112.2 MB unpacked, and the two lists diffed
empty. `test/integration/export/installed-package.test.js` stages a copy and
installs from it on every PR.

### The unscoped names: `feybon` and `faybon`

Two more packages publish beside the engine so the obvious commands work:

- **`feybon`** (`packages/feybon-alias/`). Its `feybon` bin runs `@laticent/feybon`'s
  own bin in the same process, so `npx feybon deck.md deck.pdf` works with nothing
  installed. It copies none of the CLI: it reads the bin path from the engine's
  manifest. It depends on `@laticent/feybon` at exactly its own version.
- **`faybon`** (`packages/faybon-alias/`), a typo guard. Its `faybon` bin prints
  "did you mean feybon?" on stderr, then runs `feybon`'s bin, on which it depends
  at exactly its own version. npm treats a package with no genuine function as name
  squatting ([Package Name Disputes](https://docs.npmjs.com/policies/disputes):
  "Package names are considered squatted if the package has no genuine function"),
  so it forwards rather than only printing a hint.

**One version for all three.** `.changeset/config.json` `fixed` holds
`@laticent/feybon`, `feybon` and `faybon` as one group, so `changeset version`
moves them together and rewrites each exact pin to the new version.
`tools/release-packages.js` `LOCKSTEP` refuses a release where a version or pin
differs, or the group is missing. Both READMEs point to `@laticent/feybon`, and
both are AGPL-3.0-only, like the engine.

**Their first publish needs the token, and lands in a user account.** npm can
attach a trusted publisher only to a package that exists, so the first version of
each goes out with `NPM_TOKEN`. An unscoped package belongs to the npm user who
publishes it first, not to the `@laticent` organization. npm's docs say a granular
token set to **All packages** reaches "all packages the user account has access
to" ([Creating and viewing access
tokens](https://docs.npmjs.com/creating-and-viewing-access-tokens)); they do not
say whether that covers a name that does not exist yet. *Unverified until rc.2.*
If the token cannot create them, the run publishes everything else, tags it, and
fails naming `feybon` and `faybon`. Then, as the owner:

1. On your own machine, logged in with 2FA (`npm whoami`), check out the release
   commit and run `npm run build`.
2. `cd packages/feybon-alias && npm publish --tag next --access public`, then the
   same in `packages/faybon-alias`. Drop `--tag next` for a version without a
   pre-release suffix.
3. Attach their trusted publishers (the terminal loop below covers both).
4. Run **Actions → Release (publish) → Run workflow** on `main`. It finds both on
   npm and pushes their tags.

**The trial publish** goes one step further: it really publishes. `node
tools/trial-publish.js` (after `npm run build`) starts a throwaway Verdaccio,
publishes every non-private `@laticent` library (each through its own prepack)
and the staged engine, runs `npm install @laticent/feybon` in an empty folder
whose `.npmrc` points only the `@laticent` scope at it, and renders a 4-slide
deck with the installed CLI. Before any of that, it fails on a `@laticent`
package the engine needs that is `"private": true`, since npm would refuse to
publish it. `.github/workflows/trial-publish.yml` runs it on PRs that touch a
manifest or the release tooling, nightly, and as the first job of
`release.yml`, so a release PR never opens on a package that would not
install. About 50 s after the build; the whole job 3 min 36 s on a runner
(measured 2026-11-23). The install pins third-party packages to the
repository lockfile's versions, so it tests our packages, not the newest
upstream release in range a user would get.

The job publishes through the release's own path, not `npm publish` per
package: it sets `TRIAL_PUBLISH_COMMAND` to `tools/release-trial.sh`, which runs
`tools/release.js --prepare` (first release only) and `--publish` in a
throwaway git worktree, so `changeset publish` puts the twenty-two packages on
the local registry in dependency order. A package that has never been released
(the unscoped names until rc.2; `filo`, `fuoco`, `suono`, `tavola`, `veduta` and `vetrina` until 1.0.0) has no `## <version>` CHANGELOG section yet, so
the trial gives it a stand-in section in that worktree only; a real run still
refuses it until a release PR writes the section. It pushes no tag, makes no GitHub
Release, and leaves the checkout clean.

And install it the way a user will, in an empty directory, before the
first publish of any new dependency shape:

```sh
npm pack $(node -p "require('./tools/release-packages.js').publishable().map((p) => '-w ' + p.name).join(' ')") \
  --pack-destination /tmp/p   # every package a release publishes, the engine included
mkdir /tmp/room && cd /tmp/room && npm init -y && PUPPETEER_SKIP_DOWNLOAD=1 npm i /tmp/p/*.tgz
npx @laticent/feybon deck.md deck.pdf   # also: node_modules/.bin/fey deck.md deck.pdf (the short bin)
npx feybon deck.md deck.pdf             # the unscoped name; `npx faybon` adds a "did you mean" line
```

The list comes from `PUBLISH_SET`, so a new dependency can't be left out. (`--workspaces` also packs the
private workspaces, and `@laticent/anima` has no builder, so it failed; found 2026-12-27.)
A hand-kept list here missed `@laticent/segno-markdown` (since renamed `@laticent/segno-languages`), and the install then failed with a
404 for a package that wasn't published yet (found 2026-11-11, PR #3142).

## Versioning

Semver, per package. Each package's own `package.json` `version` is its source
of truth, and each changeset names the packages it changes and the bump for each:

| Bump | When |
|---|---|
| **major** | anything that breaks a deck or a caller: a removed or renamed `exports` key, a dropped palette, a raised Node floor (currently **>=22.17.0**), a break to a stable layout or token surface |
| **minor** | something new: a layout, palette, modifier or additive export; a deprecation |
| **patch** | a fix, or internal churn (Mermaid CSS) |

`changeset version` applies them: it bumps each named package, patches every
package that depends on one whose new version leaves its range, writes each
package's `CHANGELOG.md`, and deletes the changesets. A legacy fragment converts
with the bump its filename's category always picked (`removed` or a
`**Breaking:**` bullet ⇒ major; `added`/`changed`/`deprecated` ⇒ minor;
`fixed`/`security` ⇒ patch).

The libraries are `0.x`: under semver a `0.x` minor may break, which lets a
library's API settle. Only `@laticent/feybon` makes the 1.0 promise.

**Every published version stays installable.** A version of `@laticent/feybon` on npm
is never unpublished; a version with a defect is deprecated (`npm deprecate`) with a
message naming the fix. A deck made with a published engine can always be rendered by
that engine, beside the upgrade path (`engineering/decisions/2026-12-02-ffm-versions-migrate-dont-emulate.md`).

> **No contract-diff backstop (yet).** The bump trusts the changeset. A
> structural break (e.g. a removed `exports` key) filed as `minor` would
> under-bump. If that ever bites, add a check that diffs `exports`/`themes`/
> `engines` since the last tag and fails when the declared bump is lower.

## The first release: 1.0.0

The first npm release **bumps nothing.** The engine ships at the version it
carries (`1.0.0`, or a candidate `1.0.0-rc.N`; see below) and each library at its
`0.1.0`. `tools/release.js` recognizes it by asking npm and git: the engine is
`1.0.0` or `1.0.0-rc.N`, npm returns 404 for that version, and no
`@laticent/feybon@*` tag exists at all. Any other unpublished engine version is
refused, because it means the previous release never finished, and so is a
hand-set `1.0.0` once any engine version has shipped. The one hand-set version
allowed after that is the next release candidate (see
[Release candidates](#release-candidates-for-any-milestone)).

For that release, Release (prepare) archives every pending fragment and
changeset into `changelog/pre-release-archive.md` (1.0.0's notes are the curated
`release-notes/1.0.0.md`) and writes each package's first `CHANGELOG.md` section.
Release (publish) refuses to publish while the August `v1.0.0` tag still exists,
before anything reaches npm.

### The release candidate: 1.0.0-rc.1

The owner's ruling (#3518, answer 1) puts a candidate first: the engine at
`1.0.0-rc.1` and each library at its `0.1.0`, all under npm's **`next`** tag. The release
never points `latest` at the candidate; npm does it for a package's first version (see below), and
a person can do it on purpose with the separate [Set npm dist-tag](#moving-a-dist-tag-the-set-npm-dist-tag-workflow)
step (the owner, 2026-12-27). The engine's `package.json` carries `1.0.0-rc.1` on `main`, and
`tools/release.js` treats `1.0.0-rc.N` exactly like `1.0.0`: a bootstrap that bumps
nothing. On top of that a pre-release engine changes three things:

- `changeset publish --tag next` for the whole run (the libraries ship with it).
- The GitHub Release `v1.0.0-rc.1` is marked **pre-release** and never "Latest";
  its notes are the curated `release-notes/1.0.0.md`, with a release-candidate line under its title.
- It needs no retired August tag: it never touches `v1.0.0`. Release-day step 3
  is due before the real `1.0.0`, not before the candidate.

The candidate's release-day steps are the list below with three changes: step 3
is optional; the release PR is `release: v1.0.0-rc.1` and the
GitHub Release `v1.0.0-rc.1`; and step 6 runs `npx @laticent/feybon@next deck.md deck.pdf`.

### Release candidates, for any milestone

Release candidates are a standing practice, not a one-off for 1.0 (the owner,
2026-12-27). Any milestone (1.0.0 now, a later 2.0.0, or a minor with a story) can
go out as `X.Y.Z-rc.1`, `-rc.2`, … under npm's `next` tag, as many rounds as it
needs, and is then promoted to `X.Y.Z` under `latest`. Routine releases stay as they
are, with no candidate. The first use after rc.1 is `1.0.0-rc.2`, to try the new npm
README and the unscoped `feybon` and `faybon` packages on npm before `1.0.0`.

**Why hand-set, not Changesets pre mode.** Changesets cannot produce the next
candidate by itself: any bump of `1.0.0-rc.1` is `1.0.0`. Its pre mode
(`changeset pre enter rc`) can, but it puts every package it bumps on the pre line
(a `0.1.0` library with a patch becomes `0.1.1-rc.0`), it refuses `changeset
publish --tag` and publishes under the pre tag (`rc`, not `next`), and while
`.changeset/pre.json` is on `main` every release is a pre-release, the routine ones
included. A hand-set candidate touches only the engine and its fixed group.

**Cut a candidate.** A PR sets `packages/feybon/package.json` to the candidate,
with `package-lock.json` and every exact dependency on the engine moved to match
(Changesets refuses an exact internal dependency that misses the current version):

- the next round of an open line: `X.Y.Z-rc.<N+1>`, where `X.Y.Z-rc.N` is the
  newest candidate of `X.Y.Z` on npm;
- a new line: `X.Y.Z-rc.1`, where `X.Y.Z` is above every release that shipped.

Once it merges, the normal **Release (prepare)** dispatch cuts
`release: vX.Y.Z-rc.N`. `releaseMode` reads it as **CANDIDATE** when the engine
version is not on npm and not tagged, and the rules above hold. Then:

- `changeset version` versions the libraries exactly as in any release (a library
  changeset bumps its library, with no `-rc` suffix; Changesets patches its
  dependents).
- The engine's `fixed` group in `.changeset/config.json` (the engine alone, or the
  engine with `feybon` and `faybon`) is pinned back to the candidate: each member's
  version, every dependency on a member (its `^` or `~` kept), and the `## <version>`
  heading Changesets wrote, which becomes `## X.Y.Z-rc.N`, with its dependency lines.
  The engine's pending changesets are consumed into that section. A member whose
  section would carry no entry of its own (no changeset moved it, or Changesets
  wrote only "Updated dependencies") gets one written line, which reads "First
  release on npm" on a package's first release.
- A candidate with nothing pending still releases: the engine moved by hand.
- Publish: `changeset publish --tag next` for the whole run, and the GitHub Release
  `vX.Y.Z-rc.N` marked pre-release, with the release-candidate banner over the
  curated `release-notes/X.Y.Z.md` when it exists.

It refuses a skip (rc.3 after rc.1, or a new line that does not start at rc.1), a
candidate at or below the newest tagged one, a candidate for a version at or below a
shipped release, a candidate for a version below a candidate line already on
`next` (the tag never moves backwards), a candidate on top of a release that never
reached npm (the newest version in the engine's CHANGELOG is not tagged and on npm), a candidate whose release commit already landed (its
`## <candidate>` section is in the engine's CHANGELOG: run Release (publish)
instead) and a candidate on top of an `rc.N` that is tagged but not on npm (finish
that release with a Release (publish) dispatch first). `npm run release:dry` on the
PR's branch prints `CANDIDATE X.Y.Z-rc.N`, the pinned group and each library's
declared bump.

While a hand-set candidate sits on `main`, the next Release (prepare) is the
candidate's: no other release can be cut until it ships. Once it is on npm, a
libraries-only release works as usual, but any engine changeset promotes the
candidate (below), so hold engine changesets back while a line is open, or promote.

**Promote to the release.** Once the last candidate is on npm, a PR adds an engine
changeset with a one-line release note, and the next Release (prepare) dispatch
cuts `release: vX.Y.Z` (`feybon` and `faybon` move with the engine, being in its
fixed group). A `patch` always promotes `X.Y.Z-rc.N` to `X.Y.Z`; a `minor` does when
`Z` is 0, and a `major` when `Y` and `Z` are. `tools/release.js` refuses a bump that
would pass the target (a `major` on `1.3.0-rc.2` is `2.0.0`). A candidate consumes
the engine changesets pending when it was cut, so the promotion always needs a new
one. A library changeset alone cannot promote: when a library leaves the engine's
range, Changesets patches the engine, and `tools/release.js` refuses that run, so a
release only ever ships on an engine changeset. `X.Y.Z` publishes under `latest`.

**The candidate's release-day steps** are rc.1's list below with these changes:
step 1's `release:dry` prints `CANDIDATE X.Y.Z-rc.N`; step 3 is
not needed (rc.1 already published past the August tag; the real `1.0.0` still
needs it); the release PR is `release: vX.Y.Z-rc.N`; step 5 publishes only the
packages whose version is not on npm yet (the engine, any library a changeset
bumped, and a new package on its first publish); step 6 runs
`npx @laticent/feybon@next deck.md deck.pdf`. A package's FIRST publish still needs
`NPM_TOKEN`: npm attaches a trusted publisher only to a package that already
exists, so `feybon` and `faybon` cannot publish with OIDC alone (step 7).

**`latest` on a first publish.** *Verified 2026-12-27:* npm points `latest` at a
brand-new package's first version even when it publishes under `next`
(`npm view @laticent/feybon dist-tags` shows `latest` and `next` both at
`1.0.0-rc.1`). So `npx @laticent/feybon` resolves to rc.1, and a
later candidate under `next` does not move `latest`: `npx @laticent/feybon@next`
gets rc.2. Moving `latest` to a later candidate is the separate
[Set npm dist-tag](#moving-a-dist-tag-the-set-npm-dist-tag-workflow) step. A brand-new package's first candidate, `feybon` and `faybon` included,
becomes its `latest` until the release ships. The real `1.0.0` also still refuses
to publish until the August `v1.0.0` tag is retired.

**Release-day steps (issue #3449):**

1. Every blocker on #3449 is checked off and `main` is green. `npm run release:dry`
   on a synced `main` names the packages the release will publish, with no warning.
2. `NPM_TOKEN` is listed under Settings → Environments → `automation`. Never read
   or print it.
3. Retire the August tag: **Actions → Retire the August tag → Run workflow** on
   `main` (`retire-august-tag.yml`; tick *dry run* first to see the plan). It
   deletes the August GitHub Release (367506518), then its tag `v1.0.0`, in that
   order, after saving the release's JSON, body and asset as a run artifact (kept
   90 days). No `v0.9.0` is kept (owner, 2026-12-27): GitHub refused both bot tokens
   a new tag on the August commit, most likely because its workflow files differ
   from `main`'s, and the commit stays in `main`'s history anyway.
   It refuses, changing nothing, if `v1.0.0` names another commit or the release
   is on another tag, and skips any step already done, so a second run is a no-op.
   It touches no other tag or release and nothing on npm.
4. **Actions → Release (prepare) → Run workflow** on `main`. The release PR
   (`release: v1.0.0`) auto-merges through the queue. Between step 3 and this PR
   merging, nothing else publishes: Release (publish) runs on a push only for a
   commit titled `release: …`.
5. Release (publish) runs by itself: one `npm publish --provenance`
   per package the release PR names (libraries first, each after the ones it depends on, then the
   engine, then `feybon`, then `faybon`), one `<name>@<version>` tag per package, `v1.0.0` and the `v1.0.0` GitHub Release.
6. From a clean folder: `npx @laticent/feybon deck.md deck.pdf` renders.
7. Move the packages to trusted publishing, then retire `NPM_TOKEN`. Follow
   [Trusted publishing: the owner's npmjs.com steps](#trusted-publishing-the-owners-npmjscom-steps).
   The publish job already upgrades npm, so the token can go once every package has a
   publisher that has published once.

### Moving a dist-tag: the Set npm dist-tag workflow

A release publishes a candidate under `next` and never moves `latest`. When a candidate should be
what `npx @laticent/feybon` installs, a person moves `latest` with **Actions → Set npm dist-tag →
Run workflow** (`.github/workflows/npm-dist-tag.yml`). It moves a tag to a version that is already
on npm, and nothing else: it publishes nothing and writes nothing to the repository.

**The owner's call (2026-12-27, via the command center):** "people should be getting rc2", then
"Automate it": a reusable button that uses the CI npm token. This reverses the earlier rule
(#3518, answer 1) that "we never point `latest` at the candidate ourselves", for release candidates
only. The release flow itself is unchanged: candidates still publish under `next`, and moving `latest`
to one is this explicit, separate step.

**Inputs.**

- `package`: one publish-set package, or `all-engine-group` (`@laticent/feybon`, `feybon` and
  `faybon`, which release in lockstep). The list equals `PUBLISH_SET` in
  `tools/release-packages.js` plus `all-engine-group`; a test fails if they drift.
- `version`: the exact version, like `1.0.0-rc.2`.
- `tag`: default `latest`.
- `dry_run`: on by default. It prints what would change, and changes nothing.
- `allow_downgrade`: off by default. Turn it on only to roll a tag back to a lower version.

**How to use it.**

1. Run it with `dry_run` on. Read the log: each package's line says "would run `npm dist-tag add …`"
   with the tag's current value, or "already points at …".
2. If the plan is right, run it again with `dry_run` off. Each package's line ends "verified".
3. Check from anywhere: `npm dist-tag ls @laticent/feybon` (and `feybon`, `faybon`) shows the
   tag on the version, and `next` unchanged. Use `dist-tag ls`, not `npm view … dist-tags`: the
   registry's edge cache serves `npm view` for up to 5 minutes, so it can still show the old tag.

**What it refuses, changing nothing:** a version that is not exact semver, or carries build
metadata (`+…`, which npm ignores); a tag that is a semver
range (npm refuses `1`, `v1` or `x` as a tag); a package outside the publish set; any target that
does not have the version on npm (one missing target stops them all); and moving a tag to a lower
version than it names now, unless `allow_downgrade` is on. A tag already on the version is reported
and skipped, so a second run is a no-op. After each add it reads the dist-tags back, past the edge
cache, up to 7 times over about 60 s (npm can serve the old tag for a moment after a write, as on
run 52218880498), and fails with an error if the tag still does not point at the version.
The version check reads `npm view`, which that cache serves, so within about 5 minutes of a publish it
can refuse a version that is already out with "not on npm". Nothing changes; run it again a few
minutes later.

It runs in the `automation` environment with `NPM_TOKEN` and npm 11.21.3, as Release (publish) does,
in a concurrency group of its own. It does not join the `release` group: GitHub keeps one pending
run per group, so a dispatch there would cancel a Release (publish) waiting behind Release
(prepare). Running beside a publish is safe: it moves a tag only to a version already on npm,
and it reads each tag again right before moving it, stopping if a release moved it since the plan. It also holds
`id-token: write` for later: npm 11.21+ can run `npm dist-tag` over OIDC once trusted publishing
allows it, and then the token can go. The logic and the guards are in `tools/npm-dist-tag.js`, which
runs locally too: `node tools/npm-dist-tag.js --package all-engine-group --version 1.0.0-rc.2 --dry-run`
reads the registry and changes nothing.

### Trusted publishing: the owner's npmjs.com steps

Trusted publishing lets Release (publish) publish with no stored token: npm trades the job's
GitHub OIDC token for a short-lived publish token. It needs npm 11.5.1 or later, which the
job's "Upgrade npm for trusted publishing" step installs (Node 22 ships 10.9). npm can attach
a publisher only to a package that is already on npmjs.com, so this follows the first publish.

How the job picks a credential, per package: npm tries OIDC first. If the package has a
trusted publisher that matches, npm publishes with the OIDC token and ignores `NPM_TOKEN`.
If it has none, the exchange fails quietly and npm publishes with `NPM_TOKEN`. So a release
works with any mix of packages that have a publisher and packages that don't, as long as the
token is still there.

**Mind the two-day limit.** npm expires a new publisher that has not published within two
days, and an expired one can't be fixed: delete it and add it again. A package publishes only
when its version moves, so attach each publisher no more than two days before a release that
publishes that package. A release PR's title and its `CHANGELOG.md` sections name the packages
it publishes.

**All at once, from a terminal** (the quickest way):

1. Work on your own machine. Run `npm whoami` to confirm you are logged in to npm, with an
   account that can publish the packages and has two-factor authentication (2FA) turned on.
2. Run `npm --version`. `npm trust` on your machine needs 11.15.0 or later (newer than the
   11.5.1 the publish job needs). If it prints less, run `npm install --global npm@^11.15.0`.
3. No more than two days before the release, run this loop. Cut the list to the packages the
   release PR names that are already on npm (npm refuses a publisher for a package that does not
   exist yet; a new one gets its publisher after its first publish). As written, it covers all twenty-two. To see the calls without creating
   anything, run it once with `--dry-run` added:

   ```sh
   for p in @laticent/feybon @laticent/battuta @laticent/cadenza @laticent/calco @laticent/cartiglio \
            @laticent/filo @laticent/fluido @laticent/fuoco @laticent/lastra @laticent/lente @laticent/mosaico \
            @laticent/ordito @laticent/segno @laticent/segno-languages @laticent/squadra @laticent/suono \
            @laticent/tavola @laticent/trama @laticent/veduta @laticent/vetrina feybon faybon; do
     npm trust github "$p" \
       --file release-publish.yml \
       --repo Laticent/feybon \
       --env automation \
       --allow-publish \
       --yes
     sleep 2
   done
   ```

   The first call asks for 2FA: in your browser, or as a code in the terminal, depending on
   your account. In the browser, tick the option to skip 2FA for five minutes, and the
   remaining calls go through without asking. The `sleep 2` follows npm's advice for avoiding
   rate limits. Keep `--allow-publish`: the workflow runs `npm publish`, and only this flag
   allows it. The loop does not stop on a failed call, so read its output for errors.
4. Check each package with `npm trust list @laticent/<package>`. To fix a wrong entry, run
   `npm trust revoke @laticent/<package> --id=<id>` with the id from the list, then run the
   loop's `npm trust github` line again for that package.

Then skip to step 5 of the website steps below, and do steps 5 and 6 there. Steps 1 to 4 do by
hand what the loop just did.

**Or on the website, one package at a time** (the fallback):

1. On npmjs.com, open the package page → **Settings**.
2. In **Trusted Publisher**, under **Select your publisher**, choose **GitHub Actions**.
3. Fill in the fields exactly; they are case-sensitive:
   - **Organization or user:** `Laticent`
   - **Repository:** `feybon`
   - **Workflow filename:** `release-publish.yml`
   - **Environment name:** `automation`
   - **Allowed actions:** tick `npm publish`. (`npm stage publish` is always allowed. Leave
     `npm dist-tag` off: the workflow never runs it.)
4. Save. npm does not check the fields when you save; a wrong one shows up only as an
   `ENEEDAUTH` failure at the next publish.
5. After the package's next release, check that the publisher, not the token, published it:

   ```sh
   npm view @laticent/<package>@<version> _npmUser
   ```

   A trusted publish names `GitHub Actions <npm-oidc-no-reply@github.com>` and carries a
   `trustedPublisher` entry. A token publish names your npm account. Provenance does not tell
   them apart: the job signs provenance with its id-token whichever credential publishes. Once
   the check passes, the publisher is validated and no longer expires.
6. Optional, recommended, and only after step 5: **Settings → Publishing access →
   "Require two-factor authentication and disallow tokens"** → **Update Package Settings**.
   From then on only the trusted publisher (and a person with 2FA) can publish the package.

The twenty-two packages (`tools/release-packages.js` `PUBLISH_SET`): `@laticent/feybon`,
`@laticent/battuta`, `@laticent/cadenza`, `@laticent/calco`, `@laticent/cartiglio`,
`@laticent/filo`, `@laticent/fluido`, `@laticent/fuoco`, `@laticent/lastra`, `@laticent/lente`, `@laticent/mosaico`,
`@laticent/ordito`, `@laticent/segno`, `@laticent/segno-languages`, `@laticent/squadra`,
`@laticent/suono`, `@laticent/tavola`, `@laticent/trama`, `@laticent/veduta`, `@laticent/vetrina`, `feybon` and `faybon`. The last two are unscoped, so their checks read
`npm trust list feybon`, not `@laticent/…`.

**Then retire the token**, in this order, once all twenty-two have published through their
publisher (step 5 done for each):

1. GitHub: **Settings → Environments → `automation`** → delete the `NPM_TOKEN` secret.
   Delete it before revoking it: while the secret is set, the job runs `npm whoami` with it,
   and a revoked token would stop the run there.
2. npmjs.com: your avatar → **Access Tokens** → revoke the bootstrap token.

Once the token is gone (deleted, expired or revoked), a package with no validated publisher
fails its next publish with an auth error and is not tagged. Attach its publisher (the terminal loop
for that one package, or website steps 1 to 4), then run **Actions → Release (publish) → Run workflow** on `main` within two days; the
run publishes only what is still missing.

*Unverified until the first release after the publishers exist:* the OIDC path itself. No
publish can run from a pull request, so the first release that publishes a package with a
publisher is the test, and step 5's `npm view … _npmUser` check is its evidence.

**A version npm holds for approval (staged publishing).** npm can hold a version until a
maintainer approves it with 2FA, while `changeset publish` still exits 0. A new package then
shows only a `0.0.0-stage` placeholder (seen on `1.0.0-rc.1`); an existing one keeps serving its
old versions (the engine on `1.0.0-rc.2`). `tools/release.js` asks npm about each package it
just published up to nine times, 20 s apart (160 s), so a package that staging releases a
moment late is still tagged: on `1.0.0-rc.2`, npm released `faybon` 76 s and `feybon` 126 s
after staging them. After a publish that exited 0, every package still missing gets your step
instead of a retry: `<name>@<version> is probably held in npm's staged publishing: approve it on
npmjs.com → <name> → Staged Packages (2FA), then re-run Release (publish)`. The re-run finds
it on npm and pushes its tag. A publish that exited non-zero keeps the plain retry message, and a
package npm could not be asked about (a registry error on every check) gets the plain retry too.

**`feybon` waits for the engine, and `faybon` for `feybon`.** `feybon` pins the engine's exact
version and `faybon` pins `feybon`'s, so either one live before its dependency breaks `npx` with
`notarget`. Your approval order cannot prevent that: npm releases a new package from staging by
itself within a minute or two while it holds the engine for review. On `1.0.0-rc.2`, `feybon`
went live at 22:43 and the engine at 22:49, when you approved it, so `npx feybon` failed for
7 minutes. So the run publishes in waves: first everything but the two unscoped names, then
`feybon` once npm serves the engine version it pins, then `faybon` once npm serves that `feybon`.
Without staging, that is three `changeset publish` calls in one run. While npm holds the engine,
the run publishes neither name and says so (`feybon@<version> was not published: it pins
@laticent/feybon@<version>, which npm does not serve yet`): approve the engine, then re-run
Release (publish), and the re-run publishes them. The waves also stop while npm holds anything
else from the run, because a second `changeset publish` would hand it to npm again. To leave
the unscoped names out of a wave, the run marks their `package.json` private for that one call
and puts each file back byte for byte afterwards. It also sets `FEYBON_RELEASE_HELD` to those
names, so the ownership guard in the engine's `prepack` build lets them be private for that call;
the release's own strict check never does. A run killed during a wave (a cancelled job) can leave
them private: CI throws the checkout away, but after a local `--publish`, check `git status`. If an unscoped name is somehow live while its
dependency is held (a run from before this change), the first line of the run's error says so:
approve that dependency now.

## Before a release: the agent-pack check on a capable model

The nightly agent-pack eval runs small models (Haiku 5.5 and DeepSeek V4.1 Flash, one a night).
Once per release, check that a capable model still writes passing decks from the kit the release
ships: **Actions → Agent pack eval nightly → *Run workflow*** on `main` with

| input | value |
|---|---|
| `arm` | `retrieval` |
| `model` | `anthropic/claude-sonnet-5.5` |
| `max_usd` | `1.75` |

That is ten decks, one per fixed brief, two turns each (the model reads `start.md`, may ask for the
kit files it links to, then writes the deck). Priced from OpenRouter's list on 2026-11-27, a two-turn
Sonnet deck costs about USD 0.10 to 0.15, so the run costs about USD 1.0 to 1.5; it is cheaper only if
the model reads less of the kit. The tool checks every call against `max_usd` before it goes, priced
at the dearest provider, and prints OpenRouter's own figure. It spends OUR key (HARD RULE #24), so it
runs only by this dispatch. Read the summary table in the run: the pass count, and in `fetched`
whether the model read `layouts.md`, the full layout reference `start.md` points to. It is a smoke
check on ten decks, not a statistical gate, and it does not block the release.
The same run from a terminal that holds the key:
`OPENROUTER_ALLOW_SPEND=1 node tools/agent-pack-eval.mjs --arm retrieval --model anthropic/claude-sonnet-5.5 --max-usd 1.75`.

## How to cut a release

**Primary path — the Release workflows.**

1. **Actions → Release (prepare) → *Run workflow*** (no inputs: each changeset
   names its own bump). It gates (lint + unit + `build:check`), then runs
   `tools/release.js --prepare`: converts pending fragments, runs
   `changeset version`, refreshes `package-lock.json`, rebuilds, and commits
   `release: v<engine version>` (or `release: libraries-<date>` when only
   libraries move) — **no tag, no publish, no push to `main`**. It pushes
   `release/<name>`, opens the PR, and turns on auto-merge, **unless a package
   crosses a major version** (the engine to 2.0.0, say). Then auto-merge stays off,
   a comment names each crossing, and a human merges it.
2. **Nothing to do — the queue lands it.** Worth a look while `ci` runs: the
   versions and each package's new `CHANGELOG.md` section. To abort, disable
   auto-merge or close the PR.
3. **Release (publish) fires by itself** on the push to `main`, for a commit whose
   title starts `release: ` (the squashed release PR) and for no other push. It
   no-ops unless a publish-set package is missing from npm or untagged, then runs
   `tools/release.js --publish --push`: `build:check`; the engine's notes and zip
   (before anything reaches npm); `changeset publish`; the tags; then
   `gh release create v<version>` when the engine shipped. Re-run it by hand
   (`workflow_dispatch`) after a partial failure; it publishes and tags only what is
   left. One case it cannot repair: the engine is on npm and `v<version>` is pushed,
   but `gh release create` failed. Create that Release by hand with the local-fallback
   command below (`npm run release:publish` regenerates the notes and zip on a synced
   `main`).

**Local fallback** — the same phases, same tools:

```sh
npm run release:dry              # preview: bootstrap or the pending bumps; changes nothing
npm run release:status           # the exact bumps changeset version will apply
git switch -c release/vX.Y.Z     # cut the release commit on a branch, never on main
npm run release:prepare          # convert, version, rebuild, commit (no tag, no push)
git push -u origin release/vX.Y.Z
# open the PR, get it merged through the queue, then on a synced main:
npm run release:publish          # publish, tag, push the tags
gh release create v<version> release/feybon-v<version>.zip \
  --notes-file release/notes-v<version>.md --verify-tag
```

`node tools/release.js --publish --dry-run` runs the publish with npm's dry-run on
and tags locally without pushing; run it on a scratch clone, never on your working
copy. `npm run release` with no phase flag prints the menu rather than guessing.

The engine's `prepack` runs the root build and stages the files; there is no
`prepublishOnly` test run. Inside `changeset publish`, npm hands `--json` to
lifecycle scripts, which broke a packing test there, and the release commit has
already passed the required `ci` check on the same tree.

## The Studio

feybon.studio changes only with a release. A push to `main` goes to the test address, https://test.feybon.studio.

- **It follows the release by itself.** When **Release (publish)** has finished, **Publish the Studio (feybon.studio)**
  builds the new engine tag's own commit and publishes it, and the live check runs. Merging the release PR alone changes
  only the test address.
- **A Studio fix cannot be left behind.** feybon.studio needs a new engine version. When the Studio changed since the last
  engine tag and no entry names `@laticent/feybon`, Release (prepare) says so and adds a patch. While a candidate is out
  it only warns, because a patch would turn the candidate into the release; the next candidate takes the fix along.
- **Candidates** go to feybon.studio until 1.0.0 is there. After that they stay on the test address.
- **It never goes back.** `tools/studio-release.js` compares the tag with what feybon.studio serves and refuses an older
  one.
- **A release run that failed publishes nothing,** even when it had already tagged the engine. Re-run its failed jobs; if
  the Studio still serves the old version after that, run the publish by hand.
- **By hand, and after a publish that failed:** Actions → Publish the Studio (feybon.studio) → Run workflow, with the tag (`v1.0.1`).
- **A bad release:** in Cloudflare, Workers & Pages → `feybon-studio` → Deployments, open the menu of the production
  deployment before it and choose **Rollback to this deployment**. Each browser gets it at the next opening and keeps
  its decks. The repair is the next release. Until then, do not re-run that release's runs: that publishes it again.
  Never roll back to a build whose page names no version (in its source, `feybon-build`; builds up to early January
  2027): the publish cannot compare with it, and stops until a build that names one is live.
- **Old files stay online for 30 days** after their version was replaced, so a Studio that is open during a publish can
  still load its own parts. Opening or reloading always gets the newest version. The limit is 15,000 files: whole
  versions go, the oldest first. A release that changes the engine adds about 1,800 files, so about six fit. If old files
  cannot be fetched, the publish goes out without them and the run's summary says so
  (`docs/scripts/keep-old-files.mjs`).
- **When old files were left behind** (the run's summary says so): nobody loses a deck, but a Studio open since before can
  miss a part. To get the files back, copy the address of the deployment before from Cloudflare → `feybon-studio` →
  Deployments (`https://a1b2c3d4.feybon-studio.pages.dev`). Then run the publish by hand with the version that is live,
  and put that address in "Also fetch old files from this deployment". Do it before the next release.
- **To take a bad old file offline at once:** publish the fix first. Then run the publish by hand with the version that is
  live, and name the file under "Old files to take offline": `_astro/Panel.a1b2c3d4.js`, a start like
  `playground/v/b5c60392ef73/*`, or `all`. The summary says how many went. Then empty Cloudflare's cache, which can go on
  answering: for the domain `feybon.studio`, Caching → Purge Cache, with the file's full address, or **Purge Everything** after a start
  or `all`. Two copies stay out of reach: one a browser has already stored, and the one at the old deployment's own
  address, until you delete that deployment. A rollback to a version that had the file brings it back.
- **Never re-run an old "Publish the Studio" run that a push started** (before rc.3). A re-run uses the old workflow and
  would put that day's build on feybon.studio. GitHub allows it for 30 days.

**An urgent Studio fix, from merge to people: about an hour and a half** (rc.2's run times, without waiting for a click).
It releases everything on `main`, not only the fix. Look at the fix on the test address first. Your buttons:

1. Actions → **Release (prepare)** → Run workflow. It adds the engine patch and opens the version PR, which merges by
   itself (about 70 minutes).
2. When npm holds the engine: npmjs.com → `@laticent/feybon` → Staged Packages → approve, with 2FA. The release run is red
   until you do.
3. After step 2: open the red **Release (publish)** run and choose **Re-run failed jobs** (4 minutes). Do not use "Run
   workflow" here: it takes the newest `main`, and would tag and publish work merged since. Then feybon.studio follows by
   itself (6 to 14 minutes), and people have the fix the next time they open the Studio.

## The GitHub release zip

Three artifacts ship from a tag, each for a different audience — don't
conflate them:

| Artifact | Built by | For |
|---|---|---|
| **npm tarball** | `npm publish` (`files` allowlist) | `npm install` consumers; engine source + `dist/` (incl. `-min` variants), no PDFs, no kits. ~26 MB packed. |
| **Source code (zip/tar.gz)** | GitHub, automatically | the whole repo at the tag — clone-and-build. |
| **`feybon-v<x.y.z>.zip`** | `npm run release:zip` | download-and-use: the curated, offline-browsable **full showcase**. |

The release zip is the only one that carries the **gallery + example
PDFs** (npm drops them, the source zip buries them in the tree). It is a
`git archive` of HEAD under a `feybon-v<x.y.z>/` prefix, so it is
tracked-only and deterministic per commit. Contents (full showcase):

- `dist/` — the engine: `feybon.css`, `feybon-default.css`,
  `feybon-runtime.js`, the bundled `feybon.js`, each one's
  minified `-min` twin (`feybon-min.css`, `feybon-default-min.css`,
  `feybon-runtime-min.js`, `feybon-min.js`), `README.md`,
  and `docs/components.{md,html,json}`. The whole `dist/` directory is
  archived (`git archive … -- dist`), so any tracked artifact ships
  automatically — no per-file allowlist to keep in sync.
- `lib/` — the owned-engine source (transformers, core,
  layout transforms, integrations) **and** every per-layout,
  per-bucket, and integration gallery PDF the layout reference links
  to (~140), so `dist/docs/layouts.md` resolves its
  `../../lib/layouts/…` links inside the unzipped tree.
- `palettes/` — all palette files.
- `examples/` — showcase decks + their PDFs.
- `design/skill.md`, `design/design-system.md`, `README.md`, `LICENSE`,
  `CHANGELOG.md`.

Deliberately excluded: `test/`, `tools/`, `engineering/`, editor/CI
config, `node_modules/`, and the repo-root `feybon.js` source
(the bundle supersedes it).

The tool gates on a clean tree (it archives HEAD, not the working tree —
pass `--allow-dirty` to override) and on `build:check` (pass `--skip-check`
to override). Output lands in the gitignored `release/` dir; it is
uploaded to the Release, never committed.

> **Standalone-ness caveat.** PDF *export* (the emulator / marp-cli) shells
> out to Chromium (puppeteer) + `mmdc`, which a zip can't carry. The
> genuinely unzip-and-go surface is the CSS/runtime drop-in (browser /
> Marp-theme use) and the offline HTML + PDF reference. Rendering new decks
> to PDF from the zip still needs `npm install puppeteer
> @mermaid-js/mermaid-cli katex function-plot` (or a global marp-cli).

## How the workflow works

**`.github/workflows/release.yml` — Release (prepare)** (`workflow_dispatch`),
`ubuntu-24.04`, node 22:

1. `checkout` (`fetch-depth: 0`, `fetch-tags: true`) + `setup-node` + `npm ci`, and
   zsh, which `npm test`'s completion test drives (in CI it fails, not skips, without it).
2. Gate: `npm run lint`, `npm test`, `npm run build:check`. (The full tier runs
   again on the PR and in the queue; this only stops an obviously broken release
   from becoming a PR.)
3. Set the `github-actions[bot]` git identity.
4. `node tools/release.js --prepare --skip-checks`. It refuses unless the strict
   publish-set check passes (all twenty-two packages exist and are public, and the
   unscoped names match the engine's version) and every
   changeset and fragment parses. It asks npm whether the engine's version is
   published, so it needs the network. `version`, `name` and `branch` come back
   via `$GITHUB_OUTPUT`.
5. Push `release/<name>` and `gh pr create` — both as `AUTOMATION_PAT`, not the
   repo token (see Prerequisites).
6. `gh pr merge --auto --squash`, so the queue lands it once `ci` is green; or,
   when `needs_review` is true (a major crossed), a comment instead, and a human merges.

**`.github/workflows/release-publish.yml` — Release (publish)** (`push` to `main`
touching a publish-folder or library `package.json` or `CHANGELOG.md`, run only
when the commit's title starts `release: `; plus `workflow_dispatch` for recovery):

1. `checkout` with full history + tags, `setup-node` with the npm registry.
2. **Gate:** `node tools/release.js --plan` lists every publish-set package that
   is missing from npm or untagged; with none, every remaining step is skipped. A
   dependency bump touches a manifest too, so this must be a quiet no-op.
3. `npm ci`, the git identity, and a check that no GitHub Release is already named
   `v<version>` when the engine is due (the August release owns `v1.0.0` until step 3).
   `--publish` also refuses a package whose `CHANGELOG.md` has no section for its
   version: only a release commit can publish.
4. Upgrade npm to a pinned 11.x (trusted publishing needs 11.5.1 or later; Node 22
   ships 10.9). `changeset publish` runs whichever `npm` is on `PATH`, so it uses this one.
   Then `npm whoami` when the token is set, so a bad token stops the run before anything
   publishes; then `node tools/release.js --publish --push`, with `NODE_AUTH_TOKEN`
   (the `NPM_TOKEN` secret, if set) and `NPM_CONFIG_PROVENANCE=true`. Per package, npm
   publishes with the trusted publisher's OIDC token when one matches, otherwise with the token. It publishes in
   waves, so `feybon` goes to npm only once npm serves the engine and `faybon` only once npm
   serves `feybon`, and after each wave asks npm up to nine times, 20 s apart, about every package
   it just published. Within a wave, Changesets publishes in dependency rounds
   (`@pnpm/deps.graph-sequencer`), each round in parallel; a failure stops before the next
   round, so the engine publishes after its libraries, or not at all.
5. `gh release create v<version>` with the notes and the zip, when the engine
   shipped.

Prerequisites:

- **Nothing needs a ruleset bypass.** Phase 1 pushes a branch, phase 2 pushes
  tags, and the ruleset targets `refs/heads/main` only. See
  `engineering/workflow/automation.md` § Automation vs. the main ruleset.
- **`AUTOMATION_PAT` (required), in the `automation` environment.** A branch
  pushed or a PR opened with `GITHUB_TOKEN` never starts `ci` — GitHub suppresses
  workflow runs for events raised by the repo token — so the required check never
  appears and the PR could never merge. Phase 1 uses a fine-grained PAT with
  **Contents: write** + **Pull requests: write**, and **fails loudly** if it is
  missing. It is an *environment* secret restricted to `main`, so a PR branch
  cannot read it; both release jobs therefore declare `environment: automation`.
- The jobs declare the permissions they need: `contents: write` +
  `pull-requests: write` for phase 1, `contents: write` + `id-token: write` for
  phase 2 (`id-token` for trusted publishing and npm provenance).
- **`NPM_TOKEN`, in the `automation` environment, until trusted publishing takes over.**
  npm can attach a trusted publisher only to a package that already exists, so
  the bootstrap publish uses a short-lived granular token; once each package has
  published through its trusted publisher, the token is deleted and revoked
  (release-day step 7). A package with neither a token nor a matching publisher
  fails with `ENEEDAUTH` and is not tagged.

### The release notes

The engine's GitHub Release body is `release-notes/<version>.md` when that file
exists (1.0.0 has one; so will any later release with a story), followed by
**Packages in this release**: one line per package, built from the first line of
each entry in that package's `CHANGELOG.md` section, which is each changeset's
first line. The body is capped at **125,000 characters**; `tools/release.js` trims
on a line boundary and says so rather than letting `gh release create` fail after
the tags are pushed.
