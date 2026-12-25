/**
 * Marpit / marp-core engine plugins — the markdown-it token transforms and
 * HTML-stage helpers that give Lattice layouts their structure (verdict-grid
 * badges, checklist state discs, obligation-matrix cells, slot-label bolding,
 * glossary tables, heading-period adjustment, deck-wide
 * class propagation, the `logo:` convenience directive). Fences a plugin renders
 * (```functionplot, ```anima, ```math) are the plugin host's (lib/plugins/host.js).
 *
 * These were originally inlined in the now-retired marp-cli config.
 * They are pure markdown-it/Marpit token manipulators with no Node-only
 * dependencies, so they are extracted here as the SINGLE SOURCE OF TRUTH shared
 * by two consumers:
 *
 *   1. lib/engine            — the owned engine (`.use()`s them on markdown-it).
 *   2. lib/playground/index.js — the browser playground bundle, which runs the
 *                                exact same engine client-side for render parity.
 *
 * Keeping one copy is what prevents the build path and the playground from
 * drifting. The unit suite (test/unit/parsing/markdown-it-plugins.test.js)
 * exercises each plugin on the owned slide pipeline (markdown-it +
 * lib/engine/slides) — no marp-core dependency.
 */

const { applyFinishLayerToHtml } = require('../../core/finish-layer');
// The prose-with-code mark (#2308) — shared with the runtime's DOM mirror.
const proseCode = require('../../core/prose-code');
const { placedPictureIndex } = require('../../core/placed-picture');
const { escapeAttr, removeTags, readAttr, scanTags, splitSections, withClass } = require('@laticent/ordito');
const { stateClassesFor } = require('../../core/checks-registry.js');
const { readLeadingMarker, leadingMarkerPrefix } = require('../../core/checks-leading.js');
// The check-and-label pill and the pill itself are the checks and pills plugins' renderers, asked for
// by name (lib/core/plugin-services.js); both are embedded, so they are always there.
const { service } = require('../../core/plugin-services.js');
const composeHtml = (...args) => service('checks', 'composeHtml')(...args);
const { ROW_LABEL_CLASS, ROW_LABEL_OFF_CLASS, RAW_TABLES_CLASS, resolveRowLabel } = require('../../core/table-row-label.js');
const tableShapeKernel = require('../../core/table-shape.js');
const { RAW_REFLOW_ATTR } = tableShapeKernel;
const {
  renderHtml: inlineDirectiveHtml,
  renderBlockHtml: inlineDirectiveBlockHtml,
  escapedText: inlineEscapedText,
  ESCAPED_ATTR: INLINE_ESCAPED_ATTR,
  OFF_ATTR: INLINE_OFF_ATTR,
  offPlugin: inlineOffPlugin,
} = require('../../core/inline-code-directives.js');
const { resolveAssetUrl } = require('../../core/bg-image');
const { sampleSize } = require('./sample-sizes.js');
const { urlVerdict } = require('../../core/url-scheme');
const { linkAddressLabel, linkHrefKind, linkSafeAttrs } = require('../../core/content-policy.js');

/**
 * Where a BLOCK figure (`@image{…}`, `@video{…}`) is drawn: the slide's classes, which name its host layout and carry the deck's
 * media register (lib/core/media-display.js), and the one way an address the author wrote becomes a URL: the scheme allowlist
 * first, asked of what the author WROTE, then the media sources' own resolution (a deck-relative path against the deck's
 * folder, `sample:` and `asset:` names against what the host supplied). `null` for an address the allowlist refuses. The same
 * order as an `![…](…)` image's (lib/engine/background-image.js), so a record and the image alias resolve alike.
 */
function mediaWhere(classes, env) {
  return {
    classes,
    // A picture's size before it loads, when the host can read it (the CLI reads the file header): `{ w, h }` or null.
    // A `sample:` picture's size is the engine's own (lib/integrations/markdown-it/sample-sizes.js), so it is known on every host; `ref` is what the
    // author wrote, `url` what it resolved to.
    size: (url, ref) => {
      const own = sampleSize(ref);
      if (own) return own;
      if (typeof env?.imageSize !== 'function') return null;
      try { return env.imageSize(url, ref) || null; } catch { return null; }
    },
    resolve: (ref) => {
      const raw = String(ref ?? '').trim();
      if (!raw || !urlVerdict(raw).ok) return null;
      return resolveAssetUrl(raw, env?.baseUrl, env?.samplesUrl, env?.assetUrls);
    },
  };
}
/**
 * THE PICTURE SHORTCUT'S LONG ADDRESS, HELD OUT OF ITS RECORD (the `placedAt` branch below; media-plugins.md §9, 2026-11-16). A `data:`
 * address of at least `HOLD_SRC` characters with a plain base64 body becomes a short marker in the record's text; `where`
 * wraps the slide's resolver and size lookup so each is asked about the real address, and `restore` puts it back in the
 * figure. Only a plain base64 address is held, because every escape the figure applies to a URL (an attribute's, a CSS
 * `url()`'s) leaves its characters as they are, so the marker's place in the markup is exactly the address's. A resolver that
 * changes the address hands back its own result, which the figure escapes as it always has. Null: write the record whole.
 */
const HOLD_SRC = 4096;
const HELD_MARKER = 'lattice-held-src';
const PLAIN_DATA_URL = /^data:[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/;
function holdLongSrc(src, alt, desc) {
  if (src.length < HOLD_SRC || !PLAIN_DATA_URL.test(src)) return null;
  // The marker is put back wherever it stands in the figure, so a title or description that spells it reads the record whole.
  if (alt.includes(HELD_MARKER) || desc?.includes(HELD_MARKER)) return null;
  const real = (v) => (v === HELD_MARKER ? src : v);
  return {
    marker: HELD_MARKER,
    where: (where) => ({
      ...where,
      resolve: (ref) => {
        const url = where.resolve(real(ref));
        return url === src ? HELD_MARKER : url;
      },
      size: (url, ref) => where.size(real(url), real(ref)),
    }),
    restore: (html) => (typeof html === 'string' && html.includes(HELD_MARKER) ? html.split(HELD_MARKER).join(src) : html),
  };
}
const bindIconWords = require('./icon-bind.js');
const { readStats } = require('../../core/payload-elision.js');
const { drawingClasses, DRAWING_TOKENS } = require('../../core/resolve-drawing');
const { claimClasses } = require('../../core/resolve-claim');
const { stampShapeClass } = require('../../core/resolve-stamp-shape');
const { statusShapeClass, STATUS_SHAPE_TOKENS } = require('../../core/resolve-status-shape');
const { spectrumDeckTokens, spectrumTokenAxis } = require('../../core/resolve-spectrum');
const { applyLayoutSpectrum } = require('../../core/component-spectrum');
const { applyLayoutChrome } = require('../../core/component-chrome');
const { slideCornersClass, isSlideCornersToken } = require('../../core/resolve-slide-corners');
const { fitClassFromFrontMatter, isFitToken } = require('../../core/resolve-fit');
const { headingRuleClass, HEADING_RULE_TOKENS } = require('../../core/resolve-heading-rule');
const { headingPeriodOf, withHeadingPeriod } = require('../../core/heading-period');
const { eyebrowClass, EYEBROW_TOKENS } = require('../../core/resolve-eyebrow');
const { inlineCodeClass, INLINE_CODE_LITERAL, ownedRowDepth, ownsFirstListOnly } = require('../../core/resolve-inline-code');
const { recordChart, ownsRecordSpan, gridCellText, RECORD_ATTR } = require('../../core/chart-rows');
const { createPlaceTracker } = require('../../core/chart-places');
const { headlineAlignClass, HEADLINE_ALIGN_TOKENS } = require('../../core/resolve-headline-align');
const { cardLiftClass } = require('../../core/resolve-card-lift');
const { finishNameClassesFromFrontMatter, finishAxisClassesFromFrontMatter, isFinishStrengthToken, isFinishMaskToken, isFinishAxisToken } = require('../../core/resolve-finish');
const { cardTagClassesFromFrontMatter, cardTagTokenAxis, slideCardTagAxes } = require('../../core/resolve-card-tag');
const { imageCardClassesFromFrontMatter, imageCardDeckTokens } = require('../../core/resolve-image-card');
const { coverClassesFromFrontMatter, coverDeckTokens } = require('../../core/resolve-cover-layout');
// Every AXIS register — `spark:` and each one a plugin declares (`icon:`) — through one factory.
const { axisRegisterClassesFromFrontMatter, axisRegisterTokenAxis } = require('../../core/axis-registers');
const { venueClass, isVenueToken, laptopKeepingToken } = require('../../core/resolve-venue');
const { typographyClass, isTypographyToken } = require('../../core/resolve-typography');
const { themeTokenClassFromFrontMatter } = require('../../core/resolve-theme');
const { readFrontMatterChartFinish, withChartFinishClasses } = require('../../core/resolve-chart-finish');
const { alignClasses, ALIGN_TOKENS, resolveAlign, expandAlignClasses, deckAlignTokensFor } = require('../../core/resolve-align');
const { setAttr } = require('../../core/collections');
const { COLOR_MODE_TOKENS: COLOR_MODE_TOKEN_LIST, slidePinEvictsDeckToken } = require('../../core/color-mode');
const { deckColorModeToken } = require('../../core/resolve-color-mode');
const { deckClassTokensFromFrontMatter } = require('../../core/deck-class-register');
const { settleSwitches } = require('../../core/switches');
const { withDefaultLayout } = require('../../core/resolve-component');
const { resolveSplitMode } = require('../../core/resolve-split');
const { headingSplitPoints } = require('../../core/heading-split-core');
const matrixGridCellKernel = require('../../core/matrix-grid-cells');
const {
  liftsOnClass,
  nestedOnlyOnClass,
  LABEL_CLASS: SLOT_LABEL_CLASS,
} = require('../../core/slot-label-lift');
const { isSlideRule } = require('../../core/slide-rule');
const { hideToken, tokensHideState } = require('../../core/hidden-slides');


/**
 * markdown-it plugin: the deck-wide `split: headings` slide divider. When the deck's
 * front matter selects `split: headings` (lib/core/resolve-split.js), inject a
 * top-level `hr` token before every h1/h2 that is the SECOND-or-later heading in
 * its slide, so the downstream slide splitter (the owned engine's `lattice_slide`
 * ruler in lib/engine/slides.js `splitOnHr`, which splits on top-level `hr`)
 * starts a new slide there. Runs `.before('lattice_slide')` so both render paths
 * observe the injected breaks identically (HARD RULE #1).
 *
 * Eyebrow-aware by construction: the FIRST heading in a slide never injects a
 * break, so lead content above a title (an eyebrow tag, a `<!-- _class -->`
 * comment, a kicker line) stays attached to that heading's slide instead of
 * orphaning into a titleless slide — the failure mode marp-core's native
 * `headingDivider` has, which is why we don't use it. An author-written `---`
 * (a top-level `hr` already in the stream) resets the per-slide heading state,
 * so `split: headings` is HYBRID: `##` AND `---` both start slides.
 *
 * Headings inside fenced code are `fence`/`code_block` tokens, never
 * `heading_open`, so the split is fence-safe for free. Only top-level headings
 * (token.level === 0) divide; an h1/h2 nested in a blockquote or list does not.
 *
 * PULL-BACK: a slide's "lead-in" — its per-slide `<!-- _key -->` directive
 * comments and its eyebrow (a paragraph that is only inline `code`) — is written
 * ABOVE the heading in source (that's how the eyebrow renders above the title).
 * So the break is inserted before that lead-in run, not before the bare heading,
 * or the directive + eyebrow would orphan onto the PREVIOUS slide. The pull-back
 * only ever fires on a slide's 2nd+ heading, so it never disturbs a `---`-split
 * deck (every such slide's heading is its first), keeping both modes
 * slide-count-identical on the committed corpus.
 */
/** The hide state of each `---` block that sets one ('on' | 'off'), keyed by the token index it starts at (0, or its
 *  slide rule's index); a block that says nothing about `hide` is absent. */
function blockHideStates(tokens) {
  const out = new Map();
  let start = 0;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && !isSlideRule(tokens[i])) continue;
    const state = tokensHideState(tokens.slice(start, i));
    if (state) out.set(start, state);
    start = i;
  }
  return out;
}

function headingSplit(markdown) {
  markdown.core.ruler.before('lattice_slide', 'lattice_heading_split', (state) => {
    if (state.inlineMode) return;
    const src = (state.env && (state.env.markdown || state.env.source)) || state.src || '';
    if (resolveSplitMode(src) !== 'headings') return;

    // Shared boundary computation (lib/core/heading-split-core.js) — the SAME
    // points the Export-to-Marp baker materializes as `---`, so they can't drift.
    const points = new Set(headingSplitPoints(state.tokens));
    if (!points.size) return;
    // A `---` BLOCK'S HIDE STATE IS EVERY PART'S (engineering/decisions/2026-11-06-hidden-slides.md §3). Present, the
    // Studio's slide list, review comments and the print panel all count blocks, so a part must never differ from its
    // block. Every part of a block that says anything about `hide` therefore ENDS with the block's resolved state: as
    // the last hide on the part, it outvotes whatever the part's own comments said (a `hide` in the first part and a
    // `_hide: false` in the second resolve the whole block shown, as the source reader reads it).
    const states = blockHideStates(state.tokens);
    let blockState = states.get(0) || null;
    const stamp = () => { if (blockState) out.push(hideToken(state, blockState === 'on')); };
    const out = [];
    for (let i = 0; i < state.tokens.length; i++) {
      const t = state.tokens[i];
      if (isSlideRule(t)) {
        stamp();
        blockState = states.get(i) || null;
        out.push(t);
        continue;
      }
      if (points.has(i)) {
        stamp();
        const hr = new state.Token('hr', 'hr', 0);
        hr.markup = '---';
        hr.block = true;
        out.push(hr);
      }
      out.push(t);
    }
    stamp();
    state.tokens = out;
  });
}

/**
 * markdown-it plugin: deck-wide `class:` + `finish:` propagation. Marpit's native
 * directive spec is "spot replaces global" — a slide with `<!-- _class: foo -->`
 * discards the deck-wide `class:` value. This reads the front-matter `class:`
 * line and APPENDS any token not already present, so `class: dark` +
 * `_class: title` becomes `class="title dark"`.
 *
 * APPEND-ONLY, and that is a design constraint rather than an implementation
 * detail: the deck-wide register is sanitized where it is READ
 * (lib/core/deck-class-register.js), so nothing illegal is ever stamped and this
 * rule never has to take a token back. It cannot: a spot `_class:` REPLACES the
 * running global rather than merging with it, so by the time a section carries a
 * class list, a token the deck wrote and the same token the slide wrote are
 * indistinguishable. Removing by value therefore deletes the slide's own.
 *
 * The custom `finish:` (the background treatment)
 * and `drawing:` (rendering mode — clean/sketch) registers, which Marpit has
 * no native key for, are each mapped to their class tokens (lib/core/resolve-finish.js,
 * resolve-drawing.js) and appended the same way, so `drawing: sketch` + `finish: atrium`
 * reach every section even ones carrying their own `_class:`.
 */
