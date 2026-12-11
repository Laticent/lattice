---
origin: 3277
priority: P1
recorded: 2026-11-17
area: website
severity: medium
swimlane: engineering/decisions/2026-11-17-site-discovery.md §2
deferred: large — two changes left: the voice demos driven under the policy, and a sandbox that opens offline (the owner accepted that gap for #3307 on 2026-11-21 and 2026-11-22, on the condition that the visitor is told; see OFFLINE). The Studio's slice (#3581 C, engineering/decisions/2026-12-11-studio-csp.md) closed FRAME, EVAL and the Studio's NETWORK
source: https://github.com/Laticent/lattice/pull/3277
---

# CSP: the voice demos, and the sandbox offline

why now   — the Studio's slice (#3581 C, engineering/decisions/2026-12-11-studio-csp.md) put the
            strict policy on 217 of 219 routes: /studio/, /proto/chat-figures/ and /libraries/calco/
            joined. The export player opens through a frame shell (lib/export/player-frame-shell.mjs),
            the glyph subsetter runs in a same-origin worker (EVAL: the composed PDF was a third user),
            and the on-device runtimes are pinned, with the package paths they reach measured and named
            (csp.mjs IMPORTED_RUNTIMES; esm.run left OPEN_ORIGINS).
            Two routes are held back by name (csp.mjs HELD_ROUTES), and one gap is accepted:
            VOICE (/libraries/cadenza/, /libraries/suono/): they reach the same voice runtime as the
            Studio, so the policy would name its hosts, but no test drives their voices under it.
            OFFLINE (every policy page that opens a draw frame): the frame loads the sandbox shell, a
            navigation the service worker does not answer for a sandboxed frame. Firefox loads it
            from its HTTP cache once the page was seen online; Chrome 153 does not load it offline at
            all, even served immutable (measured 2026-11-22 against main, which drew it). The owner
            accepted the gap for #3307 on condition the visitor is told. draw-host.ts fails a shell
            with no hello in 2 s offline: in Firefox, Mermaid then draws from the page's own copy;
            function-plot, whose fallback the policy refuses (it compiles code), shows "Offline,
            this browser can't open this diagram. Reconnect to draw it." (Mermaid offline in Chrome
            153 fails on main too.) Not covered: a network that is connected but reaches nothing
            (navigator.onLine stays true), where the old 30 s wait applies. Pages without a policy
            keep srcdoc and are unaffected.
where     — docs/src/playground/voice-model.js and kokoro-worker.js, the two demos' pages (voice);
            docs/src/lib/code-packages/draw-host.ts, lib/packages/sandbox-shell.mjs (offline).
done when — VOICE: e2e/site-csp.spec.ts drives each demo's on-device voice and its cloud voice
            under the policy with no refusal, and their HELD_ROUTES entries go (MIN_POLICY_PAGES 219).
            OFFLINE: a function-plot frame opens offline in Chrome and Firefox (the sandbox needs no
            navigation, or one the browser serves offline), and OFFLINE_SHELL_MESSAGE goes.
known     — the limits the review lenses found, each for the stage that meets it:
limits      STUDIO IMAGES: a static policy fixes img-src when the page loads, and every preview
            frame inherits it; the Reading view draws a deck's consented web images in the Studio's
            own page. So a consented web image stays blocked on /studio/ under this policy. With the
            owner (2026-12-11-studio-csp.md §6); the answer lands in csp.mjs PAGE_SOURCES.
            SCRIPT HOSTS: closed for the Studio: the runtimes are pinned and admitted by package
            path (csp.mjs IMPORTED_RUNTIMES); one path floats (onnxruntime-common, no version).
            Self-hosting them is followups.d/3581-p2-self-host-on-device-runtimes.md.
            HF REGIONS: the runtimes' weights come from a Hugging Face CDN host chosen by region;
            the policy names *.hf.co, and only us.aws.cdn.hf.co was measured.
            FIREFOX ORIGINS: Gecko does not match a service worker's 'self' (csp.mjs selfOrigins), so
            the policy names its origins. A build names the canonical site, the PR-preview wildcard
            when GITHUB_HEAD_REF is set, and --self-origin; any other host the same build is served
            from (another alias, a local port) loads no fonts in Firefox until it is named.
            RUNNER DEADLINE: the code-package runner's ready deadline now includes the shell's
            network load, so a slow first load can spend part of it.
            SHELL PATH: the code-package runner's shell is driven by unit tests and by direct probes
            in all three engines, not by an e2e test through the Studio's package consent.
evidence  — `node docs/scripts/csp.mjs --check` prints the held routes and why; the Studio's
            measurements are in engineering/decisions/2026-12-11-studio-csp.md §2 and §4.
verify    — `npm run build`, then `npx playwright test e2e/site-csp.spec.ts` on the six projects
            (desktop, tablet, mobile, webkit-phone, webkit-tablet, gecko).
