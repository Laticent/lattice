---
status: shipped
summary: >
  The Studio (/studio/) now carries the site's strict content security policy, as do /proto/chat-figures/ and
  /libraries/calco/: 217 of 219 policy-eligible pages, up from 214. Three things kept them out, and each moved rather
  than the policy loosening. The glyph subsetter, whose WOFF2 decoder builds code from strings, runs in a same-origin
  worker; the composed PDF was a third user nobody had listed, and under the policy it would have drawn every word as a
  picture. The Webpage export's prune opens the assembled player through a same-origin frame shell, so the player's
  per-deck script runs under its own policy. The on-device models' hosts were measured on a real load and named.
  Cadenza and Suono are held back by name until their voices are driven under the policy.
---

# The Studio under the site's strict CSP (2026-12-11)

Slice C of the storage line (#3581, plan https://github.com/Laticent/lattice/issues/3581#issuecomment-7609707974).
The local-first storage design (`2026-11-22-local-first-drive-storage.md` §9.2) makes a site CSP on the Studio a
prerequisite of the Drive sign-in (slice 5). This note records what kept `/studio/` out of the policy, what moved, what
was measured, and what is still open. The policy itself and its classifier are `docs/scripts/csp.mjs`; what was left
of the follow-up is `followups.d/3277-p1-csp-remaining-pages.md`.

## 1. What kept the Studio out

`csp.mjs` reads every chunk a page can load. On `main` at `10d3e3a` it left five pages without a policy. The three in
scope, and the chunk that exempted each:

| Page | Reason | Chunk |
|---|---|---|
| `/studio/` | frame | `player-core.generated` (the player's one inline, per-deck script) |
| | eval | `player-prune.generated` (wawoff2's Emscripten bindings, `Function("body", …)`), `font-subset` and `hb-subset` (by name: woff2-encoder's bindings) |
| | network | `mastro-model` and `voice-model` import web-llm, transformers.js and kokoro-js from esm.run |
| `/proto/chat-figures/` | frame, eval | the same export code as the Studio |
| `/libraries/calco/` | eval | `font-subset`, `hb-subset` |

## 2. FRAME: the player opens through a frame shell

The Webpage export prunes the player's CSS and fonts against a laid-out copy of the player, in a same-origin frame, with
the kernel the CLI uses (`lib/export/player-prune.js`). The CLI's page runs the player's script before the probes, so
the Studio's must too. A `srcdoc` frame inherits the page's policy, and the page's `script-src` admits only its own
hashes, so the player's script was refused. The capture frame was never the problem: it is a preview document, whose
agents are same-origin files since stage 2.

The fix is a shell, as the code sandbox has (`lib/packages/sandbox-shell.mjs`), but kept on the site's origin because
the prune reads the frame's document: `lib/export/player-frame-shell.mjs`. The frame loads `lattice-player-frame.html`
from beside the runtime; the page writes the player into it with `document.open()`, `write()` and `close()`. A document
loaded from a URL starts with no policy but its own, the shell's policy survives `document.open()`, and the player runs
under both: the shell's, which names no network source, and the player's own, which pins its script by hash. The shell
has no script, so a page on another origin that frames it gets an empty document it cannot write to. The writer's guard
(`playerPolicyOk`) refuses any document that does not open its head with the player's strict policy: a policy meta in a
comment, a `<title>`, a `<template>` or `<body>` is text to the browser, and the checker showed a first cut accepted all four.

Measured 2026-12-11 in Chromium, WebKit and Gecko (Playwright's 1.5x builds), a page with a strict policy writing a
player-shaped document into the shell:

| | Chromium | WebKit | Gecko |
|---|---|---|---|
| hashed script runs | yes | yes | yes |
| unhashed script runs | no | no | no |
| the same document as `srcdoc` runs its script | no | no | no |
| a second `load` on the frame after `close()` | no | no | no |
| `readystatechange` to `complete`, listened for after `open()` | yes | yes | yes |

So readiness is the written document's `readyState`, not the frame's `load` (`player-prune-browser.ts`
`openPlayerFrame`). A page with no policy (a dev server, the parity test's page) keeps `srcdoc`, as the sandbox shell
does. `csp.mjs` names the player's chunk in `SHELL_FRAMED_CHUNKS`, because the player's policy is written into its
slot after assembly, where the text check cannot see it; an entry that excuses nothing fails the build.

## 3. EVAL: the subsetter runs in a worker

Three exports subset fonts with HarfBuzz, and all three decode WOFF2 with an Emscripten build that makes functions from
strings: the composed PDF (`lib/core/pdf-compose/compose.mjs` → `font-subset.mjs`, woff2-encoder), Calco's editable
office files (`calco-font-host.js`, the same module) and the Webpage player (`subset-font` with wawoff2). The follow-up
listed the last two. The PDF is the one that would have shipped broken without a sound: `compose.mjs` catches a face that
fails to load and draws its words into the slide's picture, so under the policy every PDF would have lost its live
text and still said "PDF ready".

A worker loaded from the site's own URL starts with no policy (a `<meta>` policy reaches only its document; a `blob:`
worker would inherit it), measured 2026-11-17 for `new Function` in all three engines. So one worker runs both jobs
(`docs/src/components/studio/export/font-subset-worker.js`, the jobs in `font-subset-jobs.js`), behind the export
pictures' pool machinery (`docs/src/lib/worker-pool.js`), one thread, ended 10 s after the last job. There is no
main-thread fallback: on the page the decoder is refused anyway, and loading it there would cost the page its policy.
A broken worker gives each caller the outcome it already had for a bad face.

`compose.mjs` now takes the subsetter from its host (`host.subsetter`) and imports no decoder; the CLI's bundle
(`tools/build-pdf-compose.js`) builds it from `harfbuzzWasm` in its policy-free page, as before. The player bundle is
split in two (`tools/build-player-prune.js`): the prune, which stays on the page, and the subsetter, which only the
worker loads. `test/integration/export/player-host-parity.test.js` still packs the Studio's player to the CLI's bytes. That
test runs the subsetting JOB in a policy-free page, so it covers the bytes, not the worker's message path or the shell;
the e2e covers those (fonts embedded in the PDF and the PowerPoint, the player pruned, no refusal in any frame).

A face that will not subset fails that face alone: the worker answers `failed`, not `error`, because the pool breaks on
an `error` and every later face would have lost its subset (found by the slice's checker, pinned by
`font-subset-pool.test.ts`).

### 3.1 Function plots: the capture and Print frames open in a capture shell

The raise loop found a second evaluation the census missed, because it lives in a static asset, not a chunk:
function-plot (`function-plot.js`, staged beside the runtime) compiles each formula with `new Function`. The live
preview draws figures in the sandboxed draw host, whose own policy grants `'unsafe-eval'` to the plugin that declares it
(`lib/packages/draw-frame-core.mjs`). The Studio's export capture frame (PDF, PNG, PPTX, Webpage, and the Read pane's
article, `deck-export.js` `createCaptureFrame`) and its vector Print frame (`PrintOptionsPanel.tsx`) draw in-page, as the
CLI does, and as `srcdoc` they inherited the page's refusal: every function plot settled `error` and exported, read and
printed as its source (`e2e/studio-function-plot.spec.ts`, measured red on the branch and green with the page's policy
removed).

Both frames now load a capture shell (`lib/export/capture-frame-shell.mjs`, `lattice-capture-frame.html`) and the page
writes the document into it (`docs/src/lib/capture-shell-open.js`), as the player prune does (§2). The written document
runs under the shell's policy and its own (`lib/core/subresource-csp.mjs`, which already allows `'unsafe-eval'` for
function-plot). The shell's policy is stricter than what these frames ran under before the Studio had a policy at all:
scripts from the site only, no inline script (the capture document has none: `buildSrcdoc` writes every script as `src`,
pinned by `test/unit/export/capture-frame-shell.test.js`), nothing beyond the site, `data:` and `blob:`, and no frame.
`'unsafe-eval'` lets a script that already runs evaluate a string. The strings evaluated here are function-plot's
compiled formulas, which reach the library only through the plugin's math-only grammar
(`lib/plugins/function-plot/function-plot.hydrate.js`); the markup itself is sanitized before it reaches the frame
(HARD RULE #22). The page's own policy stays without it. `document.open()` gives the
written document the Studio's URL, so relative URLs resolve as they did in the `srcdoc`.

**The offline first load (found by the checker's round 3).** A frame navigation is served network-first and cached only once loaded,
so offline, before the shell was ever fetched, the worker answers with the offline page. `writeIntoCaptureShell` now
writes only into a document whose policy is exactly the shell's and otherwise falls back to `srcdoc` (a plot then
settles as source, which the export reports), and the Studio's warm-up fetches both export shells (`studio-warm.ts`).

## 4. NETWORK: the on-device runtimes' hosts, measured

Each runtime loaded in headless Chromium the way the Studio loads it, with every request logged, workers included
(`mastro-model.js`, `voice-model.js`; harness in the PR):

| Runtime | Loaded | `script-src` | `connect-src` |
|---|---|---|---|
| transformers.js, bge-small embedder (blob worker) | ran | esm.run → cdn.jsdelivr.net | huggingface.co → us.aws.cdn.hf.co; cdn.jsdelivr.net (onnxruntime-web wasm) |
| transformers.js, Qwen2.5-0.5B (main thread) | ran | the same | the same |
| kokoro-js, Kokoro-82M q8, one sentence | ran | esm.run → cdn.jsdelivr.net | huggingface.co → us.aws.cdn.hf.co; cdn.jsdelivr.net |
| web-llm, Qwen2.5-1.5B q4f16 | fetched; failed at the f16 shader on SwiftShader | esm.run → cdn.jsdelivr.net | huggingface.co → us.aws.cdn.hf.co; raw.githubusercontent.com (model library) |

Hugging Face redirects each weight file to a CDN host chosen by the visitor's region, so the policy names `*.hf.co`,
not the one host measured here (accepted by the Storage Desk, 2026-12-11: the region choice is Hugging Face's).

**Pinned, and admitted by package path (the Storage Desk's ruling, S2).** jsDelivr serves any npm or GitHub package, so
`script-src https://cdn.jsdelivr.net` would let an injected `<script src>` run anything anyone published. The three
imports were `esm.run/<pkg>`, unversioned; they are now exact versions imported from jsDelivr directly, the ones the
measurement resolved to, and `csp.mjs` `IMPORTED_RUNTIMES` gives a page whose code names one of those URLs exactly the
package paths that bundle was measured to load. Naming the host grants nothing. Re-measured with the pins:

| Import | Its bundle imports | `script-src` paths | `connect-src` |
|---|---|---|---|
| `@huggingface/transformers@4.3.2/+esm` | onnxruntime-web 1.31.0-dev.20260914-8d85527a0 (webgpu), onnxruntime-common (no version) | transformers@4.3.2/, onnxruntime-web@1.31…/, onnxruntime-common/+esm | onnxruntime-web@1.31…/ (wasm), huggingface.co, *.hf.co |
| `@mlc-ai/web-llm@0.2.89/+esm` | nothing | web-llm@0.2.89/ | huggingface.co, *.hf.co, raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/ |
| `kokoro-js@1.2.1/+esm` | transformers 3.5.1 → onnxruntime-web 1.22.0-dev.20250409-89f8206ba4, onnxruntime-common; phonemizer 1.2.1 | kokoro-js@1.2.1/, transformers@3.5.1/, onnxruntime-web@1.22…/, phonemizer@1.2.1/, onnxruntime-common/+esm | transformers@3.5.1/ (wasm), onnxruntime-web@1.22…/, huggingface.co, *.hf.co |

One path still floats: both transformers bundles import `onnxruntime-common/+esm` without a version, so that exact path is
admitted and what it serves follows the package's latest release. **A runtime bump re-measures these paths**
(`engineering/gotchas/docs-site.md`); `csp.test.mjs` fails when an import URL in the code is not a key of the table.
Self-hosting the three, so `script-src` names no CDN at all, is `followups.d/3581-p2-self-host-on-device-runtimes.md`,
with the sizes measured (web-llm alone is 6.0 MB of JavaScript, 2.1 MB gzipped). Cadenza and Suono reach the same
voice code, so they would get the policy too; they are held by name (`HELD_ROUTES`) until a change drives their voices
under it.

The Studio's direct providers (`ai/direct-providers.js`) call `api.openai.com` and `api.anthropic.com` on the visitor's
key; both join `connect-src`. Nine other origins the classifier had never seen on this page are links, schema names or
placeholders (`LINK_ONLY_ORIGINS`).

## 5. Found by driving the exports: `connect-src data: blob:`

The first e2e run under the policy found what no scan would: the editable PowerPoint reads each slide's capture back
with `fetch` on its `data:` URL, the policy refused it, and every slide quietly became one picture with no embedded
font. `connect-src` now admits `data:` and `blob:`, on every page: both are payloads already in the document and reach
no network.

## 6. Pictures from other sites: the sealed picture frame (the owner's ruling)

The Reading view draws a deck's web pictures in the Studio's own page, and every preview frame inherits the page's
`img-src`, so under this policy a web picture the author consented to stayed blocked (the follow-up's STUDIO IMAGES
limit). The owner ruled on 2026-12-11 (#3581, relay comment 7620773332: "i want now new infrastructure and i want things
to be safe", then "Image import: Yes, hidden frame"): the Studio's `img-src` stays strict, nothing new is hosted, and a
picture from another site is IMPORTED once through a sealed frame.

- **The frame** (`lib/packages/image-fetch-shell.mjs`, served as `lattice-image-fetch.html` beside the runtime) is
  zero-size and `sandbox="allow-scripts"`, so it runs in an opaque origin: no storage, no cookies, no reach into the
  Studio, and no token. Its own policy runs one script, by hash, and admits no picture, style, font, frame or form;
  `connect-src` names any https site because a deck may name any site, and the script admits only the origins the
  page sends with each request. It fetches with CORS, no credentials and no referrer, refuses a non-image and anything
  over 8 MB, refuses a GIF, proves the bytes decode, and posts the ORIGINAL bytes (no re-encode: the owner's call, 2026-12-12, one picture policy rather than a second encoder in front of it; the Library importer cuts metadata with lastra's keep-list cleaner, so no metadata or polyglot payload survives, and exports apply `lib/core/image-policy.js`)
  to the site's origin alone. It acts only in an opaque frame, and only on its parent's message from the site's origin.
- **Not a worker.** A `blob:` worker inherits the page's policy, and a worker loaded from the site's URL runs in the
  site's origin, beside the token the Drive sign-in will hold.
- **The page's side** (`docs/src/lib/web-image-fetch.ts`) opens the frame on the first request and closes it after
  30 s of quiet.
- **The Studio's strip** (`WebImagesNotice.tsx`) offers "Import them". Each picture lands in the Library through the
  usual importer, tagged with the address it came from (`MediaRecord.webSource`, carried by backups), and the deck is
  rewritten to `asset:<name>` as one undoable step (`web-image-import.ts`). From then on the deck contacts no site. The
  per-deck consent is still recorded, because a diagram's link is not a picture to import: it draws once its site is
  allowed and fetches nothing until clicked.
- **Where the site does not share its pictures** (no CORS), nothing in a page can read them without a server in
  between, so the author is told to download each one and drop it into the Library. A video, an audio clip or a
  stylesheet background is named the same way: `asset:` resolves in a picture and an inline style, not in those.
- **The Webpage export's "Embed pictures from other sites"** fetches another site's picture through the same frame
  (`framedFetch`, injected into `browserFetchDataUri`), so the export's file carries the original picture, cleaned and sized by the deck's `images:` policy like any other. That changes
  the bytes an opted-in export embeds, which goes into the owner's export sign-off.

**What the adversarial review found** (the slice's checker, resumed on the frame at the owner's request, 2026-12-11):

- **Held, demonstrated in Chromium, WebKit and Gecko.** A sandboxed frame reads `self.origin` as `"null"` and
  `location.origin` as the URL's origin. A hostile page on another origin that framed the shell got no hello, no
  answer and no fetch. The Studio's own page got `not-allowed` for an origin it did not name.
- **Fixed: a decompression bomb.** A 420 KB PNG declaring 12000×12000 decoded and came back (Chromium,
  Gecko); the page would then decode it again. The frame now reads the size from the picture's header
  (`pictureSize`: PNG, JPEG, GIF, WebP) and refuses anything past 16,384 px a side or 40 megapixels, or a format it
  cannot measure, BEFORE it decodes; the page holds the same line on the answer.
- **Fixed: the rewrite replaced substrings.** `x.png` also rewrote `x.png?v=2` and mentions in prose. It now replaces
  an address only where it stands whole as a reference: `(…)`, a quoted attribute, `url(…)`.
- **Accepted, and said here: the export follows redirects.** With "Embed pictures from other sites" on, a picture's
  address may redirect to another site, which the frame follows (no credentials, CORS required). That switch is
  consent to other sites in general; the import itself refuses every redirect.
- **Confirmed: `connect-src https:` only.** An `http:` fetch from the https site is mixed content, refused in all three
  engines; naming `http:` would only have let a deck aim the visitor's browser at their own loopback services. Only the
  e2e build adds it (`sync:playground -- --allow-http`; `LATTICE_E2E_HTTP_FETCH=1` from a shell still works), for its
  plain-http stand-in sites.

`csp.mjs` `PAGE_SOURCES` stays the one place a page-wide source would go; nothing uses it yet. **As built in storage
slice 5 (#4035):** the Drive sign-in's Google host did not need it. The sign-in code names `accounts.google.com`, so
`ORIGIN_DIRECTIVES` gives `/studio/` `script-src https://accounts.google.com` and nothing else. `www.googleapis.com` is
link-only on the page (it appears there only in the `drive.file` scope name); the Drive calls run in the token worker,
which the page policy does not govern. `connect-src` and `img-src` stay as this note set them.

## 7. What was not checked

- web-llm generating on a real GPU (SwiftShader has no f16); its hosts were all reached before the shader failed.
- A visitor outside the US: the `*.hf.co` source covers the regional host, unmeasured.
- The sealed frame against a real third-party site: the e2e stands one in on a loopback origin, with and without CORS.
- iOS Safari on a device: `webkit-phone` is Linux WebKit (UNVERIFIED on iOS, HARD RULE #23).
- Offline: the follow-up's OFFLINE part is out of this slice's scope.

## 8. Live's relays (2026-12-14, the owner's ruling)

**What broke.** This policy shipped on 2026-12-12 with no `wss:` source, and Live stopped connecting anyone. Live finds
peers through Trystero's Nostr strategy, which announces on public relays over WebSockets. Measured on lattice.style
and on a local build of `main`: `tools/live-session-check.mjs` started a session as the host, and the guest never
reached the lobby (`#live-lobby-name`, 60 s). In Chromium, all 5 relay sockets raised a `securitypolicyviolation`
(`connect-src`); with the policy stripped from the same page, 4 of the 5 opened. Nothing failed in CI, for two
reasons:

- The build's origin scan read only `https://` literals. Trystero writes its relays as `"wss://" + host` and derives 5
  of its 29 by the app id, so no scan could have named them.
- Every Live e2e answers the page's sockets with Playwright's `routeWebSocket`, which replaces the page's `WebSocket`
  inside the page. No real socket is constructed, so the policy is never consulted.

A third defect sat under them: `trystero.ts` passed `relayUrls`, which Trystero 0.26 ignores (it reads
`relayConfig.urls`), so no relay list we passed ever took effect.

**The ruling.** Four options went to the owner: list Trystero's 5 derived relays, pin a set we choose, list all 29,
or run our own. The owner chose to pin a set we choose (command center, 2026-12-14). Allowing all of `wss:` was ruled
out before the question: it would let any script reach any socket server. One list,
`docs/src/components/studio/live/live-relays.js`, now feeds both sides: the Studio passes it to Tavola, which hands it
to Trystero as `relayConfig.urls`, and `csp.mjs` reads it into `SOCKET_ORIGINS`, which go into `connect-src` on exactly
the pages whose code names them (today `/studio/`). The scan now reads `wss://` too, and a socket origin that is not
on the list fails the build.

**Why each entry may be there (#22).** Each relay is a Nostr relay run by a third party. It sees the encrypted offers
that start a session (AES-GCM under the link's secret; the deck, chat and audio go browser to browser over WebRTC) and
the IP address of each browser that announces. It cannot read a deck, join a room or learn the link. The policy does
not let any of them serve code: they are in `connect-src` only. Trystero announces on all five and needs one to answer.

| Relay | Node, 20 rounds | Browser, 20 rounds | Delivery, median (Node) | Picked |
|---|---|---|---|---|
| relay.primal.net | 20/20 | 20/20 | 286 ms | yes |
| relay.snort.social | 19/20 | 20/20 | 242 ms | yes |
| offchain.pub | 20/20 | 20/20 | 219 ms | yes |
| relay.piazza.today | 20/20 | 20/20 | 253 ms | yes (also one of Trystero's 5) |
| relay.hackshed.dev | 20/20 | 20/20 | 226 ms | yes (also one of Trystero's 5) |
| nostr.mom | 6/20 | 10/20 | 252 ms | no: timed out in half the rounds or more |
| relay.routstr.com | 15/20 | 8/20 | 489 ms (p90 4.7 s) | no: one of Trystero's 5, dropped events |
| relay.degmods.com | 15/20 | 9/20 | 358 ms | no: one of Trystero's 5, dropped events |
| nos.lol | 8/20 | 8/20 | 281 ms | no: timed out in most rounds |
| relay.damus.io | 2/20 | 7/20 | 334 ms | no: HTTP 503 in most rounds |
| relay.nostr.band | 0/20 | 0/20 | — | no: never answered |

A round passes when the relay delivers one of Trystero's own ephemeral signed events (`createEvent`) from one socket to
a subscription on a second. The rounds ran a minute apart: the browser column with `tools/live-relay-check.mjs` in a
real Chromium, 2026-12-14 00:50–01:12 UTC; the Node column with the same steps from Node and the `ws` package, an
earlier version of that script not kept in the tree, 00:38–01:00 UTC. The browser column is the one to trust: Live
runs in a browser, and damus answered Node with HTTP 503 more often than it refused the browser. relay.bullishbounty.com, the fifth of Trystero's derived
set, was dropped before the run: it never opened a socket in the policy check above.

**What it costs.** We now own the list's health. A relay that closes makes Live slower to connect, not broken, while
one of the five answers. Re-run the check before changing the list, update this table, and treat the change as a
policy change: the e2e below, which runs on every pull request, fails if the Studio and the policy disagree.

**Tests.** `docs/e2e/live-relays-policy.spec.ts` (`@smoke`, so every pull request runs it) starts a session on the built Studio with real sockets (no
`routeWebSocket`, the context's proxy a closed port so no relay is reached) and holds two things: the page opens
exactly the pinned relays, and the policy refuses none. Red on `main`: the page opened Trystero's own five. Red with
the list pinned but left out of `connect-src`: 5 of 5 refused. `docs/scripts/csp.test.mjs` holds `SOCKET_ORIGINS` to
the list, the scan to `wss://`, and an unlisted socket origin to a build failure.

**The real session (#23).** `tools/live-session-check.mjs`, two headless Chromium processes over the public relays:

- On this branch's deployed preview (Cloudflare Pages, the host production uses): the guest reached the lobby 6.9 s
  after opening the link, was admitted, and both sides saw each other's edits, undo, Compose, chat, audio and roster; a
  second guest joined.
- On this branch's `npm run build`, served locally: the same, with the lobby at 4.2 s. A guest that reloads rejoined
  without knocking in a debug copy of the script that let the reloaded host's guest back in by hand first (below).
- In Playwright's WebKit 27.2 and Firefox 159 on the deployed preview, a host started a session: each engine opened a
  socket to all five pinned relays, and the policy refused none. The same steps on lattice.style (the old policy) were
  refused in both engines (`wss://relay.piazza.today`, `connect-src`), and the host never went live.

The script had drifted (it typed into the Markdown editor, and the Studio now opens in Compose), fixed here. It then
stops at a Live defect the outage had hidden: after the HOST reloads, a member is not let back in on their own but
waits to be admitted, and the heir step after it never shows. The same happens on the dev server, which carries no
policy, so it is not this change: reported to the command center. Fixed in #4179: the host sealed a new admission on
a one-second debounce, so a reload in that second resumed from the save made at the session's start, with no rejoin
tokens and the term from before the heir's cert.

**Not checked.** The measurements come from one cloud sandbox, through its proxy, over about half an hour; damus and
nos.lol may fail there and work elsewhere (rate limits on shared cloud addresses are common), and a relay's uptime over
a month is not measured. Safari on a real iPhone or iPad, and a full two-person session in WebKit or Firefox, were not
run: those engines were checked for the sockets and the policy only, and their Live e2e stands in for sockets, so it
never consults the policy (#23).