function deckClassPropagate(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'deck_class_propagate', (state) => {
    const src = (state.env && (state.env.markdown || state.env.source)) || state.src || '';
    const fmMatch = frontMatterMatch(src);
    if (!fmMatch) return;
    // The deck-wide `class:` register, SANITIZED AT THE BOUNDARY — a color-axis
    // token superseded by `color-mode:`, or a layout name (which would make
    // every slide a `kpi` slide), never reaches a section. See
    // lib/core/deck-class-register.js for why this is a filter and not a strip.
    const classTokens = deckClassTokensFromFrontMatter(fmMatch[1]);
    const colorModeToken = deckColorModeToken(fmMatch[1]);
    const colorModeTokens = colorModeToken ? [colorModeToken] : [];
    // Through the shared reader, NOT a private pattern. These two re-read `finish:` and
    // `drawing:` rather than calling their kernels, and both carried the `$`-anchored shape —
    // so an annotated `finish: atrium  # for review` produced no finish class HERE while
    // `readFrontMatterFinish` read it fine. Three readers of one key across the two render
    // paths and the kernel, which is HARD RULE #1's whole subject.
    const finishTokens = finishNameClassesFromFrontMatter(fmMatch[1]);
    const drawingTokens = drawingClasses(frontMatterName(fmMatch[1], 'drawing') || '').split(/\s+/).filter(Boolean);
    // Deck-wide `claim:` (framed | quiet | hero | bleed) → one `claim-<value>`
    // token, stamped on every eligible slide like class/finish/mode. `framed`
    // and any unknown value map to no token (the standard-frame baseline).
    const claimTokens = claimClasses(frontMatterName(fmMatch[1], 'claim') || '').split(/\s+/).filter(Boolean);
    // Deck-wide STAMP style (`stamp-shape: seal` → stamp-shape-seal) + STATUS shape (`status-shape: edge`
    // → tone-edge) — a single class token each, appended like finish/mode, overridden
    // per-slide (below). See lib/core/resolve-stamp-shape.js / resolve-status-shape.js.
    const stampName = frontMatterName(fmMatch[1], 'stamp-shape') || '';
    const stampTokens = stampShapeClass(stampName) ? [stampShapeClass(stampName)] : [];
    const statusShapeName = frontMatterName(fmMatch[1], 'status-shape') || '';
    const statusShapeTokens = statusShapeClass(statusShapeName) ? [statusShapeClass(statusShapeName)] : [];
    // The three SPECTRUM keys (`spectrum:`, `card-spectrum:`, `trim-spectrum:`), each one word per axis,
    // a theme filling only the axes the deck leaves empty. See lib/core/resolve-spectrum.js.
    const spectrumTokens = spectrumDeckTokens(fmMatch[1]);
    // Deck-wide CORNERS register (`slide-corners: rounded` → slide-corners-rounded) — whether the
    // slide's own surface is rounded. `square`/unknown map to no token, which is the
    // baseline every deck rendered at before the register existed. Per-slide `_class:
    // slide-corners-square` opts one slide back out. See lib/core/resolve-slide-corners.js.
    const cornersName = frontMatterName(fmMatch[1], 'slide-corners') || '';
    const cornersTokens = slideCornersClass(cornersName) ? [slideCornersClass(cornersName)] : [];
    // Deck-wide FIT register (`fit: report|heal|trim`) — what the
    // engine may do to make a slide fit. `heal`/unknown map to no token, the baseline every
    // deck rendered at before the register existed. A per-slide `_class: fit-<level>` wins.
    // See lib/core/resolve-fit.js.
    const fitToken = fitClassFromFrontMatter(fmMatch[1]);
    const fitTokens = fitToken ? [fitToken] : [];
    // Deck-wide HEADING RULE (`heading-rule: full|short|accent|none` → heading-rule-<value>) and EYEBROW
    // (`eyebrow: dot|bar|arrow|underline` → eyebrow-<value>) accent finishes — one class token
    // each, appended like the others, overridden per-slide. The default value (auto/plain)
    // maps to no token, so today's render is unchanged. See lib/core/resolve-heading-rule.js /
    // resolve-eyebrow.js.
    const ruleName = frontMatterName(fmMatch[1], 'heading-rule') || '';
    const ruleTokens = headingRuleClass(ruleName) ? [headingRuleClass(ruleName)] : [];
    const eyebrowName = frontMatterName(fmMatch[1], 'eyebrow') || '';
    const eyebrowTokens = eyebrowClass(eyebrowName) ? [eyebrowClass(eyebrowName)] : [];
    // Deck-wide INLINE-CODE register (`inline-code: literal` → inline-code-literal) — whether
    // the inline directive grammar runs at all. `rich` (default) and unknown map to no token,
    // so today's render is unchanged. The token is what the RUNTIME gates on, which is why it
    // has to reach the section rather than staying a front-matter fact: it is the only signal
    // present on all three render paths. Per-slide `_class: inline-code-literal` opts one slide
    // out. See lib/core/resolve-inline-code.js.
    const inlineCodeName = frontMatterName(fmMatch[1], 'inline-code') || '';
    const inlineCodeTokens = inlineCodeClass(inlineCodeName) ? [inlineCodeClass(inlineCodeName)] : [];
    // Deck-wide HEADLINE ALIGNMENT (`headline-align: left|center|right` → headline-align-<value>) — the
    // horizontal alignment of the framing-text cluster; one token, overridden per-slide.
    // `auto` (default) → no token, so the layout keeps its baked alignment. See
    // lib/core/resolve-headline-align.js.
    const headlineName = frontMatterName(fmMatch[1], 'headline-align') || '';
    const headlineTokens = headlineAlignClass(headlineName) ? [headlineAlignClass(headlineName)] : [];
    // Deck-wide LIFT toggle (`card-lift: on` → `card-lift-on`) — the opt-in card elevation,
    // appended like the others, overridden per-slide (`_class: card-lift-on`/`card-lift-off`). See
    // lib/core/resolve-card-lift.js. `off`/unknown map to no token (the flat default).
    const liftName = frontMatterName(fmMatch[1], 'card-lift') || '';
    const liftTokens = cardLiftClass(liftName) ? [cardLiftClass(liftName)] : [];
    // Deck-wide VENUE (`venue: conference` → venue-conference): where the deck is seen,
    // which sets the font scale and the label lift. laptop/unknown → no token (the
    // designed size). A per-slide `venue-*` overrides it. See lib/core/resolve-venue.js.
    const venueName = frontMatterName(fmMatch[1], 'venue') || '';
    const venueTokens = venueClass(venueName) ? [venueClass(venueName)] : [];
    // Deck-wide TYPOGRAPHY (`typography: editorial` → typography-editorial): the curated type set,
    // a theme's included. classic/unknown → no token (the default faces). A per-slide
    // `typography-*` overrides it. See lib/core/resolve-typography.js.
    const typographyName = frontMatterName(fmMatch[1], 'typography') || '';
    const typographyTokens = typographyClass(typographyName) ? [typographyClass(typographyName)] : [];
    // The deck's THEME TOKENS (`theme-<name>`, D10): stamped only for a theme that sets internal
    // tokens, so none of the shipped themes stamps one. See lib/core/resolve-theme.js.
    const themeTokens = themeTokenClassFromFrontMatter(fmMatch[1]);
    // Deck-wide ALIGNMENT (`align: bottom right` → `align-bottom align-right`), overridden per
    // slide and per axis (`_class: align-top`). The default is the ABSENCE of the key, and it
    // lives in the layout's manifest or stylesheet rather than among the values. An unknown
    // word stamps nothing and deck-lint flags it. See lib/core/resolve-align.js.
    const alignTokens = alignClasses(topLevelFrontMatterValue(fmMatch[1], 'align') || '');
    // The finish's STRENGTH and MASK axes (`finish: atrium 40 clear` → `finish-40 finish-clear`) —
    // dim / mask whatever finish the deck wears, over the finish's own baked value. Each axis is
    // overridden per-slide on its own. See lib/core/resolve-finish.js.
    const finishAxisTokens = finishAxisClassesFromFrontMatter(fmMatch[1]);
    // Deck-wide CARD TAG style (`card-tag: neutral large` → `card-tag-neutral card-tag-large`) — the look of
    // every card tag, one word per axis, each overridden per-slide on its own axis. See
    // lib/core/resolve-card-tag.js.
    const cardTagTokens = cardTagClassesFromFrontMatter(fmMatch[1]);
    // Deck-wide SPARK style (`spark: bare etch` → `spark-bare spark-etch`) — the frame,
    // look and corners of every inline spark, each overridden per-slide on its own axis and
    // per-spark by its own modifier. The sparks plugin declares it; lib/core/axis-registers.js
    // builds it with every other plugin register.
    const sparkTokens = axisRegisterClassesFromFrontMatter(fmMatch[1]);
    // Deck-wide IMAGE CARD style (`image-card: top-right soft` → `image-card-top-right
    // image-card-soft`) — the text card on every image slide. NOT in `deckTokens`: it rides only
    // an `image` slide, the one layout with a card. See lib/core/resolve-image-card.js.
    const imageCardTokens = imageCardClassesFromFrontMatter(fmMatch[1]);
    // Deck-wide COVER surface (`cover-layout: light` → `cover-light`) — the front and back cover's
    // canvas. NOT in `deckTokens` either: it rides only a `title` or `closing` slide. See
    // lib/core/resolve-cover-layout.js.
    const coverTokens = coverClassesFromFrontMatter(fmMatch[1]);
    const deckTokens = [...classTokens, ...colorModeTokens, ...finishTokens, ...drawingTokens, ...claimTokens, ...stampTokens, ...statusShapeTokens, ...spectrumTokens, ...cornersTokens, ...fitTokens, ...ruleTokens, ...eyebrowTokens, ...inlineCodeTokens, ...headlineTokens, ...liftTokens, ...alignTokens, ...finishAxisTokens, ...cardTagTokens, ...sparkTokens, ...venueTokens, ...typographyTokens, ...themeTokens];
    // PURELY ADDITIVE — this rule appends and never removes. The engine's native
    // directive handling stamps the deck-wide `class:` before this runs, and it
    // reads the SAME sanitized register (lib/engine/index.js seeds `globalBase`
    // through the kernel), so there is nothing here left to subtract. Removing by
    // value is what deleted a slide's own tokens: by the time a class list exists,
    // the deck's `dark` and the slide's `dark` are one string on one section.
    // With no deck tokens to merge, the one stamp left is a code or math slide keeping laptop
    // (lib/core/resolve-venue.js `laptopKeepingToken`): it needs no deck register to apply.
    if (!deckTokens.length && !imageCardTokens.length && !coverTokens.length) {
      for (const token of state.tokens) {
        if (token.type !== 'lattice_slide_open') continue;
        const cur = (token.attrGet('class') || '').split(/\s+/).filter(Boolean);
        const keepLaptop = laptopKeepingToken(cur);
        if (keepLaptop) token.attrSet('class', [...cur, keepLaptop].join(' '));
      }
      return;
    }
    // The suppression set is the deck's mode tokens from EITHER spelling, read off
    // `deckTokens` because that list already unions them (and, in the runtime, is the only
    // one the cached config carries — deriving from `classTokens` there referenced a
    // variable from a different function and threw at bootstrap). `drawingTokens`
    // holds what `drawing:` stamped; a legacy deck-wide `class: sketch` puts the same token
    // in the deck's plain class list, and leaving it out meant a per-slide opt-out took the
    // slide out everywhere EXCEPT the CSS — the section kept `sketch`, so it still wore the
    // hand face while `resolveDiagramLook` / `resolveDiagramHandType` (which read the
    // slide's own tokens) said clean. `drawing: sketch` evicted correctly and the legacy
    // spelling did not, which is how the asymmetry stayed invisible: nothing in the corpus
    // pairs a legacy `class:` deck with a per-slide mode opt-out. Surfaced by #1674's
    // export-vs-cascade font gate (test/integration/mermaid/diagram-font-parity.test.js).
    const drawingSet = new Set(deckTokens.filter((t) => DRAWING_TOKENS.includes(t)));
    const statusShapeSet = new Set(STATUS_SHAPE_TOKENS);
    const colorModeSet = new Set(COLOR_MODE_TOKEN_LIST);

    for (const token of state.tokens) {
      if (token.type !== 'lattice_slide_open') continue;
      const cur = (token.attrGet('class') || '').split(/\s+/).filter(Boolean);
      // A per-slide finish overrides the deck-wide one: if this slide already
      // carries its OWN `finish-*` preset (or the `no-finish` opt-out), do not
      // also append the deck's `finish-*` preset token — both presets stacking
      // would composite two finishes on one slide. The base `finish` token and
      // any non-finish deck class still propagate. (Mirrors lib/runtime/index.js.)
      // A strength or mask token (`finish-40`) is the finish's AXIS, not a finish: it never evicts the deck's finish.
      const slideHasOwnFinish = cur.some((c) => (c.startsWith('finish-') && !isFinishAxisToken(c)) || c === 'no-finish');
      // Likewise for `drawing:` — a slide with its OWN mode token (sketch, or the
      // `no-sketch` opt-out) is not overwritten by the deck-wide mode.
      const slideHasOwnDrawing = cur.some((c) => DRAWING_TOKENS.includes(c));
      // A per-slide `claim-*` preset wins over the deck-wide claim (two claim
      // presets stacking would composite on one slide). Mirrors finish/mode.
      const slideHasOwnClaim = cur.some((c) => c.startsWith('claim-'));
      // A per-slide stamp/tone STYLE token overrides the deck-wide one.
      const slideHasOwnStamp = cur.some((c) => c.startsWith('stamp-shape-'));
      const slideHasOwnStatusShape = cur.some((c) => statusShapeSet.has(c));
      // A slide's own spectrum word wins over the deck's on ITS key and axis only: `_class: spectrum-left`
      // moves the stripe and keeps the deck's style and weight (lib/core/resolve-spectrum.js).
      const slideSpectrumAxes = new Set(cur.map(spectrumTokenAxis).filter(Boolean));
      // A per-slide corners token (`slide-corners-rounded` in / `slide-corners-square` out) wins over
      // the deck-wide `slide-corners: rounded`. Both rules land at the same specificity, so
      // without this eviction the deck token would sit beside the slide's and CSS source
      // order — not the author — would decide the corner.
      const slideHasOwnCorners = cur.some((c) => isSlideCornersToken(c));
      // A per-slide fit token (`fit-trim` in / `fit-heal` out) wins over the deck-wide
      // `fit: trim`. The eviction matters more here than for a cosmetic
      // register: without it a slide asking to keep its full text could still be trimmed.
      const slideHasOwnFit = cur.some((c) => isFitToken(c));
      // A per-slide `heading-rule-*` / `eyebrow-*` accent token overrides the deck-wide one.
      const slideHasOwnRule = cur.some((c) => HEADING_RULE_TOKENS.includes(c));
      const slideHasOwnEyebrow = cur.some((c) => EYEBROW_TOKENS.includes(c));
      // A per-slide `headline-align-*` alignment token overrides the deck-wide one.
      const slideHasOwnHeadline = cur.some((c) => HEADLINE_ALIGN_TOKENS.includes(c));
      // A per-slide lift choice (`card-lift-on` in, `card-lift-off` out) wins over the deck-wide
      // `card-lift: on` — so `_class: card-lift-off` drops a slide out of a lifted deck.
      const slideHasOwnCardLift = cur.some((c) => c === 'card-lift-on' || c === 'card-lift-off');
      // A per-slide finish strength or mask token wins over the deck's on ITS axis only — a slide can keep
      // the deck's strength and change only its mask.
      const slideHasOwnFinishStrength = cur.some(isFinishStrengthToken);
      const slideHasOwnFinishMask = cur.some(isFinishMaskToken);
      // A per-slide card-tag word wins over the deck's `card-tag:` on ITS axis only.
      const slideTagAxes = slideCardTagAxes(cur);
      // A per-slide spark (or plugin register, `icon-*`) word wins over the deck's on ITS axis only.
      const slideSparkAxes = new Set(cur.map(axisRegisterTokenAxis).filter(Boolean));
      // A per-slide venue wins over the deck-wide `venue:`.
      const slideHasOwnVenue = cur.some((c) => isVenueToken(c));
      // A per-slide type set wins over the deck-wide `typography:`.
      const slideHasOwnTypography = cur.some((c) => isTypographyToken(c));
      // A per-slide `align-*` word wins over the deck-wide `align:` on ITS axis only
      // (`align-center` alone names both axes).
      // Every deck align word, from `align:` and from the deck's `class:` line alike (as the runtime).
      const keptDeckAlign = new Set(deckAlignTokensFor(cur, deckTokens.filter((t) => ALIGN_TOKENS.includes(t))));
      // A per-slide COLOR-MODE token (`dark` / `light`) wins over the deck-wide
      // color mode — so a bright slide (`_class: light`) inside a dark deck
      // (`color-mode: dark`) stays light, and vice-versa. Without this, the deck-wide
      // token would be appended alongside, producing a `dark light` conflict.
      const slideHasOwnColorMode = cur.some((c) => colorModeSet.has(c));
      // A per-slide `insight-*` callout-label token wins over a deck-wide one —
      // both rules share specificity (0,1,1), so without this the deck token,
      // appended alongside, would resolve by CSS source order (arbitrary) rather
      // than author intent. Drop the deck token when the slide names its own.
      const slideHasOwnInsight = cur.some((c) => c.startsWith('insight-'));
      for (const t of deckTokens) {
        if (slideHasOwnFinish && t.startsWith('finish-') && !isFinishAxisToken(t)) continue;
        if (slideHasOwnDrawing && drawingSet.has(t)) continue;
        if (slideHasOwnClaim && t.startsWith('claim-')) continue;
        if (slideHasOwnStamp && t.startsWith('stamp-shape-')) continue;
        if (slideHasOwnStatusShape && statusShapeSet.has(t)) continue;
        if (slideSpectrumAxes.has(spectrumTokenAxis(t))) continue;
        if (slideHasOwnCorners && isSlideCornersToken(t)) continue;
        if (slideHasOwnFit && isFitToken(t)) continue;
        if (slideHasOwnRule && HEADING_RULE_TOKENS.includes(t)) continue;
        if (slideHasOwnEyebrow && EYEBROW_TOKENS.includes(t)) continue;
        if (slideHasOwnHeadline && HEADLINE_ALIGN_TOKENS.includes(t)) continue;
        if (slideHasOwnCardLift && t === 'card-lift-on') continue;
        if (slideHasOwnFinishStrength && isFinishStrengthToken(t)) continue;
        if (slideHasOwnFinishMask && isFinishMaskToken(t)) continue;
        if (cardTagTokenAxis(t) && slideTagAxes.has(cardTagTokenAxis(t))) continue;
        if (axisRegisterTokenAxis(t) && slideSparkAxes.has(axisRegisterTokenAxis(t))) continue;
        if (slideHasOwnVenue && isVenueToken(t)) continue;
        if (slideHasOwnTypography && isTypographyToken(t)) continue;
        if (ALIGN_TOKENS.includes(t) && !keptDeckAlign.has(t)) continue;
        // `print` survives a slide's own scheme pin — see slidePinEvictsDeckToken.
        if (slideHasOwnColorMode && slidePinEvictsDeckToken(t)) continue;
        if (slideHasOwnInsight && t.startsWith('insight-')) continue;
        if (!cur.includes(t)) cur.push(t);
      }
      // After the deck's own tokens, against the slide's final class list.
      cur.push(...imageCardDeckTokens(cur, imageCardTokens));
      // A code or math slide with no venue keeps laptop (lib/core/resolve-venue.js `laptopKeepingToken`).
      const keepLaptop = laptopKeepingToken(cur);
      if (keepLaptop) cur.push(keepLaptop);
      cur.push(...coverDeckTokens(cur, coverTokens));
      token.attrSet('class', cur.join(' '));
    }
  });

  /**
   * CHART FINISH — its own pass, because it must run for EVERY deck and EVERY slide. `chart-finish:`
   * is a look with no absent state (lib/core/resolve-chart-finish.js), so a deck that says nothing
   * still wears the default, and the deck-token pass above is the wrong home for it twice over: it
   * returns early for a deck with no front matter, and a deck whose only tokens are this one would
   * otherwise be the only reason it ran. A slide carrying its own `chart-finish-*` or `color-intensity-*`
   * token keeps that axis; every other axis gets the deck's. It stamps the SECTION, not the chart, so a chart in a pane of a
   * `columns` slide (whose section never names the chart) is finished the same as a full-slide one.
   * Pushed to the end of the core chain so the class list is final, like the card-row pass below.
   * Not a pane's nested render (`env.paneBody`): the host section carries it for every pane.
   * Mirrors lib/runtime/index.js `stampChartFinish`.
   */
  markdown.core.ruler.push('chart_finish_stamp', (state) => {
    // A pane's body is rendered as a nested slide (lib/engine/index.js `renderPane`) and lifted into a
    // `<lat-pane>` of the host. It is not a slide: the host section carries the finish, and stamping the
    // pane too would let the deck's word beat a slide's own on every pane chart.
    if (state.env?.paneBody) return;
    const src = (state.env && (state.env.markdown || state.env.source)) || state.src || '';
    const value = readFrontMatterChartFinish(src) || '';
    for (const open of state.tokens) {
      if (open.type !== 'lattice_slide_open') continue;
      const cur = (open.attrGet('class') || '').split(/\s+/).filter(Boolean);
      const next = withChartFinishClasses(cur, value);
      if (next.join(' ') !== cur.join(' ')) open.attrSet('class', next.join(' '));
    }
  });

  /**
   * CARD-ROW composition — its own pass, because it must run for EVERY deck, and the
   * deck-token pass above returns early when a deck contributes no tokens of its own
   * (`if (!deckTokens.length) return`). A layout's declared default has to land on a
   * deck whose front matter says nothing at all — that is the common case.
   *
   * PUSHED to the end of the core chain rather than anchored after a named rule, so the
   * class list is final whatever else is registered: the layout name is settled (the
   * default-component pass lives in a LATER plugin function, so `ruler.after` on it throws
   * "Parser rule not found" at load time) and any `align-*` token, deck-wide or per-slide,
   * is already in place with slide-over-deck resolved. A compound per-slide class
   * (`align-bottom-right`) is split into its two atomic classes here, so the stage rules see them.
   */
  markdown.core.ruler.push('align_stamp', (state) => {
    for (const token of state.tokens) {
      if (token.type !== 'lattice_slide_open') continue;
      const raw = (token.attrGet('class') || '').split(/\s+/).filter(Boolean);
      const classes = expandAlignClasses(raw);
      if (classes.length !== raw.length) token.attrSet('class', classes.join(' '));
      stampAlign(token, classes);
    }
  });
}

