---
status: shipped
summary: A first-time Studio visitor sees the real first slide from a build-time copy, painted by the saved-slide code before the app loads. The build opens the finished Studio in headless Chrome and keeps the record the app saves itself; the page fetches that file only on a first visit.
---

# Studio: the first visit gets a saved slide too

**Date:** 2026-12-27 · **Status:** SHIPPED · Builds on `2026-12-01-studio-saved-slide-first.md`

## The problem

A returning author's last slide paints from a saved copy before the app's code loads. That note says a first visit ever
gets "no copy and start as before", so on a phone a new visitor looked at the placeholder for more than four seconds.
The newcomer bake (`2026-11-08-studio-newcomer-bake.md`) does not help until StudioShell mounts, about 3 s in.

## What ships

The first visit gets the same thing, made at build time. There is no second mechanism.

- **The copy is the Studio's own record.** `docs/scripts/bake-studio-first-slide.mjs` opens the built Studio in headless
  Chrome as a first visit, once in light and once in dark, and keeps the record the app saves. What belongs to the
  capture comes out: its origin and the slide's on-screen width (both filled in by `paintSavedSlide`) and its script nonce.
- **It is a separate file**, `studio-newcomer/<mode>.<key>.slide.json`, 32 KB gzipped, so the page's HTML stays small and a
  returning visitor downloads nothing. It is not in localStorage: a returning author
  gets their own record, or the placeholder if they left before the app saved one.
- **Its name carries a hash of both slides.** The folder's own hash does not cover them, and the service worker keeps what it
  holds from that folder for good. Without the key, a changed welcome slide could have shown in its old form after a deploy.
- **It leaves when the visitor does.** Pressing Next before the live slide arrives drops the copy at once
  (`dropStaleSavedSlide`), for a returning author's copy too, which used to stay until the live slide replaced it.
- **Its fonts are at hand.** The copy fades in once its fonts are ready. As saved, it waited 0.9 s for four font files
  queued behind the app's code. Two are the same bytes as fonts the page already preloads, so the copy names those URLs. The
  other two are cut to the characters they draw and carried inside the copy.
- **A cut font keeps the letters the Linux hinter measures by** (`HINT_LETTERS`). Without them the text sat at other heights
  wherever fonts are hinted: 1,707 pixels off on the CI runner, 0 in the sandbox, which does not hint. The build check caught
  it. The letters cost 8 KB. To see it locally, point `FONTCONFIG_FILE` at a config that sets `hintstyle` to `hintslight`.
- **The build checks the picture.** The trimmed copy and the record as saved are drawn in the same browser. More than
  0.01% of pixels off, the home bake's slack, fails the build. The browser tests compare the copy with the live slide.
- **The request starts above the stylesheets** (`FIRST_VISIT_SEED`, studio.astro). An inline script below a stylesheet waits for
  it, which cost 0.3 s. This script now holds the one first-visit gate, for the copy and for the newcomer bake.
- **It is requested by XMLHttpRequest, not `fetch`.** Firefox holds a `fetch` result back while the page is still loading:
  the file was in at 270 ms and reached the script at 929 ms, after the app had mounted. The same request by XHR arrived at 555 ms.
- **The shell's phone action bar is 49.4 px, not 49** (`preview-rect.ts` `mobileBarH`). The missing 0.4 px put the copy one
  device pixel above the live slide on a 3x phone. Under a placeholder nobody could see it.
- **The hand-off is the saved slide's**, unchanged. `paintSavedSlide` paints nothing for a link to another deck, and nothing
  once the app has mounted.

## Why this is not the July seam, nor the page-owned frame

`2026-07-21-studio-preview-one-skeleton.md` removed a build-time welcome slide for two reasons. It sat in a second
coordinate system, and its dismissal hung on a signal iOS drops. The copy sits inside the shell's own box, at the rect
the app will use, and it leaves with the shell: when the live slide has faded in (a wait of at most 1 s), when the two boxes
disagree, at the preview's full failure card, or at a 5 minute backstop (8 s for a shell with no slide on it).

On 2026-11-09 the owner declined a page-owned preview frame (option B in the newcomer bake note). This is not one: the
app still creates and owns its live frame, and the copy is a picture that is thrown away.

