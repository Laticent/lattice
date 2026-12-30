# Gotchas — Docs site build and dev server (Astro + GitHub Pages)

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## `astro dev` serves stale assets after previewing a production build (service worker)

- **Symptom:** After running `astro preview` (or the e2e suite) and then
  switching to `astro dev` on the same port, the dev site shows stale modules,
  `504 Outdated Optimize Dep`-style noise, or edits that don't take. Hard
  refresh doesn't help; an incognito window does.
- **Cause:** The docs site ships a **service worker** (`docs/public/sw.js` —
  offline cache, see `engineering/decisions/2026-07-02-docs-pwa.md`). It
  registers on **production builds only**, but `astro preview` and `astro dev`
  share the `localhost:4321` origin, so a worker registered while previewing
  keeps controlling the dev server's pages and serves its
  stale-while-revalidate cache — including Vite's module URLs.
- **Fix:** Usually none needed — dev builds emit a self-destroying script
  (`docs/src/components/site/PwaHead.astro`) that unregisters any worker on
  load; one reload after switching to dev clears it. If a worker somehow
  lingers: DevTools → Application → Service Workers → Unregister (or
  `navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister()))`
  in the console), then reload. In Playwright, workers are blocked globally in
  `docs/playwright.config.ts` (`serviceWorkers: 'block'`) so route mocks keep
  seeing same-origin GETs; only `e2e/pwa.spec.ts` opts back in.

## `build:check` fails: "builds a live preview frame … not a sanctioned preview builder" (HARD RULE #22)

You added (or refactored into) a `docs/src` module that assembles a live slide
preview — i.e. it concatenates the runtime `<script>` injection into an iframe
`srcdoc`. Untrusted engine HTML (a shared / AI-generated deck or layout
skeleton, rendered with `html:true`) reaching that **same-origin, un-sandboxed**
frame un-sanitized is XSS → OpenRouter-key theft (#616,
`engineering/decisions/2026-06-29-component-transformer-threat-model.md`). Fix:
run the slide HTML through `sanitizeSlideHtml` (`docs/src/lib/sanitize-slide-html.js`,
DOMPurify) **before** it enters the frame, then add the file to
`SANCTIONED_PREVIEW_BUILDERS` in `tools/check-ownership.js` with a one-line
justification. The same gate also fires if a *listed* builder drops its
`sanitizeSlideHtml` call, or if a sanction goes stale — keep both in sync. A file
that only assigns a builder's output to `.srcdoc` (no `<script>` injection of its
own) is not a builder and needs no entry.

## A slide preview is blank, or a draw frame never opens, on a page with the strict CSP

**Symptom.** On a docs page that carries `<meta http-equiv="Content-Security-Policy">`, a preview
frame stays hidden (`.feybon` never turns visible), or a function plot or a code package never
answers. The page's own console may show nothing: Chromium and Gecko print the refusal (`Refused to
execute inline script…`) from inside the frame and fire no `securitypolicyviolation` event there.

**Cause.** A `srcdoc` frame inherits its parent's policy, and so do `data:` and `blob:` frames
(measured in all three engines, 2026-11-17). The site's policy (`docs/scripts/csp.mjs`) allows only
same-origin files and the hashes of the page's own inline scripts, so any script a builder writes
INLINE into a frame is refused.

**Fix.** Never write an inline script into a preview frame. A preview agent belongs in
`lib/core/frame-agents.mjs`, staged as `feybon-frame-agents.js` beside the runtime, and a builder
names it with `agentTag(frameAgentsUrl(runtimeUrl), '<agent>', { …data })`; a per-deck value is a
data attribute the agent reads at run time. A SANDBOXED frame whose document has its own policy and
hashed script loads through `loadSandboxed` (`lib/packages/sandbox-shell.mjs`), which escapes the
inheritance. `docs/src/playground/frame-agents.test.ts` fails `buildSrcdoc` or the Stage when either
writes an inline script; `e2e/site-csp.spec.ts` reads refusals from every frame and from the
console, which is what covers the single-slide builder.

## The Studio's on-device chat or voice stops loading after a runtime bump (CSP package paths)

**Symptom.** After a change to `WEBLLM_URL`, `TRANSFORMERS_URL` or `KOKORO_URL`, the Studio's local model or
on-device voice never finishes loading on the built site; the console shows `Refused to load the script
'https://cdn.jsdelivr.net/npm/…'` or a refused `connect-src`. `csp.test.mjs` fails first if the URL in the code and
the table disagree.

**Cause.** A runtime bump re-measures the CSP paths. The Studio's policy admits the on-device runtimes by PINNED
package path, never by jsDelivr's host (which serves any package): `docs/scripts/csp.mjs` `IMPORTED_RUNTIMES`, keyed by
the exact import URL. Each pinned bundle imports its dependencies at versions of its own (onnxruntime-web, phonemizer,
an older transformers.js under kokoro-js), so a new version brings new paths the policy does not name.

**Fix.** Load the new version the way the Studio does with every request logged, workers included, and write the
script and fetch paths it reached into `IMPORTED_RUNTIMES` (the harness and the 2026-12-11 measurement:
`engineering/decisions/2026-12-11-studio-csp.md` §4). Update the sanctioned URL in
`test/unit/docs/no-cdn-runtime.test.js` and the kokoro stubs in the e2e specs (`fake-kokoro.ts`).

## An export quietly loses its live text or fonts on a page with the strict CSP

**Symptom.** Under the policy a Studio export still says "ready", but the PDF draws its words as pictures, the editable
PowerPoint is one picture per slide with no embedded font, or the Webpage file is ~3 MB instead of ~0.4 MB.

**Cause.** Each fallback is a catch that was written for a bad input and now swallows a refusal: a font the subsetter
cannot decode goes to the picture (`compose.mjs`), a capture `fetch` that fails exports the slide as a picture, a prune
frame that cannot open ships the whole player. The policy refuses string evaluation on the page (the WOFF2 decoders),
`fetch` outside `connect-src`, and inline script in a `srcdoc` frame.

**Fix.** Subsetting runs in the font-subset worker (`studio/export/font-subset-pool.js`), never on the page; the prune
frame opens through the player frame shell (`lib/export/player-frame-shell.mjs`); `connect-src` admits `data:` and
`blob:`. `e2e/site-csp.spec.ts` reads the exported FILES (an embedded font program in the PDF, `ppt/fonts/` in the
PowerPoint, the Webpage's size), because none of these fails with a refusal the page can see.

## Firefox only: a preview falls back to the default serif on the SECOND page a visitor opens

**Symptom.** In Firefox, a slide preview on a docs page with the strict CSP renders in the default
serif, unfitted, on any page after the first one opened in that tab; a reload of the first page is
fine. The console shows `The page's settings blocked a script … feybon-runtime.js` and
`… blocked the loading of a resource (font-src) … woff2`, both same-origin files. Chromium and WebKit
are clean, and the e2e stays green unless the cell lets the service worker run.

