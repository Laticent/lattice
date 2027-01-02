---
status: shipped
summary: >
  A new `collage` imagery layout packs 4 to 6 mixed-aspect photos edge to edge from their real
  aspect ratios, with free-order packing by default, an `ordered` variant, trailing-code photo
  hints, full slide chrome and no page number, and hover focus plus click-to-enlarge on live
  surfaces. Spec after three design tracks, a judge and an adversarial review.
---

# `collage`: a mixed-aspect photo collage layout

Status: proposed spec, before the adversarial trio (HARD RULE #25). Nothing is built yet.

## 1. Decision

Add `collage` to the `imagery` bucket (`lib/layouts/imagery/collage/`). An author writes a bulleted list of 4 to 6 photos. The build packs them edge to edge into the space the slide leaves, from each photo's real aspect ratio. On live surfaces, hovering a photo focuses it, clicking enlarges it, and Escape or a click away puts it back where it was.

It is a **justified collage**, not staggered masonry: every tile is a rectangle and every edge is flush. `masonry` and `mood-board` ship as manifest tags so the catalog search finds it.

How it was chosen: three tracks ran the `design-competition` workflow (editorial, reuse-first, robustness-first), a fresh critic reviewed each, one fact-check pass checked the claims against the repo, and one judge scored them (Track 2 8.2, Track 1 7.6, Track 3 6.6). The owner then chose to combine them and set the points in section 2. Full candidate text is in the session record; this file is the spec.

## 2. What the owner decided

1. **Free order is the default; fixed order is a variant (`ordered`).** The packer may reorder tiles to fit. It stays deterministic: the same photos always give the same layout, so PDFs stay byte-reproducible.
2. **The slide has full chrome:** eyebrow, title, subtitle, a description paragraph (the only caption), header and footer. There are no per-photo captions. The paragraph is written above the list and prints in every export.
3. **No page number.** The collage hides it. There are no progress marks. (The owner's word "pagination" means the visible page number.)
4. **Authoring uses classes for the slide and a trailing code span for per-photo hints** (section 3).
5. **Interaction:** hover focuses, click enlarges, Escape or click-away resets.

## 3. Authoring

```markdown
<!-- _class: collage -->
<!-- _header: "Marché & Fils, Bespoke Footwear" -->
<!-- _footer: "Photography: the atelier, Milan" -->

`The atelier`

## Hand-lasted, one pair at a time.

`Six photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tan derby, apron toe](shoes/tan-derby.jpg) `hero`
- ![Black grained derby, macro](shoes/macro.jpg) `top`
- ![Wingtip brogue, hand-punched](shoes/brogue.jpg) `3:2`
- ![Suede chelsea boot](shoes/chelsea.jpg)
- ![Burnished chelsea pair](shoes/pair.jpg) `hero, bottom`
```

The order an author writes is the order on the slide: eyebrow, title, subtitle, the description paragraph, then the list of photos.

| Piece | Meaning |
|---|---|
| `` `Eyebrow` `` above the heading, `` `Subtitle` `` below it | The existing auto-detected patterns in `lib/base/base.docs.md`. |
| `_header`, `_footer` | The existing Marp directives. |
| Paragraph after the subtitle | The description (the caption) for the whole slide. It sits in the text column, is visible and prints in every export. |
| Alt text | Required. It is the screen-reader label and the label in the enlarged view. It is not drawn on the tile. |

**Slide classes** (after `collage`, any order): `ordered` keeps the written order; `fill` allows up to 8% crop to close empty space (default `tight` crops nothing and leaves a matte); `above` puts the text above the photos (default is beside); `bleed` runs the collage across the whole slide, stretched to the slide's own shape, with the header, footer and page number off and the title on a translucent card; `mirror` is the existing modifier that flips the text side.

**Per-photo hints** go in one trailing inline-code span on that list row, comma-separated: `hero` (largest tile); one focal word `top` `bottom` `left` `right` `center` (which part of the photo stays in view if cropped); a ratio like `3:2` (the shape of a remote image the build cannot measure). The collage consumes the span, so it never renders as the usual metadata pill. **All or nothing:** if any word is unknown, no hint applies, nothing is drawn for the span, and lint names the word. A hint is plain code, not a Segno `{…}` record, so the notation spec is untouched. Hints only ever select from fixed tables; author text never reaches a `style` attribute (HARD RULE #22). Parsing rules: a ratio with a zero part or a part over 1000 is rejected; when a ratio hint and a readable file disagree, **the file wins**; the CLI drops remote images unless `--allow-remote` is passed, and then the ratio hint sizes the placeholder tile (1:1 without one); two photos with the same ratio break ties by written index.

**Rules.** 4 to 6 photos; past six, split into two collages. Written order is always keyboard order and the order `<!-- _focus: item 3 -->` counts in, whatever the picture shows. A collage is **atomic**: it never splits across slides (section 5.3).

## 4. Layout

Base: Track 2 (reuse). The pure kernel `lib/core/collage-pack.js` lays out at build time and emits a flat CSS grid (`ul > li > img`, `minmax(0, Nfr)` tracks, one `grid-area` per tile), so no JavaScript lays out a PDF.

- **Aspect source.** `lib/core/image-dimensions.js` reads each photo's header. **EXIF orientation must be read there** (IFD0 tag `0x0112`, swap w/h for orientations 5 to 8); today `jpegSize` ignores it, so a rotated phone photo would be stamped with the wrong shape. The fix is shared with `image`, which has the same latent bug, so some existing rotated-JPEG slides may change. Unreadable source falls to a plain even grid and lint warns.
- **Free order (default).** Search every guillotine layout (a way to cut the box into rows and columns with straight cuts) over every ordering, by dynamic programming over subsets of the photos. Deduplicate by aspect to bound the work. Rank by empty share first, then score the best candidates with a penalty for a tile that is much smaller than the largest. Ties break on a canonical tree string, so output is deterministic. Prototype on the owner's six photos: about 1% empty, 0% cropped.
- **Ordered variant.** The same search, restricted to splits whose left part is a prefix of the written order. The same prototype measured 0% empty and a smaller smallest tile (size ratio 0.37 against 0.53 for free order).
- **DOM order.** `li` elements stay in written order; only `grid-area` places them. Tab order, ordinals and lint messages all use written order.
- **Photo limit enforced in the kernel.** The packer refuses more than 6 photos and returns the even grid. A subset search over 7 photos took 162 ms and over 8 took 4.8 s in review, so lint alone is not enough: a Playground preview re-rendering while someone pastes a seventh photo must never hang the tab. A test times 6 and 7 photos.
- **Browser path.** `image-dimensions.js` reads files with `fs` and runs only in the CLI (`feybon.js`), so the Playground, Studio and VS Code preview cannot read headers. They use the `image-adaptive.js` pattern instead: `lib/transformers/collage.js` exports `applyToDom`, which measures each photo with `naturalWidth` and `naturalHeight`, holds the section as pending with the same 4 s cap as `image`, packs **once** with the same kernel, and stamps the grid. When the CLI already stamped the grid (`--collage-ar` present), `applyToDom` trusts it and does not measure or repack. Build and browser paths use one kernel and one gap table, and a test asserts they pick the same layout for the same aspects.
- **Fit.** The grid fits the real container with container-query units, so a wrong estimate of the stage costs a little matte and can never overflow. `tight` (default) allows no crop (half a percent in one case since §12); `fill` allows up to 8%, and the focal word decides where a crop falls.
- **Gaps.** The kernel solves gutters inside the tree, so a tile spanning several tracks keeps its exact aspect.
- **Compositions.** Text beside (default) or above, and `bleed`. Prototype on six mixed photos: text beside packs at 1% empty; text above at 7% empty and smaller tiles, which is why beside is the default.
- **Chrome.** Reuse the existing slide chrome. The description paragraph is written between the subtitle and the list and renders in the text column; the build step confirms which existing body-paragraph slot it uses, and the collage does not claim a trailing-paragraph coda. The layout hides the page number by composing the existing `no-paginate` arms in `base.variants.css`, which hide both the `::after` page number and `.fey-pagination`. It does not use `silent`, which would also remove the header and footer. `image.styles.css` records that a single-class rule changed zero pixels and that a doubled class is needed; the collage copies that idiom and ships a pixel test. This overrides the plane-model principle against deleting a page number the author asked for with `paginate:`; the owner decided it. `mirror` is implemented per layout, so the collage ships its own `mirror` rule.
- **Registry position.** The collage transform runs before `focus` and `pillTag`, because both read the final `li > code` shape.
- **CSS rules.** Tokens only (#3), no margin (#20; a bare `margin: 0` reset is allowed), typography from the 12-token `--fs-*` set (#4), unlayered (#26), no typed glyphs (#29), the close control drawn as a shape.

## 5. Interaction

### 5.1 States

`IDLE → HOT(i)` on hover or keyboard focus (CSS only). `activate(i)` (click, tap, Enter or Space) goes `OPENING → OPEN`. Escape, a click on the backdrop, the drawn close button or a slide change goes `CLOSING`, a reverse animation to the tile's **live** position, then `IDLE` with focus back on tile `i`. Closing during opening reverses from the current position, with no jump.

### 5.2 Hover

Hover recedes the other tiles with opacity only (no saturation shift, so leather colors stay true). The hovered tile lifts by a bounded amount and its transform origin points at the collage interior, so an edge tile cannot spill off the slide. Recede and ring key on `:focus-visible`, so nothing sticks after a click or a lightbox close. The layout packs once and never repacks after first paint.

### 5.3 Atomic for auto-split

`lib/core/auto-split.js` splits slides one member per page on non-wide decks, and `deriveAxis` (`lib/core/split-envelope.js`) vetoes only `col` and `cell`; any other declared axis missing from the DOM falls through to the `ul`, which maps to the splittable `item`. Review reproduced this: capacity axes `tile`, `figure`, `atomic` and `none` all split a collage. **The collage declares no `capacity.axis` and no `adapt.capacity.axis`**, as `image` and `logo-wall` do, so `capacityForClass` returns null and the slide stays whole. It does not borrow `col`, which would claim the collage reads across. Capacity lint is skipped as a consequence; the `collage-count` lint rule covers the 4 to 6 limit instead. Tests run `structuralSplit` with the real `splitCapacityFrom(manifests)` on a six-photo collage at 1:1 and 4:5 and assert one slide.

### 5.4 Lightbox hosting

One host-agnostic core, `lib/core/collage-lightbox.mjs`: DOM only, no imports, **fully self-contained** so `.toString()` inlining works (`present-transport.mjs` requires every inlined export to close over nothing at module scope). It carries its own small frame-driven glide, with a handle that can reverse mid-flight; `image-adaptive.js`'s `morphFrom` closes over module constants and returns no handle, so it cannot be inlined or reversed. **No `flip-morph.js` extraction and no change to `image-adaptive.js`**, which removes a shared-code commit from the plan.

- **Playground** (same-origin `srcdoc` frame) and **Studio and Present** (slide box is `pointer-events-none`): parent-hosted, the pattern `chart-interact.js` and `video-overlay.js` already use. An in-frame overlay would be clipped to the scaled frame and would never receive clicks in Studio.
- **Exported HTML player:** the core is inlined into the player's single CSP-hashed `<script>` **only when the deck contains a collage** (a `hasCollage` gate, like `hasScene`), because `player-core.mjs` promises that a deck without the feature stays byte-identical. The player's CSP allows `img-src data:` only, so the enlarged image is the photo's already-embedded `data:` asset; no second copy is embedded. It uses a native `<dialog>` with `showModal()` (native focus trap, inert background, Escape, backdrop). **This changes exported bytes, so the QUALITY BAR sign-off applies:** render the demo deck to HTML in dark and light and send both before merge. If sign-off is refused, the fallback is stated plainly: exported HTML does not enlarge images in v1.
- **Audience window in Present** (`docs/src/components/studio/present/stage-window.js`): shows the collage with hover state mirrored from the presenter and **no lightbox in v1**. The presenter's view owns the enlarge. Stated gap.
- **VS Code Marp preview:** collage and hover only, no lightbox. A stated gap.
- **PDF, PPTX, PNG:** a clean static collage. No hover or open state reaches the slide DOM, and no animation runs in export or print.

### 5.4a Security shape (HARD RULE #22)

The parent-hosted lightbox copies frame content (the image source and the alt text) into the docs-site document. That is a fifth shape beyond the four the rule names, and `checkRuntimeMarkupSinks` scans only `lib/runtime`, `lib/plugins` and `RUNTIME_MARKUP_EXTRA_FILES`. The label is set with `textContent` only. The image source is rebuilt from an allowlist (http(s), blob, `data:image/`), as `video-overlay.js` does for its source. Both `lib/core/collage-lightbox.mjs` and `docs/src/playground/collage-host.js` are added to the census, or sanctioned with this justification in the PR.

### 5.5 Scope cut from v1

Stepping between photos, pinch zoom and digit keys moved to `followups.d/`, which shrank the Present and player key surface. v1 opened on click or tap, Enter or Space on a focused tile, and closed on Escape, click-away or the close button. Stepping, pinch zoom, wheel stepping and digit jumps have since landed (§11, #2641 P5, P6 and P2; #2635 P3).

### 5.6 Input precedence

Parent-hosted hosts lay a hit surface over the collage, because the slide box is `pointer-events-none`. Under `bleed` that surface covers the whole slide, so it discriminates tap from swipe and passes a swipe through, and **Space stays the deck's advance key unless a tile has focus**. 
While open, the lightbox listens in the capture phase and consumes Escape, arrows, Space, wheel and swipe, and traps Tab inside the dialog. When closed, a click on a tile opens it and a tap or swipe anywhere else keeps whatever the host already does. **Open question for review (Present only):** the owner asked for click to enlarge. Track 3 proposed single-tap-advances and double-tap-opens in Present. The implementer confirms each host's existing click handler before wiring and records the result; the spec default is that a tile click opens.

## 6. Export and print

Static collage by construction. `<!-- _focus: item 3 -->` already tags `.fey-focus` and `.fey-recede` on the first list through `lib/transformers/focus.js` (the list stays flat), so a presenter gets a printable focus state with no new code. `_focusStyle: pop` and `blur` scale `li.fey-focus`, so the bounded transform origin of section 5.2 applies to them too, or an edge tile spills. When no build stamp exists (export-to-Marp, an unreadable image, an expired measure cap), the section falls back to an even CSS grid, two columns for four or fewer photos and three for five or six.

## 7. Accessibility

Alt text required. The list keeps `ul` and `li` semantics and written order. The lightbox is `role="dialog"` with `aria-modal="true"`, focus moves to the close control, is trapped while open and returns to the tile that opened it, and background scroll is locked. Keyboard and screen-reader access in frame hosts uses focusable proxy buttons mounted only for the active slide, with the in-frame list `aria-hidden` while they exist. Forced-colors mode maps the focus outline to `Highlight`. Recede never carries information alone. Reduced motion becomes a crossfade.

## 8. Files

**Separate PR first (HARD RULE #17: it builds with only `main`):** EXIF orientation in `lib/core/image-dimensions.js`, with Orientation 1, 6 and 8 fixtures. None of the 16 committed JPEGs carries an orientation other than 1, so no committed slide moves; only users' own decks can change, and they change toward what the browser already shows. **Then:** `collage.manifest.json`, `collage.styles.css`, `collage.transform.js`, `lib/transformers/collage.js`, `lib/core/collage-pack.js`, `lib/core/collage-lightbox.mjs`, `docs/src/playground/collage-host.js`, `examples/collage.md`, `changelog.d/collage-component.added.md`. **Touch:** `lib/transformers/registry.js`, `lib/core/image-dimensions.js` (`stampCollage`), `feybon.js`, `lib/authoring/lint-core.js` (rules `collage-alt`, `collage-count`, `collage-hint`), `PlaygroundApp.tsx`, `docs/src/playground/deck-preview.js` (the in-frame tap bridge), `StudioShell.tsx` (the Studio parent hit-test beside `tapVideoAt`), `single-slide-render.ts`, `lib/export/player-core.mjs` (gated on `hasCollage`), `lib/base/base.variants.css` or the collage styles (the `no-paginate` arms), and `tools/check-ownership.js` (the census entry in 5.4a). Proxy buttons for keyboard and screen-reader access in frame hosts get their own file, `docs/src/playground/collage-proxies.js`, with tests. **Generated, never by hand:** `collage.docs.md`, `collage.gallery.md`, `dist/docs/components.*`. Graduation to the gallery is a separate later commit (#8).

## 9. Tests and evidence

- **Packer:** deterministic; tree counts 1, 2, 6, 22, 90, 394; the ordered variant keeps written order; gap-compensated tiles hit their aspect; every emitted value is finite. **Measure the free-order search time at six photos** before building (the prototype was fast, but it has not been timed).
- **Reader:** EXIF fixtures, and a Chromium arm asserting the build-time aspect equals the browser's `naturalWidth/Height`.
- **Transform:** build and browser paths produce identical output; idempotent; a HARD RULE #22 arm proving alt text and hint words never reach a `style` attribute or markup.
- **Atomic:** the 1:1 and 4:5 deck arms from section 5.3, run through `structuralSplit` with the real `splitCapacityFrom(manifests)`.
- **Free versus fixed order:** a measurement over random mixed photo sets of 4, 5 and 6 photos, recorded in this file, with a pinned test that the free search scores at least as well as the fixed one on the same set (the score weighs empty space and tile-size spread, so its empty share can differ).
- **Page number:** a pixel test that the doubled-class rule hides both the page number and `.fey-pagination`.
- **Hints:** a collage consumes a valid span; an invalid span is left in the markup, not drawn (`collage.styles.css` hides a stray `li > code`), and lint names the word.
- **Lightbox:** every state transition with a fake host, capture-phase Escape, close during opening, focus trap and restore, scheme filter on the image source.
- **Real surfaces (HARD RULE #23):** the Playground and Studio driven with `tools/screenshot.js` at 1440, 820 and 390 px; the exported HTML player opened in real Chromium in dark and light; `tools/pixel-check.js`; `npm run check:jank`; a PDF page with `_focus: item 3`. iOS Safari touch stays **UNVERIFIED** unless driven on a device.
- **Demo deck:** `examples/collage.md` (HARD RULE #9). Nine slides: 4, 5 and 6 photos; free versus ordered; tight versus fill; text beside, above and bleed; a portrait-heavy set with an EXIF-rotated phone JPEG; `_focus: item 3`. The owner's nine shoe photos are not in the repo; the deck uses the existing `lib/samples/photo-{wide,tall,square,pano}` files (plus one new 4:5 sample if needed) until the owner supplies photos they have cleared.

## 10. Known risks

1. Blast radius: a shared reader (the EXIF fix may move existing rotated-JPEG slides), a shared kernel extraction, the registry, and exported bytes. Maker-checker at minimum; this spec goes to the adversarial trio.
2. The stage-aspect estimate only steers which layout wins; the CSS fit against the real container bounds it.
3. Free order puts the picture out of step with keyboard order by design. The mitigation is that `ordered` exists, and tab order and ordinals stay in written order.
4. The player lightbox may be refused at sign-off; the fallback is stated in section 5.4.
5. Export-to-Marp may not carry the grid; the even-grid fallback must be verified and its behavior stated.
6. Full-resolution first paint can stall WebKit; unproven on this surface.
7. A trailing code span is claimed by the collage instead of becoming a pill. That is a documented exception to the metadata-pill rule in `base.docs.md`.

## 11. As built (static layout), and where it differs from the sections above

Written after the first build. Where this section and an earlier one disagree, this one is current.

- **Gap.** The packer's gutter is a fraction of the stage height (`DEFAULT_GAP`, 0.012), and the CSS reads the same number as `--collage-gap-ratio`. Section 4's "gap token" wording is replaced by this; the two numbers are pinned by a comment in each file.
- **Frame.** The manifest declares `stage: "canvas"`, so the frame does not wrap the body in a `.cell-stage`. The section's children are the header, the `.cell-masthead` (eyebrow, title, subtitle), the description paragraph, the `.collage-fit`, then the footer. The text-beside layout is a grid on the section itself. A trailing paragraph after the photos still becomes the frame's below-note (it spans both columns); `collage` is in the CSS-only fallback union in `lib/base/base.modifiers.css`.
- **Projection.** `projection.figure` is `bare`, as `image` declares (the schema requires one for an imagery layout). `collage` joins `MEDIA_COMPONENTS`; it is not data.
- **Split.** The layout declares no `capacity` block; `test/unit/components/collage.test.js` runs `structuralSplit` with the real `splitCapacityFrom` on portrait, square and story decks and asserts one slide, with a splittable control that does split.
- **Lint.** `collage-count`, `collage-alt`, `collage-bg` and `collage-hint` live in `lib/authoring/lint-core.js`. The hint grammar is duplicated there on purpose (lint-core imports nothing from `lib/layouts`), and a test pins it against `parseHints`.
- **`_focus`.** `focus.js` adds `fey-focus` / `fey-recede` to tile classes between the structure and stamp steps, so both stamp paths match the class token, not the whole attribute. The demo deck's `_focus: item 3` slide caught this: the CLI stamp had silently skipped it.
- **Tags.** `masonry` and `mood-board` joined the tag vocabulary and `SINGLETON_TAGS` (each is used by `collage` alone).
- **Readers (added after the owner asked about documentation, narration and the Guide).** Checked on the real code paths with the demo deck:
  - *Narration.* The generic speech walk skipped the photo list (an image has no text), so a listener heard a title and a paragraph about pictures they were never told about. `speakCollage` in `lib/transformers/prose-projection.mjs` now speaks the prose and then each photo by its alt text, one sentence apiece. An author can still override a slide with `<!-- say: -->`.
  - *Guide and gestures.* Each tile carries `data-label` set to its alt text (`collage.transform.js`; the file is listed in `SANCTIONED_MARK_IDENTITY`). A sentence that opens with the alt lets the Present Guide land its pointer on that tile. Measured with `node tools/sweep-guide-gestures.mjs --deck examples/collage.md`: 75 cues, 100% resolve, 34 of them (45.3%) answered by a mark; before the change, 38 cues, 0 by a mark. The manifest declares `gesture: { archetype: "grid" }`.
  - *Article view.* The media branch re-hosts only the first picture, so a six-photo slide read as one photo. `projectCollage` re-hosts every photo as its own `.lp-figure` in written order, which needs no new CSS in any article host and no change to the exported player's bytes.
  - *Documentation.* `collage.docs.md` and `collage.gallery.md` are generated from the manifest; the metadata-pill section of `lib/base/base.docs.md` records the trailing-span exception; the four lint rules are in `spec/diagnostics.md`.
- **Fixes from the independent check of the built code (all reproduced, all fixed, each with a test):**
  - *Negative tracks.* Two cuts in different branches closer than one gutter gave a track of negative size, which is invalid CSS and voids the whole grid (51 of 2000 random sets). The packer now skips any layout with a track at or below 1e-6, and falls back to the even grid if none is valid. 0 of 300 random sets now.
  - *Dedupe dropped the layout a `hero` needs.* Keying on the outer shape alone left a 53% empty result where another layout leaves 6%, and free order scored worse than ordered in 2.3% of random sets. The dedupe key now carries the tile-area spread and the hero's share, and every candidate is scored (the 250-candidate cut is gone). Six photos take about 24 ms on average and 146 ms at worst. Free order never scores worse than ordered on 300 random sets. `hero` is a scoring preference, not a hard rule: on 8 of 300 random sets no layout let the hero hold the largest tile.
  - *CLI sizes depended on the working directory.* `stampCollage` now takes the deck's folder (`deckBaseUrl`) and resolves deck-relative photos against it.
  - *Live path stamped more than once.* The list moves to `data-collage="measuring"` at once, a WeakSet guards it, the cap timer is cleared on stamp, and a photo that already failed (`complete`, width 0) no longer waits out the 4 s cap.
  - *Silent failures.* A loose list now builds the same collage as a tight one; `*` and `+` bullets are counted; `collage-tail` and `collage-hero-dup` are new lint rules.
  - *An unstamped collage was invisible.* An unstamped list now shows an even grid; only `measuring` is hidden.
  - *Docs said more than the code did.* Click-to-enlarge is out of the manifest until it is built; an unknown hint is not applied and not drawn (the stylesheet hides a stray `li > code`), not "shown as a pill"; the gap and snap constants are pinned between `collage-pack.js` and the stylesheet by a test.
  - *EXIF.* #2627 made the CLI read EXIF orientation. The demo deck's rotated-photo slide (`lib/samples/photo-tall-rotated.jpg`, Orientation 6) then showed the default PDF writer embedding a rotated JPEG's own pixels sideways, so `compose.mjs` now keeps a rotated JPEG in the slide photo, where the browser has already turned it upright (#2641 P1; one reader, `lib/core/exif-orientation.mjs`). *Amended 2026-11-13 (PR #3183): a turned JPEG on an `<img>` that the image policy would not shrink is now embedded at its own bytes and drawn through its turn (`write-pdf.mjs` `turnMatrix`, `compose.mjs` `drawableTurned`); every other turned picture still stays in the photo. The reader is lastra's `readImage`.*
- **Lightbox, as built:** `lib/core/collage-lightbox.mjs` is the one opener. `docs/src/playground/collage-host.js` hosts it in the parent document for the Playground (the frame's link guard calls `window.__collageOpen`) and the Studio (`tapCollageAt`, because the slide box is `pointer-events-none`), and loads the opener on the first click so no route carries it at startup. The exported player inlines it only when the deck has a `<ul data-collage>`, in a native `<dialog>`, and reuses the tile's embedded `data:` photo. **The photo is the button, not the `<li>`:** the host (live frames) and the player stamp `tabindex`, `role="button"` and an `aria-label` on the tile's `<img>` at run time, so the list keeps its list semantics. The print and capture frames never run that stamp, so no exported markup carries it; an earlier draft stamped from the frame script and did leak into the Studio export. While open, the lightbox consumes every key, so Home, End and `n` cannot move the deck. A pointer open does not restore focus on close (a native `<dialog>` would otherwise hand it back as keyboard focus and Space would reopen the photo). Enter or Space opens a photo only when it is `:focus-visible`. The player and the Studio both ignore a click that ends a drag of more than 8 px (|dx| + |dy|); the number and the rule live in `lib/core/collage-tap.mjs`, which the Studio loads at startup because it is tiny and the opener is not (#2641 P3). Digit keys are in `followups.d/` (#2635 p3). Both lightbox files are on the runtime-markup census (`RUNTIME_MARKUP_EXTRA_FILES`). Still open: the Present stage window and the VS Code preview do not enlarge, as §5.4 states, and the player change waits on the owner's dark and light render sign-off.
- **Stepping, as built (#2641 P5).** The open photo steps through the collage's photos in written order (the DOM order of the tiles, which is the authored order even when the packer rearranged the picture): ArrowLeft, ArrowRight, PageUp, PageDown, Home, End, a horizontal swipe, or the two arrow buttons, which exist only when there is more than one photo. A step past either end wraps. Space is deliberately not a step key: the lightbox swallows it, so it neither steps nor reaches the deck behind, where it advances. A counter ("2 / 5") is a polite live region, and the close glide returns to the tile of the photo it is on. **The input rules are the shared kernel's, not the opener's:** `openCollageLightbox` takes `o.kernel = { keyAction, swipeAction }` from `lib/core/present-transport.mjs` because it is inlined into the player and cannot import. The Playground and Studio host passes them from the module; the player inlines `keyAction` and `swipeAction` inside its collage block (the player's own copies sit in a scope that has closed by then). Every item's source goes through the allowlist, so a photo that fails it is dropped from the set instead of being reachable by stepping. Tab cycles Close, Previous, Next. Verified on the real Studio (click, keys, buttons, and a one-finger swipe through the browser's own touch pipeline at 1440, 820 and 390) and on the real export in Chromium; a swipe in WebKit is UNVERIFIED (Playwright's WebKit has no touch pipeline to drive).
- **Zoom, as built (#2641 P6).** The open photo zooms through the shared kernel's `createZoomGesture` and `zoomStep` (`lib/core/present-transport.mjs`), handed in as `o.kernel` with the step rules; the opener holds no pinch, pan or clamp math, and a unit test pins that. Inputs: a two-finger pinch, `ctrl` or `meta` plus wheel (a trackpad pinch), `+` `=` `-` `0`, a double click (toggles 250%), a one-finger drag or a mouse drag to pan while zoomed, and a percentage pill (top left, off the counter) that returns to fit and hands focus to Close as it hides. A resize re-clamps the pan (`nudge`), a zoom input finishes the open glide first, a zoom key pressed before the photo has its size waits for it (#3197: queued, then replayed about the center once the open glide lands, because a zoom against the still-empty 0×0 frame pinned the top-left corner and the glide then ran under the zoomed photo; a pinch, ctrl + wheel or double click in that window has no point to aim at and is dropped), and a long caption scrolls inside a capped box so it cannot squeeze the photo. Range 100% to 500%. The photo sits in a clipping frame that carries the glide; the zoom transform is on the photo inside it, so a zoomed photo never covers the caption or buttons. Stepping, closing and a new open all return to fit first, and a gesture that ever held two fingers is never a swipe (the kernel's rule, now used in place of the P5 stand-in flag). The player inlines `createZoomGesture` and `zoomStep` in its collage block, so a collage deck's player script grows by that source (about 6 KB) and other decks are unchanged. Verified on the real Studio in Chromium (ctrl + wheel, keys, a mouse drag with bounds, and a two-finger pinch plus one-finger pan through the browser's touch pipeline) and on the real export. **UNVERIFIED:** pinch in WebKit and on iOS (Playwright's WebKit has no touch pipeline), and a double tap on a touch screen (no `dblclick` is promised there; the pill and the pinch are the touch route back).
- **Bleed, as built:** the photos fill the whole slide, stretched to its shape, with the header, footer and page number off, so an author's footer line (for example a confidentiality note) does not show on a bleed slide. The title card is translucent and pinned to the top edge at the frame's left inset. The description shows inside the same card, under the header rule: the section is a one-column grid and the title block and the description are two stacked items with one width and one background.
- **Bleed crop, measured (#2641 P4, 2026-10-12).** A bleed grid is stretched to the slide, so the share of the stage the layout leaves empty (`empty` in the packer's result) becomes crop at the edges of every photo. The earlier "a few percent" was not measured, and it was wrong. Measured on 300 random sets of four to six photos (aspects from nine common shapes, a fixed seed), packing for the exact stage aspect: **mean 9.3%, 95th percentile 23.7%, worst 33.5% of each photo cropped**. The packer trades empty space against tile balance (`SMALL_TILE_WEIGHT`), so even an exact stage leaves some. On the demo set (tall, wide, square, panorama) a real render crops 10.1% at 16:9, 14.5% at 1:1 and 8.4% at 9:16.
  - *The stage aspect was a guess.* The packer assumed 16:9, 1:1 or 9:16 from the deck's orientation alone. A 4:3 deck cropped 33% of the demo photos (random sets: mean 23.9%), a 4:5 deck 23.5%, a 1560x720 phone-landscape deck 21.3% on its worst set. `bleed` now packs for the slide's real aspect: the CLI passes the canvas size (`stampCollage`'s third argument, from the deck's `size:`) and the live path reads the section's own box (`stampLive`). Real renders, the demo set: **4:3 33.0% to 4.1%, 4:5 23.5% to 6.7%**; the wide-canvas set (wide, square, panorama, column on 1560x720) 21.3% to 9.8%. 16:9, 1:1 and 9:16 decks are byte-identical (`tools/pixel-check.js` on `examples/collage.md`: OK). Random sets, mean crop with a wrong guess against the real aspect: 4:3 23.9% to 10.0%, 4:5 26.9% to 10.2%, phone height 21.4% to 13.6%, 1560x720 18.7% to 9.1%.
  - *Then the packer was made to pay for crop (same PR).* The score weighed empty space like any other cost, so a bleed layout left 9% on average. Bleed now weighs empty space 4x, and a tile under 20% of the largest tile's area 5x (`BLEED_*` in `lib/core/collage-pack.js`; a plain collage keeps its weights). Chosen from a sweep of 3 x 3 x 4 weight sets on the same 300 sets: it was the point that cut crop most before the smallest tiles shrank to slivers (weight 4 with the old tile floor drives the demo's panorama to 12% of the largest tile). Over six canvases, mean crop **9-11% to 3.5-4.7%**, 95th percentile **24-31% to 10-16%**, worst set 31-50% to 17-29%; the smallest tile is at least 15% of the largest in 95% of sets (24% before). Real renders of the demo set, crop of each photo: 1560x720 9.0% to 2.3%, 1080x2340 phone 25.1% to 6.2%, 1:1 14.5% to 12.7%; 16:9 is unchanged at 10.1% because the best balanced layout for those four photos already was the chosen one, and 4:3, 4:5 and 9:16 are as above. A mix of shapes that no layout fits still crops: the worst of 300 sets is 17% at 16:9. That is the limit of guillotine layouts, not of the weights.
- **Verified on the real surface (#2641, 2026-10-12):** the Studio preview, in Chromium at 1440 and 390 (`docs/e2e/collage-lightbox.spec.ts`: a click at the photo's screen position opens it, Escape and a click on the backdrop close it, and ArrowRight still turns the preview afterward; Space is not a navigation key in the Studio's edit view, so there the test asserts only that Space reopens nothing); a tap on a touch viewport in Chromium (desktop and phone width) and in WebKit with the iPhone 15 Pro profile; and the exported player in Chromium, with axe over the collage slide and the open lightbox (`test/integration/export/collage-player.test.js`), where Space does advance the deck after a close. **Still UNVERIFIED:** a real iOS device (WebKit with a phone profile is the closest reachable surface), and hover and focus states on a live surface. The PDF and PNG paths are verified by the demo deck render.
- **Wheel stepping, as built (#2641 P2).** A decisive plain-wheel flick steps the open photo, through the transport kernel's `createWheelGate` (dominant axis, 40 px threshold, 480 ms cooldown), handed in as `o.kernel.createWheelGate`. The opener makes one gate per open, so one lightbox's cooldown never mutes the next, and it scales line-mode wheels to pixels so the threshold means the same everywhere. `ctrl` or `meta` plus wheel still zooms and never steps, which is what keeps a trackpad pinch from turning pages. A zoomed photo keeps the wheel: a plain wheel does nothing while zoomed, because stepping would drop the zoom the reader chose. The page behind never scrolls. The player inlines `createWheelGate` in its collage block (about 1.5 KB more with the opener changes, for a collage deck only). Verified on the real export in Chromium with a real mouse wheel (`Input.dispatchMouseEvent`, 1440 px: one step per flick, a burst inside the cooldown does not skip a photo, ctrl + wheel zoomed to 182% without stepping, a plain wheel while zoomed did not step) and on the real Studio (`docs/e2e/collage-lightbox.spec.ts`, desktop and mobile projects). **UNVERIFIED:** a physical trackpad's momentum tail and a tilt wheel (Chromium's synthetic wheel is a single event per call, not a momentum burst).
- **Digit jumps, as built (#2635 P3).** While a photo is open, `1` to `6` jump to that photo (`digitAction` in `lib/core/present-transport.mjs`, handed in as `o.kernel.digitAction`). A digit past the set is ignored rather than clamped, `0` stays the zoom reset, and a digit with `ctrl`, `cmd` or `alt` is the browser's. **No collision with the deck's digits, by construction:** the lightbox listens only while open, in the capture phase, and swallows every key, so the deck never hears the digit; once it closes the listener is gone and the digit is the deck's again (a unit test pins both halves). The player binds no digits. Present binds `1` to `9` and `0` to the chart-detail reveal (`PresentOverlay.tsx`, `chart-detail-layer.tsx`), a real neighbor: the capture-phase swallow is what keeps a lightbox digit from also marking a chart point behind it. **Decision, narrower than the followup's "opens or switches":** a digit does not OPEN a photo from the closed state. The closed-state digit belongs to the deck, which is exactly the collision the followup asked to avoid, and opening by digit needs a third host path (the frame guard in `deck-preview.js`, the Studio hit-test and the player) for a verb a reader can already reach with Enter on a focused photo. If an owner wants it, the cheap, collision-free form is "a digit while a photo has keyboard focus". Verified on the real export (3, 1 and a refused 9) and the real Studio (`docs/e2e/collage-lightbox.spec.ts`). **Present collision, driven (#2648 P1):** `docs/e2e/collage-lightbox-present.spec.ts` drives the real Studio Present on a chart slide. With a lightbox open, `2` and `3` jump the photo, a refused `4` stays put, and no chart card opens; after Escape (which closes only the lightbox) `2` marks the chart point again. Removing the lightbox's final `e.stopPropagation()` turns that arm red, so it can fail. **Reachability:** a Studio Present slide card is `pointer-events-none`, so a person cannot open the lightbox inside Present at all (a third arm clicks a photo there and asserts nothing opens), and no shipped layout draws a chart and a collage on one slide. The collision arms add tiles to a live chart slide and open them through `window.__collageOpen`, the call the frame's click guard makes; the lightbox, key routing and chart layer are the real ones, the opener is the stand-in. **The exported player's wheel, driven in Firefox and WebKit (#2648 P2).** `docs/e2e/collage-player-engines.spec.ts` (tagged `@gecko @webkit-tablet` on the test titles, which is what routes it to those two projects; Chromium is the Puppeteer integration test) exports `examples/collage.md` with `--player` and drives the built file. A control arm first wheels the closed deck and requires the slide to turn, so an unchanged index in the next arm means the lightbox stopped the event rather than that the player's listener never fired. With a photo open, one notch is exactly one step (a two-notch burst is not sent: WebKit on a loaded CI runner delivered the two far enough apart to step twice, which made the first version flaky), the deck index does not move, `3` jumps to photo 3 and the deck does not hear it, and after Escape the wheel is the deck's again. It passes on all three engines locally (6 of 6) and on the real `gecko` and `webkit-tablet` projects in the nightly workflow (dispatch of the single spec), and removing the lightbox's `e.stopPropagation()` turns the lightbox arm red on all three (index 1 to 2). **Three lightbox polish calls, declined by the owner (#2648 P3).** (1) A plain wheel while a photo is zoomed stays inert; drag, touch pan and the arrow keys move a zoomed photo. (2) Digits stay `1` to `6`; a larger collage is reached by the step keys, `End` and swipe. The owner's note: decline, with `9` possibly acceptable under a "bleed" claim that was not defined, so it is recorded here as an unresolved aside rather than built. (3) A digit does not open a photo from a focused tile; `Enter` and `Space` already do.
- **Wheel leaked to the deck, found by the checker (#2641 P2).** In the exported player's present view the player listens for `wheel` on the window, and the first cut of the lightbox handler called `preventDefault` but not `stopPropagation`, so one flick stepped the photo AND turned the slide behind it (slide 1 to 3 after two flicks). The same leak existed before this change (the photo stayed put while the deck turned). The handler now stops propagation, and `test/integration/export/collage-player.test.js` pins that the deck does not move. The first real-surface run missed it because it logged the photo counter and not the slide.

## 12. The same deck gives the same collage everywhere (2027-01-01, #4887)

**What happened.** Four photos of 800 × 500 came out two by two on Linux and in the command line, and one over three on an iPhone. Two causes, both measured ([the table](https://github.com/Laticent/feybon/pull/4890#issuecomment-8290292199)).

**Cause 1: the shapes differed by machine.** Every browser reads a PNG, JPEG, WebP, GIF or AVIF alike. For an SVG that states no size, each works out its own, in whole pixels: 800 × 500 is 240 × 150 in Chromium and WebKit and 300 × 188 in Firefox. The command line could not read a photo carried in the deck's text as a `data:` address, so it drew the even grid where the Studio packed. And a photo that took over 4 seconds left the even grid for good.

- An SVG's shape now comes from its text, through one parser (`aspectFromSvgTag`): the command line for files and `data:` addresses, the live page through `measure-kit.js`. The parser also took a tag inside a comment, `stroke-width` for `width`, and missed `em`, UTF-16 and a tag past 2 KB.
- The preview's policy lets it read what it already shows of its own: the site, by name, and `blob:`. Firefox does not count a `srcdoc` frame's `'self'` as the site. No other site is opened; another site's SVG keeps the browser's number. So does an SVG whose text has not come after 4 seconds, until it does.
- A list packed at the 4-second cap is packed once more when its last photo is in. A Studio export waits up to 8 seconds for that.
- A hidden slide gives its shape by its size, not by its 0 × 0 layout.
- A photo from the web gets its shape on the command line too, once `--allow-remote` lets it load: a child process reads the start of each one before the slides are laid out (`lib/export/web-photo-sizes.js`), about 0.3 s for four photos on a near server. One whose size cannot be read is named in a warning. Behind a proxy this needs Node 22.21 or later; an older one gives the warning. Without the flag nothing is fetched.

**Cause 2: one pixel could change the whole slide.** Two rows of two photos share one cut down the middle. When one photo is a pixel wider, the rows cut at two places closer together than a gutter. The packer has to refuse that layout (section 11, *Negative tracks*) and takes the next best, which looks nothing like it. A margin on the score cannot help: the good layout was never scored.

- **Choose, then draw** (`packPhotos`). Photos within 0.5% of each other count as one shape while the arrangement is chosen, and a shape that close to a common one (1:1, 5:4, 4:3, 7:5, A4, 3:2, 8:5, 5:3, 16:9, 2:1, 13:6, 7:3, 5:2, 3:1, and each on its side) counts as that one. The chosen arrangement is then drawn with each photo's exact shape, by mosaico's `template` strategy.
- **Where two cuts would nearly meet,** a CSS grid cannot hold the exact drawing, so the chosen shapes are drawn: the cuts meet and the tile's `cover` crop takes the rest, 0.51% of a side at most in 2,000 sets of photos.

| One photo 1 or 2 pixels off, each way; 300 slides a row, 43,200 tries | Another arrangement, before | After |
|---|---|---|
| Photos alike | 49% | 0% |
| Alike, small ones included (150 to 500 pixels) | 52% | 6.7% |
| Mixed from common shapes | 5.4% | 0.9% |
| Random crops | 0.64% | 0.63% |

Of those 1,200 slides 141 change against the old packer, nearly all for section 13. Real files move more, because a camera's 3:2 is rarely exact (3000 × 1999, 1024 × 683): of 2,700 slides made from sixteen common camera, phone and screen sizes, 371 rearranged. **Every one of the 371 takes the arrangement the old packer already gave those photos when their shapes were exactly equal.** 36 came out fuller by over 5 points and 23 emptier, the worst by 50, and some of those looked worse. The owner did not accept that, so section 13 changes how an arrangement is chosen. The table above is with that change in.

**What cannot reach zero.** The old packer gave 3000 × 2000 and 3000 × 1999 two different slides. A steady rule gives them one, so one of the two has to change, and the one that changes is the accident: its cuts just missed each other, so the better-scored layout was refused.

Between any two arrangements there is a point where the choice turns, and a crop can sit on it. Two pixels on a photo under about 400 pixels are more than 0.5%. Both need files that really differ: the same files give the same numbers, so the same slide. The trim could only go by letting the gutter step by about a pixel, and a straight gutter is worth more.

**Rejected.** Cropping every photo to its rounded shape (the first version of this change): up to 1% of a photo, with nothing gained over drawing the exact shapes. Lines at every cut with no CSS `gap`: nothing cropped, but the gutters stretch with a `bleed` slide. A stricter `hero` rule: it rearranges 45% of the slides whose photos are alike. Rounding every shape to a grid: two equal photos can fall on two sides of a grid line.

`logo-wall` has the same weakness: one mark a pixel off changes the row breaks of a wall of equal marks 13% of the time. The logo tiles (#4871) replace that layout with equal tiles, so it is not fixed here.

## 13. The score reads what a viewer sees (2027-01-02, #4887)

**Why.** With the shapes steady (section 12), 23 of the 2,700 camera slides came out clearly emptier than before, one of them three photos in a thin column with 63% of the slide empty. The owner: "we fix this now before the release! no jank!"

**Cause, for each of the 23 at equal shapes.** None was refused. 22 were outscored. One was dropped as a duplicate.

- *The score compared photos only with each other.* `smallTile` is the smallest tile against the largest. A layout that shrinks every photo is perfectly even, pays nothing, and wins with half the slide empty.
- *A `hero` that only ties counted as the largest.*
- *The search kept one of two mirror images and could then refuse it.* The gutters of a mirror image fall in other places, so one of the two can have cuts that nearly meet while the other can be drawn. Of 540 sets of five photos, 9 missed the best-scored layout for this reason.

**What changed.**

- mosaico's `tree` tries a layout that no grid can hold with its sides swapped at each join before it gives it up. Every tile keeps its size, so the score is the same. Only the free order does this.
- Two weights, both 0 unless asked for. `share` is the mean over the photos of `2 · (1/√(n · share) − 1)`, a photo's share being its part of the whole stage, the `hero` counting twice: an even layout of small photos now pays. It uses a square root, which every engine rounds alike, and no logarithm or power, which they may not. `tiedHero` is added when the `hero` leads by less than 2%.
- `unbeaten`, off unless asked for: the search never returns a layout that another one beats on everything a viewer sees. That is no more empty space and no more crop, no smaller smallest photo, no smaller `hero` and no weaker lead, and clearly better on one of them. The best score alone returned about 75 such layouts per 2,700 slides, because it also reads how even the photos are, which nobody sees by itself. It compares whole layouts of one slide, so it is as steady as the score.
- A collage asks for `unbeaten`, `empty` 1.5, `share` 0.3 and `tiedHero` 0.2. `bleed` keeps its own weights, where empty space is crop, with `tiedHero` 0.1.
- Photos of one shape with no `hero` keep the plain score: they are equals, and even tiles are the calm choice. `unbeaten` holds for them too. Of 630 such sets it moves 7, all of five photos, which cannot come out even anyway: five 4:5 photos beside text leave 13% of the space empty, from 32%, and the smallest photo grows.

**Against the released packer,** counted by what shows: empty space, the smallest photo, the lead photo. Never by the score itself. Three random sets of 2,700 slides (the first is section 12's) and three of 4,500 with six more slide kinds.

| Slides | 2,700, first set | 2,700, two more | 4,500, three sets |
|---|---|---|---|
| Visibly different | 413 | 446 and 472 | 713 to 745 |
| At least 5 points fuller | 228 | 256 and 259 | 460 to 482 |
| At least 5 points emptier | 18 | 19 and 33 | 36 to 48 |
| A clear lead gained | 75 | 77 and 99 | 92 to 100 |
| A clear lead lost | 53 | 55 and 57 | 104 to 138 |
| Better in some way, worse in none | 179 | 197 and 186 | 224 to 270 |
| Better in one way, worse in another | 143 | 141 and 176 | 343 to 373 |
| Worse in some way, better in none | 3 | 3 and 8 | 5 to 10 |

The slides at least a quarter empty fall from 647, 671 and 664 to 536, 549 and 542 in the three sets of 2,700.

"Worse" and "better" mean 5 points of empty space, or a fifth off and a quarter more for the smallest or the lead photo, or a lead lost or gained.

**What is still worse than before.** Of the 23 slides the owner turned down, 15 are now as full as with the released packer or fuller, and 8 are still at least 5 points emptier. In the first set each of the 18 emptier slides has a larger smallest photo or a larger lead to show for its space, and none of the 3 is emptier. In the 14 slides of the three smaller sets that are only worse, the released packer's layout was a candidate too. It is not better on everything: in 10 of the 14 it leaves more empty space. Two of the 18 lose their lead: a `fill` slide of two 3:2 and two 16:9 photos goes from one large lead over three small photos to two by two, and from 1% empty to 7%.

Slides whose shapes are exact change too. Of this repository's 29, 10 change, to 6 different arrangements, each fuller: 41% empty to 5%, 19% to 3%, 18% to 5%, 9% to none.

**Cost.** Packing six photos took a median of 7.0 ms against 5.8 ms, and 13.9 ms against 11.1 ms at the 95th percentile. `unbeaten` is 0.3 ms of it.

**Tried and dropped.** Drawing nearly meeting cuts as one: up to 4.8% of a photo cropped, and the counts did not improve. More weight on empty space: fewer emptier slides, and many more with a much smaller smallest photo. A `tiedHero` of 0.3: in the first set 11 fewer lost leads and 5 more emptier slides; nearly every lead lost at 0.2 is lost on a slide that comes out fuller. Scoring `bleed` with `share`: more cropping. A `tiedHero` of 0.2 on `bleed` too: over 3,900 slides, 6 fewer leads lost and 60 more gained, for 30 more slides cropped by 5 points or more. Two ways to keep the lead on those two `fill` slides: counting a clear lead at half its size in `smallTile` did not, and gave 33 emptier slides; rewarding a layout both full and led did, and doubled the slides whose smallest photo gets much smaller (84 to 169).