## Measured

Two production builds, `main` with and without this change, served side by side over HTTP/2 and alternated each
round on one machine. Chromium; the phone is emulated (390 px, 4x CPU, 80 ms, 6 Mbit/s). Medians in seconds; the last
column is the paired difference with its 95% interval.

| First visit | `main` | With the copy | Difference |
|---|---|---|---|
| Phone: slide seen (10 rounds) | 4.80 | 1.02 | −3.76 (−3.92 to −3.57) |
| Phone: live slide clear | 4.80 | 4.73 | −0.04 (−0.18 to +0.08) |
| Phone: workspace ready | 4.87 | 4.82 | −0.03 (−0.16 to +0.11) |
| Desktop: slide seen (12 rounds) | 1.25 | 0.66 | −0.73 (−1.06 to −0.53) |
| Desktop: workspace ready | 1.29 | 1.26 | +0.00 (−0.04 to +0.07) |
| Slow 4G phone, 1.6 Mbit/s, 150 ms: slide seen (12 rounds) | 11.13 | 1.88 | −9.22 (−9.56 to −9.04) |
| Slow 4G phone: workspace ready | 11.26 | 11.35 | +0.05 (−0.32 to +0.62) |

**On slow 4G the Studio may be ready about 0.3 s later**, because the copy shares a thin link with the app's code. An
earlier run of 19 pairs measured 0.3 s (0.01 to 0.69); this one cannot tell it from zero. The phone and slow 4G rows are the 32 KB copy, against `main` 1337e0a4;
the desktop rows are the 24 KB one, against 8b8526f0. The slow 4G workspace row
rests on 10 pairs: two loads were "unfinished" to the benchmark. That is a counter only it reads: 24 more pairs gave 11 on
`main` and 8 here, each with the right slide up and Next working.

A returning visitor (40-slide deck, 12 rounds, phone and desktop, timed at 35c25cc6) is unchanged: every paired difference on a cold load and
on a reload straddles zero. The slide cannot appear at the 0.7 s first hoped for: that is when the shell itself first
paints, and the copy then waits for its fonts and the 0.18 s fade.

At the hand-off at most 0.04% of pixel channels differ, and the boxes agree within 0.02 px, in light and dark at 390, 820
and 1440 px in Chromium, WebKit and Firefox.