/**
 * UP-AND-DOWN alignment — the LAYOUT declares its default (manifest `align`, baked into
 * align-catalog.generated.js) and the engine resolves it against whatever the author asked
 * for. Stamped as `data-align`; base.tokens.css turns that into `--align-v`, which the
 * layout reads in ONE declaration. A layout that declares no default resolves to null
 * and is not stamped; it reads the stage's `align-*` classes instead (stage.css).
 *
 * The CODA arm cannot be settled here — the `.cell-coda` cell is built later in the
 * pipeline and a token stream cannot see it — so the manifest's `withCoda` value rides
 * along as `data-align-coda`, and base CSS applies it under `:has(> .cell-coda)` — the same
 * direct-child contract `lib/core/coda.js` builds to. (`coda.css` keys on that cell too, but
 * always with a dock qualifier, so it is the CONTRACT these rules share, not a selector.) The
 * VALUE stays the manifest's; only the test for the shape is CSS's. Shared with the runtime
 * through lib/core/resolve-align.js (#1).
 */
function stampAlign(token, classes) {
  const family = token.attrGet('data-family');
  const resolved = resolveAlign({ classes, family });
  if (!resolved) return;
  token.attrSet('data-align', resolved);
  const withCoda = resolveAlign({ classes, family, hasCoda: true });
  if (withCoda && withCoda !== resolved) token.attrSet('data-align-coda', withCoda);
}

/**
 * markdown-it plugin: the DEFAULT LAYOUT. A section whose resolved class list
 * names no layout gets `content`, the catch-all prose layout — so a slide
 * written without a `<!-- _class: -->` directive renders as a Lattice slide
 * instead of unstyled markdown (#1292). See lib/core/resolve-component.js for
 * why the rule keys on the RESOLVED list rather than on the directive's presence.
 *
 * Ordered AFTER `deck_class_propagate` deliberately, so the rule reads a class
 * list every deck-wide register has already contributed to. Unlike propagation,
 * this rule has nothing to read from front matter, so it runs unconditionally —
 * a deck with no front matter at all is exactly the case it exists for.
 */
function defaultLayout(markdown) {
  markdown.core.ruler.after('deck_class_propagate', 'lattice_default_component', (state) => {
    for (const token of state.tokens) {
      if (token.type !== 'lattice_slide_open') continue;
      const cur = (token.attrGet('class') || '').split(/\s+/).filter(Boolean);
      const next = withDefaultLayout(cur);
      if (next !== cur) token.attrSet('class', next.join(' '));
    }
  });
}

/**
 * A layout's own `spectrum` answer (manifest field, lib/core/component-spectrum.js): a
 * layout with no spectrum, or one pinned to a style, wins over the deck's registers and the
 * slide's own spectrum classes. Ordered after the default-component pass so a slide that only
 * names its layout by default is covered, and unconditional (no front matter needed).
 */
function layoutSpectrum(markdown) {
  markdown.core.ruler.after('lattice_default_component', 'lattice_component_spectrum', (state) => {
    for (const token of state.tokens) {
      if (token.type !== 'lattice_slide_open') continue;
      const cur = (token.attrGet('class') || '').split(/\s+/).filter(Boolean);
      // The layout's chrome defaults ride the same pass (lib/core/component-chrome.js): `title` stamps
      // `no-header`, which switchSettle then weighs against an author's `with-header`.
      const next = applyLayoutChrome(applyLayoutSpectrum(cur));
      if (next !== cur) token.attrSet('class', next.join(' '));
    }
  });
}

/**
 * SETTLE EVERY SWITCH on each slide, once every class source has landed (the deck's `class:`, the
 * default layout, the layout's spectrum answer): `with-X` removes `no-X`, and `silent` adds
 * the `no-X` of each chrome band it covers that the slide did not bring back. The stylesheets then
 * key on `.no-X` alone. The precedence is lib/core/switches.js; the runtime does the same for a
 * Marp bundle (lib/runtime/index.js `settleSwitchesOn`).
 */
function switchSettle(markdown) {
  markdown.core.ruler.after('lattice_component_spectrum', 'lattice_switch_settle', (state) => {
    for (const token of state.tokens) {
      if (token.type !== 'lattice_slide_open') continue;
      const cur = (token.attrGet('class') || '').split(/\s+/).filter(Boolean);
      const next = settleSwitches(cur);
      if (next !== cur) token.attrSet('class', next.join(' '));
    }
  });
}

/**
 * Front-matter reader for the convenience `logo:` directive. Returns
 * `{ logo, style, on, brand }` or `null` when no logo is configured.
 */
function deckLogoRefusalFor(src) {
  const fmMatch = typeof src === 'string' ? frontMatterMatch(src) : null;
  return fmMatch ? deckLogoRefusal(logoFile(topLevelFrontMatterValue(fmMatch[1], 'logo'))) : null;
}

function readDeckLogoFrontMatter(src) {
  if (typeof src !== 'string' || !src.length) return null;
  const fmMatch = frontMatterMatch(src);
  if (!fmMatch) return null;
  // A built-in NAME (`logo: lattice`) becomes a data URI here, so every render path
  // that reads this config gets a mark that resolves on any surface — see
  // lib/core/logo-builtins.js for why a path cannot.
  const logo = resolveLogoRef(logoFile(topLevelFrontMatterValue(fmMatch[1], 'logo')));
  // Everything else about the logo is the `logo:` line's axis words — CLASS tokens on each
  // section (lib/core/resolve-logo.js), so this reader has nothing left to parse.
  return logo ? { logo } : null;
}

// The logo-tint helpers live in ./deck-logo-tint.js so the runtime can share them without bundling
// this file.
const { deckLogoTintSvg, deckLogoTintVars } = require('./deck-logo-tint');

/**
 * A section that already carries the deck logo — the idempotency guard.
 *
 * POSITION-INDEPENDENT AND TOKEN-AWARE, deliberately, because the first draft of this
 * guard was neither and that shipped a duplicate. It anchored on the logo being the
 * section's FIRST child; `applyFinishLayerToHtml` prepends the `.finish-layer` wrapper ahead
 * of it on every `finish` slide, so a second pass over the same document saw a
 * finish layer first, missed the mark that was plainly there, and injected another one —
 * two stacked logos at ~0.70 composite opacity on three of the six committed decks
 * that use `logo:`. Matching a class TOKEN rather than a `class="deck-logo…` prefix
 * closes the same hole from the other side (`class="brand deck-logo"`).
 *
 * It matches anywhere inside the section rather than only among its direct children —
 * the string stage has no cheap notion of "direct child", and `deck-logo` is
 * engine-owned chrome, so an author `<img>` deep in slide content carrying that exact
 * class is not a case worth splitting the guard for. Erring toward "already has one"
 * loses a mark on a pathological deck; erring the other way stacks marks on a real one.
 */
