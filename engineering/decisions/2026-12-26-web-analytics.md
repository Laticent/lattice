---
status: in-progress
summary: >
  Cloudflare Web Analytics counts page loads on feybon.com and feybon.studio. One inline loader in every built page
  starts Cloudflare's beacon, pinned by version and SRI, only on those two hostnames, never in an automated browser,
  with `spa: false`; the CSP admits that one file and its report origin. Before this the Studio's CSP refused the beacon
  Cloudflare Pages injected, so the Studio counted nothing.
---

# Page counts on feybon.com and feybon.studio (Cloudflare Web Analytics)

Code: `docs/scripts/web-analytics.mjs` (the loader and the step), `BEACONS` in
`docs/scripts/csp.mjs` (the policy). Public text: `docs/src/content/docs/privacy.md` §Page counts and `faq.md`.

## 1. The ask

The owner, through the command center, 2026-12-26: "turn it on for all four domains…", then "all three domains i
mean", then, on the plan below, "okay. i'm aligned". The owner's main goal is to see which docs pages people read.
This takes up the alternative in `2026-12-04-docs-reader-audit.md` §8 decision 7: "add privacy-safe page counts,
and say so on the Privacy page."

The agreed plan:

1. Cloudflare Web Analytics on feybon.com (the docs site) and feybon.studio (the Studio). feybon.org only redirects,
   so it needs no code.
2. The CSP admits only `static.cloudflareinsights.com` in `script-src` and `cloudflareinsights.com` in
   `connect-src`. Nothing broader.
3. The Studio never puts a deck name or a key in a URL path, because the beacon sends the path.
4. No double counting.

## 2. What was measured (2026-12-26)

- **feybon.com is served by GitHub Pages, DNS-only,** so Cloudflare cannot inject anything there. Its Web Analytics
  site (left from the proxied era, `auto_install` on) needs the manual snippet, with its token.
- **feybon.studio already gets a beacon from Cloudflare Pages** (Pages Web Analytics on the `feybon-studio` project).
  A browser-like request for `/` and `/offline/` returns
  `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/vce…" data-cf-beacon='{…,"token":"897da367…","spa":2}'>`.
  The Studio page's CSP did not admit that host, so **the Studio has counted nothing** since its policy shipped. The
  engine's frame files under `playground/v/<hash>/` get the injected tag too (their extensionless addresses, after the
  `.html` 308); each carries its own policy, and none is a page the Studio opens as a document.
- **What the beacon sends** (`beacon.min.js`, `versions.js` 2026.10.1, read 2026-12-26). The page's `location` and
  `referrer` go through one function that clears `hash`, `search`, `username` and `password`. The rest does not: load
  timings and the JS heap sizes; `bi`, the browser engine, its version and the system version; and the web-vitals attribution, which holds
  the largest paint's resource address in full (`lcp.url`) and CSS selectors of the elements behind the largest paint,
  the worst layout shift and the slowest interaction. LCP is measured per document, and slides draw in `srcdoc` frames,
  so a deck's picture is not the Studio's largest paint. No cookie, no local or session storage.
- **The pinned file.** The versioned URL Pages injects, `/beacon.min.js/vce701823e…`, serves the same 31,853 bytes as
  the floating `/beacon.min.js`, with `access-control-allow-origin: *`, so SRI can check it. Pages publishes its
  SHA-512 in the injected tag.
- **Our own live checks hit production.** `.github/workflows/live-check.yml` runs headless Chromium against both
  origins after every deploy and daily, loading the Studio about four times a run.
- **The beacon counts `replaceState` as a page view** unless `spa` is off. With `spa` on (`true` or the injected `2`),
  Chromium takes the Navigation API path: every same-document navigation to a different URL, `replaceState`
  included, starts a new page view. The Studio writes `?deck=` on every deck switch (`studio-store.ts` `setUrlDeck`)
  and the Playground writes its query on every slide walked (`PlaygroundApp.tsx`). The docs site has no client-side
  router (no `ClientRouter`), so every real page view is a full load.
- **The Studio keeps personal values out of paths.** Every `pushState`/`replaceState` in `docs/src` keeps
  `location.pathname` and changes only the query or the hash: the deck id rides in `?deck=`, the OAuth `?code=` is
  scrubbed (`mastro.ts`), a gift key and a `#live=` link are fragments, scrubbed once read. The site is static, so its
  paths are its built pages. Nothing to fix.
