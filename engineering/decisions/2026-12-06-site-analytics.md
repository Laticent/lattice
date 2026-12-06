---
status: in-progress
summary: >
  The public site counts visits with Google Analytics 4 in cookieless mode: consent is denied before the tag loads and
  never asked for, so there is no banner and no cookie. An Astro integration injects the tag in the head of every page;
  it runs only on lattice.style and never on a sign-in return, because the Studio's OpenRouter sign-in comes back with
  ?code= in the URL and Google records the full address (measured: it ignores a page_location override). The
  tag's Google hosts are a new csp.mjs list, TAG_ORIGINS: every page keeps a policy, but it now admits any Google tag
  through /gtag/, so injected markup could run a Tag Manager container of its own (accepted by the owner, §5). AdSense is verification only: a meta tag on the home page and public/ads.txt, no ad script.
---

# Site analytics: Google Analytics, cookieless, on every page

*2026-12-06 · approved by the owner in this session's AskUserQuestion rounds: "GA cookieless (Recommended)", "Track them
too (Recommended)" (the Studio and the Playground), "Verify only (Recommended)" (AdSense), "One PR (Recommended)"*

## 1. Why

Lattice is early, and the owner wants to know how people use the site: which pages they read, which
features they open (the Studio, the Playground, the docs), and where they leave. Those numbers decide
what to fix and what to build next. The data is not used for advertising and is not sold. AdSense
is only verified here; showing ads is a separate decision.

## 2. What ships

- **The tag** (`docs/src/lib/analytics.es5.js`, injected by `docs/src/plugins/analytics.mjs` through
  `injectScript('head-inline', …)`, the same hook as the old-browser check). Every page gets it, and a new route gets
  it with nothing to wire.
- **The policy** (`docs/scripts/csp.mjs` `TAG_ORIGINS`). The tag loads code from `www.googletagmanager.com`, and that
  code sends to hosts no scan of ours can list (a regional `*.google-analytics.com`). `OPEN_ORIGINS` would drop the
  policy from every page, so instead the hosts are named, from Google's own GA4 list, and each page's policy is widened
  by exactly those sources (`script-src`, `connect-src`, `img-src`).
- **AdSense verification**: `<meta name="google-adsense-account">` on the home page only (the page Google checks) and
  `docs/public/ads.txt`. No ad script: showing ads would widen the policy far more and passes the home page's HTML
  ceiling, so it is its own decision.
- **The privacy page** says what Google sees (`docs/src/content/docs/privacy.md` §Analytics).

## 3. The three rules, and why

1. **Production host only.** `location.hostname === 'lattice.style'`, checked in the page. Dev, the e2e build
   (localhost) and the PR previews (`*.pages.dev`) load nothing, so no test reaches Google (HARD RULE #32) and no
   preview pollutes the numbers. Checking in the page needs no build flag and no CI change.
2. **Consent denied, never asked.** The owner wants no banner at this stage. With every consent type denied before the
   tag loads, Google sets no cookie and receives cookieless pings it models from. Some EU regulators hold that even
   cookieless pings need consent; that risk was put to the owner and accepted. Adding a banner later is one call:
   `gtag('consent', 'update', { analytics_storage: 'granted' })`.
3. **Never on a sign-in return.** The Studio's OpenRouter sign-in comes back as `/studio/?code=…` (or `?error=…`),
   and the page view fires before `mastro.ts` scrubs the code. The tag does not load on that page load at all, nor on
   the next page when the code is in its referrer: Google records the referrer too, and the Studio can leave the code
   in its URL (an exchange in flight, OpenRouter unreachable, or an `?error=`, which is never scrubbed).

The first version set `page_location` and `page_referrer` without the query instead. Measured in Chromium against the
real tag, Google ignored both: every page view, the automatic one and the ones enhanced measurement sends on a history
change, carried `dl` with the full query. Five variants (`config` with the field, `set` before `config`, both `set`
forms, and `send_page_view: false` with a manual page view) all sent the query on an automatic hit. No code-side
setting strips it, so the rule is to not load the tag where the address holds a secret.

## 4. What Google does see: the query

Every other query reaches Google: `?c=actors&view=read` on the Playground, `?lesson=…` in the Studio, and campaign
tags on an inbound link. None of the site's own query parameters but `code` and `error` holds anything private
(inventory of every `searchParams.get` in `docs/src`, 2026-12-06). The hash never reaches Google. If a later parameter
carries a secret, it joins the tag's pattern, or Google Analytics' own "Redact data → URL query parameters" setting
lists it (Admin → Data streams → the web stream), which redacts in the browser before sending.

## 5. The price: what the policy now allows

The tag cannot run without the policy letting a page load Google's script and talk to Google Analytics. Both
openings need an injection first (markup or a style that gets past the sanitizers, HARD RULE #22); neither can be
closed while the tag runs on the page:

- **Scripts: any Google tag, through `https://www.googletagmanager.com/gtag/`.** The path keeps out the host's other
  URLs (`gtm.js`), but not other tags: Google serves a whole Tag Manager container on `/gtag/js?id=GTM-…` (measured
  2026-12-06: an injected `gtag/js?id=GTM-N5LT88` loaded on `/` and `/getting-started/` in Chromium), and a policy
  never reads the query. So an injected `<script>` can load a container of the injector's own, whose tags run with
  the page's access, the OpenRouter key in `localStorage` included. A first version of this note and of `csp.mjs`
  claimed the path kept containers out; the second review disproved it.
- **Images and fetches: any `*.google-analytics.com` host.** Google picks a regional host for the pings. An injected
  style or markup could send what it reads to a Google Analytics property of the injector's own. No exact host closes
  that, because the injector can use the same host as us.

The policy still refuses every other outside host. The way to close both is to run the tag outside the page: a
sandboxed frame on an opaque origin with its own policy (the pattern `lib/packages/sandbox-shell.mjs` already uses),
which keeps the page's `script-src` and `connect-src` to our own origin. That is put to the owner, not built here.

## 6. Measured

See the PR body: built site served as `https://lattice.style` in Chromium, real Google network.