const HAS_DECK_LOGO_RE = /<img\b[^>]*\sclass="[^"]*\bdeck-logo\b[^"]*"/;

/**
 * HTML-stage helper: the convenience `logo:` front-matter directive. Injects
 * `<img class="deck-logo" …>` as the first child of every selected `<section>`.
 *
 * SLIDES ARE FOUND WITH THE SHARED WALKER, NOT `data-lattice-slide`. This used to
 * match `<section …data-lattice-slide="…">`, an attribute the OWNED engine
 * (`lib/engine`) never writes — so on the canonical render path this whole function
 * was dead code, and `logo:` produced nothing at all. The Studio, the playground and
 * every other browser surface render through that path and have no `.md` URL for the
 * runtime's DOM mirror to fetch its front matter from, so a deck with `logo:` showed
 * NO logo there for any value — an external `https:` URL, a site-relative path and a
 * `data:` URI alike (#1652). The reported symptom was "external URLs don't work"; the
 * defect was that no logo was ever injected. Only the export route hid it, because
 * there the runtime resolves the BAKED front-matter block and injects into the DOM.
 *
 * `splitSections` is the same depth-aware walker `fit-berth`, the progress Tile and
 * the watermark Tile use at this exact pipeline stage, and it finds the engine's
 * sections and Marp's alike — so one implementation now serves every render path
 * (HARD RULE #1) instead of one that silently served only the one that re-tags.
 *
 * Idempotent: a section whose first child is already a `.deck-logo` is left alone, so
 * the runtime's DOM mirror (which re-injects on every transform pass, and skips a
 * section that has one) and a re-processed engine document both converge.
 *
 * `deckOffset` IS THE SLIDE'S POSITION IN THE DECK, and `logo-on: title` is the only
 * reason it exists. That rule selects the deck's FIRST slide, and this function has
 * only ever had the document in front of it to decide firstness with — which is right
 * for a whole-deck render and wrong for every SLICE. Render slide 7 alone and its one
 * section is the document's first, so the logo is painted on a slide the deck does not
 * carry it on: the preview shows a mark the export will not. The slice-equivalence
 * sweep found this as 25 of its 27 unattributed residuals across `finish-showcase.md`
 * — the whole deck, every non-title slide — and it is what an unnamed residual bucket
 * costs (#1442). A caller that supplies a position (the Studio's slice route, via the
 * engine's `page.offset`) therefore gets firstness from the DECK; every caller that
 * supplies none is a whole-deck render and keeps the document reading, which is the
 * same one. Mirrors `svgA11yNames.applyToHtml(html, page?.offset)` two calls below it.
 */
function applyDeckLogoToHtml(html, markdown, deckOffset) {
  const cfg = readDeckLogoFrontMatter(markdown);
  if (!cfg) return html;
  const pieces = splitSections(String(html ?? ''));
  if (!pieces.some((p) => p.type === 'section')) return html;
  const htmlEscape = (s) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeSrc = htmlEscape(cfg.logo);
  const img = `<img class="deck-logo" src="${safeSrc}" alt="" aria-hidden="true">`;
  // A supplied offset > 0 says the first section BELOW is not the deck's first slide.
  // Absent or 0 leaves the reading exactly as it was: this document starts the deck.
  const slicedPastFirst = Number.isInteger(deckOffset) && deckOffset > 0;
  let firstSeen = false;
  let sectionIndex = -1;
  return pieces.map((p) => {
    if (p.type === 'gap') return p.text;
    sectionIndex += 1;
    const cls = p.cls.split(/\s+/).filter(Boolean);
    const isTitle = cls.includes('title');
    const isFirst = !firstSeen && !slicedPastFirst;
    firstSeen = true;
    // `no-logo` and the deck's `title` scope both read the slide's FINAL class list, where the
    // `logo:` axis words already sit (lib/core/resolve-logo.js).
    if (!logoShownOn(cls, { isFirst, isTitle })) return `${p.openTag}${p.inner}</section>`;
    if (HAS_DECK_LOGO_RE.test(p.inner)) return `${p.openTag}${p.inner}</section>`;
    let open = p.openTag;
    let tint = '';
    if (hasLogoTint(cls)) {
      // The id carries the slide's DECK position, so a slice render and the whole-deck render of
      // the same slide emit the same markup (the slice-equivalence sweep compares them).
      const tintIndex = (Number.isInteger(deckOffset) ? deckOffset : 0) + sectionIndex;
      // PREPEND into any existing style rather than replacing it: a Marp `<section>` legitimately
      // carries its own inline style, and a later author declaration of the same property then wins.
      const prior = readAttr(open, 'style');
      open = setAttr(open, 'style', prior ? `${deckLogoTintVars(tintIndex)}${prior}` : deckLogoTintVars(tintIndex));
      tint = deckLogoTintSvg(tintIndex);
    }
    return `${open}${img}${tint}${p.inner}</section>`;
  }).join('');
}

// `applyFinishLayerToHtml` lives in lib/core/finish-layer.js — moved there so the splitter
// (lib/core/auto-split.js), which this file transitively requires, can re-run it on the pages
// it re-authors without a require cycle (#2305). Re-exported below for every existing caller.

/* The meta, progress and watermark Tiles are self-contained Form Tiles (issue
 * #356): each owns its kernel (applyToHtml + applyToDom), CSS and manifest in
 * one folder under lib/forms/tile/<id>, so its logic is ONE shared
 * implementation across all three render paths instead of hand-copied here and
 * in a DOM mirror. The depth-aware <section> walker they share lives in
 * docs/src/lib/ordito/sections.ts. This file no longer owns any Form Tile injector.
 */

/* ── FORM — the composition model, applied to every slide ───────────────────
 * Form is not a feature flag and not a setting. Every deck composes as Form and
 * there is no way to turn it off or pick a mode: the `form:` front-matter key,
 * the per-slide `form` / `no-form` tokens and the retired `form: minimal` are
 * all gone (see engineering/decisions/2026-09-20-form-is-not-configurable.md).
 *
 * What survives is the FRAME choice, which was never the same question. A slide
 * composes under one Frame; the chrome-hosting `standard` Frame declares nine
 * Cells, and each of the ten SOVEREIGN Frames declares exactly one (`stage`).
 * Sovereignty is a property of the Frame, not an absence of Form.
 *
 * The one axis that could ever legitimately vary is the MEDIUM — `2d` today, a
 * spatial renderer (CSS-3D / WebXR) never. That is a renderer choice, not a deck
 * toggle, and nothing author-facing selects it
 * (engineering/decisions/2026-06-16-form-manifest-medium-independent-contract.md). */
// The Frame helpers (sovereign Frames, `form` class, Frame id) live in ./form-frame.js, so the
// runtime can share them without bundling this whole file (docs/route-budget.json `engineJsGz`).
const {
  SOVEREIGN_FRAMES_FALLBACK, SOVEREIGN_FRAMES, FORM_CLASS, FORM_MEDIUM,
  isSovereignFrame, frameIdFor, hostsChromeCells, formToggleClass,
} = require('./form-frame');

/**
 * Stamp the Form MODEL onto one section's open tag, and hand back the new tag.
 *
 * Two attributes, on EVERY slide, chrome-hosting or sovereign:
 *   · `data-form="2d"`  — this slide composes as Form, in the 2D medium. There is
 *     no other value today and no way for a deck to change it. A spatial renderer
 *     would be the second medium, chosen by the renderer and never by an author.
 *   · `data-frame="<id>"` — WHICH Frame carves it: `standard` for the chrome-hosting
 *     Frame, or the sovereign Frame's own id (`title`, `divider`, `closing`, `image`,
 *     `premise`, `scene`, `split-panel`, `split-compare`, `compare-code`, `topic`).
 *
 * THIS IS WHERE SOVEREIGNTY IS STATED POSITIVELY. It used to be spelled as an
 * ABSENT `form` class, which made "which Frame composes this slide" indistinguishable
 * from "is this Form at all" — and the documentation read it the second way. A reader
 * (or a stylesheet, or a future medium) now asks `data-frame` and gets a name.
 *
 * AUTHORITATIVE, not merely additive: an existing value is REPLACED, not respected.
 * The first cut only stamped when the attribute was absent, which made the engine's
 * own answer optional — a deck writing raw `<section data-form="spatial"
 * data-frame="evil">` into a slide kept both, and the docblock beside it claimed there
 * was "no way for a deck to change it". Harmless in itself (it is the author's own
 * deck, and nothing selects on these yet) and wrong in a way that matters: the whole
 * point of the pair is that it is the ENGINE's statement about the Frame. A value the
 * engine derives and a value an author typed cannot both be that.
 *
 * Still idempotent, in the stronger sense: running it twice yields the same answer,
 * because both values are derived — `FORM_MEDIUM` is a constant and `frameIdFor`
 * answers from a closed set (`SOVEREIGN_FRAMES` plus `standard`).
 */
// Any spelling of an attribute VALUE the HTML grammar admits: double-quoted,
// single-quoted, or unquoted. The strip below was double-quoted only, so
// `data-form='spatial'` and `data-form=spatial` survived as a DUPLICATE attribute —
// behaviorally harmless (HTML5 keeps the first occurrence, which is ours) and still
// wrong twice over: the docblock claims an existing value is replaced, and a duplicate
// attribute makes the exported document invalid for a validator or an XHTML consumer.
// The threat model here is hand-written HTML, which includes both other spellings.
// `i` AS WELL AS `g`: the stamp below matches `<section` case-insensitively, so an
// uppercase `<SECTION>` reaches this strip — and with a case-SENSITIVE strip a forged
// `DATA-FORM=` survived it and the tag came out carrying the attribute TWICE, which is
// the exact duplicate-attribute hazard the note above says this strip exists to close.
/** ECMAScript `\s`, one character at a time (linear). */
const isSpaceCode = (c) => /\s/.test(String.fromCharCode(c));

/**
 * `tag.replace(new RegExp(`\\s+${name}=(?:"[^"]*"|'[^']*'|[^\\s>]*)`, 'gi'), '')` in one pass (regex PR 3): the unanchored `\s+` retried a
 * blank run from every start inside it, n² on an open tag with a long run. Every start in one run reaches the same
 * `name=`, so a match starts at the run's first blank. The value is `"…"` or `'…'` when that quote closes, else whatever
 * runs to a blank or `>` (the regex's third alternative). The name compares ASCII case-insensitively, as `/i` does.
 */
function stripAttr(tag, name) {
  const s = String(tag);
  const lower = s.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const key = `${name}=`;
  let out = '';
  let last = 0;
  let i = 0;
  while (i < s.length) {
    if (!isSpaceCode(s.charCodeAt(i))) { i++; continue; }
    let j = i;
    while (j < s.length && isSpaceCode(s.charCodeAt(j))) j++;
    if (!lower.startsWith(key, j)) { i = j; continue; }
    let v = j + key.length;
    const q = s[v];
    const close = q === '"' || q === "'" ? s.indexOf(q, v + 1) : -1;
    if (close >= 0) v = close + 1;
    else while (v < s.length && s[v] !== '>' && !isSpaceCode(s.charCodeAt(v))) v++;
    out += s.slice(last, i);
    last = i = v;
  }
  return last === 0 ? s : out + s.slice(last);
}
// No lookbehind, and the reason is narrower than "lookbehinds are hazardous here".
// A guard against a prefixed sibling like `data-lattice-data-frame` is unnecessary either
// way: the pattern requires WHITESPACE immediately before `data-frame=`, and a prefixed
// name has none. What made it worth removing rather than leaving inert is that ONE
// spelling of it is actively wrong — `(?<![-\w])`, which also excludes word characters.
// Once `data-form` is stripped first, `data-frame` follows `<section` directly, so the
// preceding character is `n`: `(?<!-)` succeeds on it and strips correctly, `(?<![-\w])`
// fails and skips, and a second pass emits the attribute TWICE. The idempotency assertion
// below is what caught that, on an intermediate edit that never reached a commit.


function stampFormAttrs(openTag, classAttr) {
  const attrs = ` data-form="${FORM_MEDIUM}" data-frame="${frameIdFor(classAttr)}"`;
  return stripAttr(stripAttr(openTag, 'data-form'), 'data-frame')
    // CASE-INSENSITIVE, and the `$&` keeps the author's own spelling. HTML tag
    // names are case-insensitive, and the shared walker reads `<SECTION>` as a
    // section — so a case-SENSITIVE stamp here left such a slide carrying the
    // `form` class (added by the attribute-position walk, which reads the name
    // case-insensitively too) but NO `data-frame`. That is exactly the
    // half-stamped state `test/integration/invariants/frame-identity-agrees.test.js`
    // exists to forbid: chrome claimed by the class, Frame identity missing.
    .replace(/^<section\b/i, (m) => m + attrs);
}

/**
 * HTML-stage helper: apply Form to rendered HTML. Stamps `data-form` + `data-frame`
 * on every eligible TOP-LEVEL `<section>`, and adds the `form` CLASS to the
 * chrome-hosting ones. Runs FIRST, before the registry, so masthead-lift et al. see
 * the class. Uses the depth-aware splitSections walker, so it only rewrites real
 * slide sections — a raw `<section>` in slide content is nested and left untouched.
 * (lib/engine — which the emulator runs — applies this same function in its
 * renderHtml, before its registry pass.)
 *
 * Takes no deck source: there is nothing in the front matter left to read.
 */
function applyFormToHtml(html) {
  return splitSections(html).map((p) => {
    if (p.type === 'gap') return p.text;
    // `data-split-role` marks a section the SPLIT ENVELOPE composed, not one an author
    // wrote — so the strip does not apply to it, exactly as in the DOM twin. This pass
    // does not meet one in the shipped pipeline, because auto-split runs later and in the
    // browser; it is read anyway so the twins give the same answer for the same input
    // rather than only for the inputs the current pass ordering happens to deliver. A
    // deck forging the attribute in raw HTML was the one shape where they disagreed.
    const next = formToggleClass(p.cls, { authored: !/\sdata-split-role=/.test(p.openTag) });
    // REWRITE the class attribute the walker READ, through the same
    // attribute-position walk — so a single-quoted `class='…'` is replaced
    // rather than joined by a second attribute, and a ` class=` appearing
    // inside ANOTHER attribute's value is not mistaken for this one.
    let openTag = next === p.cls ? p.openTag : withClass(p.openTag, next);
    openTag = stampFormAttrs(openTag, next);
    return openTag + p.inner + '</section>';
  }).join('');
}

/**
 * Universal state-token marker decoder: `stateClassesFor` in lib/core/checks-registry.js maps
 * each of the six markers to the semantic + shape classes the universal CSS recipe paints,
 * with ONE meaning per marker in every layout. Every reader below is that kernel's
 * `readLeadingMarker` / `leadingMarkerPrefix` (lib/core/checks-leading.js, the list-text
 * grammar); none retypes it.
 */

/**
 * markdown-it plugin: a check leading a nested list item inside a `.verdict-grid` (or
 * `.pricing`, which shares the nested-card shape — features per tier) section is composed
 * into a container by the checks plugin's compose (its `composeHtml` service): a PILL holding the check and the label on
 * verdict-grid, a ROW (the check, then the label) on pricing. The layout draws no chip of
 * its own (engineering/decisions/2026-10-18-checks.md §6 option C); the `.badge` span it used
 * to build is gone.
 *
 * No layout-dependent reading: verdict-grid's "not met" is `[!]`, and `[ ]` is the open
 * ring here as everywhere. It used to be overloaded (✕ in verdict-grid, ring elsewhere),
 * which drew a red ✕ on a pricing card under a legend showing the ring.
 */
function verdictGridBadges(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'verdict_grid_badges', (state) => {
    let inVerdictGrid = false;
    let container = 'pill';
    let listDepth = 0;
    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        const cls = token.attrGet('class') || '';
        inVerdictGrid = cls.includes('verdict-grid') || cls.includes('pricing');
        // A slide carrying both classes is a verdict grid; pricing alone draws rows.
        container = cls.includes('verdict-grid') ? 'pill' : 'row';
        listDepth = 0;
        continue;
      }
      if (token.type === 'lattice_slide_close') {
        inVerdictGrid = false;
        continue;
      }
      if (!inVerdictGrid) continue;
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        listDepth++;
        continue;
      }
      if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
        listDepth--;
        continue;
      }
      if (token.type !== 'inline' || listDepth < 2 || !token.children) continue;
      // The label is the DOM's `textContent`, exactly what the runtime mirror reads:
      // text children only, with an inline-HTML child's TAG dropped (its text sits in
      // the sibling text tokens). Joining the raw tags in and escaping them printed
      // `<em>` as literal characters; leaving them unescaped let a typed `&lt;`
      // become live markup on this path only.
      const text = token.children
        .map((c) => (c.type === 'html_inline' ? '' : c.content || ''))
        .join('')
        .trim();
      const m = readLeadingMarker(text);
      if (!m) continue;
      const htmlToken = new token.children[0].constructor('html_inline', '', 0);
      htmlToken.content = composeHtml(m.marker, m.rest, container);
      token.children = [htmlToken];
    }
  });
}