**Cause.** The service worker (`public/sw.js`) controls a page only from the navigation after it
activates, and a `srcdoc` preview inherits the page's policy. Gecko matches that inherited `'self'`
wrongly for a subresource the worker answers, so the frame's own runtime, agents file and fonts are
refused (measured 2026-11-19: 5 refusals on a layout page after one earlier page, 0 with the
worker blocked, 0 with the origin named).

**Fix.** Name the site's origins beside `'self'` in every directive that has it: `csp.mjs`
`selfOrigins()` (feybon.com; on a pull-request build the Cloudflare preview project too; plus
`--self-origin=` for a local build, which `build:e2e` passes). Any cell that checks a preview under the policy should also run with
`test.use({ serviceWorkers: 'allow' })`, after one navigation: `site-csp.spec.ts` "under the service
worker" is the guard, and it is red without the named origins.

**The same refusal in a frame baked at build time.** The frame carries a second, stricter policy of its own
(`lib/core/subresource-csp.mjs`), and naming the origin in the page's policy does not loosen that one. A live
preview names `location.origin` there (`previewCspMeta`); the home page's bake cannot, because one build is
served from several sites, so all nine home slides fell back to a stand-in serif in Firefox, with no service
worker involved (found live 2026-12-30: 4 to 9 refused faces a slide). The page adds its origin when it writes
the frame (`nameOrigin`, `docs/src/components/landing/bake-defs.mjs`). `home-slide-fonts.spec.ts` is the guard.

**The same refusal from a build made for another origin.** `npm run build` names
`https://feybon.com` alone, so served from localhost (`E2E_PREBUILT=1` over a full build) the
Gecko cell meets this refusal for real, and it used to show only as a 30 s timeout on the font gate.
It now fails at once: "dist/'s policy names https://feybon.com, not http://localhost:4321 … build
it with `npm run build:e2e`" (2026-12-14). Run the e2e on `build:e2e`, as CI does.

## `build:check` fails: "embeds a `<style>` element but does not call `sanitizeStyleText`" (HARD RULE #22)

The **stylesheet** channel of the same frame. A preview builder assembles one
document out of two caller-influenced strings, and sanitizing only the markup half
leaves the other half open:

```
'…<style id="feybon-theme">' + themeCss + '</style></head><body>' + slideHtml
                                ^ this one                          ^ sanitizeSlideHtml
```

A `<style>` element's content is HTML **RAWTEXT**, which ends at the first `</style`
and knows nothing about CSS comments or strings. So a `</style>` carried in palette or
author CSS — sitting inside a perfectly well-formed CSS comment, even — ends the
element, and everything after it is parsed as **markup** in the live, same-origin,
un-sandboxed frame. Measured in Chromium 131: `</style>` alone runs script; closing
the CSS comment with `*/` alone does not. The input is untrusted by construction: a
Studio palette's `description` rides in that sheet's comment header and is
model-populated (Foundry seeds it from the reply).

**Fix:** pass the stylesheet text through `sanitizeStyleText`
(`lib/core/sanitize-style-text.mjs`) before it enters the frame. It escapes only the
element terminator (`<\/style`, a valid CSS escape that computes identically), is
idempotent, and returns the input by identity when there is nothing to escape — it is
**not** a CSS sanitizer and must not become one. Builders with no `<style>` element
owe nothing here. See
`engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md`.

## Docs build fails `stale: <name>.<mood>: gallery PDF changed since the WebP was generated`

- **Symptom:** `docs-build` (and the Cloudflare `preview` job) go red on
  `npm run showcase:check` — before Astro even starts — naming one or two
  layout·mood pairs. Nothing about the docs site was touched in the PR.
