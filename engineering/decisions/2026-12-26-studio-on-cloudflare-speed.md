---
status: in-progress
summary: >
  Did moving the Studio from GitHub Pages to Cloudflare Pages (#4552) make it faster? Measured live, both hosts alternated
  in one session, Lighthouse 13.6 mobile as in 2026-12-19-studio-lighthouse.md: a cold first visit paints sooner on
  Cloudflare (LCP 3.02 to 1.85 s, perf 55 to 65, medians of 5, lower in all 5 pairs); TBT, CLS, TTFB and bytes do not
  move; a repeat visit with the service worker is the same on both. Cloudflare's default cache sent the hashed build
  files max-age=14400, must-revalidate, so a visitor without the worker who returns after 4 hours revalidated 245 of
  them (+2.5 s LCP in a throttled harness). #4562 marks them immutable: 0 revalidations at +5 hours on the PR preview.
---

# The Studio on Cloudflare Pages: faster, and the cache fix (2026-12-26)

The owner asked whether the Studio got faster when it moved to https://feybon.studio (#4552), whether we measured it, and
whether caching and CDN practice are in place. The "before" was `2026-12-19-studio-lighthouse.md`, lab Lighthouse on
GitHub Pages. GitHub Pages still serves the same Studio at https://feybon.com/studio/, so this note measures both hosts
live, alternated, in one session. That is a fairer comparison than a week-old number from a different machine load.

## How it was measured

- **Surfaces:** `https://feybon.com/studio/` (GitHub Pages, `max-age=600` on everything) and `https://feybon.studio/`
  (Cloudflare Pages project `feybon-studio`, deployed from `main` at `a3b62ab4`, the same build). For the fix, the PR
  preview `https://fix-studio-immutable-cache.feybon-docs.pages.dev/studio/` (Cloudflare Pages, #4562's head `5b5a4b51`).
- **Lighthouse:** 13.6.0 from `docs/node_modules` with `docs/lighthouserc.mobile.cjs`'s settings (390x844, 4x CPU,
  150 ms RTT, 1.6 Mbps, simulated), Chromium from `CHROME_PATH`, 5 rounds, hosts alternated and the order flipped each
  round. Cold: a fresh profile. Repeat (warm): one priming load, then a measured load with `disableStorageReset`, so the
  service worker is live. Script: [`lh-live.mjs`](2026-12-26-studio-on-cloudflare-speed/lh-live.mjs); every run's
  numbers: [`lighthouse-runs.jsonl`](2026-12-26-studio-on-cloudflare-speed/lighthouse-runs.jsonl).
- **The network path:** the cloud sandbox reaches the internet through an HTTPS proxy that re-terminates TLS. Both hosts
  go through it the same way, so the comparison stands, but TTFB includes the proxy, HTTP/3 is never used, and a real
  visitor's numbers will differ.
- **Machine:** noisy. Lighthouse `benchmarkIndex` ran from 1,148 to 1,914 (2,084 to 2,255 on 2026-12-19), so TBT is
  slower than the earlier note's and does not separate the hosts.

## Cold first visit (what Lighthouse reports)

Medians of 5:

| Host | Perf | FCP | LCP | TBT | CLS | SI | TTFB | Transfer |
|---|---|---|---|---|---|---|---|---|
| GitHub Pages, `feybon.com/studio/` | 55 | 2.94 s | 3.02 s | 3,249 ms | 0 | 5.9 s | 137 ms | 1,977 KiB |
| Cloudflare Pages, `feybon.studio/` | 65 | 1.85 s | 1.85 s | 2,999 ms | 0 | 5.5 s | 166 ms | 1,918 KiB |

- **LCP is lower on Cloudflare in all 5 pairs:** 1.38 to 1.88 s against 2.58 to 7.74 s. That is the win, and it is
  most of the 10 points. Why is not isolated here. Two differences on the wire are candidates: Cloudflare sends 177 of the page's modulepreloads as a
  `Link` response header (GitHub Pages sends none), and it sends Brotli where GitHub Pages sends gzip.
- **TBT, CLS, TTFB and bytes do not move.** TBT is CPU work on the page and stays the Studio's main cost (the earlier
  note's plan S2 to S5). TTFB is within the proxy's noise: 95 to 161 ms on GitHub, 113 to 247 ms on Cloudflare. Brotli
  saves about 3% of the transfer.

## Repeat visit with the service worker

Medians of 5, Lighthouse, same settings:

| Host | Perf | LCP | TBT | Transfer |
|---|---|---|---|---|
| GitHub Pages | 71 | 0.81 s | 2,293 ms | 0 KiB |
| Cloudflare Pages | 70 | 0.85 s | 2,956 ms | 0 KiB |

The same on both: the worker serves every hashed file cache-first (`docs/public/sw.js`), so the host's headers play no
part. Most return visits are this case.

## Repeat visit without the worker: the cache fix

A visitor without the worker (the visit that installs it, a browser that evicted it, a private window) is served by
the HTTP cache alone, and there the host's headers decide. Measured on 2026-12-26 before the fix:

| File | GitHub Pages | Cloudflare Pages (default) | Right |
|---|---|---|---|
| `/_astro/*` (hashed) | `max-age=600` | `public, max-age=14400, must-revalidate` | `public, max-age=31536000, immutable` |
| `/playground/v/<hash>/` runtime, hljs, KaTeX, plans | `max-age=600` | the same default | `immutable` |
| HTML, web manifest | `max-age=600` | `public, max-age=0, must-revalidate` | as Cloudflare |
| `/sw.js` | `max-age=600` | `public, max-age=14400, must-revalidate` | `no-cache` |

Brotli, HTTP/2 and HTTP/3 (`alt-svc: h3`) were already on.

**What 4 hours costs.** To see a return 5 hours later without waiting 5 hours, the harness primes a profile, closes
Chrome, and relaunches it on the same profile with the clock of Chrome's network service (which owns the HTTP cache)
moved forward by libfaketime: `--utility-cmd-prefix='env LD_PRELOAD=libfaketime.so.1 FAKETIME=+5h'`. The worker is
blocked. The shim itself slows the network service (a +0 shift alone took LCP from 1.2 s to about 9 to 10 s), so each
+5 h load is compared with a +0 load through the same shim, never with a plain one.

Requests that left the browser's caches, one run each, unthrottled
([`count-requests.mjs`](2026-12-26-studio-on-cloudflare-speed/count-requests.mjs),
[`request-counts.jsonl`](2026-12-26-studio-on-cloudflare-speed/request-counts.jsonl)):

| Host | +0 | +5 hours | Of those, `/_astro/` |
|---|---|---|---|
| `feybon.studio`, Cloudflare's default | 13 | 251 | 245 |
| PR preview, #4562's `_headers` | 7 | 4 | 0 |

Time, throttled (150 ms RTT, 1.6 Mbps, 4x CPU, 390x844), medians of 5, alternated
([`repeat.mjs`](2026-12-26-studio-on-cloudflare-speed/repeat.mjs),
[`repeat-after.jsonl`](2026-12-26-studio-on-cloudflare-speed/repeat-after.jsonl)):

| Host | LCP +0 | LCP +5 h | Load +0 | Load +5 h |
|---|---|---|---|---|
| `feybon.studio`, default | 9.06 s | 11.58 s | 12.19 s | 14.26 s |
| PR preview, fixed | 10.30 s | 10.72 s | 13.12 s | 13.29 s |

The default costs about 2.5 s of LCP and 2 s of load on that return; the fix leaves +5 h within noise of +0. The seconds
are this harness's (proxy, shim, DevTools throttling) and only the difference is meaningful; the counts are exact.
GitHub Pages' 10-minute cache does the same after 10 minutes: 325 requests left the cache at +5 h
([`repeat-before.jsonl`](2026-12-26-studio-on-cloudflare-speed/repeat-before.jsonl)). The `onNetwork` counts in both
`repeat-*.jsonl` files include about 90 memory-cache hits a load, a bug fixed after the runs and the same in every arm,
and their byte and 304 fields read near zero: read only the timings there, and take counts from `request-counts.jsonl`
(one run per arm, which is enough: a count does not vary with load the way a time does).

## The fix (#4562)

`docs/public/_headers`, which Cloudflare reads for the PR previews and, through `docs/scripts/stage-studio-origin.mjs`,
for feybon.studio:

- `public, max-age=31536000, immutable` on `/_astro/*`, on the top-level files of `/playground/v/:hash/` and on its
  hashed folders. Not on `newcomer/`, `studio-newcomer/` or `home-bake/`: those are baked into the folder after the hash
  is taken and can change under one URL.
- `no-cache` on `/sw.js`. The browser's update check already skips the HTTP cache (`PwaHead.astro` registers the worker
  with `updateViaCache: 'none'`), so this covers only other fetches of the file.