/**
 * markdown-it plugin: wraps a state marker leading a <td> cell's text in
 * `<span class="state {sem} {shape}">…</span>`.
 *
 * TWO slide classes reach this. `obligation-matrix` is the layout built around
 * a coverage grid. `state-cells` is the UNIVERSAL opt-in (HARD RULE #29): any
 * slide with a table can carry it and get the same decoding, so a comparison
 * table can paint the color-blind-safe status disc instead of a typed `✓` — the
 * thing `lint:deck` points every typed check at. Widening the existing decoder
 * rather than adding a second one keeps ONE parse for the marker grammar
 * (HARD RULE #1); the mirror in lib/runtime/index.js, which an Export-to-Marp
 * bundle takes, tests the same pair.
 */
function obligationMatrixBadges(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'obligation_matrix_badges', (state) => {
    let inMatrix = false;
    let inTd = false;
    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        inMatrix = /\b(?:obligation-matrix|state-cells)\b/.test(token.attrGet('class') || '');
        inTd = false;
        continue;
      }
      if (token.type === 'lattice_slide_close') {
        inMatrix = false;
        continue;
      }
      if (!inMatrix) continue;
      if (token.type === 'td_open') {
        inTd = true;
        continue;
      }
      if (token.type === 'td_close') {
        inTd = false;
        continue;
      }
      if (token.type !== 'inline' || !inTd || !token.children) continue;
      // The label is the DOM's `textContent`, exactly what the runtime mirror reads:
      // text children only, with an inline-HTML child's TAG dropped (its text sits in
      // the sibling text tokens). Joining the raw tags in and escaping them printed
      // `<em>` as literal characters; leaving them unescaped let a typed `&lt;`
      // become live markup on this path only.
      const text = token.children
        .map((c) => (c.type === 'html_inline' ? '' : c.content || ''))
        .join('')
        .trim();
      const m = readLeadingMarker(text);
      if (!m) continue;
      const { sem, shape } = stateClassesFor(m.marker);
      const htmlToken = new token.children[0].constructor('html_inline', '', 0);
      htmlToken.content = `<span class="state ${sem} ${shape}">${markdown.utils.escapeHtml(m.rest)}</span>`;
      token.children = [htmlToken];
    }
  });
}

/**
 * The text a cell's inline token would have as DOM `textContent` — NOT its raw
 * markdown source.
 *
 * This exists because the two render paths read the same cell from different
 * places: this walker has markdown-it tokens, and the DOM mirror in
 * lib/runtime/index.js has `textContent`. Handing the kernel `token.content`
 * fed it link and image SYNTAX, so the two disagreed on exactly the inputs the
 * kernel's tests are about — `[2024](https://x)` is not numeric as source but
 * `2024` is once rendered, and `![acme](a.png)` is a non-empty string as source
 * while an `<img>` contributes nothing to `textContent` at all.
 *
 * So walk the children the way the DOM would: text and inline code contribute
 * their content, a link contributes its inner text (its own text children are
 * siblings between `link_open` / `link_close`, so they arrive on their own), an
 * image contributes NOTHING, and a break contributes nothing — `<br>` has no
 * text. Entities are already decoded in a `text` token's content, so they need
 * no handling here and match the DOM for free.
 */
function inlineTextContent(token) {
  const kids = token?.children;
  if (!Array.isArray(kids)) return String(token?.content || '');
  let out = '';
  for (const k of kids) {
    if (k.type === 'text' || k.type === 'code_inline') out += k.content || '';
    else if (k.type === 'softbreak') out += ' ';
  }
  return out;
}

/**
 * markdown-it plugin: stamps `lat-row-label` on a table whose FIRST COLUMN holds
 * row labels, so base's `td:first-child` switch turns on for that table alone.
 *
 * The verdict is NOT taken here — `lib/core/table-row-label.js` owns it, and the
 * DOM mirror in lib/runtime/index.js calls the same function on the same table
 * (HARD RULE #1). This walker's only job is to hand that kernel the two things
 * it needs — the header cells and the first cell of each body row — and to put
 * the answer back on the `table_open` token.
 *
 * Runs on a slide carrying `table`, `with-row-label` or `no-row-label`. A plain table
 * on any other slide is untouched, which is deliberate: base.elements.css
 * refuses first-column emphasis by default, and the great majority of tables in
 * this repo are plain tables that have never asked for it. `with-row-label` is how a
 * plain table opts IN. (An earlier draft of this line put a number on that
 * majority. Nothing committed re-derives it — the corpus test in
 * test/unit/core/table-row-label.test.js counts tables, not opt-in slides — so
 * the number was folklore dressed as a measurement, and it is gone rather than
 * re-guessed.)
 *
 * Per table, not per slide — a slide may hold two tables and they may disagree.
 * The stamp therefore lands on the `table_open` token, which is held by
 * reference and written at `table_close`, once the body has been seen.
 *
 * RAW HTML: NOT PARSED, AND NOT DROPPED EITHER. markdown-it hands a table an
 * author wrote as raw `<table>` through as an opaque `html_block`, so its rows
 * never enter this token stream and no verdict can be taken. Leaving it there was
 * a regression against `compare-table`, which styled `td:first-child`
 * unconditionally. So this walker writes down what it DOES know: it stamps the
 * negative verdict as well as the positive one, and marks the slide with
 * `RAW_TABLES_CLASS` from a substring test on the block. base.variants.css then
 * emphasizes a table carrying neither verdict. The substring test is safe where a
 * parse was not, because it decides the SCOPE of a CSS fallback, never a verdict.
 *
 * An `html_block` arm was written to close that and REMOVED, because a reader
 * narrow enough to be safe is too narrow to be right. Measured, it disagreed
 * with the mirror on eight shapes — a header row mixing `th` and `td`, an HTML
 * comment containing `<tr>`, a `>` inside an attribute value, an unclosed `td`,
 * `<template>` rows, `&mdash;`, a table split across blocks — and on two raw
 * tables in ONE block it merged their rows and stamped the WRONG one. Its
 * attribute rewrite also wrote the class into `data-class` (the `\b` trap of
 * #1358) and dropped the stamp on an unquoted `class=`. One narrow gap that is
 * always the same is worth more than a reader that is confidently wrong on
 * eight shapes; the gap is the safer half, since it under-stamps rather than
 * stamping the wrong column. See engineering/decisions/2026-09-20-table-component.md.
 */
function tableRowLabels(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'table_row_labels', (state) => {
    // The DECK's `class:` tokens, read here from the front matter because this rule runs before
    // `deck_class_propagate` has put them on each slide (moving it later would land it after the
    // badge plugins, which change what a cell's text reads as). Without them a deck-wide
    // `class: no-row-label` was silently ignored on this path while the runtime, which reads the
    // stamped section, honored it. The switch rule (lib/core/switches.js) then lets one slide's
    // `with-row-label` win over it.
    const src = (state.env && (state.env.markdown || state.env.source)) || state.src || '';
    const fmMatch = frontMatterMatch(src);
    const deckTokens = fmMatch ? deckClassTokensFromFrontMatter(fmMatch[1]) : [];
    let classTokens = null;
    let slideOpen = null; // the lattice_slide_open token, held so a raw <table> can mark it
    let open = null;      // the table_open token awaiting its verdict
    let headers = null;   // header-row cells, or null once the header is closed
    let firstColumn = null;
    let inHead = false;
    let cellIndex = -1;   // -1 = not inside a row
    let capture = false;  // this cell's inline text is wanted

    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        // TOKEN EQUALITY, never a regex. `\btable\b` matches INSIDE `table-fill`
        // and `no-table-stripes` — `-` is a non-word character, so the boundary holds
        // — and both of those are geometry/zebra switches that say nothing about
        // whether column one is a label. A slide carrying only `table-fill` was
        // being walked and stamped, which shipped bold row labels onto
        // examples/universal-table.md's own two-switches slide. It also split the
        // two render paths, because the DOM mirror selects `section.table` and
        // matches the class exactly. Any future `table-*` modifier would have
        // inherited the bug for free.
        const tokens = [...deckTokens, ...String(token.attrGet('class') || '').split(/\s+/).filter(Boolean)];
        classTokens = tokens.some((t) => t === 'table' || t === 'with-row-label' || t === 'no-row-label')
          ? tokens
          : null;
        slideOpen = classTokens ? token : null;
        continue;
      }
      if (token.type === 'lattice_slide_close') { classTokens = null; slideOpen = null; continue; }
      if (!classTokens) continue;

      switch (token.type) {
        case 'table_open':
          open = token; headers = []; firstColumn = []; inHead = false; cellIndex = -1;
          break;
        case 'thead_open': inHead = true; break;
        case 'thead_close': inHead = false; break;
        case 'tr_open': cellIndex = 0; break;
        case 'tr_close': cellIndex = -1; break;
        case 'th_open':
        case 'td_open':
          // The header row in FULL (the kernel counts its cells to spot a
          // single-column table), but only column ZERO of a body row.
          capture = open != null && (inHead || cellIndex === 0);
          break;
        case 'th_close':
        case 'td_close':
          capture = false;
          if (cellIndex >= 0) cellIndex++;
          break;
        case 'inline':
          if (!capture || open == null) break;
          if (inHead) headers.push(inlineTextContent(token));
          else if (cellIndex === 0) firstColumn.push(inlineTextContent(token));
          break;
        case 'html_block': {
          // A SUBSTRING TEST, not a parse — that distinction is the whole design.
          // The reader that tried to parse this token was wrong on eight shapes and
          // stamped the wrong table when one block held two. All this needs to know
          // is "might this slide contain a raw table", because the consequence is a
          // CSS fallback scoped to the slide, not a verdict about any one table. A
          // false positive costs nothing: the fallback only reaches tables carrying
          // NEITHER verdict class, and every pipe table on the slide carries one.
          if (slideOpen && /<table[\s>]/i.test(token.content || '')) {
            const prev = slideOpen.attrGet('class');
            if (!String(prev || '').split(/\s+/).includes(RAW_TABLES_CLASS)) {
              slideOpen.attrSet('class', prev ? `${prev} ${RAW_TABLES_CLASS}` : RAW_TABLES_CLASS);
            }
          }
          break;
        }
        case 'table_close': {
          // BOTH verdicts are stamped. The positive one drives the emphasis; the
          // negative one is what tells CSS "this table was judged and declined",
          // so the raw-HTML fallback can tell it apart from a table nothing judged.
          if (open) {
            const cls = resolveRowLabel(classTokens, { headers, firstColumn })
              ? ROW_LABEL_CLASS
              : ROW_LABEL_OFF_CLASS;
            const prev = open.attrGet('class');
            open.attrSet('class', prev ? `${prev} ${cls}` : cls);
          }
          open = null; headers = null; firstColumn = null;
          break;
        }
        default:
          break;
      }
    }
  });
}

/**
 * markdown-it plugin: names each table's narrow layout and labels its cells, so
 * base.table-reflow.css can turn the table into cards or label/value pairs when its
 * box runs out of width.
 *
 * The verdict is NOT taken here — `lib/core/table-shape.js` owns it, and the DOM
 * mirror (`applyToDom` in lib/runtime/table-shape-dom.js, called from lib/runtime/index.js) asks the same
 * kernel of the same table (HARD RULE #1). This walker hands the kernel the header
 * cells and every body cell, then writes three things back:
 *   - `data-lat-reflow` on the table: its layout (`cards`, `pairs`, `runs`, `options`,
 *     `ranked`, `schedule`, `lists`) or `none`. Every judged table carries it, so the
 *     mirror can tell a settled table from an unjudged one.
 *   - the reflow class (`lat-reflow-<layout>`) when there is a layout.
 *   - `data-lat-col` on each body cell: its column header as plain text, which the card
 *     and pair layouts print beside or above the value.
 *   - `data-lat-row` on each body cell after the first, for the layouts that repeat the
 *     row labels (`runs`, `options`): its row's first cell as plain text.
 *   - ARIA roles (`table`, `row`, `columnheader`, `cell`) on a table that reflows, since a
 *     `display` change can drop the element's table semantics in some browsers.
 *
 * EVERY SLIDE, unlike the row-label walker: a plain table in a half pane is the
 * commonest table that runs out of width. The stamp changes no rendered pixel at
 * full width; the CSS switches only inside a container query. Tables that
 * layouts and charts consume pass through too: their own walkers match cells as
 * `<td\b[^>]*>`, which an added attribute does not disturb, and base scopes the
 * layout to the tables it already styles.
 *
 * Runs right after `table_row_labels`, for the same reason that rule runs where it
 * does: before the badge plugins replace a cell's children with an `html_inline`
 * token the text extractor skips. Per slide, not per deck: a deck-level
 * `class: no-table-reflow` has not reached the section yet at this point, exactly
 * as for `no-row-label` (a pane takes the host's override in lib/core/panes.js). A raw `<table>`
 * block is opaque here and keeps its shape; the slide carries `RAW_REFLOW_ATTR` so the DOM mirror
 * leaves it alone as well.
 */
function tableReflow(markdown) {
  markdown.core.ruler.after('table_row_labels', 'table_reflow', (state) => {
    let classTokens = [];
    let open = null;      // the table_open token awaiting its verdict
    let headers = null;
    let rows = null;      // body rows of cell text
    let cells = null;     // body rows of td_open tokens, parallel to `rows`
    let inHead = false;
    let cellIndex = -1;
    let cellOpen = null;  // the th/td token whose inline text comes next
    let structure = null; // every tr/th/td open token, for the ARIA roles a reflow needs
    let slideOpen = null;

    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        classTokens = String(token.attrGet('class') || '').split(/\s+/).filter(Boolean);
        slideOpen = token;
        continue;
      }
      if (token.type === 'lattice_slide_close') { classTokens = []; slideOpen = null; continue; }
      switch (token.type) {
        case 'html_block':
          // A raw `<table>` is opaque here and keeps its shape. Say so on the slide, so the DOM
          // mirror, which CAN read it, leaves it alone too and every surface shows the same table.
          if (slideOpen && /<table[\s>]/i.test(token.content || '')) slideOpen.attrSet(RAW_REFLOW_ATTR, '');
          break;
        case 'table_open':
          open = token; headers = []; rows = []; cells = []; structure = []; inHead = false; cellIndex = -1;
          break;
        case 'thead_open': inHead = true; break;
        case 'thead_close': inHead = false; break;
        case 'tr_open':
          if (open) structure.push([token, 'row']);
          cellIndex = 0;
          if (open && !inHead) { rows.push([]); cells.push([]); }
          break;
        case 'tr_close': cellIndex = -1; break;
        case 'th_open':
        case 'td_open':
          cellOpen = open ? token : null;
          if (open) structure.push([token, token.type === 'th_open' ? 'columnheader' : 'cell']);
          if (cellOpen && !inHead && cells.length) cells[cells.length - 1][cellIndex] = token;
          break;
        case 'th_close':
        case 'td_close':
          if (cellOpen && !inHead && rows.length && rows[rows.length - 1][cellIndex] == null) rows[rows.length - 1][cellIndex] = '';
          cellOpen = null;
          if (cellIndex >= 0) cellIndex++;
          break;
        case 'inline':
          if (!cellOpen || !open) break;
          if (inHead) headers[cellIndex] = inlineTextContent(token);
          else if (rows.length) rows[rows.length - 1][cellIndex] = inlineTextContent(token);
          break;
        case 'table_close': {
          if (open) {
            const reflow = tableShapeKernel.resolveReflow(classTokens, { headers, rows });
            open.attrSet('data-lat-reflow', reflow || 'none');
            if (reflow) {
              const cls = tableShapeKernel.REFLOW_CLASS[reflow];
              const prev = open.attrGet('class');
              open.attrSet('class', prev ? `${prev} ${cls}` : cls);
              // ARIA roles, because the reflow changes `display` and some browsers then stop
              // exposing the element as a table: the roles keep rows and cells navigable.
              open.attrSet('role', 'table');
              for (const [t, role] of structure) if (t.attrGet('role') == null) t.attrSet('role', role);
              // A card's label column, sized from its longest label (lib/core/table-shape.js).
              if (reflow === 'cards') open.attrSet('data-lat-labels', tableShapeKernel.labelColumn(headers));
              // Markdown's inline `text-align` moves to `data-lat-align`, which the table form
              // honors and a card ignores: no stylesheet rule can outrank an inline style.
              for (const [t] of structure) {
                if (t.type !== 'td_open' && t.type !== 'th_open') continue;
                const { align, rest } = tableShapeKernel.splitAlign(t.attrGet('style'));
                if (!align) continue;
                t.attrSet('data-lat-align', align);
                if (rest) t.attrSet('style', rest);
                else t.attrs = t.attrs.filter(([k]) => k !== 'style');
              }
              // A layout that repeats the row labels (runs, options) gives each value cell its
              // row's label as well, which the block prints beside the value.
              const rowLabeled = tableShapeKernel.ROW_LABELED.includes(reflow);
              cells.forEach((row, r) => {
                row.forEach((td, i) => {
                  if (td && headers[i] != null && td.attrGet('data-lat-col') == null) {
                    td.attrSet('data-lat-col', tableShapeKernel.labelText(headers[i]));
                  }
                  if (td && rowLabeled && i > 0 && td.attrGet('data-lat-row') == null) {
                    td.attrSet('data-lat-row', tableShapeKernel.rowLabelText(rows[r][0]));
                  }
                });
              });
            }
          }
          open = null; headers = null; rows = null; cells = null; cellOpen = null; structure = null;
          break;
        }
        default:
          break;
      }
    }
  });
}