- **Cause:** The landing showcase strip is rasterized from the **committed
  layout gallery PDFs** (`lib/layouts/<bucket>/<name>/<name>.gallery.<mood>.pdf`),
  and `docs/scripts/showcase-sources.json` records each source PDF's sha256 at
  generation time. Re-blessing a gallery golden — which any engine or palette change
  that legitimately moves pixels has to do — changes that sha, so the WebPs are by
  definition cut from a PDF that no longer exists. The gate is doing its job
  (#794: the set drifted silently for a week and shipped a stale render).
- **Fix:** `node docs/scripts/rasterize-showcase.mjs` and commit what changes.
  Often that is **only** `showcase-sources.json` — the strip samples one page per
  gallery (`page` in that file), so if the drift missed that page the WebP bytes
  are identical and just the hash record needs updating.
- **Do it in the same commit as the re-bless.** `npm run build:check` does not
  cover the docs workspace, so a local all-green tree can still land this red.

## A docs panel is dead in `astro dev` only (source CJS served over `/@fs`)

- **Symptom:** In `astro dev` (local docs preview), a whole `<script>` block's
  panels are inert while their neighbors are fine. Originally seen on the (now
  removed) Drawing Board, whose entire left rail went dark; the trap is not
  surface-specific and bites any docs surface that imports a repo CJS core
  directly. The console shows
  `The requested module '/@fs/.../lib/authoring/lint-core.js' does not provide
  an export named 'default'`. The **deployed/built** site works — it's dev-only.
- **Cause:** That `<script>` block imported the repo's pure CommonJS authoring
  engines directly (`import lintCore from '../../../lib/authoring/lint-core.js'`,
  + review-core, scorecard). Rollup's `commonjsOptions` converts CJS→ESM in the
  **build**, but Vite's **dev** server serves a source CJS file fetched over
  `/@fs` (above the docs root) *without* that transform, so its `module.exports`
  surfaces no `default` export. The first such import (lint-core) throws and
  aborts the entire block, taking every panel mounted in it down with it. The
  config comment claiming the build nudge fixed dev was wrong — it never covered
  dev. (Leaf-or-not is irrelevant; the `/@fs` source-CJS serve is the trap.)
- **Fix:** Consume the cores through a committed esbuild bundle —
  `tools/build-authoring-core.js` → `docs/src/playground/authoring-core.generated.js`
  (one in-root ESM module, real named exports `{ lintCore, reviewCore,
  scorecard }`) — exactly as the Palette Studio (`theme-core.generated.js`) and
  Layout Studio (`layout-core.generated.js`) already do. Importers switch to
  `import { … } from './authoring-core.generated.js'`. A lefthook
  `authoring-core-bundle-freshness` gate (glob on the three sources +
  the tool) byte-diffs via `npm run authoring-core:check`. The now-needless
  `commonjsOptions` for `lib/authoring` is removed.
- **Removable when:** the authoring cores become real ESM (then a direct import
  works in dev and the bundle/gate can go). Until then the bundle is the contract.
- **Commit:** `fix(docs): load Architect authoring cores via an esbuild bundle so
  they work in astro dev`.
- **The same trap, second shape: a NAMED import off a CJS leaf.** Since #2119,
  `docs/src/plugins/vite-cjs-lib-dev.mjs` serves a CJS leaf under `lib/` (one that
  requires nothing) with a `default` export in dev, and nothing else. So
  `import x from '…/lib/core/checks-registry.js'` works in dev and build, while
  `import { MARKER_CLASS } from …` builds and then dies in dev with `does not provide
  an export named 'MARKER_CLASS'`. Seen twice more: the Studio's webpage export
  (`fromBase64` from `base64-utf8.js`) failed its diagram bake and shipped raw
  Mermaid source, and the whole Compose view failed to load (the state-mark kernel, now
  `lib/core/checks-registry.js`, and `fence-languages.js`). **Fix:** `import x from …;` then `const { a } = x;`.
  `docs/src/plugins/vite-cjs-lib-dev.test.ts` fails on any named or namespace
  import from a CJS leaf in a non-test `docs/src` file.
- **Third shape: a default import of a CJS file that requires something.** The shim
  wraps only a leaf; a file with its own `require(` is served raw, so even a plain
  default import dies with `does not provide an export named 'default'`. Every Studio
  preview on `npm run dev` showed that error for `lib/core/bg-image.js`, which
  `docs/src/lib/image-size-memo.ts` imported for one regex. **Fix:** split what the
  browser needs into a require-free leaf and import that (`lib/core/bg-directive.js`
  holds `BG_RE`; `bg-image.js` re-exports it). The same test's second arm fails on any
  `docs/src` import of a CJS `lib/` file that has a `require(`.

## Every Foundry preview is EMPTY in `astro dev` only (StrictMode disposes the renderer, and the sentinel hides it)

- **Symptom:** In `astro dev`, the Studio's Foundry view shows an empty box where
  every live preview should be — `LIVE PREVIEW — your layout, rendered` on the
  Layout tab, and the `Theme specimen` / `Chart specimen` / `Diagram specimen`
  figures on the Palette tab. The `<figure>` is present and correctly sized (620x349)
  but has **zero children**. There is no error card, no console error, no failed
  request, and no unhandled rejection — it looks like a dead surface, not a broken
  one. The Craft view's own `Live deck preview` renders fine in the same session,
  which is what makes this read as "Foundry is broken" rather than "dev is". The
  **built site is correct** — this is dev-only.
- **Cause:** `StudioIsland.tsx` wraps the shell in `<StrictMode>` on purpose (its
  comment says so: it surfaces effects that add a listener/timer without a cleanup,
  and it is "a no-op in production builds"). StrictMode double-invokes mount effects
  in dev, so `DeckPreview`'s unmount cleanup runs and calls
  `engineRef.current?.dispose()` (`DeckPreview.tsx:650`). But the renderer is created
  in the RENDER BODY, behind `if (engineRef.current === null)`
  (`DeckPreview.tsx:224`) — and a StrictMode remount re-runs *effects*, not the
  render body. So the host keeps a **disposed** renderer for the rest of its life.
  Every later render then resolves `{ ok: false, slides: 0, error: 'renderer
  disposed' }`, forever.
  **The silence is the second half of the cause, and it is deliberate.** #1164
  excludes exactly `'renderer disposed'` from the failure surface, because it is
  normally a *transient* sentinel — a host detached mid-render (a mobile pane swap,
  an unmount) — and the reconnected host re-renders. Here it is permanent, so the
  one signal that would have shown a card is the one that is suppressed.
- **How it was pinned** (do this before believing any theory here — two plausible
  ones were wrong): instrument `runRenderRef` to push `renderInto`'s status onto a
  `window` array and read it from Puppeteer. The trace names the cause in one line.
  Removing `<StrictMode>` makes the preview render (measured); nulling `engineRef`
  in the cleanup does **not** (it turns a disposed renderer into no renderer, since
  the render body never re-runs), and neither does dropping `coalesce`.
- **Why the Craft preview survives:** measured, its host logs a single mount effect
  and one successful write, while all four Foundry hosts log two. It is not
  remounted in the same StrictMode pass. Recorded as an observation — the reason it
  is not is not established.
- **Consequence for verification (HARD RULE #23):** a verification run against
  `npm run dev` alone reports the OPPOSITE of the truth here, in both directions —
  a dev-only break reads as shipped, and a dev-only pass would too. **Drive
  `docs/dist`** (`cd docs && npm run build && npx astro preview --port 4322`).
- **Fixed 2026-09-27** (`followups.d/2391-p2`, which found the same trap under the pooled
  theme and Reshape pickers). The unmount cleanup already nulled `engineRef`; the missing half
  was a rebuild, because the render body that builds the renderer does not re-run between the
  StrictMode cleanup and the effect re-run. `runRenderRef` now rebuilds it from the first
  render's arguments (`makeEngineRef`) when it is null and the host is mounted. Measured on
  `astro dev`: Foundry's three specimen figures went from 0 children each to 1, and the
  theme picker from 1 iframe to 5. `DeckPreview.test.tsx` pins it under `<StrictMode>`.
  `preview-pool.tsx` had a second copy of the trap in its own `alive` ref, fixed the same day.
  The verification advice above still stands: a dev-only pass is not a shipped pass.
- **Unrelated, despite arriving together:** the `/playground/v/<hash>/themes/fab-<id>.css`
  **404**. A palette authored in the browser cannot exist under a build-time staged
  asset path. It is present on the built site too, where the preview renders
  correctly, so it neither causes nor worsens this.

## astro 7 backgrounds `preview` and `dev` FOR AN AGENT, and Playwright then dies with `Process from config.webServer exited early`

- **Symptom:** every Playwright run against the docs site fails before a single test
  body executes, with `Process from config.webServer exited early`. The build step
  before it succeeded, and the site serves fine by hand. **It does not reproduce on a
  GitHub runner** — which is the part that misleads.
- **Second symptom, quieter: e2e passes against the old build after a source change.**
  The preview server a run starts stays up after the run ends (the background above), so
  the next run in the same worktree finds it, skips `build:e2e`, and tests the build from
  before your edit. Nothing looks wrong: a failing arm can stay green, or a fix's run can
  test the code you meant to replace (PR #3441 re-ran its evidence for this). Stop the
  server before every run that follows a source change, and check `docs/dist/`'s time.
- **Cause, and it is NOT "astro 7 daemonizes":** astro 7 backgrounds the server when it
  detects an AGENTIC environment, and only then. From
  `astro/dist/cli/preview/index.js`:

  ```js
  const agentDetected = !process.env.ASTRO_PREVIEW_BACKGROUND && isRunByAgent();
  if (flags.background || agentDetected) { await background(...); return; }
  ```

  `isRunByAgent()` is `am-i-vibing`'s `detectAgenticEnvironment()`, which in a Claude
  Code session returns `{ isAgentic: true, id: "claude-code", type: "agent" }`.
- **Measured on astro 7.2.10, same tree, same command:**

  | environment | result |
  |---|---|
  | Claude Code session | returns in ~3s, rc=0; `astro preview status` reports it up, "background" |
  | agent vars stripped, `CI=true GITHUB_ACTIONS=true` | stays in the FOREGROUND until killed |

  So `astro preview --port 4321` is fine on a GitHub runner and breaks for an agent.
  An earlier version of this entry said the daemon was unconditional and "identical in
  CI and locally"; that was inherited from #1491's attempt and never tested. It is
  wrong.
- **`astro dev` does the same thing** — `astro/dist/cli/dev/index.js` carries the
  identical branch on `ASTRO_DEV_BACKGROUND`. So the `cd docs && npm run dev` that
  CLAUDE.md and `engineering/development.md` tell agents to use now returns
  immediately and leaves the server running. Stopping it by port still works.
- **Mitigation for the e2e path:** `docs/scripts/preview-e2e.mjs` — `npm run
  preview:e2e` runs it instead of the CLI. It serves through astro's PROGRAMMATIC
  `preview()`, which runs in THIS process, so there is no fork to detect and CI and an
  agent session behave identically. It sets `strictPort` so a busy port is a loud
  error rather than a silent slide to 4322 with Playwright waiting out its 300s
  timeout on the URL nothing is serving.
- **DO NOT "helpfully" run `astro preview stop` first.** An earlier version did, as
  belt and braces against a daemon from another checkout. It cannot do that job —
  astro's preview lockfile is `.astro/preview.json` resolved against the ROOT, so a
  daemon from a different checkout is invisible to it. And on an **astro 6** tree it is
  destructive: astro 6's preview CLI has no `stop` subcommand, ignores the positional,
  and STARTS A FOREGROUND SERVER. The `spawnSync` never returns, and a server is left
  holding 4321.
- **What a stray server on 4321 then costs is silent, not loud.** `reuseExistingServer`
  is on outside CI, and Playwright probes the URL *before* running the `webServer`
  command — so if anything answers, the command never runs and the suite tests whatever
  is there. Measured twice while writing this entry: once **179 tests went green
  against a build the branch under test had never produced**, and once a `@smoke` run
  reported 4 failures belonging to a different worktree entirely.
- **So if an e2e result looks surprising — too good or too strange — check the tree you
  are testing has a `docs/dist/`**, and that nothing else is serving
  (`ps aux | grep 'astro.*preview'`, `curl -s -o /dev/null -w '%{http_code}'
  http://127.0.0.1:4321/studio/`).
- **Triggered by:** the astro 6 → 7 bump (#1483).
- **Removable when:** astro offers a documented, stable way to force the foreground
  (`ASTRO_PREVIEW_BACKGROUND` is astro's own marker for the process it forked, not a
  public opt-out), or Playwright grows a way to adopt a daemonizing server command.

## A CSS custom property reads back as `#1478dc` where the source says `rgb(20, 120, 220)`

- **Symptom:** something that reads a `--custom-property` off the docs site and compares it to
  a string stops matching — a test, a probe, a debug assertion. The color on screen is
  unchanged, and a pixel comparison of the page finds nothing.
- **Cause:** a custom property's COMPUTED value is the token stream that survived the build,
  not a parsed color — CSSOM does not normalize it, so whatever the stylesheet ends up
  containing is what you read back. astro 7's CSS minifier (vite 8) rewrites color literals
  in author CSS, so `--vt-accent: rgb(20, 120, 220)` ships as `--vt-accent:#1478dc`. astro 6
  left it alone. Measured on the astro 6 → 7 bump (#1483): `docs/dist/vetrina-exemplars/`
  carries the hex form on 7 and the `rgb()` form on 6, from a source file that says `rgb()`.
- **This is serialization only.** The rendered page is byte-identical — the astro 6 and astro 7
  renders of the Studio, Playground and landing at 1440/820/390 compare pixel-for-pixel equal.
  Nothing in `lib/` is affected either: the ENGINE's CSS is built by `build-css.js`, not by
  astro, so only the docs site's own author CSS goes through this minifier.
- **Fix: read it as a color rather than as a string.** Set the raw value on a throwaway
  element's `color` and read `getComputedStyle(probe).color` back — the browser's own parser
  canonicalizes every spelling to `rgb(...)`. `docs/e2e/vetrina-exemplars.spec.ts` does exactly
  this, and its comment says why.
- **What is NOT affected, checked:** every other reader of a custom property in `docs/src` and
  `lib/` either tests it for emptiness, `parseFloat`s it, or passes it straight back into CSS.
  None compares a color literal.
- **Triggered by:** the astro 6 → 7 bump (#1483).

## Docs `npm run dev` → `sh: 1: astro: not found`

- **Symptom:** `cd docs && npm run dev` (or `npm run start`) prints the
  sync-step output then dies with `sh: 1: astro: not found`; no server.
- **Cause:** Two compounding things. (1) `docs/` is a **separate npm
  package, not a root workspace**, so the root `npm install` never touches
  `docs/node_modules`. The SessionStart hook does install it separately
  (`.claude/hooks/session-start.sh`, step 4) — but best-effort and
  silenced, so a failed install still leaves you with no `astro`: run
  `cd docs && npm install` by hand. That step was also, until 2026-09-02, gated
  in a way that never repaired a *stale* tree — see "Docs build dies at config
  load" below.
  (2) Even installed, the `dev`/`start`
  scripts chain `… && astro dev` and `astro` doesn't resolve on PATH in
  this sandbox's script shell.
- **Mitigation:** Install docs deps once, then invoke the binary directly:
  `cd docs && ./node_modules/.bin/astro dev --host 127.0.0.1 --port 4321`
  (run `npm run sync:portal && npm run sync:playground` first if you need
  fresh portal/playground assets). Pages serve under the project-page base (the repository's name).
- **Triggered by:** Starting the docs site for a preview/screenshot.
- **Removable when:** docs becomes a real workspace AND the script PATH
  resolves — until then, the direct-bin invocation is the reliable path.

## Docs build dies at config load: "does not provide an export named `unified`"

- **Symptom:** `cd docs && npm run build` clears the `showcase:check` /
  `sync:portal` / `sync:playground` steps, then dies before Astro starts:

  ```
  [astro] Unable to load your Astro config
  [vite] The requested module '@astrojs/markdown-remark' does not provide an
  export named 'unified'
  ```

  **CI is green on the same commit**, which is the part that misleads — it reads
  like a corrupt install or a bad lockfile, and it is neither.
- **Cause: `docs/node_modules` is STALE, not broken.** A warm container carries a
  tree installed against an OLDER `docs/package.json`. Measured on a 2026-09-02
  sandbox at `e30e5fe`: **astro 6.3.7** installed against a declared `^7.2.0`, and
  `@astrojs/markdown-remark` **7.1.2** against a lockfile pin of **7.3.0** — plus
  `@astrojs/react`, `typescript`, `vitest` and `proxy-agent` each a major behind
  and `@emnapi/core` missing outright (5 major mismatches of 77 deps).

  **The config names the package directly.** `docs/astro.config.mjs:5` is a
  **static** import — `import { unified } from '@astrojs/markdown-remark'` —
  because astro 7 deprecated the `markdown.rehypePlugins` shorthand this site used
  to pass, so it now builds the processor itself
  (`markdown: { processor: unified(…) }`). 7.3.0 exports `unified`; 7.1.2 does
  not. A static named import is exactly the shape that yields vite's "does not
  provide an export named" wording, and it fails while the config MODULE IS
  LINKING — which is why astro's own line is "Unable to load your Astro config",
  emitted before any validation runs. A whole-tree drift therefore surfaces as one
  package's missing export, naming neither astro nor the drift.

  **It is not astro's own lazy `unified` import** in `core/config/validate.js`,
  which an earlier revision of this entry blamed. That path is dead for this site
  three times over: it is guarded on `markdown.remarkPlugins` / `rehypePlugins` /
  `remarkRehype`, none of which this config sets; its `catch` throws a different
  message telling you to install the package; and it runs only *after* the config
  module has linked. Following that diagnosis leads away from the actual line.
- **Why CI never sees it:** every docs job runs a fresh `npm ci` before building
  (`.github/workflows/docs.yml:40`, `.github/workflows/docs-preview.yml:82`), so CI
  builds against the lockfile every time. Only a warm sandbox lives long enough to
  drift.
- **Why the SessionStart hook used to miss it — fixed 2026-09-02:** step 4 of
  `.claude/hooks/session-start.sh` gated the docs install on the astro **binary
  existing**:

  ```sh
  if [ ! -x "$CLAUDE_PROJECT_DIR/docs/node_modules/.bin/astro" ]; then
  ```

  Every astro version ships that bin (`./bin/astro.mjs`, confirmed on the registry
  for 6.3.7), so on a stale tree the gate read "already installed" and skipped —
  silently, on precisely the tree that needed repairing. It could tell EMPTY from
  installed; it could never tell STALE from current. **That gate is now gone** and
  the install runs unconditionally: measured at **~2.4s** when the tree is already
  current and **~4s** when it is stale, in which case it heals the drift
  (astro 6.3.7 → 7.2.10, verified). It runs with **`--no-save`**, which is
  load-bearing rather than tidiness: a plain `npm install` rewrites
  `docs/package-lock.json` even on a current tree (it re-derives `dev: true` on
  optional platform packages), so without it every session would open with a dirty
  lockfile. It is also **bounded at 180s**: ungating created a new stall, because
  npm burns its fetch-retry backoff when it genuinely needs the network and cannot
  reach it (measured 73s against a refusing registry, 300s ceiling; `--no-save`
  makes no difference). A timeout is safe here — npm stages before it reifies, so
  killing it leaves `node_modules` empty rather than half-written, and the next
  install repairs it.

  **That repair reaches web sessions only.** The hook exits at its top unless
  `CLAUDE_CODE_REMOTE=true`, deliberately, so it never mutates a developer's own
  machine. On a local checkout nothing repairs `docs/node_modules` for you and the
  manual fix below is the whole story — as it is on a container predating the
  change, or for a drift `npm install` cannot reconcile.
- **Mitigation** (when you are already broken): `cd docs && npm ci` — **32s
  measured**, then `npm run build` completes in **18s (88 pages)**. Prefer `ci`
  here: it deletes the tree and materializes the lockfile exactly, which is what CI
  does and what makes a local build comparable to CI at all. That is a different
  job from the hook's `install --no-save` above, which reconciles a working tree
  cheaply on every start; reach for `ci` when you want the tree CI would have. This is the unblock for any Studio or
  Playground check under HARD RULE #23 — the docs site builds and serves locally,
  it is not an environment limit.
- **The whole verified round trip**, end to end on 2026-09-02, if you need to drive
  the real Studio/Playground rather than a stand-in:

  ```sh
  cd docs && npm ci && npm run build      # 32s + 18s, 88 pages
  ( cd dist && python3 -m http.server 8791 --bind 127.0.0.1 & )
  ```

  Two traps on the driving half. Serve `dist` **statically** rather than reaching
  for `astro preview` — that one backgrounds itself for an agent (see the astro 7
  entry above), and a plain static server sidesteps the question entirely. And a
  Playwright script must **live under `docs/`**: `playwright` is a docs-only dep
  (root has `puppeteer` instead), and Node resolves from the SCRIPT's location, not
  the cwd — so a script in a scratch dir dies with `Cannot find package
  'playwright'` no matter where you run it from. Measured: `/playground/` loads with
  zero page errors and renders its 8-slide deck.
- **Triggered by:** the first docs-site build in a warm container whose session
  started before the hook was ungated.
- **Removable when:** never entirely — the ungated hook stops a tree going stale
  unnoticed **in a web session only**, and a local checkout is deliberately left
  alone, so the manual repair stays the answer there. Kept also because the
  diagnosis is what makes the error message readable if it resurfaces, and because
  the build/serve/drive recipe above stands on its own.

## `pkill -f astro` kills the shell that's launching astro

- **Symptom:** A launch script that does `pkill -f "astro"` then starts
  `astro dev` exits with a non-zero signal code (e.g. 144) and the server
  never comes up — even though astro is installed and works.
- **Cause:** `pkill -f` matches on the **full command line**, and the very
  shell running the compound command has "astro" in its argv (the
  `… astro dev …` it's about to exec), so `pkill` terminates itself.
- **Mitigation:** Don't broad-match-kill from inside the launching shell.
  Stop a stale server by **PID** (saved at launch) or by **port**, or use a
  pattern that can't match the current command line.
- **Triggered by:** "Restart the dev server" one-liners.
- **Removable when:** Never — inherent to `pkill -f` self-matching.

## An `<astro-island>` without `ssr` is mounted, not yet wired — clicks still vanish

- **Symptom:** An e2e click on a server-rendered React control does nothing. The
  element is attached, visible, stable and enabled, so Playwright's auto-wait is
  satisfied and the click "succeeds" — then the assertion on the next line times
  out against a page that looks perfectly healthy. Intermittent: it shows up under
  worker contention and disappears at `--workers=1`, which reads like a blip.
- **Cause, part one:** an island rendered `client:load` ships its HTML in the
  document. Presence proves the SERVER ran, nothing about the client. React does
  not replay an event that fired before hydration, so the click is dropped on the
  floor rather than queued. Measured on `/playground/?view=edit`, idle: the Galleries
  trigger is in the DOM at **~55–130ms** (the low end moves most with machine load —
  measured 56–90ms on an idle box and 102–128ms on one mid-build), and "wired"
  depends on which milestone you
  time — React's per-node marker at **~310–385ms** (window ~230–300ms), the app's own
  `body[data-view]` at **~380–540ms** (window ~290–480ms). `data-view` is set from an
  effect and so lands strictly later than the marker; both are non-clicking
  measurements and they agree on the ordering. Wider on a busy machine. Don't blend
  the two ends into one range — an earlier version of this entry did, and half of it
  came from a clicking probe that perturbs what it times.
- **Cause, part two, and this is the trap inside the trap:** the obvious fix — wait
  for `<astro-island>` to drop its `ssr` attribute — is **also too early.**
  `@astrojs/react`'s client calls `startTransition(() => hydrateRoot(…))`, which
  returns immediately; the island's `await this.hydrator(...)` therefore resolves and
  it removes `ssr` while React has not yet done its work. Measured with the island's
  JS delayed: `ssr` dropped roughly **30–70ms** before React's per-node marker
  appeared (31–70ms desktop, 39–48ms phone, two independent runs). Take the ordering
  as the finding — `ssr` was never late in any run — and the magnitude as an
  illustration. An earlier probe reported 81–118ms by timing `ssr` → the first
  synthetic click that worked, but it clicked on every frame and so perturbed the
  hydration it was timing; that figure is an upper bound from the method, not the gap.
- **Fix:** `controlReady` in `docs/e2e/studio-fixture.ts` requires BOTH — the island
  has dropped `ssr`, AND the control's own DOM node carries React's per-node marker
  (`__reactFiber$…` / `__reactProps$…`). Be precise about that second one: React
  assigns those in `completeWork`, the RENDER phase rather than the commit, so it is
  a behavioral gate rather than a proof — what earns it is that the marker landed in
  the same frame as the first working click in every run of two independent
  measurements. It is a React internal on purpose: there is no app-level signal
  covering every control this helper is pointed at, and if a React upgrade renames it
  the poll times out loudly instead of certifying an unwired control.
- **Nothing pins the second condition.** Delete it and every spec stays green — the
  margin simply re-hides behind Playwright's own click round-trip. Its evidence is
  the measurement, not a test.
- **How to tell them apart when you are stuck:** the window is invisible to
  `page.waitForLoadState`, to `networkidle`, and to any assertion about the element
  itself — they are all true throughout it. Reproduce it deterministically by
  delaying the island's module (`page.route(/\/_astro\/.*\.js/, …)` with a sleep),
  which does to hydration what a contended worker does — but sample the answer per
  frame from **inside** the page. `waitUntil: 'domcontentloaded'` is not inside the
  window: `<script type="module">` is deferred, so DCL waits for the whole static
  graph you just delayed, and on a production-shaped build hydration follows it
  within milliseconds. That is #2125, and the entry below is the rest of it.
- **Triggered by:** #1815.

## A spec is green after `npm run build:e2e` and red after `npm run build`

- **Symptom:** An e2e spec passes locally, then fails deterministically for the
  next person — or the reverse — with nothing about the spec, the app or the
  commit having changed. Most often a spec whose subject is timing: first paint,
  a pre-hydration window, resource ordering, a FOUC.
- **Cause:** the two builds do not produce the same document. `build:e2e` (what
  `playwright.config.ts`'s `webServer` runs, and what CI runs) is
  `sync:portal → sync:playground → astro build` and stops there. `build` adds
  five post-build steps, and **two of them rewrite the head of every page**:
  `inject-modulepreload.mjs` and `hoist-stylesheets.mjs`. Measured on the same
  commit: `/playground/index.html` carries **41** `<link rel="modulepreload">`
  after `npm run build` and **0** after `npm run build:e2e` (`/studio/` 74 vs 0);
  hoisting reports "117/125 page(s) rewritten".
- **What that changes:** the preload hints put chunks an island reaches by
  *dynamic* import in flight with the static graph rather than one round trip
  after it. On `/playground/`, with every `/_astro/*.js` delayed 800ms, hydration
  lands at **~1.3–1.5s** on a `build` dist and **~3.6–3.8s** on a `build:e2e` one
  — a 2.3s swing, and it crosses DOMContentLoaded. #2125 is that in full: the same
  spec, 3 runs in 3 green against one dist and 6 in 6 red against the other.
- **Fix:** say which build produced the `dist` before believing a timing result,
  and re-run against the other shape before calling anything fixed —
  `node scripts/inject-modulepreload.mjs && node scripts/hoist-stylesheets.mjs &&
  node scripts/stable-island-uids.mjs` turns a `build:e2e` dist into a
  production-shaped one in a couple of seconds (the last only renames island
  uids, so it never moves a timing)
  (`astro build` leaves the `dist/chunk-graph.json` the injector needs, and
  deletes it on the way out, so it is a one-shot). Better, don't let a spec depend
  on it: measure a pre-hydration window from **inside** the page, per the entry
  above.
- **Triggered by:** #2125. **Removable when:** #2134 makes the two builds agree
  on the served document.

## A timing spec re-downloads everything, because `page.route()` turns off the HTTP cache

- **Symptom:** an e2e spec that times something after page load (a first render, a lazy
  check) reports seconds where a real browser takes milliseconds, and the request log shows
  `200`s with full bodies for files the page already fetched: `feybon-runtime.js` and
  `mermaid.min.js` fetched two or three times in one test.
- **Cause:** Playwright documents it: "enabling routing disables http cache". It disables the
  cache for every request in the page, not just the URL the route matched. Turning the cache
  back on with CDP `Network.setCacheDisabled(false)` after the route is installed did not help
  (measured: still full `200`s).
- **What it cost:** the chat agent's cold fit check (decision note
  `2026-10-05-studio-chat-agent.md` §11) measured 20.5 s and timed out on an emulated slow link.
  With the cache working, the same check took 2.2 s.
- **Fix:** for a TIMING spec, mock the network from inside the page instead: patch
  `window.fetch` in `page.addInitScript` for the one origin you need to fake, and pass every
  other call through. Check the log for `304`s to confirm the cache is in play. Specs that only
  check behavior can keep `page.route()`.
- **Triggered by:** follow-up `2539-p3-fit-check-cold-start`.

## A screenshot of the Studio preview reads "blank" or "different" when the frame is correct

- **Symptom:** Comparing two renders of the Studio preview by screenshotting `iframe.live` gives
  intermittent differences: a flat navy frame, or a blurred slide, on a random slide of a random
  run. The frame's DOM at that moment is correct (text present, 1280×720, right background).
- **Cause:** An element screenshot captures whatever is painted in that rectangle, and the Studio
  can paint a loading placeholder over the frame while the frame is already built. It happens at
  the same rate under any stylesheet delivery, and a pack-vs-pack control can read 0 differences on
  one run and not on the next, so a clean control run does not prove the instrument is stable.
- **Fix:** Do not photograph the preview. Take the document the frame built (its `outerHTML` with the
  `<link>`, `<style>` and `<script>` elements removed, plus every `document.styleSheets` sheet's
  `cssRules[].cssText`) and re-render that standalone at the slide size. It measures the Studio's
  own output with no compositing. Assert the thing you changed is really in the document
  (for `@scope`: a `CSSScopeRule`), or the run can pass while testing nothing.
- **Also seen on the way:** the Studio's rail buttons read `3stats`, with no word boundary between
  the number and the name, so `\bstats\b` never matches; and `astro dev` cannot mount the engine
  bundle (`engine.js?import` is refused from `/public`), so drive `docs/dist`.

## A docs-site "after" run measures the old engine because root `dist/` was stale

- **Symptom:** You change engine code (`lib/engine/*`, `lib/core/*`), rebuild the docs site, drive the real
  Studio, and the "after" run behaves exactly like "before". Nothing errors.
- **Cause:** The docs build does not compile the engine. It stages the engine from the root `dist/` and
  from `docs/public/playground/esm`. `cd docs && npm run build` alone repackages whatever the last root
  build left there, so the Studio runs the old engine against the new site.
- **Fix:** Run `npm run build` at the repo root BEFORE `cd docs && npm run build`, every time the engine
  changes. Then confirm the change reached the bundle you serve (grep `docs/dist` for a string only the new
  code writes) before you read any measurement from it.
- **Triggered by:** #2753, where a stale root `dist/` made the first "after" Studio run invalid.

## A Starlight bump breaks the docs top bar on phones (scoped-style weight, renamed toggle)

- **Symptom:** after a Starlight update, the docs bar's row sits low inside the bar, and the
  mobile menu button turns back into a floating white circle, cut off by the bar's top edge.
  Desktop looks almost right, so an 820px or 1440px screenshot misses it.
- **Cause:** our docs CSS hosts `<SiteHeader>` inside Starlight's bar with unlayered overrides
  in `docs/src/styles/feybon.css`, and those overrides depend on Starlight internals. The
  0.41 → 0.43 bump (#3787) changed two of them. Starlight stopped setting
  `scopedStyleStrategy: 'where'`, so every scoped `<style>` rule gained a class of weight and
  beat our overrides. The menu toggle moved from `<starlight-menu-button>` to
  `button.sl-menu-button`, so our restyle matched nothing.
- **Fix:** `docs/astro.config.mjs` now sets `scopedStyleStrategy: 'where'` itself, and the
  restyle targets `.sl-menu-button` (#3863). On a Starlight bump, diff its integration
  config (`dist/index` `updateConfig`) and the markup of `PageFrame`, `MobileMenuToggle` and
  `Header` against the selectors in `feybon.css`. Then run `docs/e2e/site-navbar-fit.spec.ts`
  and look at the bar at 390px.
- **Triggered by:** #3787, found on feybon.com on an iPhone, 2026-12-06.

## The Playground draws every Mermaid diagram twice in `astro dev` only (the draw frame gets 403)

- **Symptom:** on `npm run dev`, every Playground or Studio load makes two `mermaid.render` calls per
  diagram: ids run `feybon-mmd-5..8` for four diagrams, and the last one settles about 300 ms later
  than it needs to. The draw frame logs `blocked by CORS policy: No 'Access-Control-Allow-Origin'
  header` for every Mermaid chunk. The built site (`astro preview`, production) draws once.
- **Cause:** Astro's dev server has a sec-fetch guard
  (`astro/dist/vite-plugin-astro-server/sec-fetch.js`, shipped since at least 7.0) that answers **403** to every cross-site
  subresource request. The draw frame is sandboxed, so its origin is opaque, every request it makes is
  cross-site, and `Origin: null` matches no `security.allowedDomains`. A 403 carries no CORS header,
  so the browser reports it as a CORS error. The frame cannot load Mermaid, the draw host gives the
  kind back, and the page loads its own copy and draws every diagram again.
- **Fix:** `docs/src/plugins/vite-draw-frame-cors.mjs` tells the guard that a request for the frame's
  own folders (`frames/`, `palettes/fonts/`, `katex/fonts/`) is same-origin. Astro puts its guard at the
  front of the middleware stack in a post hook, so ours goes in front of it from a later post hook.
  Every other path still meets the guard. `vite-draw-frame-cors.test.ts` drives Astro's real guard and
  fails if a request for the frame is refused again.
- **To check by hand:** `curl -s -o /dev/null -w '%{http_code}' -H 'Origin: null' -H 'sec-fetch-site: cross-site' -H 'sec-fetch-mode: cors' http://localhost:4321/playground/v/<hash>/frames/mermaid/mermaid.esm.min.mjs`
  must print 200. Without the `sec-fetch-site` header, curl gets past the guard whatever the code does.
- **Found:** 2026-12-07, while counting Mermaid passes. Not an Astro bump: the guard is in every 7.x we
  have installed (7.4.7 before #3787, 7.4.14 after). The clone's history is too shallow to show when the
  draw frame first met it.

## A docs test throws "Vitest cannot read the bytes of a jsdom Blob" on `URL.createObjectURL`

- **Symptom:** under vitest 5, every docs test that makes an object URL from a `Blob` (a photo tile, a
  poster, a backup download) fails with `TypeError: Vitest cannot read the bytes of a jsdom Blob`, or
  times out waiting for a URL that never arrives (#4092: 23 tests in five Studio files).
- **Cause:** vitest 5 swaps the global `URL` for one whose `createObjectURL` copies a jsdom `Blob` into a
  Node `Blob`. To read the bytes it requires `jsdom/lib/generated/idl/utils.js` by bare id (jsdom ≥ 28.1)
  before `jsdom/lib/jsdom/living/generated/utils.js`. The docs run jsdom 25, so the first id is missing
  from `docs/node_modules`; Node climbs to the repository root's jsdom 29 and returns ITS
  `implForWrapper`, which knows nothing of the docs copy's blobs.
- **Fix:** `docs/patches/vitest+5.1.2.patch` resolves both ids from the jsdom copy vitest loaded. Its row
  in `docs/patches/README.md` says when to drop it.
- **To check by hand:** `cd docs && node -p "require('module').createRequire(require.resolve('vitest/package.json')).resolve('jsdom/lib/generated/idl/utils.js')"`
  prints a path under the ROOT `node_modules`: the trap is still there, and only the patch keeps it shut.
- **Found:** 2026-12-13, upgrading the docs to vitest 5.1.2.

## docs-test passes every file, then fails on "EnvironmentTeardownError: Cannot load … after the environment was torn down"

- **Symptom:** every docs test file passes, then the run fails on one unhandled rejection: `Cannot load
  '<module>' imported from <importer> after the environment was torn down`, blamed on the file that was running
  (run 49179197683: `assess-kernel.js` from `coach-core.ts`, blamed on
  `studio.catalog-after-first-slide.test.tsx`, which ejected #4153 from the merge queue).
- **Cause:** a lazy `import()` the test started but never waited for. At the end of a file, vitest's worker
  (`execute` in `vitest/dist/chunks/init.*.js`) awaits the RPC calls pending at that moment (`rpcDone()`), then
  rejects every call still pending. A module fetch sent in that gap is rejected, and vitest names it a teardown
  error. The Studio starts many such imports once its first slide shows (`first-slide.ts`): the editors' warm-up,
  the Coach assessment (400 ms), the Compose lint pass (1 s), the panel warm-ups. A test that opens the gate starts
  them all. The gap is a few event-loop turns wide, so it fails rarely, and only on a loaded runner.
- **Fix:** wait for the work you start, then drain the rest: a signal for what the test needs (the Coach stamps
  `data-assessed-chars` on `[data-studio-root]`), then `unmount()` (it cancels the timers not yet fired), then
  `await vi.dynamicImportSettled()`, which waits until no module is still loading. Never
  `dangerouslyIgnoreUnhandledErrors` or an `onUnhandledError` filter.
  Every file now does that last step itself: `docs/vitest.setup.ts` drains in an `afterAll`, so a
  file can no longer end mid-import. A test still waits for its own signal.
- **To check by hand:** product code's `console` output is not shown in these runs; log with
  `process.getBuiltinModule('fs').appendFileSync(…)`. An arm that holds an import must use Node's
  `timers.setTimeout`, because jsdom's timers stop at teardown. A fixed delay rarely hits the gap: show the leak
  as "the test ended before the held import landed" instead.
- **Found:** 2026-12-14, #4168; shared drain added the same day.

## docs-test passes every file, then fails on "ReferenceError: window is not defined" from a timer

- **Symptom:** every docs test file passes, then the run fails on an unhandled `ReferenceError: window is not
  defined` (or `document`) thrown from a timer callback, blamed on the file that had just ended (merge-queue run
  52006656654: `frame-scheduler.ts:146` → `DeckPreview.tsx:296`, blamed on `studio.present-loading-cover.test.tsx`).
- **Cause:** a timer that outlived the React tree that set it. In vitest's jsdom environment `window` is `globalThis`, so
  `window.setTimeout` is Node's own timer: closing the jsdom window does not clear it. Teardown deletes
  `globalThis.window`, and a timer that fires while the worker is still alive throws when it reads `window`. A
  forked worker usually exits right after its file, so this hits only when one lingers on a loaded runner. The
  2026-12 case: the frame scheduler's `cancel()` left an in-flight render's 4 s watchdog armed after unmount (#4571).
- **Fix:** the product clears every timer it owns on unmount (`FrameScheduler.dispose()`). Never an ignore setting.
- **To check by hand:** hold the page open after the file in an `afterAll`: drain React's pending work (a few
  `setTimeout(0)` turns), delete `globalThis.window`, wait past the timer, then restore it. That reproduces the
  error every run. Log with `appendFileSync`: a finished file's stderr is dropped. Do not run with
  `--isolate=false`: Testing Library registers its auto-cleanup once per worker, so later files leak whole pages
  and report timers that are not the bug.
- **Found:** 2026-12-26, #4571.

## On a Starlight docs page, a margin utility computes to 0px

- **Symptom:** a Tailwind margin class such as `ml-auto` or `mt-4` on an element of a React island does
  nothing on a docs page, though it works in the Studio. The ⌘K palette's "color-blind safe" shortcuts sat
  beside their names on docs pages and at the row's end in the Studio (#4402).
- **Cause:** Starlight's `* { margin: 0 }` sits in the `starlight.reset` layer, which the docs zone orders
  after Tailwind's `utilities`, so it wins over every margin utility there.
- **How to tell:** DevTools shows the utility crossed out under a `starlight.reset | *` rule, and the
  computed margin is 0.
- **Fix:** space with `gap` and padding, never margins; the ui kit's rule (`components/ui/SKILL.md`) exists
  for this. To push an item to a flex row's end, give it `grow` and `text-right`, or a `justify-between` row.
- **Found:** 2026-12-20, ui-kit S3 (#4402).

## Dev-server screenshots differ between runs: JetBrains Mono heading tokens 8px wider

- **Symptom:** before-and-after shots of the Studio on `npm run dev` differ on code text, though the change
  under test cannot reach it: an editor heading token 304px wide in one run and 312px in the next (#4402).
- **Cause:** the JetBrains Mono faces use `font-display: optional`. A face that is not ready within about
  100ms is skipped for the page's life, and the sandbox has its own JetBrains Mono installed, so load timing
  decides which one draws. A dev-server rebuild shifts that timing.
- **How to tell:** the CSS `getPlatformFontsForNode` call (CDP) names `JetBrains Mono SemiBold`
  (`isCustomFont: false`) in one run and the webfont in the other.
- **Fix:** compare production builds (`npm run build:e2e`, then `npm run preview:e2e`), and diff each
  element's computed box as well as pixels: on production builds, two runs gave identical boxes.
- **Found:** 2026-12-20, ui-kit S3 (#4402).

## At 390px in `astro dev`, a tap on a bottom control never lands

- **Symptom:** a Playwright click or tap on a control near the bottom of the screen at phone width times out
  in `astro dev` with "`<astro-dev-toolbar>` intercepts pointer events"; the same step passes on a
  production build.
- **Cause:** Astro's dev toolbar is a fixed pill at the bottom center, over the page.
- **Fix:** in a script against `astro dev`, add a style `astro-dev-toolbar{display:none!important}` after
  navigation, or drive a production build.
- **Found:** 2026-12-20, ui-kit S3 (#4402).
