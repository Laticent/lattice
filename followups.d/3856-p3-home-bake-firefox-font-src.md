---
origin: 3856
priority: P3
recorded: 2026-12-06
area: website
severity: low
deferred: off-path — the home bake and its frame policy are outside this PR, which adds the analytics tag; the fix needs a gecko e2e assertion of its own
swimlane: engineering/decisions/2026-12-05-home-bake.md
source: https://github.com/Laticent/lattice/pull/3856
---

# Firefox refuses the KaTeX fonts in the home page's baked slide frames

```text
  P3 · [no ticket] name the site origin in the home bake's frame policy, as subresource-csp does for Firefox
       why now   — while verifying #3856 in Firefox (Playwright gecko, the built site served as
                   https://lattice.style, service worker blocked), the home page logged three
                   font-src refusals from an about:srcdoc frame: KaTeX_Typewriter-Regular,
                   KaTeX_Math-BoldItalic and KaTeX_Math-Italic under /playground/v/<hash>/themes/fonts/,
                   refused by "font-src 'self' data:". Chromium and WebKit logged none. #3856 does not
                   touch the bake or the frame policy (found off-path; NOT checked against a main build).
       where     — the frame policy the home bake writes (docs/dist/playground/v/<hash>/home-bake/bake.json,
                   built by scripts/bake-home-slides.mjs from lib/core/subresource-csp.mjs, whose
                   `fontOrigin` names the site origin for Firefox elsewhere).
       done when — the home page loads in gecko with no font-src refusal in its frames, and a slide that
                   sets math shows the KaTeX faces, with a gecko e2e assertion that fails on the refusal.
```