/**
 * markdown-it plugin: on `matrix-grid` slides, wraps `[x]/[-]/[ ]` text inside
 * <td> cells in `<span class="cell {shape}">…</span>`. Unlike obligation-
 * matrix's pass/warn/fail semantics (stateClassesFor), matrix-grid's three
 * states are POSITIONAL — filled (this row's position), outlined (reachable),
 * empty (not applicable) — colored by the row's own category hue via CSS
 * (--row-hue), not a status palette, so no semantic class is emitted here.
 */
function matrixGridCells(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'matrix_grid_cells', (state) => {
    let inMatrix = false;
    let inTd = false;
    // The 0-based body row, for the filled cell's hue (the kernel's markContract). Header
    // rows are not counted, matching the stylesheet's `tbody tr:nth-child` cycle.
    let inBody = false;
    let row = -1;
    let classes = []; // the slide's class tokens, for the chart's record decision
    // A cell that is the chart's one record (`{done}`) is claimed by the SAME decision and the SAME place counting
    // the pill pass uses (lib/core/chart-places.js): a quoted table, a second or raw-HTML-preceded table, and a
    // cell with anything beside the record are not the chart's, here as there.
    const tracker = createPlaceTracker();
    for (let ti = 0; ti < state.tokens.length; ti++) {
      const token = state.tokens[ti];
      if (token.type === 'lattice_slide_open') {
        classes = (token.attrGet('class') || '').split(/\s+/);
        inMatrix = classes.includes('matrix-grid');
        inTd = false;
        tracker.reset(inMatrix);
        continue;
      }
      tracker.enter(state.tokens, ti);
      if (token.type === 'tbody_open') { inBody = true; row = -1; continue; }
      if (token.type === 'tbody_close') { inBody = false; continue; }
      if (token.type === 'tr_open' && inBody) { row++; continue; }
      if (token.type === 'lattice_slide_close') {
        inMatrix = false;
        continue;
      }
      if (!inMatrix) continue;
      if (token.type === 'td_open') {
        inTd = true;
        continue;
      }
      if (token.type === 'td_close') {
        inTd = false;
        continue;
      }
      if (token.type !== 'inline' || !inTd || !token.children) continue;
      // Marker parse + markup come from the shared kernel (lib/core/matrix-grid-
      // cells.js), so this render path and the runtime's DOM mirror can't drift.
      // A cell written as the chart's one record (`{done}`) reads as the marker its shortcut names.
      const places = tracker.inline(token);
      let record = null;
      if (places) {
        for (const child of token.children) {
          if (child.type !== 'code_inline') continue;
          const place = places.placeOf(child);
          if (place && ownsRecordSpan(classes, child.content, place)) { record = child.content; break; }
        }
      }
      const parsed = matrixGridCellKernel.parseCell((record && gridCellText('matrix-grid', record)) || token.children.map((c) => c.content || '').join(''));
      if (!parsed) continue;
      const htmlToken = new token.children[0].constructor('html_inline', '', 0);
      htmlToken.content = matrixGridCellKernel.cellHtml(parsed, inBody ? row : undefined);
      token.children = [htmlToken];
    }
  });
}

/**
 * markdown-it plugin: on a `checklist` slide, marks each top-level list item whose
 * text begins with a state marker with the state classes; strips the marker.
 */
function checklistItemStates(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'checklist_item_states', (state) => {
    let inChecklist = false;
    let listDepth = 0;
    let pendingItemOpen = null;
    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        inChecklist = /\bchecklist\b/.test(token.attrGet('class') || '');
        listDepth = 0;
        pendingItemOpen = null;
        continue;
      }
      if (token.type === 'lattice_slide_close') {
        inChecklist = false;
        continue;
      }
      if (!inChecklist) continue;
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        listDepth++;
        continue;
      }
      if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
        listDepth--;
        continue;
      }
      if (token.type === 'list_item_open' && listDepth === 1) {
        pendingItemOpen = token;
        continue;
      }
      if (token.type !== 'inline' || !pendingItemOpen || !token.children) continue;
      const textChild = token.children.find((c) => c.type === 'text');
      if (!textChild) {
        pendingItemOpen = null;
        continue;
      }
      const m = leadingMarkerPrefix(textChild.content);
      if (!m) {
        pendingItemOpen = null;
        continue;
      }
      const { sem, shape } = stateClassesFor(m.marker);
      const stateClass = `state ${sem} ${shape}`;
      const cur = pendingItemOpen.attrGet('class');
      pendingItemOpen.attrSet('class', cur ? `${cur} ${stateClass}` : stateClass);
      textChild.content = textChild.content.slice(m.length);
      pendingItemOpen = null;
    }
  });
}

/**
 * markdown-it plugin: `{LABEL}` inside SINGLE-backtick inline code becomes a
 * shaped pill. Universal — every slide, every layout.
 *
 * The decision of what qualifies lives in `lib/plugins/pills/pills.inline.js`, shared with
 * the runtime's DOM mirror (HARD RULE #1), so the two render paths cannot drift.
 *
 * THE ESCAPE IS A BACKSLASH, and this docblock used to describe a different one. The
 * first cut keyed on `markup === '`'` — CommonMark's double-backtick form — which works
 * here and is INVISIBLE to the runtime mirror, because marp-core renders `` `{LIVE}` ``
 * and ``` ``{LIVE}`` ``` to the same `<code>`. See `lib/core/inline-code-directives.js`.
 * A consequence worth stating plainly: ``` ``{LIVE}`` ``` now DISPATCHES, on both paths.
 */
function inlinePills(markdown) {
  markdown.core.ruler.push('lattice_inline_pills', (state) => {
    // `inline-code: literal` turns the grammar off — every single-backtick span stays a
    // `<code>`, INCLUDING one carrying a backslash, which is deliberate: with no grammar
    // running there is nothing to escape FROM, and stripping the backslash would silently
    // edit an author's text.
    //
    // GATED ON THE RESOLVED SECTION CLASS, NOT ON FRONT MATTER — and that is the whole
    // correctness argument. `deckClassPropagate` is registered BEFORE this rule precisely
    // so every deck-wide token is already on the slide-open token when we get here, so
    // reading the class means this path answers the same question the runtime's
    // `isLiteralElement` answers, from the same signal, per slide. A first cut read the
    // deck's front matter and returned early, and an independent checker found three
    // separate defects falling out of that one asymmetry: a per-slide
    // `<!-- _class: inline-code-literal -->` was documented as working and did not, a
    // deck-wide `class: inline-code-literal` (the spelling the docs teach for raw Marp)
    // stamped the token and still drew the pills, and the same deck rendered one way
    // through the engine and the other through the runtime with no warning on either.
    //
    // The env flag is the INLINE re-entry: `lib/engine/slides.js` renders `header:` and
    // `footer:` through `md.renderInline`, which sees no slide tokens at all, so it hands
    // the answer down instead. Without it, a literal deck kept drawing pills in its
    // chrome — the two directives a foreign deck is most likely to carry.
    if (state.env?.latticeInlineCodeLiteral) return;
    // The plugins this deck did not load (lib/engine/index.js `buildMd`); their inline kinds and
    // services stay out of the dispatch. Absent outside the engine (a bare markdown-it), so every row runs.
    const off = state.md.latticePluginsOff || null;
    let slideLiteral = false;
    // A slide whose layout owns its list rows' spans (flowchart: `{diamond, c2}` is a
    // style there, though it would read as a pill) leaves every row span to the layout
    // — after resolving escapes, which are escapes everywhere. Same rule, same catalog, as the runtime's `isOwnedElement`.
    let slideOwnsRows = 0; // the deepest list item the slide's layout reads (0: none)
    let firstListOnly = false; // the owner reads only the slide's first list (its `rowDepth`)
    let slideClasses = []; // the slide's class tokens, for a chart's row record
    let slideRecords = false; // the slide's chart reads `{…}` row records (lib/core/chart-rows.js)
    // The token index of the slide's PLACED picture (the record's shortcut), or -1: decided by lib/core/placed-picture.mjs, the
    // one rule Export-to-Marp, Compose, the photo finder and the image lint ask too (engineering/decisions/2026-10-16-media-plugins.md §9, 2026-11-11).
    let placedAt = -1;
    // Where a code span sits (depth, quote, first list or table, the rows above it) is counted once, in
    // lib/core/chart-places.js, shared with lint; this pass asks it and decides nothing about place itself.
    const tracker = createPlaceTracker();
    for (let ti = 0; ti < state.tokens.length; ti++) {
      const token = state.tokens[ti];
      if (token.type === 'lattice_slide_open') {
        const cls = (token.attrGet('class') || '').split(/\s+/);
        slideClasses = cls;
        let end = ti + 1;
        while (end < state.tokens.length && state.tokens[end].type !== 'lattice_slide_close' && state.tokens[end].type !== 'lattice_slide_open') end++;
        // A background image the slide already has (a `backgroundImage` directive) is its photo. A `backgroundColor` writes
        // `background-image: none`, which places nothing.
        const backgroundImage = (token.attrGet('style') || '').split(';').some((decl) => {
          const at = decl.indexOf(':');
          return at > 0 && decl.slice(0, at).trim() === 'background-image' && decl.slice(at + 1).trim().toLowerCase() !== 'none';
        });
        placedAt = placedPictureIndex(state.tokens, ti + 1, end, cls, { backgroundImage });
        slideRecords = recordChart(cls) !== null;
        tracker.reset(slideRecords);
        slideLiteral = cls.includes(INLINE_CODE_LITERAL);
        slideOwnsRows = ownedRowDepth(cls);
        firstListOnly = ownsFirstListOnly(cls);
        continue;
      }
      tracker.enter(state.tokens, ti);
      if (slideLiteral) continue;
      if (token.type !== 'inline' || !token.children) continue;
      const rowOwned = tracker.itemDepth > 0 && tracker.itemDepth <= slideOwnsRows && (!firstListOnly || tracker.topLists === 1);
      // The places of this token's code children, read before any child is resolved (null: no record can sit here).
      const places = tracker.inline(token);
      // MARKDOWN'S PICTURE IS THE RECORD'S SHORTCUT (owner, 2026-11-10). `![title](src "description")` alone on its line, on a
      // slide that PLACES a picture (an `image` slide's panel, a `bleed` slide's background), is that picture's record: it is
      // drawn by the same path as `@image{src, title=…, description=…}`, so the two cannot drift. Everywhere else, and in a
      // collage (which already packs Markdown pictures as tiles), it stays an ordinary picture. The address is the one
      // markdown-it already decoded and validated; each value is quoted, as a record's text is everywhere else.
      if (ti === placedAt) {
        const pic = token.children[0];
        const q = (v) => `"${String(v).replace(/[\\"]/g, '\\$&')}"`;
        // A line break inside the alt is a space, as the picture's own alt text reads it.
        const alt = pic.children ? pic.children.map((c) => (c.type === 'softbreak' || c.type === 'hardbreak' ? ' ' : c.content)).join('') : pic.content;
        const desc = pic.attrGet('title');
        const src = pic.meta?.authoredSrc ?? pic.attrGet('src') ?? '';
        // A LONG ADDRESS RIDES AS A MARKER (media-plugins.md §9, 2026-11-16). A pasted phone photo is a 3.5 MB `data:` address: written into
        // the record's text, it was quoted here, then unquoted and copied by the record reader, and three such slides rendered
        // in 2.5 s against 1.5 s for the same deck as `![bg]`. The record holds a short marker instead; the resolver and the
        // size lookup are asked about the real address, and the marker goes back to it in the figure.
        const held = holdLongSrc(src, alt, desc);
        const record = `@image{${[q(held ? held.marker : src), ...(alt ? [`title=${q(alt)}`] : []), ...(desc ? [`description=${q(desc)}`] : [])].join(', ')}}`;
        readStats.recordChars += record.length;
        const where = mediaWhere(slideClasses, state.env);
        const block = held ? held.restore(inlineDirectiveBlockHtml(record, off, held.where(where))) : inlineDirectiveBlockHtml(record, off, where);
        if (block) {
          const open = state.tokens[ti - 1];
          open.type = 'html_block';
          open.tag = '';
          open.hidden = false;
          open.content = `${block}\n`;
          open.children = null;
          token.children = [];
          token.content = '';
          state.tokens[ti + 1].hidden = true;
          continue;
        }
      }
      for (const child of token.children) {
        if (child.type !== 'code_inline') continue;
        // ESCAPE FIRST — before the ownership gate too, so `\{LIVE}` on a flowchart row is an
        // escape there as everywhere: the backslash comes off, the span is stamped, and the
        // layout reads the stamp as plain text, never as a style. `\{LIVE}` stays a `<code>`, with the backslash removed so the
        // reader sees `{LIVE}`. Deliberately NOT keyed on the backtick run: `markup`
        // exists only on this side, and an escape only one render path can see is the
        // defect this replaced.
        if (child.attrGet(INLINE_ESCAPED_ATTR) !== null) continue; // already resolved
        const unescaped = inlineEscapedText(child.content);
        if (unescaped !== null) {
          child.content = unescaped;
          // Stamp it. Stripping the backslash makes the text a valid input to this same
          // grammar, so the element has to carry the fact that it was already an escape —
          // see ESCAPED_ATTR in the kernel for the two ways that bites without it.
          child.attrSet(INLINE_ESCAPED_ATTR, '');
          continue;
        }
        // A span the slide's layout reads on its own row (a flowchart style) is its own.
        if (rowOwned) continue;
        // A chart's row record (`{4.2M, target=5.0M}`) is the chart's too: it reads the record, never a pill.
        if (places) {
          const place = places.placeOf(child);
          if (place && ownsRecordSpan(slideClasses, child.content, place)) {
            child.attrSet(RECORD_ATTR, ''); // claimed: the HTML bridge follows this stamp and decides nothing
            continue;
          }
        }
        // A BLOCK kind (a video) alone on its line leaves its paragraph and becomes the figure. The address is read here, from
        // THIS span's text at parse time (engineering/decisions/2026-10-16-media-plugins.md § 4.5); in running text it stays code.
        if (token.children.length === 1 && state.tokens[ti - 1]?.type === 'paragraph_open' && state.tokens[ti + 1]?.type === 'paragraph_close') {
          const block = inlineDirectiveBlockHtml(child.content, off, mediaWhere(slideClasses, state.env));
          if (block) {
            const open = state.tokens[ti - 1];
            open.type = 'html_block';
            open.tag = '';
            open.hidden = false;
            open.content = `${block}\n`;
            open.children = null;
            token.children = [];
            token.content = '';
            state.tokens[ti + 1].hidden = true;
            break;
          }
        }
        const html = inlineDirectiveHtml(child.content, off);
        if (!html) {
          // Literal. When it is literal only because its plugin is not loaded (`^{…}` on an
          // icons-off deck), say so on the element, as an unadmitted fence's `<pre>` does, so the
          // runtime's pass, which has no `off`, leaves it as code too (spec/LPM.md § 3.2.1).
          const offBy = inlineOffPlugin(child.content, off);
          if (offBy) child.attrSet(INLINE_OFF_ATTR, offBy);
          continue;
        }
        child.type = 'html_inline';
        child.content = html;
        child.markup = '';
      }
      // An icon and the word after it share a line (lib/core/icon-bind.js).
      bindIconWords(token.children, state.Token);
    }
  });
}