The `seen` milestone and the corrected `workspace` milestone are in the shared test tools (#4593). The old `workspace`
waited for the shell to leave, because it found the shell's inert "Next slide" button first.

## The newcomer bake stays

With this copy in place, does the older bake (`2026-11-08-studio-newcomer-bake.md`) still earn its place? Measured by
switching off its head seed in the same build, 12 alternated rounds, paired medians with 95% intervals. Without the bake:

| | Workspace ready | Slide seen |
|---|---|---|
| Phone | 0.35 s later (0.04 to 0.46) | no difference |
| Slow 4G phone | 2.84 s later (2.48 to 3.04) | no difference |
| Desktop | 0.06 s sooner (−0.07 to 0.00) | 0.16 s sooner |

The copy is what a visitor sees first. The bake is what makes the live slide, and so the working Studio, arrive sooner on a phone.

## Where the last second goes

Emulated phone (Fast 4G, 4x CPU), medians of 16 loads, from the start of the navigation:

| At | What has happened |
|---|---|
| 0.09 s | the first byte of the page |
| 0.13 s | the copy is requested |
| 0.16 s | the page's HTML is in |
| 0.38 s | the copy is in, and waits |
| 0.62 s | the stylesheets are in and the parser reaches the slide's box |
| 0.77 s | the copy is loaded in its frame |
| 0.80 s | its fonts are in and the fade starts |
| 0.98 s | fully visible, after the 0.18 s fade the owner asked for |

The box used to arrive 0.09 s later. `DeckPreview.css` is 1 KB but sits behind an inline `<style>`, so it was requested only
after the main stylesheet had finished. `hoist-stylesheets.mjs` now announces such a sheet with a preload, on every page that
has one: 35 pages, 33 of them for this sheet and two for sheets of their own. First paint came sooner on every page timed (16
alternated rounds, emulated phone, fast 4G): home 0.03 s, Playground, an inline guide, typography and a concepts page 0.10 to 0.11 s. All paired over
14 alternated rounds: slide seen 0.09 s sooner (0.07 to 0.13), and against `main` 4.58 s became 0.94 s with the workspace no
later (−0.12 to +0.04 s).

What is left is the wait for the 52 KB main stylesheet, and **that wait also protects the copy**: nothing below a blocking
stylesheet is requested until it arrives. A build that painted on the 11 KB the opening screen uses showed the slide 0.21 s
sooner on fast 4G, and 2.9 s *later* on slow 4G (1.89 to 4.81 s, 10 alternated rounds), because the app's 177 preloads then
shared the line with the copy and its fonts. It also made a returning author's app 0.8 s later on a phone reload. It is
parked on `perf/studio-opening-css`, with its own note there. **Anyone who shrinks or unblocks this stylesheet must time a
first visit on slow 4G.** Moving the full sheet to the end of the body instead broke 5 of 10 loads; why was not
established. Tried and not worth it: dropping the monospace font's
preload (0.01 s, inside the noise).

## The editor goes before the engine

The first slide cost WebKit's editor time: 0.14 to 0.45 s at the median, over eight runs of 15 to 40 alternated rounds
(Linux, 1280 px, simulated 9 Mbps, HTTP/2). Chromium and Firefox showed no difference.

`studio-boot.ts` starts the engine as the island's code lands. If `esm/chunks.json` answers before the Studio mounts, the
engine's 50 files start at once and share the line with `ComposeView`, which then lands 0.25 s later. If it answers during
the mount, the editor's file is already in. On `main` the engine went first in 1 of 24 visits; painting the slide adds
about 60 ms of work just before the mount, and it went first in 16 of 24.

So on a first visit whose slide is up beside an editor, `paintSavedSlide` sets `data-late` and the boot leaves the engine to
the preview, which starts it as it mounts. The engine then never went first (0 of 40). The editor against `main`: +0.04 s
(95% -0.01 to +0.09) over 20 rounds, +0.07 s (+0.06 to +0.09) over 40, +0.05 s (+0.01 to +0.08) over 36, where `main`
against itself was 0.00 (-0.04 to +0.04). So a small delay, 0.05 to 0.07 s, is left in WebKit.

The shell leaves about 0.3 s later than on `main`, and the live slide takes the copy's place about 0.4 s after `main` shows
its own. The picture is the same, so the cost is an edit made straight away. From opening the page until the change is on
the slide, against `main`, 12 rounds each at 1280 px:

| Right after the editor is ready | Chromium | Firefox | WebKit |
|---|---|---|---|
| First typed letters | +0.01 (−0.03 to +0.04) | +0.05 (−0.07 to +0.12) | +0.10 (−0.01 to +0.17) |
| First change of slide | +0.07 (+0.03 to +0.14) | −0.05 (−0.30 to +0.29) | +0.04 (0.00 to +0.07) |
| Theme change | +0.18 (+0.11 to +0.22) | +0.32 (+0.06 to +0.57) | +0.05 (−0.09 to +0.38) |
| Theme change, `main` against itself | +0.07 (−0.02 to +0.10) | −0.01 (−0.11 to +0.13) | +0.02 (−0.26 to +0.34) |

No typed letter was lost (144 visits). The theme change was already later before the engine moved: +0.05 s in Chromium and
+0.27 s in Firefox.

Phones keep the early engine: their editor waits for the first slide anyway, so nothing competes. So do later visits:
their files come from the browser's cache, so there is no line to share (reasoned, not timed).

Tried and dropped: stilling the placeholder under the slide (gone in a 24-round rerun), asking for the editor's file beside
the engine's (the files still shared the line), and starting the engine only once the editor's file was in (0.6 s worse).

## The slide outlives a slow engine

The shell's backstop removed it 8 s after the app mounted, on the reasoning that a slower engine is a broken one. With a
real slide on the shell that took the slide away and put the placeholder back. An overloaded iPhone Simulator (load average
200 to 300) showed it in 4 of 6 first visits: 30 to 231 frames with neither slide. Time does not say an engine is broken; the
preview's failure card does, and it also covers a render that hangs for 30 s. So a shell with a slide waits for the live
slide or that card (or the preview's crash card), which one CSS rule uncovers at once, and it leaves when the preview does
(Foundry, the Reading view). When only the copy goes (an edit, a move to another slide) the wait ends at once, so the
bare placeholder never stands over a live slide. A font that never lands keeps the first slide, the same picture, up for
5 minutes at most. A second path to the same
sight: fonts that land after the preview's font gate gave up (1.5 s) re-fade the live slide from nothing, after the first
slide had left. In Firefox, 8 loads at once on 4 cores, that was 21 loads in 48 before and 0 in 48 now that the first
slide waits for those fonts (two alternated rounds). A render that takes over 30 s gets the
preview's failure notice, on `main` too, and so does an engine that cannot load. Until 765ce1e7 the full card then took the
first slide's place: with the engine and the newcomer bake held for 38 s, the slide was gone from 32 s to 41 s. Now that
slide stays and the card is drawn as a bar along its foot, with its words and Retry, as the owner chose for a slide already
on screen (`2026-11-28-hung-first-render-card.md`). It is CSS in `studio.astro`, tied to the shell's copy being whole:
the shell's box is cut short by the bar's height, so the app's own card shows through and takes the press, and the full
card is back the moment the copy goes (Next, an edit, light to dark). Teaching `DeckPreview` about the copy was tried first
and dropped: the bar then outlived the slide after Next, and Present showed it under an empty stage. A crashed preview still
replaces the shell. Since 2026-12-30 those rules read two attributes set from script, not `:has()`. On `:root` it made every letter
typed in Compose restyle much of the page, about 120 ms on 40 slides with the CPU slowed 4x. On the shell it made WebKit show the
first slide about 0.3 s later at phone size (`engineering/gotchas/css.md`). The backstop went from 60 s to 5 minutes, because behind the bar the slide is all there is to see.
Tests reproduce both; the Mac did not record which path cleared the slide. A returning author's saved slide had the same gap and gets the same
fix.

If the app never starts (#4651, or a script that did not load), no code of ours runs, and a real slide looks usable. After
20 s a bar along the slide's foot says the Studio is still loading and offers a reload. It is CSS and a link, so it works
when the app's scripts are what failed; one inline line keeps the address's `#` part through the reload. A slow start
meets it too: on an emulated phone at 400 kbps the app starts at 27 s and the bar shows for 7 s, at 700 kbps never. Before, the placeholder turned for good and nobody was told.

## A phone held sideways, in WebKit

WebKit draws no frame until the page has loaded or holds enough visible content: some text, or a picture past 32 px a side.
Held sideways, a phone shows the slide's box and almost no chrome, so with the app's script still on its way nothing was
drawn, the first slide included (0 animation frames in a second; upright, 21 in half a second). An invisible 64 px `<svg>` in the box is enough:
the slide is up with the app's script still held. Found in Playwright's WebKit; Mobile Safari is not checked.

## Known limits

- **A render that ends without an error and never shows its slide** leaves the first slide up for 5 minutes with no notice.
  On `main` that visitor gets a moving placeholder with no notice. An edit, or a move to another slide, ends it at once.
- The failure bar over the first slide is tested in Chromium, Firefox and WebKit on Linux, not in Mobile Safari.
- Safari and Firefox do not report the connection speed, so a visitor on a very slow link there downloads the copy too.
- **On slow 4G the live slide may come about 0.3 s later**: the copy shares a thin link with the app's code. The visitor
  sees the slide about 9 s sooner in exchange. Cutting the copy from 30 to 24 KB (32 KB since the hinter's letters) did not measurably change it: 0.31 s
  (0.18 to 1.17) before and 0.39 s (0.04 to 0.56) after, for the workspace, over the same 12 rounds.
- A `?deck=` link downloads the copy and does not paint it.
- Chromium reports a layout shift of 0.02 at 820 px and 0.08 at 1440 px on a first visit, the same as `main`: the app's
  own preview box growing under the shell, where nobody sees it.
- Not checked on a real phone.