- **The desktop app ships this same build** (`desktop/src-tauri/tauri.conf.json` `frontendDist: ../../docs/dist`), and
  so do the PR previews (Cloudflare Pages, `*.feybon-docs.pages.dev`).

## 3. The design

- **One loader, gated by hostname at run time.** A post-build step writes one inline script at the end of every
  page's `<head>` (every page outside `_astro/` and `playground/v/`, minus redirect stubs). It starts the beacon only
  when `location.hostname` is exactly `feybon.com` or `feybon.studio`, with that site's token. The desktop app, the
  previews, local and e2e builds run it and do nothing. A build-time switch would have needed a new CI step per deploy
  and a second build shape; this keeps one build and one CSP hash.
- **Not in an automated browser.** `navigator.webdriver` skips our own live checks and any other driven browser; the
  Studio already reads it the same way (`StudioShell.tsx`, the welcome tour).
- **`spa: false`.** One count per page load. Section 2 shows why the default over-counts here.
- **Pinned and checked.** A third-party script on this site needs both a pin and SRI
  (`2026-09-03-self-hosted-runtime-deps.md`: "If one is ever added back, it needs both"): it runs in the origin that
  holds the visitor's keys. The loader names the versioned file with its `integrity` and `crossorigin="anonymous"`. If
  Cloudflare ever serves other bytes there, the browser refuses the file: counting stops and nothing else changes. A
  bump re-reads what the new file sends and updates the Privacy page with it.
- **The policy admits that one file.** `script-src` gains the versioned URL itself (a path with no trailing slash
  matches that file only), `connect-src` gains `https://cloudflareinsights.com`, and only on pages that carry the
  loader. That is inside the owner's limit: the host `static.cloudflareinsights.com`, narrowed to one file.
- **No double count, whatever the Pages setting.** The pinned file is the one Pages injects, so the policy cannot tell
  the two copies apart. The beacon can: every copy merges `window.__cfBeacon` over its own config, and the first to run
  sets `load: "single"`, which makes any later copy return. The loader sets `window.__cfBeacon` in `<head>`, before any
  beacon runs: `{token, spa: false}` on a counted host, so whichever copy runs first counts once with our settings;
  `{load: "single"}` anywhere else or in an automated browser, so no copy counts. A tag check would have been wrong:
  if Pages rotates to a version the policy refuses, its refused tag stays in the page and the Studio would count
  nothing (red-team, 2026-12-26).
- **The Studio's token** is its own site's, `06e6f4cc…` (site_tag `9b612f79…`, created 2026-12-26). The first draft
  reused the token Pages injected (`897da367…`), but that token's site is not in the account's Web Analytics list, so
  the owner could not have read its counts. The Studio counted nothing before, so no history is lost.

## 4. For the owner (Cloudflare settings)

Outcome, 2026-12-26: `www.feybon.studio` now redirects (301) to `feybon.studio`, and Cloudflare no longer injects its
beacon on the Studio (the Pages project's `web_analytics_tag` is null, the zone's RUM setting is off). What follows is
the advice as written before the merge.

- **Turn off Pages Web Analytics on the `feybon-studio` project** (recommended, not required). The loader already
  makes its copy count once with our settings or not at all; turning it off saves the Studio a second download and
  keeps the beacon out of the engine's frame files.
- **feybon.com's site:** `auto_install` can stay or go; it cannot inject on a DNS-only host.
- **`www.feybon.studio` serves the Studio** with a 200 and is not counted: the match is exact, and the loader stops
  Pages' copy there too. A redirect to `feybon.studio` would count those visits and keep one storage per visitor.

## 5. What this does not do

- No cookie, no storage, no events beyond the page load, no user id.
- Nothing in the desktop app, the CLI or the npm packages.
- No visit of its own. The page-count canary (`.github/workflows/page-count-canary.yml`, approved 2026-12-26)
  checks the live loader, each page's policy, the pinned file's bytes, the report host and each site's page loads in
  the last 24 hours, after each deploy and daily, and files one rolling issue (`engineering/testing.md` §The
  page-count canary). The counts check was added after the deploy, when feybon.com's token turned out to be refused
  (404 from the report host) while every other check passed; the owner chose the read-only analytics token over a
  daily test visit.
- The 404 page counts too: its path is the address the visitor typed or followed.