/**
 * markdown-it plugin: mark a paragraph that is PROSE with inline code in it (`data-prose`),
 * so the ninety-odd `:has(> code:only-child)` rules — eyebrow, subtitle, meta line — stop
 * matching an ordinary sentence that holds one code span (#2308). `:only-child` cannot see
 * text nodes, so the fact is decided here; the kernel and its runtime mirror live in
 * `lib/core/prose-code.js` (HARD RULE #1). Universal — every slide, every layout.
 */
function proseCodeMark(markdown) {
  markdown.core.ruler.push('lattice_prose_code', (state) => {
    proseCode.markTokens(state.tokens);
  });
}

/**
 * markdown-it plugin: keep a backslash escape of an ARROW character visible in the HTML.
 *
 * markdown-it consumes `\->` into a plain `->` (its `text_join` core rule folds escape
 * tokens into text), so a kernel reading the rendered HTML cannot tell an escaped
 * arrow from a real one. The flowchart's grammar gives `\-` `\=` `\<` `\>` `\&` a meaning
 * — "this is text, not an arrow or a fan-out" — and its Markdown reader (the linter)
 * sees the backslash, so without this the two readers disagree on the same source.
 * Wrapping only those five characters, only when escaped, as `<span data-esc>`, lets
 * the HTML reader put the backslash back (`lib/core/flowchart-html.js`,
 * `outlineFromHtml`). No deck in the repository escapes any of the five, so no existing
 * render changes; the span has no style.
 */
const ESCAPE_MARKED = new Set(['-', '=', '<', '>', '&']);
function escapeMarks(markdown) {
  markdown.core.ruler.before('text_join', 'lattice_escape_marks', (state) => {
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue;
      for (const t of block.children) {
        if (t.type !== 'text_special' || t.info !== 'escape' || !ESCAPE_MARKED.has(t.content)) continue;
        t.type = 'html_inline';
        t.content = `<span data-esc>${markdown.utils.escapeHtml(t.content)}</span>`;
      }
    }
  });
}

/**
 * markdown-it plugin: on slot-labeled layouts, wraps the lead inline content of
 * each top-level <li> in the engine's label, `<span class="lat-label">`, so the
 * labeled corner-tag CSS fires. The WHOLE lead is the label: an author's `**bold**`
 * inside it is emphasis, never the label itself (R4, W3 — lib/core/slot-label-lift.js).
 */
function slotLabelLift(markdown) {
  // Which layouts lift comes from the shared kernel (lib/core/slot-label-lift.js)
  // — the list used to live here AND as a selector string in lib/runtime/index.js,
  // and the two drifted. Whole-class-token match: the `(?<![\w-]) … (?![\w-])`
  // boundaries treat hyphenated names as atomic so `timeline` does NOT match the
  // unrelated `timeline-list` chart class (a plain `\b` boundary would, since `-`
  // is a word boundary).
  // Which layouts lift comes from the shared kernel. Host-scoped variant words (the list-steps
  // staged-flow variants, `math matrix`) are generic, so they lift ONLY on their host — never on
  // any section that happens to carry the word; runtime `transformSlotLabels` scopes the same way
  // via the kernel's `slotLayoutSelector()`.
  markdown.core.ruler.after('lattice_slide_containers', 'slot_label_lift', (state) => {
    let active = false;
    let chipTail = false;
    let listDepth = 0;
    let pendingLi = false;
    // The lift labels the layout's own list. A list inside a blockquote (a Key Insight callout) is the
    // author's, so its items keep the weight they were written with.
    let quoted = 0;
    let authorList = false;
    // The W3 newcomers (inventory, citation-card, math matrix) label only an item with a nested body.
    let nestedOnly = false;
    // True when the list item opened at `at` holds a list directly under it before it closes. A list inside a
    // blockquote in the item sits a level deeper and is not its body, as the runtime reads it (HARD RULE #1).
    const hasNestedBody = (at) => {
      const level = state.tokens[at].level;
      for (let j = at + 1; j < state.tokens.length; j++) {
        const t = state.tokens[j];
        if (t.type === 'list_item_close' && t.level === level) return false;
        if ((t.type === 'bullet_list_open' || t.type === 'ordered_list_open') && t.level === level + 1) return true;
      }
      return false;
    };
    for (let at = 0; at < state.tokens.length; at++) {
      const token = state.tokens[at];
      if (token.type === 'lattice_slide_open') {
        const klass = token.attrGet('class') || '';
        quoted = 0;
        authorList = false;
        active = liftsOnClass(klass);
        nestedOnly = nestedOnlyOnClass(klass);
        // actors: a trailing inline-code chip (actor-name pill) stays a
        // sibling of the label, not a child of it.
        chipTail = /(?<![\w-])actors(?![\w-])/.test(klass);
        listDepth = 0;
        pendingLi = false;
        continue;
      }
      if (token.type === 'lattice_slide_close') {
        active = false;
        continue;
      }
      if (!active) continue;
      if (token.type === 'blockquote_open') quoted++;
      if (token.type === 'blockquote_close') quoted--;
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        if (listDepth === 0) authorList = quoted > 0;
        listDepth++;
        continue;
      }
      if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
        listDepth--;
        continue;
      }
      if (token.type === 'list_item_open' && listDepth === 1 && !authorList) {
        pendingLi = !nestedOnly || hasNestedBody(at);
        continue;
      }
      if (token.type !== 'inline' || !pendingLi || !token.children || !token.children.length) continue;
      pendingLi = false;
      // For chip-tail layouts (actors), a trailing run of inline-code chips
      // (+ whitespace) is metadata (the actor-name pill), not heading text —
      // leave it outside the label so `li > code` CSS keeps matching.
      let end = token.children.length;
      if (chipTail) {
        while (end > 0) {
          const t = token.children[end - 1];
          if (t.type === 'code_inline') { end--; continue; }
          if (t.type === 'text' && !t.content.trim()) { end--; continue; }
          break;
        }
        if (end === 0) continue; // lead is only a chip — nothing to label
      }
      const Ctor = token.children[0].constructor;
      // `html_inline` renders its content verbatim whatever the `html` option says, so the
      // label element is the engine's own markup, never the author's.
      const open = new Ctor('html_inline', '', 0);
      open.content = `<span class="${SLOT_LABEL_CLASS}">`;
      const close = new Ctor('html_inline', '', 0);
      close.content = '</span>';
      token.children = [
        open,
        ...token.children.slice(0, end),
        close,
        ...token.children.slice(end),
      ];
    }
  });
}

/**
 * markdown-it plugin: the LIST CONTRACT (lib/core/list-contract.js). On a slide whose layout
 * declares its lists `neutral`, every list becomes the element the layout reads, so `1.` and `-`
 * render the same; on a `numbered-tags` card layout the outermost list records the author's
 * marker as `data-ordered`, which turns the number tags on or off. Registered LAST in the engine's
 * plugin list and anchored after `lattice_slide_containers`, so it runs FIRST of the rules there:
 * before the glossary table, the slot-label lift and every other reader of a list.
 */
function listContract(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'lattice_list_contract', (state) => {
    // The deck's `class:` tokens, read from the front matter: `deck_class_propagate` has not put
    // them on the slides yet (it runs after this rule), and a deck-wide `class: steps` changes the
    // contract (the same reading `tableRowLabels` does). A pane's body is rendered with the deck's
    // front matter prepended (lib/engine/index.js `renderPane`), so a pane reads it too.
    const src = (state.env && (state.env.markdown || state.env.source)) || state.src || '';
    const fm = frontMatterMatch(src);
    normalizeListTokens(state.tokens, fm ? deckClassTokensFromFrontMatter(fm[1]) : []);
  });
}

/**
 * The rule a per-slide transform that reads a SWITCH must run after: `deck_class_propagate` when the
 * host has it, so a deck-wide `class: no-period` is on the slide before the transform reads it.
 * `ruler.after('lattice_slide_containers', …)` puts a rule straight after the containers, so one
 * registered after `deckClassPropagate` ran BEFORE it, and the deck-wide spelling the docs teach
 * did nothing (found 2026-11-04). A host without the deck rule (a plugin unit test) keeps the old anchor.
 */
const afterDeckClass = (md) =>
  md.core.ruler.__find__('deck_class_propagate') >= 0 ? 'deck_class_propagate' : 'lattice_slide_containers';

/**
 * markdown-it plugin: on a `no-period` slide, strips a trailing period from every
 * heading. Opt in deck-wide via `class: no-period`; a slide's `with-period` wins
 * (lib/core/heading-period.js, the rule the runtime shares).
 */
function stripHeadingPeriods(markdown) {
  markdown.core.ruler.after(afterDeckClass(markdown), 'strip_heading_periods', (state) => {
    let active = false;
    let pendingInline = false;
    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        active = headingPeriodOf((token.attrGet('class') || '').split(/\s+/)) === false;
        pendingInline = false;
        continue;
      }
      if (token.type === 'lattice_slide_close') {
        active = false;
        continue;
      }
      if (!active) continue;
      if (token.type === 'heading_open') {
        pendingInline = true;
        continue;
      }
      if (token.type === 'heading_close') {
        pendingInline = false;
        continue;
      }
      if (token.type !== 'inline' || !pendingInline || !token.children) continue;
      // A heading that IS a period (`# .`) keeps it; only a trailing one is stripped. Judged on the whole
      // heading: its last text run can be a lone "." after inline markup (`Ship *today*.`), which must go.
      if (token.content.trim() === '.') continue;
      for (let i = token.children.length - 1; i >= 0; i--) {
        if (token.children[i].type === 'text') {
          token.children[i].content = withHeadingPeriod(token.children[i].content, false);
          break;
        }
      }
    }
  });
}

/**
 * markdown-it plugin: on a `with-period` slide, appends a period to any heading
 * not already ending with terminal punctuation. Opt in via `class: with-period`.
 */
function addHeadingPeriods(markdown) {
  markdown.core.ruler.after(afterDeckClass(markdown), 'add_heading_periods', (state) => {
    let active = false;
    let pendingInline = false;
    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        active = headingPeriodOf((token.attrGet('class') || '').split(/\s+/)) === true;
        pendingInline = false;
        continue;
      }
      if (token.type === 'lattice_slide_close') {
        active = false;
        continue;
      }
      if (!active) continue;
      if (token.type === 'heading_open') {
        pendingInline = true;
        continue;
      }
      if (token.type === 'heading_close') {
        pendingInline = false;
        continue;
      }
      if (token.type !== 'inline' || !pendingInline || !token.children) continue;
      // The heading's LAST content, skipping closing marks (`em_close`): a period goes on it only when
      // it is text. A heading that ends in code or math (`Use \`npm\``) gets none, rather than one
      // wedged before the code (`Use .npm`, the red team's finding; lib/core/heading-period.js).
      for (let i = token.children.length - 1; i >= 0; i--) {
        const child = token.children[i];
        if (/_close$/.test(child.type) || (child.type === 'text' && !child.content.trim())) continue;
        if (child.type === 'text') child.content = withHeadingPeriod(child.content, true);
        break;
      }
    }
  });
}

/**
 * markdown-it plugin: on a `glossary` slide, transforms a 2-level nested bullet
 * list (Term → Definition) into a 2-column glossary table.
 */
// The class the glossary's generated term table carries, on BOTH render paths —
// the only thing that identifies a table this transform built rather than one the
// author wrote. Shared with lib/core/glossary-slide.js.
const { GLOSSARY_TABLE_CLASS, RANGE_PILL_ATTR, rangePillNotation } = require('../../core/glossary-table-class');
const pillHtml = (...args) => service('pills', 'pillHtml')(...args);
const { frontMatterName, topLevelFrontMatterValue } = require('../../core/front-matter-key');
const { deckLogoRefusal, resolveLogoRef } = require('../../core/logo-builtins');
const { hasLogoTint, logoShownOn, logoFile } = require('../../core/resolve-logo');

const { frontMatterMatch } = require('../../core/front-matter-fence.mjs');
const { normalizeListTokens } = require('../../core/list-contract.js');
function glossaryListToTable(markdown) {
  markdown.core.ruler.after('lattice_slide_containers', 'glossary_list_to_table', (state) => {
    const tokens = state.tokens;
    let inGlossary = false;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'lattice_slide_open') {
        const cls = t.attrGet('class') || '';
        inGlossary = /\bglossary\b/.test(cls);
        continue;
      }
      if (t.type === 'lattice_slide_close') {
        inGlossary = false;
        continue;
      }
      if (!inGlossary) continue;
      if (t.type !== 'bullet_list_open') continue;
      let depth = 1;
      let end = -1;
      for (let j = i + 1; j < tokens.length; j++) {
        if (tokens[j].type === 'bullet_list_open') depth++;
        else if (tokens[j].type === 'bullet_list_close') {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
      if (end < 0) continue;
      const rows = [];
      let liDepth = 0;
      let term = '';
      let def = '';
      let captureTo = null;
      for (let j = i + 1; j < end; j++) {
        const tk = tokens[j];
        if (tk.type === 'list_item_open') {
          liDepth++;
          if (liDepth === 1) {
            term = '';
            def = '';
            captureTo = 'term';
          }
        } else if (tk.type === 'list_item_close') {
          if (liDepth === 1) {
            // The term is the engine's label; an author's `**bold**` stays emphasis inside it (R4, W3).
            const termHtml = `<span class="${SLOT_LABEL_CLASS}">${term}</span>`;
            rows.push(`<tr><td>${termHtml}</td><td>${def}</td></tr>`);
          }
          liDepth--;
        } else if (tk.type === 'bullet_list_open' && liDepth === 1) {
          captureTo = 'def';
        } else if (tk.type === 'inline') {
          const html = markdown.renderer.renderInline(tk.children, markdown.options, state.env);
          if (captureTo === 'term' && liDepth === 1 && !term) {
            term = html;
            captureTo = null;
          } else if (captureTo === 'def' && liDepth === 2 && !def) {
            def = html;
          }
        }
      }
      if (!rows.length) continue;
      const Ctor = t.constructor;
      const repl = new Ctor('html_block', '', 0);
      repl.content = `<table class="${GLOSSARY_TABLE_CLASS}" data-lat-reflow="pairs"><thead><tr><th>Term</th><th>Definition</th></tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table>\n`;
      repl.block = true;
      tokens.splice(i, end - i + 1, repl);
    }
  });
}