- Two guards. A unit test fails if any path matches two Cache-Control rules (Cloudflare joins both values with a comma,
  which could put `immutable` beside `no-cache`) or if a baked folder, a page or the manifest is frozen. And the docs build
  ends with `stage-studio-origin.mjs --check-frozen` (staging for feybon.studio runs the same check), so neither a preview
  nor feybon.studio deploys a frozen file its URL hash may not cover. A frozen file is one under `immutable` or a max-age
  of a day or more. For a playground file the check is exact: it must equal, byte for byte, the hash's input in
  `docs/public/`. For an `/_astro/` file it checks the shape of the name only (8 hash characters, or `ec.` and 5): it
  catches a plain `module.js`, but it cannot recompute Vite's hash.

**Why `immutable` is safe, and how to undo it.** Every frozen URL changes when its bytes change, so a deploy never needs
an old copy evicted. The one risk is a frozen file whose bytes change under the same URL. For the playground folder the
build refuses that outright; for `/_astro/` it rests on Vite naming every output by its content hash, which the build
checks by name shape only. No build step rewrites an `/_astro/` file today (the code review checked every post-build
writer). If it ever happened, browsers that cached the file keep it for up to a year and no header change
reaches them; the cure is to change the URL (rebuild with a new hash), not the header.

Live on the preview after deploy: HTML and the manifest `max-age=0, must-revalidate`, `/sw.js` `no-cache`, `/_astro/`,
the runtime, `esm/`, `hljs/`, `plans/` and fonts `immutable`, `newcomer/`, `studio-newcomer/` and `home-bake/` files
`max-age=0`. The Studio boots there with no console errors, the worker activates and controls the page, and an offline
reload draws the Studio and its first slide.

## Not measured

- feybon.studio itself with the fix: that waits for the merge and the publish workflow (the card's post-merge step).
- A real phone, a real network without the sandbox proxy, HTTP/3, and Cloudflare's edge from another region.
- Why Cloudflare's cold LCP is lower (Early Hints, Brotli or the request graph): not isolated.
- `feybon.com/studio/` on GitHub Pages is out of scope here (the owner has not decided its future); its 10-minute cache
  behaves like the default above, only sooner.