/**
 * markdown-it plugin: on a `glossary` slide, appends an alphabetic-range pill to the
 * h2 spanning the table's first-column first/last characters.
 */
function glossaryRange(markdown) {
  markdown.core.ruler.after('glossary_list_to_table', 'glossary_range', (state) => {
    let inGlossary = false;
    let h2InlineToken = null;
    let firstTermChar = null;
    let lastTermChar = null;
    let captureNextInline = false;
    for (const token of state.tokens) {
      if (token.type === 'lattice_slide_open') {
        const cls = token.attrGet('class') || '';
        inGlossary = /\bglossary\b/.test(cls);
        h2InlineToken = null;
        firstTermChar = null;
        lastTermChar = null;
        captureNextInline = false;
        continue;
      }
      if (!inGlossary) continue;
      if (token.type === 'lattice_slide_close') {
        if (h2InlineToken && firstTermChar) {
          const range =
            firstTermChar === lastTermChar
              ? firstTermChar
              : `${firstTermChar} – ${lastTermChar || firstTermChar}`;
          const Ctor = h2InlineToken.children?.[0] ? h2InlineToken.children[0].constructor : null;
          // The range is a pill the pills plugin draws, marked so a re-render does not stamp a second.
          // A first letter the notation reserves for a state mark (`-`, `/`, a space) draws no pill.
          const html = pillHtml(rangePillNotation(range));
          if (Ctor && html) {
            const space = new Ctor('text', '', 0);
            space.content = ' ';
            const pill = new Ctor('html_inline', '', 0);
            pill.content = html.replace('class="lat-pill"', `class="lat-pill" ${RANGE_PILL_ATTR}="true"`);
            h2InlineToken.children = [...(h2InlineToken.children || []), space, pill];
          }
        }
        inGlossary = false;
        continue;
      }
      if (token.type === 'heading_open' && token.tag === 'h2') {
        captureNextInline = 'h2';
        continue;
      }
      if (captureNextInline === 'h2' && token.type === 'inline') {
        if (!h2InlineToken) h2InlineToken = token;
        captureNextInline = false;
        continue;
      }
      // Only a table THIS rule generated feeds the pill. It used to accept any
      // `html_block` containing `<table>`, so an author's own raw-HTML table on a
      // glossary slide set the range — and the DOM mirror, which reads the
      // generated table, then disagreed with it. Both now key on the marker class.
      // `"` closes the class, not the tag: the table also carries `data-lat-reflow` (its narrow
      // layout, the term above its definition, drawn by glossary.styles.css; the fit check reads it).
      if (token.type === 'html_block' && token.content.includes(`<table class="${GLOSSARY_TABLE_CLASS}"`)) {
        const tbody = token.content.match(/<tbody>([\s\S]*?)<\/tbody>/);
        if (tbody) {
          const rows = [...tbody[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)];
          if (rows.length) {
            const fc = rows[0][1].match(/<td>([\s\S]*?)<\/td>/);
            const lc = rows[rows.length - 1][1].match(/<td>([\s\S]*?)<\/td>/);
            const firstChar = (s) => (removeTags(s).trim()[0] || '').toUpperCase();
            if (fc) firstTermChar = firstChar(fc[1]);
            if (lc) lastTermChar = firstChar(lc[1]);
          }
        }
      }
    }
  });
}

/**
 * orderedListStart — an ordered list the author starts past 1 (`4. Report`) keeps that
 * number in a layout that draws its own counter.
 *
 * Every counter layout (list-steps' STEP badges, q-and-a's index, and the rest) hides the
 * native marker and resets its own CSS counter from `--lat-split-offset` (0 when unset),
 * which lib/core/auto-split.js sets on the pages of a split run. Nothing read the `start`
 * attribute markdown-it emits, so a slide an author continued by hand — or the Studio's
 * one-click "Split slide" (docs/src/components/studio/deck-ops.ts) — numbered its cards
 * STEP 01, 02 again. This writes the offset onto the `<ol>` itself (`start - 1`), where the
 * counter reset reads it, so the native list and every counter layout agree on the number.
 * Scoped to the one list, so it never reaches a sibling list on the slide.
 */
function orderedListStart(md) {
  const base = md.renderer.rules.ordered_list_open;
  md.renderer.rules.ordered_list_open = (tokens, idx, options, env, self) => {
    const t = tokens[idx];
    const start = Number(t.attrGet('start'));
    if (Number.isInteger(start) && start > 1) {
      const cur = t.attrGet('style');
      t.attrSet('style', `${cur ? `${cur.replace(/;?\s*$/, ';')}` : ''}--lat-split-offset:${start - 1};`);
    }
    return base ? base(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  };
}

/**
 * An open tag's name and attributes, read as the HTML tokenizer reads them: an attribute name runs to whitespace,
 * `/`, `=` or `>`; whitespace may sit around the `=`; a value is double-quoted, single-quoted or bare. A repeated
 * attribute keeps its first value, as a browser does. `tag` is one open tag as `scanTags` cut it (`<` to `>`).
 * @param {string} tag
 * @returns {{ name: string, attrs: Array<[string, string | null]> }}
 */
function readOpenTag(tag) {
  const s = String(tag);
  const end = s.endsWith('>') ? s.length - 1 : s.length;
  const stopsName = (k) => isSpaceCode(s.charCodeAt(k)) || s[k] === '/' || s[k] === '=';
  let i = 1;
  while (i < end && !stopsName(i) && s[i] !== '>') i++;
  const name = s.slice(1, i).toLowerCase();
  const attrs = [];
  const seen = new Set();
  while (i < end) {
    while (i < end && (isSpaceCode(s.charCodeAt(i)) || s[i] === '/')) i++;
    if (i >= end) break;
    // The first character of a name may be `=`; after it, a name stops at whitespace, `/`, `=` or `>`.
    let n = i + 1;
    while (n < end && !stopsName(n)) n++;
    const attr = s.slice(i, n).toLowerCase();
    const read = attrValueAt(s, n, end);
    i = read.next;
    if (!seen.has(attr)) {
      seen.add(attr);
      attrs.push([attr, read.value]);
    }
  }
  return { name, attrs };
}

/** The value after an attribute name ending at `k` (`= "v"`, `= 'v'`, `= v`, or none), and where reading goes on. */
function attrValueAt(s, k, end) {
  let at = k;
  while (at < end && isSpaceCode(s.charCodeAt(at))) at++;
  if (s[at] !== '=') return { value: null, next: k };
  at++;
  while (at < end && isSpaceCode(s.charCodeAt(at))) at++;
  const q = s[at];
  if (q === '"' || q === "'") {
    const close = s.indexOf(q, at + 1);
    const stop = close < 0 || close > end ? end : close;
    return { value: s.slice(at + 1, stop), next: stop + 1 };
  }
  let v = at;
  while (v < end && !isSpaceCode(s.charCodeAt(v))) v++;
  return { value: s.slice(at, v), next: v };
}

/**
 * A raw-HTML link's address as the browser will read it, or null when this reader cannot be sure. A browser decodes
 * character references in an attribute (`&#64;` is `@`, and so is `&commat;`), so the only one read here is `&amp;`
 * (a query string's `&`); an address with any other `&` is refused rather than guessed at. Write such a link in
 * Markdown, whose destination the parser has already decoded.
 * @param {string} raw
 */
function rawHrefAsRead(raw) {
  if (/&(?!amp;)/i.test(raw)) return null;
  return raw.replace(/&amp;/gi, '&');
}

const LINK_ADDRESS_ATTRS = new Set(['href', 'xlink:href']);
const LINK_SHOWN_ATTRS = new Set(['title', 'target', 'rel', 'referrerpolicy']);

/**
 * Track which namespace an `<a>` would open in, as the parser decides it: inside `<svg>` it is an SVG link, until a
 * `<foreignObject>` returns to HTML. True when `t` was an `<svg>` or `<foreignObject>` tag (and the stack moved).
 * @param {{ name: string, isClose: boolean, selfClose: boolean }} t
 * @param {string[]} ns
 */
function linkNamespaceStep(t, ns) {
  if (t.name !== 'svg' && t.name !== 'foreignobject') return false;
  if (t.isClose) ns.pop();
  else if (!t.selfClose) ns.push(t.name === 'svg' ? 'svg' : 'html');
  return true;
}

/**
 * One `<a>` or `<area>` open tag made safe, or null when it carries no address. Every address the link carries is
 * read as the browser reads it: it stays a link only when each one is allowed, and is then shown and opened by the
 * first (a browser follows `href` over `xlink:href`). An HTML link gets `linkSafeAttrs` in place of any the author
 * wrote; an SVG link ignores a `title` attribute, so it shows its address through a `<title>` child, as the slide
 * sanitizer gives it (sanitize-slide-html.mjs).
 * @param {string} raw
 * @param {boolean} inSvg
 */
function safeLinkTag(raw, inSvg) {
  const { name, attrs } = readOpenTag(raw);
  const addresses = attrs.filter(([k]) => LINK_ADDRESS_ATTRS.has(k));
  if (!addresses.length) return null;
  const reads = addresses.map(([, v]) => (v === null ? null : rawHrefAsRead(v)));
  const ok = reads.every((h) => h !== null && linkHrefKind(h) !== null);
  const safe = ok && !inSvg ? linkSafeAttrs(reads[0]) : {};
  const kept = attrs.filter(([k]) => (ok ? !LINK_SHOWN_ATTRS.has(k) : !LINK_ADDRESS_ATTRS.has(k)));
  const selfClose = raw.endsWith('/>');
  const label = ok && inSvg && !selfClose && linkHrefKind(reads[0]) !== 'slide' ? linkAddressLabel(reads[0]) : '';
  // Rebuilt from what was read, so nothing the reader did not understand survives as a second spelling.
  // A kept value is source text (its character references stay as written), so only a `"` in it needs escaping;
  // the values `linkSafeAttrs` gives are text, and are escaped whole.
  const keptText = kept.map(([k, v]) => (v === null ? ` ${k}` : ` ${k}="${v.replace(/"/g, '&quot;')}"`)).join('');
  const body = keptText + Object.entries(safe).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  return `<${name}${body}${selfClose ? ' /' : ''}>${label ? `<title>${escapeAttr(label)}</title>` : ''}`;
}

/**
 * Every `<a>` and `<area>` open tag in a stretch of raw HTML, made safe by the same rule as a Markdown link: an address
 * that is not a slide, https, mailto or tel loses its `href` (and `xlink:href`), so the words read as plain text on
 * every render path, the CLI export included (it does not run the slide sanitizer); an allowed one gets
 * `linkSafeAttrs`, or, inside `<svg>`, a `<title>` child (`safeLinkTag`). Comments and other inert stretches are left
 * as written.
 * @param {string} html
 * @param {string[]} [ns] the open-namespace stack; `safeLinks` passes one stack through the whole token stream, since
 *   markdown-it cuts each tag of inline HTML into its own token and a blank line splits an HTML block
 */
function safeLinkTags(html, ns = []) {
  if (!/<(?:a|area|svg|foreignobject)[\s/>]/i.test(html)) return html;
  let out = '';
  let last = 0;
  for (const t of scanTags(html)) {
    if (t.kind !== 'tag' || linkNamespaceStep(t, ns)) continue;
    if (t.isClose || (t.name !== 'a' && t.name !== 'area')) continue;
    const tag = safeLinkTag(html.slice(t.start, t.end), ns[ns.length - 1] === 'svg');
    if (tag === null) continue;
    out += html.slice(last, t.start) + tag;
    last = t.end;
  }
  return last === 0 ? html : out + html.slice(last);
}

/**
 * markdown-it plugin: a link may go to another slide (`#id`), an https page, an email or a phone number, and nowhere
 * else (content-policy.js `linkHrefKind`, the one question every surface asks). A Markdown link, autolink or
 * linkified address to anywhere else loses its anchor and keeps its text, so every render path (the CLI PDF, the
 * Studio, the player) draws it as the plain text it now is. A link it keeps shows its real address on hover (its
 * `title`, which replaces an author's own link title) and opens a web page in a new tab with no opener or referrer
 * (`linkSafeAttrs`). A raw-HTML `<a>` or `<area>` gets the same rule (`safeLinkTags`); the slide sanitizer applies it
 * again on the surfaces that sanitize.
 */
function safeLinks(md) {
  md.core.ruler.push('lattice_safe_links', (state) => {
    // One namespace stack for the whole slide source: an `<svg>` may open in one HTML block and hold a link in the
    // next, past a blank line, or open inline and close later in the same run.
    const ns = [];
    for (const block of state.tokens) {
      if (block.type === 'html_block') {
        block.content = safeLinkTags(block.content, ns);
        continue;
      }
      if (block.type !== 'inline' || !block.children) continue;
      for (const t of block.children) if (t.type === 'html_inline') t.content = safeLinkTags(t.content, ns);
      const kept = [];
      const dropped = [];
      for (const t of block.children) {
        if (t.type === 'link_open') {
          const href = t.attrGet('href');
          const refuse = linkHrefKind(href) === null;
          dropped.push(refuse);
          if (refuse) continue;
          // Its real address on hover, and a new tab with no opener or referrer however it is opened (content-policy.js).
          for (const [name, value] of Object.entries(linkSafeAttrs(href))) t.attrSet(name, value);
        } else if (t.type === 'link_close') {
          if (dropped.pop()) continue;
        }
        kept.push(t);
      }
      if (kept.length !== block.children.length) block.children = kept;
    }
  });
}

module.exports = {
  safeLinks,
  stripAttr,
  listContract,
  orderedListStart,
  escapeMarks,
  headingSplit,
  deckClassPropagate,
  defaultLayout,
  layoutSpectrum,
  switchSettle,
  readDeckLogoFrontMatter,
  deckLogoRefusalFor,
  applyDeckLogoToHtml,
  deckLogoTintSvg,
  deckLogoTintVars,
  applyFinishLayerToHtml,
  SOVEREIGN_FRAMES,
  SOVEREIGN_FRAMES_FALLBACK,
  FORM_CLASS,
  FORM_MEDIUM,
  isSovereignFrame,
  frameIdFor,
  hostsChromeCells,
  formToggleClass,
  stampFormAttrs,
  applyFormToHtml,
  stateClassesFor,
  verdictGridBadges,
  obligationMatrixBadges,
  tableRowLabels,
  tableReflow,
  matrixGridCells,
  checklistItemStates,
  inlinePills,
  proseCodeMark,
  slotLabelLift,
  stripHeadingPeriods,
  addHeadingPeriods,
  glossaryListToTable,
  glossaryRange,
};
