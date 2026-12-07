/**
 * split-envelope.js — the UNIVERSAL split envelope: COVER → BODY(1…n) → INSIGHT?
 * (engineering/decisions/2026-07-22-structure-derived-split-patterns.md §0a and
 * §8 rule 9; the Fit Ladder's SPLIT move, 2026-06-22-the-fit-spine.md §3).
 *
 * Before this module a split read TWO ways. A layout with a carousel `split` recipe
 * got an accent COVER then its own native cards (`carousel.js` `cover-paginate`);
 * a plain layout — one that only declares `capacity.axis` — got a BARE partition:
 * the heading repeated with a "(cont.)" span and no lead-in at all. Worse, because
 * `partitionAxis` repeats the collection's surrounding `pre`/`post` VERBATIM on
 * every page, a trailing `.below-note` (and a framing lede paragraph) was stamped
 * on EVERY body page instead of landing once.
 *
 * The owner's ruling (§0a) is that split STRUCTURE is universal, not per-component:
 *
 *   COVER (always, when there is a masthead to carry) → BODY (1…n) → INSIGHT (if earned)
 *
 * so this module is the ONE builder both paths go through (HARD RULE #1 — render
 * paths share one source of truth):
 *   · COVER   — the masthead, hoisted: eyebrow · title · subtitle · lede, on the
 *               shared accent field (`lat-split-cover`).
 *   · BODY    — the layout's OWN native pages, cut by `partitionAxis`, each marked
 *               `lat-split-native` so a body page that still overflows paginates
 *               FURTHER rather than growing a second cover.
 *   · INSIGHT — a trailing key-insight `<blockquote>` (if any) gets its OWN final
 *               page, vertically centered and set a size up — it's the run's
 *               takeaway, never shared with anything else.
 * The trailing NOTE (a `.below-note`, or an unwrapped trailing `<p>` on a layout
 * below-note excludes) is a SEPARATE kind of trailing material, and reads owner
 * review corrected: it is not a takeaway that earns its own beat, it is a footnote
 * of the content immediately above it — so it stays attached to that content, riding
 * the LAST body page (one step smaller than its normal size, since it now shares a
 * page with real content) rather than a page of its own. Its wrap/exclude decision
 * (lib/core/below-note.js) is untouched; only WHERE it lands and its size change.
 * Footer, pagination and the progress rail ride every page: the cover and the
 * insight page carry the section's chrome, and `applyRails` (auto-split.js) stamps
 * the k-of-N rail across the whole run.
 *
 * Content is CONSERVED by construction (§5's conservation gate; Fit Spine axiom 4).
 * Every emitted page is the source `inner` with SPANS REMOVED — the bodies drop the
 * lede + note + insight, the insight page drops the lede + collection + note — and
 * the cover carries the masthead text those removals displaced; the note is spliced
 * back into the last body page. Nothing is re-authored away, so no leaf can go missing.
 *
 * Returns null (never a broken sequence) when the section has no title to cover
 * with, no primary collection, or a collection that already fits the per-page cut —
 * the caller then falls back to its own behavior. Pure & fs-free.
 */

const { directChildren, countAxis, partitionAxis, firstList, setAttr, isCut, groupSizes } = require('./collections');
// The `.cell-stage` content cell — masthead-lift's body wrap. Reused from the
// below-note kernel rather than cloned (HARD RULE #15): it is the same depth-aware
// string extraction, and the two modules must agree on where a slide's trailing
// note lives. §8 rule 12b: the generic split resolves its collection INSIDE the
// content cell, never "the first <ul> in the section".
const { extractStage } = require('./below-note');
const { passageCuts, splitHtmlAtText, textOf } = require('./passage-sentences');
const { codeParagraphs } = require('./code-paragraph');
const { scanTags } = require('./tag-scan');
// `labelOf` — the same member-title reader the relationship signal uses, so the cover's lead-in
// and the body pages' "next:" name a member the same way (HARD RULE #15). relationship.js
// requires only ./collections, so this adds no cycle.
const { labelOf } = require('./relationship');
const { hasCodaClass, tagHasClass, STRUCTURAL, CODA_CLASS, wrapBelowNote, rendersBeat } = require('./coda');
const { findMatchingClose } = require('@laticent/ordito');
// The canvas (color-mode) axis tokens — `dark` / `light` / `print` / …. Its own doc calls
// itself "the ONE source of truth shared by the deck-class propagation kernels … so the two
// kernels don't drift apart"; the cover builder below is a THIRD kernel that has to respect
// the same axis when it swaps a section's layout class (HARD RULE #15 — reuse, don't re-list).
const { COLOR_MODE_TOKENS } = require('./color-mode');
// The deck-level SURFACE registers (finish, mode, stamp, corners, …) — the second set of
// tokens that survives the cover's class swap, for the same reason the canvas does.
const { isSurfaceRegisterToken } = require('./surface-registers');
const { governedComponent } = require('./resolve-align');
const ridesAsClass = (t) => COLOR_MODE_TOKENS.includes(t) || isSurfaceRegisterToken(t);
// The SAME depth-aware `</div>` walk the footer dock uses (HARD RULE #15).
const { matchingDivClose } = require('./footer-dock');

/**
 * Pull the section rail out of a slide's inner HTML.
 *
 * DEPTH-AWARE, deliberately. The rail was a `<nav>` until the semantic-HTML pass
 * demoted it to a `<div>`, and the obvious port — `/<div class="tile-progress"…>[\s\S]*?<\/div>/`
 * — is a non-greedy match over a NESTABLE tag. The `<nav>` form could not be tripped
 * by nesting; the `<div>` form stops at the first `</div>`, so the day a dot or a
 * wrapper inside the rail becomes a `<div>` it would silently truncate the rail and
 * carry half of it onto every split cover. Today the children are `<span>`s only, so
 * this is a latent trap rather than a live bug — which is exactly when it is cheap to
 * close.
 */
function extractRail(inner) {
  const at = inner.indexOf('<div class="tile-progress"');
  if (at < 0) return '';
  const close = matchingDivClose(inner, at);
  return close < 0 ? '' : inner.slice(at, close + '</div>'.length);
}

// ── shared section-assembly primitives (also used by carousel.js) ─────────────

// Swap the section's layout class to `klass` (the split role's class string),
// keeping the openTag's theme/orientation data. Continuation copies (not first) drop
// the engine `id` so a split never duplicates ids.
/**
 * Stamp the kernel-owned SPLIT ROLE on a section open tag (§8 rule 9).
 *
 * The rule requires "a gate asserts every split run begins with exactly one cover and
 * carries <=1 closing" — but the gate keyed on the CLASS `lat-split-cover`, which only the
 * plain path and `cover-paginate`/`cover-cards` emit. The per-layout strategies emit their
 * own (`split-panel-cover`, `list-tabular-cover`, `decision-cover`, `compare-code-cover`),
 * so the gate found zero covers and every assertion SKIPPED for 6 of the 9 strategies —
 * a gate that cannot see two thirds of its subject. The role is a kernel fact, independent
 * of whatever class a strategy chooses, so the invariant can be asserted once for all of
 * them; it is also the hook the conservation gate (rule 6) and the relationship signal
 * (rule 12a) both key on. Idempotent, so a re-split cannot double-stamp.
 */
// THREE roles, not four. `insight` was retired on 2026-09-02 with the two builders that stamped
// it: a run's takeaway shares the CLOSING page with the note now, so no path emits it and
// `withRole(…, 'insight')` should throw rather than mint a page nothing styles.
const SPLIT_ROLES = Object.freeze(['cover', 'body', 'closing']);
function withRole(tag, role) {
  if (!SPLIT_ROLES.includes(role)) throw new Error(`withRole: unknown split role '${role}'`);
  return /\sdata-split-role="/.test(tag)
    ? tag.replace(/\sdata-split-role="[^"]*"/, ` data-split-role="${role}"`)
    : tag.replace(/^<section\b/, `<section data-split-role="${role}"`);
}

// A CSS identifier, which is the only shape `data-split-mods` carries: letters, digits, `-` and
// `_`. Anchored at both ends, so a token with a quote, a space, an angle bracket or any other
// markup character is not admitted rather than escaped.
const CLASS_TOKEN = /^[A-Za-z0-9_-]+$/;

function roleOpenTag(openTag, klass, first, role = 'body', layoutToken = '') {
  const tag = withRole(first ? openTag : openTag.replace(/\s+id="[^"]*"/, ''), role);
  // The role's class string REPLACES the layout class (a cover is a `content` field, not a
  // `checklist`), but the CANVAS axis is orthogonal to layout and must survive the swap:
  // replacing the whole attribute dropped `dark`/`light`/`print`, so a dark deck opened every
  // split run with a LIGHT accent page and a `class: print` deck — the one mode whose whole
  // point is no color — got a full-bleed saturated cover between two ink-on-white slides.
  // Found by the adversarial trio on a real render (two lenses independently). Body pages were
  // never affected: they use `addClass`, which is additive. Scoped deliberately to the canvas
  // axis rather than "keep every class": a layout-scoped modifier (`cards-grid.three`,
  // `compact`) must NOT ride onto a `content`-classed cover, and there is no registry of
  // universal-vs-layout modifiers to key on — a broader carry-over is a separate change.
  //
  // THE DECK-LEVEL SURFACE REGISTERS RIDE TOO — that broader carry-over, made (#2305). Keeping
  // only the canvas dropped `finish` / `finish-<name>`, so a `finish: atrium` deck rendered
  // every cover and every carousel page with no backdrop at all, between finished neighbors —
  // while the SAME run's auto-split body pages, built with the additive `addClass`, kept it.
  // A register is not a layout modifier: it is a deck-wide choice about how a page LOOKS, and
  // there IS a registry for it — each register's own token list, composed in
  // lib/core/surface-registers.js, which also names the two registers that stay behind
  // (`claim-*` and `align-*` compose a layout, so they belong to the class being replaced).
  //
  // THE AUTHORED MODIFIERS SURVIVE AS DATA, NOT AS CLASSES — which is what lets a component
  // style its OWN split pages per variant without the class swap above having to guess which
  // modifiers are safe to carry. The paragraph above says "there is no registry of
  // universal-vs-layout modifiers to key on"; there still is not, and this does not build one.
  // It moves the question: a modifier reaches the page as `data-split-mods="cat-3 proof"`, which
  // CANNOT collide with any existing selector in the bundle by construction, and a component
  // that wants one opts in with `[data-split-mods~="cat-3"]`.
  //
  // The measured case is `split-panel`. Its eight `cat-N` variants exist to pin the claim
  // panel's fill to a categorical slot, and they are declared `section.split-panel.cat-N` — a
  // selector a `content`-classed cover can never match, so the whole run reverted to the plain
  // accent field and eight variants rendered identically once split. Nothing failed; the pages
  // were simply the wrong color.
  //
  // The layout token itself is NOT stamped (it is the class being replaced, and a component
  // already knows which pages are its own from `<name>-cover` / `<name>-points`), and neither
  // are the canvas and surface-register tokens, which ride as classes above.
  // THE LAYOUT TOKEN IS PASSED IN. The role string is a fallback, and position is the last one.
  //
  // This dropped the class list's FIRST token, justified as "the `_class` contract, the same
  // reading `capacityForClass` and `layoutTokenFor` take". That justification was false: both of
  // those scan EVERY token against the capacity map and are order-independent, and `_class`
  // accepts its tokens in any order — CSS matches `section.split-panel.cat-3` either way and
  // nothing lints it. So `<!-- _class: cat-3 split-panel -->` stamped
  // `data-split-mods="split-panel"` and dropped `cat-3`: the run reverted to the plain accent
  // field, which is the exact defect this attribute exists to fix, and `[data-split-mods~=
  // "split-panel"]` became a live but meaningless hook. Found by the HARD RULE #25 checker.
  //
  // The role string usually names the layout, and never positionally: a per-layout strategy
  // passes `<layout>-cover` / `<layout>-points` / `<layout>-split`, and the shared pages pass
  // `split-cover-<layout>` / `split-closing-<layout>`. A token is the layout when the role
  // string carries any of those forms of it, whatever order the author wrote.
  //
  // AND THE ROLE STRING IS NOT ENOUGH ON ITS OWN — that claim shipped here and was false. It
  // asserted "every real run takes the named branch", reasoning that `splitDoc` always derives a
  // `layoutName`. It does; `roleOpenTag` just never saw it. `coverSection` and
  // `closingPageFromMaterial` take `layoutName` and append `split-cover-<layout>`, but the three
  // `wrap` closures in carousel.js build their role string from a LITERAL, and two of those
  // literals do not contain the layout token at all: `cover-sides` passes
  // `content compare-split compare-split-<role> form` for a layout named `compare-prose`, and
  // `compare-options` passes the authored class list itself for a layout named `split-compare`.
  // Both fell to the positional fallback, so `<!-- _class: transition compare-prose -->` stamped
  // `compare-prose` and dropped `transition` — the exact defect the first fix claimed to close.
  // Worse, ONE RUN disagreed with itself: the cover and closing pages took the named branch and
  // the body pages took the fallback, so `[data-split-mods~="accent"]` fired on the cover and not
  // on the pages between. Found by the HARD RULE #25 checker.
  //
  // So the token is PASSED, by every caller that knows it — which is all five, since `carouselize`
  // hands `layoutName` to every strategy. The role-string match stays as a fallback for a caller
  // that does not pass one, and position stays behind that: a bare `content lat-split-cover form`
  // names no layout at all, and deriving one from it anyway is a third mistake already made here
  // (it yields `lat-split`, matches nothing, and stamps a `checklist` cover
  // `data-split-mods="checklist"` — the layout wearing a modifier's clothes).
  //
  // ADMITTED BY CHARSET, NOT ESCAPED. A token reaches an ATTRIBUTE VALUE here, and the source is
  // a class attribute in rendered HTML — so an escape would be the obvious answer and a filter is
  // the safer one: a value that cannot contain a quote is not a sink at all, where an escape is
  // only as good as its last-touched regex. `CLASS_TOKEN` is also exactly what the value is FOR —
  // a token has to be a valid CSS identifier for `[data-split-mods~="x"]` to be worth writing, so
  // anything outside this set could never have been selected on and is not a modifier. Flagged by
  // CodeQL (`js/incomplete-html-attribute-sanitization`, alert 258) on this branch's first push.
  //
  // THE SUFFIX FORM IS MATCHED BY STRING, NOT BY A BUILT REGEX. `<layout>-cover` was tested with
  // ``new RegExp(`^${t}-[a-z]+$`)``, where `t` is a class token out of rendered HTML — CodeQL
  // flagged it `js/regex-injection` (high) on this branch's second push, and it is right twice
  // over: a token carrying regex metacharacters changes what the pattern MEANS, and a token
  // carrying a pathological one costs backtracking time on every page of every run. Neither is
  // hypothetical from a sink this far downstream of an author. `startsWith` plus a STATIC test
  // on the remainder asks the same question with no pattern to inject into, and it is also
  // simply more correct: a layout name is free to contain a character a regex would have read
  // as syntax.
  const roleClasses = String(klass || '').trim().split(/\s+/);
  const LAYOUT_SUFFIX = /^[a-z]+$/;
  const wearsLayoutSuffix = (c, t) => c.startsWith(`${t}-`) && LAYOUT_SUFFIX.test(c.slice(t.length + 1));
  const namesLayout = (t) => CLASS_TOKEN.test(t) && roleClasses.some((c) => (
    c === `split-cover-${t}` || c === `split-closing-${t}` || wearsLayoutSuffix(c, t)));
  const authored = (openTag.match(/\sclass="([^"]*)"/) || ['', ''])[1].trim().split(/\s+/);
  const passed = layoutToken && authored.includes(layoutToken) ? [layoutToken] : [];
  const named = passed.length ? passed : authored.filter(namesLayout);
  const isLayoutToken = named.length
    ? (t) => named.includes(t)
    : (_t, i) => i === 0;
  const mods = authored
    .filter((t, i) => t && t !== 'form' && !ridesAsClass(t) && CLASS_TOKEN.test(t) && !isLayoutToken(t, i));
  // STAMPED THROUGH `setAttr`, WHICH ESCAPES — and the charset filter above still stands, so
  // this is deliberately belt AND braces rather than a change of mind. The filter is the real
  // guarantee and the better one, for the reason given above: a value that cannot hold a quote
  // is not a sink. But CodeQL's taint model does not read a `.filter()` predicate as a
  // sanitizer, so `js/incomplete-html-attribute-sanitization` (alert 258) stayed open on this
  // line across two pushes and held the check red. An escape at the sink is what its model
  // recognizes, it is what the HTML grammar requires of a quoted attribute value anyway, and
  // it is one call — `collections.js` already owns it (HARD RULE #15), so there is no second
  // escaper to keep in step with the first.
  const stamped = mods.length ? setAttr(tag, 'data-split-mods', mods.join(' ')) : tag;
  const swapped = stamped.replace(/(\sclass=")([^"]*)(")/, (_, pre, existing, post) => {
    const kept = existing.trim().split(/\s+/).filter(ridesAsClass);
    return `${pre}${[klass, ...kept].join(' ')}${post}`;
  });
  // `data-frame` WAS STAMPED FROM THE AUTHORED CLASS, and the line above just replaced that
  // class — so the attribute is now describing a Frame this page no longer composes as. Only
  // the COVER is swapped (a `premise` cover becomes a `content lat-split-cover form` field
  // page); body pages keep the authored layout and are already right. Measured on
  // examples/split-horizontal.md: 1 of 23 sections disagreed, the `premise` run's cover,
  // reading `data-frame="premise"` on a page carrying the `form` class.
  //
  // RE-DERIVED WITHOUT THE SOVEREIGN LIST, deliberately. `plugins.js` owns `frameIdFor`, but
  // it also (transitively) requires THIS file, so importing back is a cycle. It is not needed:
  // the `form` class is added to a slide exactly when its Frame is not sovereign, and
  // `frameIdFor` answers `standard` for exactly those — so the swapped class carrying `form`
  // IS the question, already local. A swap that keeps a sovereign token adds no `form` and
  // leaves the attribute alone, which is what the body pages want.
  const framed = /(?<![-\w])class="[^"]*\bform\b[^"]*"/.test(swapped)
    ? swapped.replace(/(?<!-)\sdata-frame="[^"]*"/, ' data-frame="standard"')
    : swapped;
  return restampAlign(framed);
}

// `data-align` / `data-align-coda` WERE STAMPED FROM THE AUTHORED CLASS too, and go stale the same
// way `data-frame` does: an `inventory` slide's `data-align="middle"` rode onto its
// `content lat-split-cover` cover, a page no aligned component governs. The live runtime's
// `stampAlign` (lib/runtime/index.js) re-resolves every section and drops a stamp no component
// governs, so the Studio, whose export bake runs that runtime, shipped the cover without it while
// the CLI, whose export page runs no runtime, shipped it with it
// (decisions/2026-10-16-player-as-library-audit.md §11.9).
//
// DROP ONLY, never re-resolve. A page whose new class IS governed keeps the engine's stamp: that
// stamp was resolved from the authored class list, which can carry an author's own `align-*`
// choice, and the class swap does not carry `align-*` (`ridesAsClass`), so re-resolving from the
// swapped list would quietly replace the author's choice with the component default.
function restampAlign(tag) {
  const classes = ((tag.match(/(?<![-\w])class="([^"]*)"/) || [])[1] || '').trim().split(/\s+/).filter(Boolean);
  if (governedComponent(classes)) return tag;
  return tag.replace(/\sdata-align="[^"]*"/, '').replace(/\sdata-align-coda="[^"]*"/, '');
}


// Form chrome, carried verbatim onto every emitted frame: header · footer · the deck's
// SECTION RAIL.
//
// The rail (`div.tile-progress`, lib/forms/tile/progress) is injected during render — one
// dot per deck section, the current one lit and labeled from its divider — so by split time
// every Form slide carries it. It was NOT in this chrome set, and the omission split a run's
// own chrome two ways: a plain-path BODY page keeps the rail (it is part of the partitioned
// trunk) while that run's COVER loses it, and the five re-authoring cover strategies lost it
// on every page. So a split run rendered with the deck's section orientation flickering off
// and back on, mid-run, while every un-split neighbor kept it. Found by the rule-6
// conservation gate, which reported the rail's label text ("Signal Definition · Workshop 04")
// as dropped by `cover-sides`. Carried here, in the one chrome reader, so no strategy can
// forget (HARD RULE #1). It coexists with `applyRails`'s k-of-N `lat-split-rail` exactly as
// it already does on plain-path body pages — different zone, different marker.
function chromeOf(inner) {
  return {
    header: (inner.match(/<header\b[^>]*>[\s\S]*?<\/header>/) || [''])[0],
    footer: (inner.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/) || [''])[0],
    // Matched by CLASS, not by tag. The rail was a `<nav>` until the semantic-HTML
    // pass demoted it to a `<div>` (it is aria-hidden, so claiming the navigation
    // role was over-tagging — ADR §17.6). A tag-anchored regex here would have
    // silently stopped finding the rail and dropped it from every split cover, with
    // nothing failing to compile — so it keys on the marker the Tile actually owns.
    rail: extractRail(inner),
  };
}

/**
 * The cover/insight page's FOOTER CELL — `<div class="cell-footer">` holding the running footer
 * text, the deck's section rail and the page-number element, the same shape masthead-lift builds
 * on an ordinary slide.
 *
 * A re-authored page used to emit those marks as BARE section children, which left the band with
 * no shared width budget: each mark is absolutely positioned from its own edge, so on a portrait
 * cover the four of them (footer text · k-of-N rail · section rail · page number) overlapped —
 * the k-of-N rail struck through the footer text and the section label truncated to
 * "SECTION 01 · CONNEC…" while every un-split neighbor showed it whole. Inside the Cell the row
 * is a real grid row (`section.form > .cell-footer`), so the marks share the width and the
 * footer text ellipsises instead of colliding. `applyRails` docks the k-of-N rail into the same
 * Cell for the same reason.
 *
 * The page-number SPAN is emitted only when the slide is paginated (the openTag carries
 * `data-lattice-pagination`), and it is seeded from THAT attribute — the number this page
 * actually holds. Its presence is also what retires the `::after` pagination pseudo
 * (`section.form:has(> .cell-footer)::after`), so the number is rendered exactly once. A
 * `paginate: false` slide gets the Cell without it rather than a literal "0".
 *
 * It used to be minted as a literal `0` on the assumption that `repaginate` would overwrite
 * it. That stopped being true when numbering went hierarchical (2026-09-01): a run's FIRST
 * page keeps the authored slide's own number, so nothing re-stamps it — and the cover, which
 * is always a run's first page, rendered a visible "0". Seeding it here removes the
 * assumption rather than re-adding a pass to satisfy it.
 */
function footerCell(openTag, chrome) {
  const { footer = '', rail = '' } = chrome || {};
  const n = (openTag.match(/\sdata-lattice-pagination="([^"]*)"/) || [])[1];
  const pag = n === undefined ? '' : `<span class="lat-pagination">${n}</span>`;
  if (!footer && !rail && !pag) return '';
  return `<div class="cell-footer">${footer}${rail}${pag}</div>`;
}

/**
 * Drop the section's own chrome from a fragment, so a strategy that re-emits a SLICE of the
 * source (`redline-blocks`'s heading block, `kanban-lanes`'s wrapper prefix and closes) can
 * prepend `chrome.header` / append `chrome.footer` without doubling it. Those slices start at
 * index 0 of `inner` — which begins `<header>…</header>` on any Form slide with a deck
 * `header:` — so `${header}${slice}` emitted TWO `<header>` elements into one section on
 * every real render, invisible in the unit fixtures because their hand-written inners carry
 * no chrome at all.
 *
 * Removes the EXACT strings `chromeOf` read, rather than re-parsing: a slice can begin or end
 * mid-nesting (kanban's `suffix` opens with the board's unmatched closes), where the
 * depth-aware walk correctly refuses to classify anything, and a lazy tag regex could reach
 * into a component's own nested `<nav>`. Byte-identical removal can only ever hit the chrome
 * it was handed.
 */
function stripChrome(html, chrome) {
  return [chrome?.header, chrome?.footer, chrome?.rail]
    .filter(Boolean)
    .reduce((h, piece) => h.split(piece).join(''), html);
}

// The cover's semantic lead-in, from the manifest `split.intro` template (`{n}` → the
// item/page count). Null when the layout declares none (a plain `capacity.axis`
// layout has no recipe at all, so it simply gets no lead-in).
/**
 * The cover's lead-in — what the NEXT page holds.
 *
 * A layout that declares `split.intro` says it in its own words ("Side by side", "Entry by
 * entry", "The terms, defined"); `{n}` substitutes the member count. Twelve components declare
 * one, and the other forty-nine did not, so their covers carried a title and nothing else —
 * which is the cover doing half its job. §0a's whole argument for a cover is that it should
 * "introduce rather than merely title".
 *
 * So when a layout declares nothing, DERIVE it from the first member, exactly as §0b derives
 * the body pages' signal from the neighbor: the cover points at page one the same way page one
 * points at page two. One rule for the whole run, and it cannot go stale, because it is read
 * from the content rather than authored beside it.
 *
 * Returns null when the first member has no usable name — `labelOf` refuses a bare sentence
 * rather than clipping one — and the cover then carries the title alone, as before.
 */
const introOf = (recipe, n, firstMember) => {
  // A count reads only as a count of several: "1 parts" on the cover of a code slide whose lines fit one page, its key
  // insight on the closing page (one-reading-size-per-venue.md 7 at portrait, 2026-11-17). With one, the cover carries
  // its title alone, as it does when no label can be read.
  if (recipe?.intro?.includes('{n}') && Number(n) < 2) return null;
  if (recipe?.intro) return recipe.intro.replace(/\{n\}/g, n);
  return labelOf(firstMember || '') || null;
};

// Mark a repeated heading "(cont.)" so a continuation page reads as part of the
// previous one. Mirrors auto-split.js's emitParts adornment exactly.
const withCont = (frag) =>
  frag.replace(/<\/(h[12])>/, ' <span class="lat-cont">(cont.)</span></$1>');

// Add a marker class to a section openTag, keeping every other attribute.
const addClass = (tag, name) => tag.replace(/(\sclass=")([^"]*)(")/, (_, a, c, b) => `${a}${c} ${name}${b}`);

// ── structural regions ────────────────────────────────────────────────────────
// HTML5 void elements never open a nesting level — needed so the depth-0 scan
// below doesn't miscount on the masthead's `<hr>` or an `<img>` in prose.
const VOID_TAGS = new Set([
  'br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col',
  'embed', 'source', 'track', 'wbr',
]);

// Every DEPTH-0 element of `html`, as { start, end, name, outer }, in order. The
// scan STOPS at the first unmatched close tag — in a region sliced out of a parent
// (the content cell's own children), that close is the parent's, and everything
// after it belongs to an enclosing box. Same depth-aware idiom as below-note.js's
// findStageOpen and the masthead kernel's findTopLevelH2.
function topLevelElements(html) {
  // Read in one pass by scanTags (lib/core/tag-scan.js), as `/<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/)?>|<\/([a-zA-Z][a-zA-Z0-9-]*)>/g` read it; that regex was quadratic on a
  // run of `<a` with no `>` (HARD RULE #32, the regex census).
  const out = [];
  let depth = 0;
  let open = null;
  for (const m of scanTags(html)) {
    const [full, name, selfClose, closeName] = m;
    if (closeName) {
      if (depth === 0) break; // the enclosing box's close — the region ends here
      depth -= 1;
      if (depth === 0 && open) {
        out.push({ start: open.start, end: m.index + full.length, name: open.name, outer: html.slice(open.start, m.index + full.length) });
        open = null;
      }
      continue;
    }
    if (selfClose || VOID_TAGS.has(name.toLowerCase())) {
      if (depth === 0) out.push({ start: m.index, end: m.index + full.length, name: name.toLowerCase(), outer: full });
      continue;
    }
    if (depth === 0) open = { start: m.index, name: name.toLowerCase() };
    depth += 1;
  }
  return out;
}

/**
 * The split axis READ FROM THE RENDERED DOM (§8 rule 1).
 *
 * "Axis is read from the RENDERED DOM at split time, never inferred from authored content. The
 * rendered structure (list / table / svg / pre) is the authority; `capacity.axis` is retained only
 * as the pre-render count estimate."
 *
 * (That last clause is stale as of 2026-07-29: the pre-render count pass is retired. `capacity.axis`
 * is now the ENROLLMENT signal — a component with one has a seam — and the declared-shape
 * preference `declaredAxes` hands this function. The rule it states is unchanged.)
 *
 * The manifest axis is an AUTHORING-shape claim, and the two can legitimately disagree: `glossary`
 * authors as a list and renders as a table, so its `capacity.axis` says `item` while the thing on
 * the page is rows. Every such case needed a second declaration (`split.axis`) to correct the
 * first, which is precisely the drift the standing oracle (rule 5) exists to catch — and a
 * mismatch nobody declared shipped as a split on the wrong seam.
 *
 * Resolved INSIDE THE CONTENT CELL (rule 12b — `.cell-stage` when masthead-lift wrapped the body,
 * else the whole section), so slide chrome, the masthead band and a nested component's list are
 * out of scope by construction. Returns:
 *   · 'row'    — a `<table>`: the members are rows
 *   · 'item'   — a `<ul>`/`<ol>`: the members are list items
 *   · 'line'   — a `<pre>`: code, whose only seam is a line (`partitionAxis` refuses it today, so
 *                this reads as "not splittable yet" rather than a promise)
 *   · 'figure' — a viewBox `<svg>`: container-responsive, NO seam; the honest ring, and the
 *                legibility floor (rule 8) is what judges it instead
 *   · null     — no recognizable collection in the cell
 *
 * Order matters where a cell holds more than one: whichever container comes FIRST in the cell is
 * the slide's primary collection, matching `collectionSpan`'s own first-match choice — the two must
 * agree about WHICH thing is being cut.
 *
 * This does NOT decide whether to split. Enrollment stays the manifest's opt-in (rule 3: "a
 * rendered collection does not imply a split seam") — a component with no `capacity`/`split`
 * contract rings no matter what its DOM contains.
 */
const AXIS_OF_TAG = Object.freeze({ table: 'row', ul: 'item', ol: 'item', pre: 'line', svg: 'figure' });
function deriveAxis(inner, declared) {
  const html = String(inner || '');
  const stage = extractStage(html);
  const cell = stage ? html.slice(stage.bodyStart, stage.bodyEnd) : html;
  // EVERY recognizable container in the cell, in order (not only at depth 0: a chart family wraps
  // its figure in `.chart-body`, and `list-tabular` nests its rows one level in).
  const re = /<(table|ul|ol|pre|svg)\b([^>]*)>/gi;
  const found = [];
  let m;
  while ((m = re.exec(cell))) {
    const tag = m[1].toLowerCase();
    // An `<svg>` is only a FIGURE axis when it carries a viewBox — that is what makes it
    // container-responsive. A bare inline `<svg>` glyph (an icon in a list item) is not a
    // collection at all.
    if (tag === 'svg' && !/\bviewBox=/i.test(m[2])) continue;
    const axis = AXIS_OF_TAG[tag];
    if (axis && !found.includes(axis)) found.push(axis);
  }
  const prefer = (Array.isArray(declared) ? declared : [declared]).filter(Boolean);
  // A PROSE slide: a layout that declares `item` but renders no list or table, only paragraphs (and at
  // most a code block among them), splits between its top-level blocks on a measured plan (`block`,
  // `blockSpans`; owner, 2026-11-13, fit-everywhere-model.md §23). Before, it had no seam at all.
  // The same test the measured split applies in the page (fit-measure.js `members`): no table, and no
  // list of two or more items (a one-item list is one block). A figure or a code block among the
  // paragraphs is a block too: an inline `<svg viewBox>` (KaTeX's root sign) made a math paragraph a
  // `figure` slide that never split, while the page measured its blocks (found by the checker).
  const listOf2 = found.includes('item') && countAxis(cell, 'item') >= 2;
  if (!found.includes('row') && !listOf2 && prefer.includes('item') && blockSpans(html).length >= 1) return 'block';
  if (!found.length) return null;
  // A declared NON-SPLITTABLE axis is a VETO, not a hint. `col` / `cell` mean read-across:
  // `partitionAxis` returns null for them on purpose ("splitting destroys read-across"), and the
  // slide is meant to escalate to the ring instead. Derivation must not route around that — a
  // read-across table renders as a `<table>` like any other, so `AXIS_OF_TAG` would hand back
  // `row` and cut between rows the layout is built to be read across. Rule 1 replaces a MISSING
  // or MIS-SHAPED axis; it does not overrule a component that declared "there is no seam here".
  if (prefer.some((a) => a === 'col' || a === 'cell')) return null;
  // PREFER an axis the component DECLARED, when the rendered DOM offers it.
  //
  // Reading "the first container in the cell" was wrong, and wrong in the worst direction: an
  // author-supplied container ABOVE the component's own collection silently became the seam. An
  // `inventory` slide (declares `item`) with a markdown table above its record bullets derived
  // `row`, so the splitter cut between TABLE ROWS and repeated all six records on all three pages
  // — every one of them clipped, and three records appeared on no page of the PDF. A `checklist`
  // with a small inline `<svg viewBox>` caption above its list derived `figure`, which is not
  // splittable, so a 14-item checklist refused to split and clipped 8 items away. Both were
  // regressions against `main`, both found by the HARD RULE #25 red team on real exports.
  //
  // This is not a retreat from rule 1 — the DOM is still the authority for WHICH declared shape is
  // on the page (that is the `glossary` case the rule exists for: authored as a list, rendered as a
  // table, so `row` wins over its authoring axis). It only stops a FOREIGN container from inventing
  // a seam the component never claimed. When none of the declared axes is present, the DOM decides
  // alone — but by SEAM, not by position: a real collection outranks a `figure`, which is a
  // container-responsive shape with no seam at all. Otherwise a component that declares nothing and
  // carries a decorative viewBox glyph above its list would derive `figure` and refuse to split.
  for (const axis of prefer) if (found.includes(axis)) return axis;
  const seam = found.find((a) => a !== 'figure');
  return seam || found[0];
}

// The span of the slide's PRIMARY COLLECTION container, in `inner` coordinates.
// Selects exactly the container `partitionAxis`/`countAxis` will operate on — for `item` it
// DELEGATES to `firstList` rather than re-deriving the choice, so the envelope and the
// partition cannot disagree about WHICH collection is being cut. (They did: this carried its
// own `indexOf('<ul')` copy of the rule, and when `firstList` learned to pick the primary
// collection instead of the first one, a duplicated copy here would have silently reopened the
// bug it fixes.) The first `<table>` for `row`. Null when the axis has no container here.
/**
 * A PROSE slide's members (the `block` axis; owner, 2026-11-13, fit-everywhere-model.md §23): the
 * stage's top-level elements, in order, less a trailing run of the beats a split moves to its
 * closing page (a key-insight blockquote, a `.below-note`, a coda cell). A blockquote between two
 * paragraphs is a member. Absolute `{ start, end }` spans into `inner`; `[]` with no stage. The
 * measured split reads the same members from the page (lib/core/fit-measure.js `blocksOf`), so the
 * two counts agree and a plan is taken.
 */
function blockSpans(inner) {
  const stage = extractStage(inner);
  if (!stage) return [];
  const els = topLevelElements(inner.slice(stage.bodyStart, stage.bodyEnd)).filter((el) => !isChrome(el));
  const beat = (el) => isCodaCell(el) || isKeyInsightEl(el) || (el.name === 'div' && tagHasClass(openTagOf(el), 'below-note'));
  let n = els.length;
  while (n > 0 && beat(els[n - 1])) n -= 1;
  return els.slice(0, n).map((el) => ({ start: stage.bodyStart + el.start, end: stage.bodyStart + el.end }));
}

/**
 * HEADED LIST GROUPS: a stage of two or more `###` headings, each over its own list (a regulatory-update
 * `diff-bands`: `### Added` / `1. Entry`, then `### Amended` / `2. Entry`). No one list holds the members, so
 * the item axis finds one and the slide never split (phone-only clip, legal.gallery). The groups split on
 * the `block` axis instead, on a measured plan; the page keeps each heading with its list (fit-measure.js
 * `members`, `keepWithNext`). True only for that shape: every top-level `h3` is followed by a `ul`/`ol`.
 */
// The layouts whose split reads headed groups: `HEADED_GROUP_LAYOUTS`, owned by headed-groups.js (the in-page measure reads it
// too). Not from fit-measure.js, which would bundle the whole measure into the engine (route budget, 2026-11-22).
const { HEADED_GROUP_LAYOUTS } = require('./headed-groups');

function headedListGroups(inner) {
  const stage = extractStage(inner);
  if (!stage) return false;
  const els = topLevelElements(inner.slice(stage.bodyStart, stage.bodyEnd)).filter((el) => !isChrome(el));
  const heads = els.filter((el) => el.name === 'h3');
  return heads.length >= 2 && els.every((el, k) => el.name !== 'h3' || els[k + 1]?.name === 'ol' || els[k + 1]?.name === 'ul');
}

/**
 * Each top-level `h3` of the stage with its ordinal, `data-split-nth="k"` (1-based), so a group keeps its
 * identity on a page that opens partway through the run: a layout that colors its groups by
 * `:nth-of-type` (regulatory-update `diff-bands`: Added, Amended, Repealed, Enforced) reads the stamp,
 * because on that page "Repealed" is the first `h3`.
 */
function withGroupOrdinals(inner) {
  const stage = extractStage(inner);
  if (!stage) return inner;
  const heads = topLevelElements(inner.slice(stage.bodyStart, stage.bodyEnd)).filter((el) => el.name === 'h3');
  let out = inner;
  for (let k = heads.length - 1; k >= 0; k--) {
    const at = stage.bodyStart + heads[k].start + 3;
    out = `${out.slice(0, at)} data-split-nth="${k + 1}"${out.slice(at)}`;
  }
  return out;
}

/**
 * A `content` slide whose body is ONE code block, with any trailing beats after it: auto-split hands it to the `code`
 * layout's `code-cards` strategy on a measured plan, which gives the heading a cover and cuts the block between lines
 * (fit-measure.js `codeOf` reads the same lines). As one block it could not split at all.
 */
function soleCodeBlock(inner) {
  const spans = blockSpans(inner);
  if (spans.length !== 1) return false;
  const head = inner.slice(spans[0].start, spans[0].start + 5).toLowerCase();
  return head.startsWith('<pre') && (head[4] === '>' || head[4] === ' ');
}

/**
 * A prose slide's members as the split counts them: its blocks (`blockSpans`), or, when its prose is
 * ONE paragraph of two or more sentences, that paragraph's sentences, cut by the passage rule
 * (`passageCuts`; owner, 2026-11-13, fit-everywhere-model.md §23). The measured split reads the same
 * sentences in the page (lib/core/fit-measure.js, the content branch's `sentenceRanges`).
 */
function proseMembers(inner) {
  const spans = blockSpans(inner);
  if (spans.length === 1) {
    const outer = inner.slice(spans[0].start, spans[0].end);
    if ((outer[1] === 'p' || outer[1] === 'P') && (outer[2] === '>' || outer[2] === ' ')) {
      const open = outer.slice(0, outer.indexOf('>') + 1);
      const pInner = outer.slice(open.length, outer.lastIndexOf('</p>'));
      const cuts = passageCuts(pInner);
      if (cuts.length) return { spans, sentences: { span: spans[0], open, pInner, cuts }, count: cuts.length + 1 };
    }
  }
  return { spans, sentences: null, count: spans.length };
}

function collectionSpan(inner, axis) {
  if (axis === 'item') {
    const list = firstList(inner);
    if (!list) return null;
    // `pre` ends just past the chosen list's own `>`, and `post` starts just past its close —
    // so the container's span is everything between, plus the open and close tags themselves.
    const start = inner.lastIndexOf(`<${list.tag}`, list.pre.length - 1);
    const end = inner.length - list.post.length;
    return start >= 0 ? { start, end } : null;
  }
  if (axis === 'block') {
    const spans = blockSpans(inner);
    return spans.length ? { start: spans[0].start, end: spans[spans.length - 1].end } : null;
  }
  if (axis === 'row') {
    const at = inner.search(/<table\b/);
    if (at < 0) return null;
    const [span] = directChildren(inner.slice(at), 'table');
    return span ? { start: at, end: at + span.end } : null;
  }
  return null;
}

// A code-only `<p>` — the shape the eyebrow and the subtitle share (base.docs.md's
// "Subtitle labels"). Never a lede.
const isCodeOnlyP = (outer) => /^<p[^>]*>\s*<code[^>]*>[\s\S]*?<\/code>\s*<\/p>$/.test(outer);

/**
 * A `<p>` carrying a DISPLAY EQUATION is the slide's SUBJECT, never its framing.
 *
 * markdown's `$$…$$` renders as `<p><span class="katex-display">…</span></p>` (MathJax:
 * `<mjx-container display="true">`), so a `math` slide's hero equation is a bare `<p>` sitting
 * between the masthead and the legend — exactly the shape this reader was built to hoist.
 * Hoisted, it did two wrong things at once on a real render (`examples/math-split-structure.md`
 * at portrait): the cover set a display equation inside `.split-feat-lede`, which takes INLINE
 * content, and every body page lost the equation its legend explains. A page reading
 * "where: X — design matrix" with no equation above it is the exact failure #2136 names when it
 * says the equation must repeat.
 *
 * The distinction is not "math is special": a lede is prose that FRAMES the collection, and a
 * display equation is the thing the collection is about. Nothing else in the corpus renders one
 * before a collection today, so this changes no other deck — but it belongs in the envelope
 * rather than in the math strategy, because "what counts as a lede" is the envelope's rule.
 */
// Anchored on the CLASS attribute, and with a boundary that `-` does not satisfy. `\b` treats a
// hyphen as a word edge, and `[^>]*` matches any attribute — so the first cut also fired on
// `<span data-note="katex-display">` and on `class="katex-display-legacy"`, either of which would
// demote a genuine lede out of `isLedeP` and lose it from the split cover. Author raw HTML only,
// no corpus instance, found by the HARD RULE #25 red team.
// A display formula's `<p>` carries the host's marker on its OWN open tag (lib/plugins/host.js `markOutput`, #3666 S6):
// read on that tag alone, so an inline formula inside a prose lede does not demote it.
// The math plugin's marker only: another block plugin that declares a marker is not display math (D2).
const isDisplayMathP = (outer) => /\sdata-lattice-inline="math"/.test(outer.slice(0, outer.indexOf('>') + 1)) // regex-ok: one blank then a fixed literal, no repetition; it cannot backtrack
  || /<mjx-container[^>]*\sdisplay="true"/.test(outer);

// Is this a lede paragraph, or masthead chrome the band already owns? A code-only
// `<p>` is the eyebrow / subtitle shape, and `.chart-subtitle` is a chart's own.
const isLedeP = (el) => el.name === 'p'
  && !isCodeOnlyP(el.outer)
  && !isDisplayMathP(el.outer)
  && !/^<p class="chart-subtitle"/.test(el.outer);

/**
 * A LEADING key insight counts as lede material.
 *
 * Several components document a `<blockquote>` ABOVE the collection as a slot —
 * `cards-grid`'s manifest calls it "Optional key-insight panel above the cards". The region
 * reader admitted only `<p>`, so such a blockquote was neither lede nor trailing material: it
 * stayed in the trunk, and `partitionAxis` copied it onto EVERY body page. Measured on a real
 * portrait render, a four-member `cards-grid` repeated its insight four times — which is the
 * FM-2 duplication this module's own docblock says it exists to kill.
 *
 * It goes to the COVER rather than the closing page, because it is framing material and the
 * author put it first: the cover is the run's framing page, so hoisting it there both removes
 * the duplication and keeps the authored reading order. A TRAILING insight still closes the run.
 * Found by the HARD RULE #25 red team.
 */
const isLedeBlock = (el) => isLedeP(el) || el.name === 'blockquote';

// An element's CONTENT bounds, relative to the same string `topLevelElements` scanned.
// `outer` starts at the open tag and ends after `</name>`, both of which are known
// exactly here — no re-parsing, and no regex that could match a nested close tag.
function contentBounds(el) {
  const openLen = el.outer.indexOf('>') + 1;
  if (openLen < 1) return null;
  const closeLen = el.name.length + 3; // `</` + name + `>`
  const start = el.start + openLen;
  const end = el.end - closeLen;
  return end > start ? { start, end } : null;
}

// The LEDE spans — the framing paragraphs between the masthead and the collection,
// inside the content cell. They are masthead material (§0a), so they hoist to the
// cover; left in place `partitionAxis` would repeat them on every body page. A
// code-only `<p>` (eyebrow / subtitle) and a chart's `.chart-subtitle` are masthead
// chrome the band already owns, not a lede.
//
// THE LEDE LIVES IN THE TITLE'S OWN CONTAINER, which is not always the top level.
// This scanned only depth-0 siblings, while `readMasthead` finds the `<h2>` by regex
// at any depth — so a component whose transform groups the title and its lede into
// one wrapper got a cover with a heading and NO lede, and the lede stayed in the body
// and repeated on every page. That is `premise` exactly (`lib/core/premise.js` wraps
// `<h2>` + lede in `.premise-claim`), reproduced at portrait, story and mobile:
// "Past eight rows the categorical hues repeat…" printed on both body pages and on
// neither cover. The fix belongs here rather than in `premise`, because "the lede
// hoists to the cover" is the envelope's §0a promise, not one component's.
function ledeSpansIn(inner, cellStart, collStart) {
  const region = inner.slice(cellStart, collStart);
  // A lede FOLLOWS the title. Three shapes, and the difference is WHERE the `<h2>` is
  // relative to this region:
  //   · NOT HERE (h2At < 0) — the common case. masthead-lift put the title in the
  //     `.cell-masthead` band, which sits OUTSIDE the content cell, so the region is
  //     just the stage's pre-collection content and every lede-shaped `<p>` qualifies.
  //   · DEPTH 0 — an unwrapped (bandless) slide. Anything before the `<h2>` is
  //     pre-title chrome, not a lede.
  //   · NESTED — a component grouped the title and its lede into one wrapper. Descend.
  const h2At = region.search(/<h2[^>]*>/);
  const at = (base) => (el) => ({ start: cellStart + base + el.start, end: cellStart + base + el.end, outer: el.outer });
  const top = topLevelElements(region);
  const direct = top.filter((el) => isLedeBlock(el) && el.start > h2At);
  if (direct.length || h2At < 0) return direct.map(at(0));
  // The `<h2>` is here but no depth-0 lede followed it. If the title is itself INSIDE a
  // top-level element, that element is the title's container and the lede is its sibling
  // in there. Descend exactly one level — deeper than that is a component's own
  // structure, not a masthead group.
  const holder = top.find((el) => el.name !== 'h2' && el.start <= h2At && el.end > h2At);
  const bounds = holder && contentBounds(holder);
  if (!bounds) return [];
  const sub = region.slice(bounds.start, bounds.end);
  const subH2 = sub.search(/<h2[^>]*>/);
  if (subH2 < 0) return [];
  return topLevelElements(sub)
    .filter((el) => isLedeBlock(el) && el.start > subH2)
    .map(at(bounds.start));
}

// The two kinds of one-time trailing material, kept apart because they get different
// treatment: a key-insight `<blockquote>` always earns its OWN page (it's the run's
// takeaway); a `.below-note` — or an unwrapped trailing `<p>` on a layout below-note's
// EXCLUDED list keeps raw — is a footnote of the content above it, so it stays attached
// to the last body page instead. Anything else is a component's own structure.
const isKeyInsightEl = (el) => el.name === 'blockquote';
// `openTagOf`, never `el.outer`. `el.outer` is the element INCLUDING its descendants, so
// testing it makes any block that merely CONTAINS a `.below-note` count as the note — a
// `.panel-right` slot wrapping a list plus its note returned the WHOLE SLOT (reproduced).
// That is the identical trap `isChrome` documents thirty lines below and `isCodaCell`
// avoids the same way; the first cut of this predicate walked straight into it.
const openTagOf = (el) => { const o = el.outer || ''; return o.slice(0, o.indexOf('>') + 1); };
const isTrailingNoteEl = (el) => el.name === 'p' || (el.name === 'div' && tagHasClass(openTagOf(el), 'below-note'));

// Slide-level chrome that is not content and must never end the trailing-run scan. On a
// `.cell-stage` slide these live outside the cell, but a STAGE_DEFERRED / non-Form layout
// has no cell — its region runs to the end of the section, so the Marp `<footer>` sits
// after the note and would otherwise terminate the walk before reaching it.
const CHROME_TAGS = new Set(['header', 'footer', 'nav']);
/**
 * Chrome is recognized by ROLE, not by tag alone.
 *
 * `header`/`footer`/`nav` are chrome by element. The two RAILS are chrome by CLASS:
 * both were `<nav>` until the semantic-HTML pass demoted them to `<div>` (they are
 * `aria-hidden`, so claiming the navigation role and then leaving the accessibility
 * tree was over-tagging — ADR §17.6). A tag-only test stopped seeing them the instant
 * that landed, and the failure was silent in the worst way: `injectTrailing` no longer
 * found the trailing chrome run, so a split run's below-note was appended AFTER the
 * section's own footer and rail instead of before them.
 *
 * Keying on the marker class each rail owns means the next tag change can't reopen
 * this — the class is the stable identity, the element is not.
 */
// `slide-bar` is the spectrum bar overlay on a full-bleed frame (lib/core/slide-bar.js): a trailing child of
// the section that is not content, and read as an unclaimed beat it grew a blank closing page.
const CHROME_CLASSES = new Set(['tile-progress', 'lat-split-rail', 'slide-bar']);
/**
 * The FIT BERTHS are chrome too, and they are recognized by the attribute rather than by
 * their three class names.
 *
 * `fit-berth.js` says it outright — "`data-lattice-berth` is what makes a berth IDENTIFIABLE
 * as one" — and `overflow-probe.js` already qualifies on the same attribute for the same
 * reason: an author's own `<div class="overflow-tab">` is content, ours is chrome. Keying on
 * the class list would repeat that confusion here.
 *
 * They were missing, and the cost was a silent content DROP rather than a styling slip.
 * A rendered section ends `…</div><div class="overflow-tab" data-lattice-berth>…` three times
 * over, so `trailingSlotMaterialOf`'s descent — which takes the LAST top-level element as the
 * layout's content slot — picked an empty berth instead of `.panel-right`. Measured on a real
 * portrait render of a `split-panel` deck carrying both beats: the key insight and the
 * below-note reached no page at all, and the containment guard could not report a shortfall
 * for material it never located.
 */
const BERTH_ATTR = 'data-lattice-berth';
const isChrome = (el) => {
  if (CHROME_TAGS.has(el.name)) return true;
  // The element's OWN open tag, and WHOLE class tokens. Both halves matter, and the
  // first version of this got both wrong:
  //   · `el.outer` is the element's outer HTML INCLUDING descendants, so testing it
  //     made any block that merely CONTAINS a rail count as chrome — and the rail is
  //     docked inside `.cell-footer`, so every footer cell silently became chrome and
  //     trailing notes moved.
  //   · `\b` treats `-` as a word boundary, so `tile-progress-legend`,
  //     `foo-tile-progress` and `lat-split-rail-x` all matched a substring test.
  // Keying on the class is only more durable than keying on the tag if the match is
  // exact; a sloppy class match is the weaker of the two.
  const outer = el.outer || '';
  const openTag = outer.slice(0, outer.indexOf('>') + 1);
  // Attribute POSITION, not a substring: quoted values are blanked before the test, so a real
  // content element carrying the literal in a `title=" data-lattice-berth "` is not read as
  // chrome. Theoretical (the attribute is emitted at exactly one site, fit-berth.js) and cheap.
  if (new RegExp(`\\s${BERTH_ATTR}(?=[\\s=>/])`).test(openTag.replace(/="[^"]*"/g, '=""'))) return true;
  const m = openTag.match(/\sclass="([^"]*)"/);
  return m ? m[1].split(/\s+/).some((c) => CHROME_CLASSES.has(c)) : false;
};

// The TRAILING spans — the material that trails the collection inside the content cell,
// split into the two kinds above. This is the region `partitionAxis` repeats as `post` on
// every page (the FM-2 duplication), so it must never stay put.
//
// Scanned as a contiguous run BACKWARD from the end of the cell, not "every trailing-ish
// element after the collection": in `…</ul><p>lead-in</p><table>…` that `<p>` introduces
// the table, it is not a note, and lifting it would move a lead-in onto the last page.
// The first non-trailing, non-chrome element walking back therefore ends the run —
// whatever sits before it is the component's own structure, left in place (and still
// repeating). Order within each group is preserved, so an unlikely
// `<p>…</p><blockquote>…</blockquote>` still sends the note to the body and the insight
// to its own page, not garbled together.
const isCodaCell = (el) => el.name === 'div'
  && hasCodaClass(el.outer.slice(0, el.outer.indexOf('>') + 1));

/** A section open tag's RESOLVED class list (never `data-class`, which is the raw payload). */
const classOf = (openTag) => (String(openTag || '').match(/\sclass="([^"]*)"/) || ['', ''])[1];

/**
 * Which trailing SHAPES are universal beats for this layout, and which are its own anatomy.
 *
 * THE SCAN BELOW CLASSIFIES BY ELEMENT SHAPE — "a `<blockquote>` is a key insight, a `<p>` is a
 * below-note" — and that is only true of a layout that has not CLAIMED the element. `coda.claims`
 * is exactly that declaration (lib/core/coda.js): the harvest steps over a claimed element because
 * the component renders it as part of its own body. Twenty-nine components claim one or both.
 *
 * Asking the claim here is not a refinement, it is the difference between splitting a slide and
 * dismantling it. `redline` claims `blockquote`, and its two passages ARE blockquotes: with the
 * claim unasked, a redline slide with no optional why-list had its whole trailing run — both
 * passages AND the citation — read as beats and moved to the closing page, leaving two body pages
 * carrying nothing but a heading. That shipped on `lib/components/legal/legal.gallery.md` slide 31
 * and no gate saw it: content was conserved, only its placement was destroyed, and both redline
 * fixtures happen to carry the why-list that terminates the walk. Found by the HARD RULE #25
 * checker.
 *
 * Only the BARE shapes are gated. A `.below-note` wrapper and a `.cell-coda` are the harvest's own
 * output, and the harvest runs only where the beat is rendered — so their presence is already the
 * answer, and re-asking would refuse a beat the engine itself promoted.
 *
 * An unknown or absent class takes both, which is `codaFor`'s own default for a layout it does not
 * recognize (a third-party or brand-new component) — so a caller that passes nothing behaves
 * exactly as this module did before the claim was asked.
 */
function beatShapesFor(cls) {
  if (!cls) return { insight: true, note: true };
  return { insight: rendersBeat(cls, 'key-insight'), note: rendersBeat(cls, 'below-note') };
}

/**
 * Decompose a `.cell-coda` into the two spans this envelope needs.
 *
 * The beats live in one cell now (lib/core/coda.js), and this module has to keep
 * them apart: the insight earns its own page, the note rides the last body page.
 *
 * EACH SPAN COVERS THE WHOLE CELL, and carries an `outer` that is the cell rewritten
 * to hold only that beat. The first cut of this returned two CONTIGUOUS HALF-spans —
 * cell-open..cut and cut..cell-close — which is correct only for a caller that removes
 * BOTH. Two callers remove one:
 *
 *   · one removed just the note half, which stripped the cell's closing `</div>` and left its
 *     open tag — the exported section had `.cell-stage` unclosed, so in the browser the stage
 *     swallowed the marker berths and the k-of-N rail (4 unbalanced sections in one real deck;
 *     0 before the coda).
 *   · the other keyed `keep` on a span's `start:end`, so a half-span never matched the cell's
 *     real top-level range and the WHOLE cell was dropped — the page shipped blank, losing the
 *     author's Key Insight outright.
 * (Both were the `insightPage` / `insightPageFrom` builders, deleted on 2026-09-02 when the
 * closing page replaced them. The hazard is recorded because the whole-cell span is what still
 * makes `closingPage` and `closingPageFromMaterial` correct by construction.)
 *
 * A whole-cell span makes both callers correct by construction: whatever they do
 * with one beat, they act on a complete element. `spliceSpans` REPLACES rather than
 * removes, so a caller keeping one beat gets a well-formed cell holding just it.
 * Removing both is still safe — the two ranges are identical, and `spliceSpans`
 * collapses duplicates.
 */
function codaSpans(cellEl, base) {
  const openEnd = cellEl.outer.indexOf('>') + 1;
  const openTag = cellEl.outer.slice(0, openEnd);
  const body = cellEl.outer.slice(openEnd, cellEl.outer.lastIndexOf('</div>'));
  const kids = topLevelElements(body);
  const insightKid = kids.find((k) => isKeyInsightEl(k));
  const noteKid = kids.find((k) => isTrailingNoteEl(k));
  const start = base + cellEl.start;
  const end = base + cellEl.end;
  const wrap = (html) => `${openTag}${html}</div>`;
  if (!insightKid || !noteKid) {
    const only = insightKid || noteKid;
    if (!only) return { insight: [], note: [] };
    const span = { start, end, outer: cellEl.outer, name: 'div' };
    return insightKid ? { insight: [span], note: [] } : { insight: [], note: [span] };
  }
  // Both present: one range, two rewrites of it.
  return {
    insight: [{ start, end, outer: wrap(body.slice(insightKid.start, insightKid.end)), name: 'div' }],
    note: [{ start, end, outer: wrap(body.slice(noteKid.start, noteKid.end)), name: 'div' }],
  };
}

/**
 * The beats of a coda Cell that sits as the STAGE'S SIBLING rather than inside it.
 *
 * The frame peels `.cell-coda` out of the `.cell-stage` wrap (masthead kernel, and
 * for the same reason it peels a running `<footer>`: the cell is the frame's, not
 * the component's). Every scan in this module bounds itself by `extractStage`, so
 * the moment the cell moved out of the stage all of them returned empty — and the
 * envelope's whole job is to move trailing beats onto ONE page. The measured cost
 * on `examples/split-envelope.md` was a Key Insight stamped on all six body pages,
 * a below-note lost outright, and no insight page at all.
 *
 * The cell is always a DIRECT CHILD of the section now, so it is found among the
 * section's own top-level children. Callers merge this into whatever the in-stage
 * scan returned; the two ranges are disjoint by construction (a cell inside the
 * stage is not top-level here), so nothing is counted twice.
 */
/** Is this markup a coda Cell (rather than a bare marked note)? */
function isCodaCellHtml(html) {
  const el = topLevelElements(html)[0];
  return !!el && isCodaCell(el);
}

function codaSiblingSpans(inner) {
  const el = topLevelElements(inner).find((e) => isCodaCell(e));
  return el ? codaSpans(el, 0) : { insight: [], note: [] };
}

function trailingSpansIn(inner, collEnd, cellEnd, cls) {
  const shapes = beatShapesFor(cls);
  // The BARE shapes are gated by the layout's claim; the harvest's own wrappers are not
  // (`beatShapesFor`). One predicate drives both the backward walk and the classification — the
  // walk must stop at a claimed element rather than step over it, or the run swallows the
  // component's body on its way back to the masthead.
  const isBeat = (el) => isCodaCell(el)
    || (isKeyInsightEl(el) && shapes.insight)
    || (el.name === 'div' && tagHasClass(openTagOf(el), 'below-note'))
    // A chart's own caption (`.chart-caption`, chart-frame.js `liftChartCaption`) is part of the figure, not a beat: it
    // stays on the chart's page when the coda moves (red team, 2026-11-22: it went to the closing page and left a band).
    || (el.name === 'p' && shapes.note && !tagHasClass(openTagOf(el), 'chart-caption'));
  const region = inner.slice(collEnd, cellEnd);
  const els = topLevelElements(region).filter((el) => !isChrome(el));
  let first = els.length;
  while (first > 0 && isBeat(els[first - 1])) first -= 1;
  const trailing = els.slice(first);
  const insight = [];
  const note = [];
  for (const el of trailing) {
    if (isCodaCell(el)) {
      const split = codaSpans(el, collEnd);
      insight.push(...split.insight);
      note.push(...split.note);
      continue;
    }
    const span = { start: collEnd + el.start, end: collEnd + el.end, outer: el.outer, name: el.name };
    (isKeyInsightEl(el) ? insight : note).push(span);
  }
  return { insight, note };
}

/**
 * BODY pacing — how many members ride one page, BALANCED rather than greedy.
 *
 * `partitionAxis` chunks `i += perSlide`, so feeding it a target directly leaves the
 * last page a runt: 14 checklist items at a target of 6 emit 6/6/2. That is the
 * "jarring uneven slides" the owner's §0b ruling rejects — and it is worse than it
 * sounds, because a collection's members STRETCH to fill the stage
 * (`checklist.styles.css` distributes rows; `list-steps` gives each step `flex:1`),
 * so a 2-item page doesn't just hold fewer rows, it holds visibly enormous ones.
 * (`cards-grid` used to be the second example here. It no longer stretches — its rows
 * are content-height as of 2026-09-01-card-stack-vertical-alignment.md §9f — and on a
 * split page base overrides the container anyway.)
 *
 * So: take the target as a CEILING, spread the members evenly over the pages it
 * implies. 14 at 6 → 3 pages → 5/5/4. 6 at 3 → 2 pages → 3/3. A target of 1 (a HEAVY
 * member, `capacity.perPage:1`) → one per page, unchanged. Never returns more than the
 * target, so a page can't grow past what the component declared it can hold.
 */
function balancedPerPage(count, target) {
  const cap = Number.isInteger(target) && target > 0 ? target : count;
  if (!Number.isInteger(count) || count < 1) return cap;
  const pages = Math.max(1, Math.ceil(count / cap));
  return Math.max(1, Math.ceil(count / pages));
}

// Remove spans from `html` (right to left, so earlier indices stay valid).
/**
 * Splice `spans` out of `html`, or REPLACE them with a per-span `outer` when one is
 * given. Back to front, so earlier offsets stay valid.
 *
 * Identical ranges are collapsed to ONE edit. Two beats of the same coda cell now
 * share the cell's range (see `codaSpans`), so a caller removing both would otherwise
 * splice the same bytes twice and eat the markup on either side.
 */
function spliceSpans(html, spans) {
  const seen = new Set();
  return [...spans]
    .filter((s) => {
      const key = `${s.start}:${s.end}:${s.outer ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.start - a.start)
    .reduce((h, s) => h.slice(0, s.start) + (s.outer ?? '') + h.slice(s.end), html);
}

function removeSpans(html, spans) {
  return spliceSpans(html, [...spans].map((s) => ({ start: s.start, end: s.end })));
}

// The slide's structural regions around its primary collection, or null when the
// axis has no collection here. `cell` bounds the CONTENT CELL — `.cell-stage` when
// masthead-lift wrapped the body, else the whole section inner.
function splitRegions(inner, axis, cls) {
  const coll = collectionSpan(inner, axis);
  if (!coll) return null;
  const stage = extractStage(inner);
  const cell = stage ? { start: stage.bodyStart, end: stage.bodyEnd } : { start: 0, end: inner.length };
  // A collection outside the content cell is not this slide's split seam (chrome or
  // a nested component's list) — bail rather than cut the wrong thing (§8 rule 12b).
  if (coll.start < cell.start || coll.end > cell.end) return null;
  const trailing = trailingSpansIn(inner, coll.end, cell.end, cls);
  // `cell` still bounds the COLLECTION and the lede — those are the component's and
  // do live in the stage. The BEATS do not: the frame peels the coda Cell out to sit
  // beside the stage, past `cell.end`. Scanning straight through to the section's end
  // would cross the stage's own `</div>` and hand `topLevelElements` an unbalanced
  // region, so the sibling is read separately and merged.
  const sibling = stage ? codaSiblingSpans(inner) : { insight: [], note: [] };
  return {
    coll,
    cell,
    lede: ledeSpansIn(inner, cell.start, coll.start),
    insight: [...trailing.insight, ...sibling.insight],
    note: [...trailing.note, ...sibling.note],
  };
}

// ── the cover ─────────────────────────────────────────────────────────────────
// Read the cover's masthead material from the rendered head (everything before the
// collection). Works with the `.cell-masthead` band masthead-lift builds AND a bare
// unbanded head: both put the eyebrow's code-only `<p>` BEFORE the `<h2>` and the
// subtitle's IMMEDIATELY after it. Null when the slide has no title — there is then
// nothing to put on a cover, and the caller keeps its own (bare) treatment.
function readMasthead(head) {
  const h2 = head.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
  if (!h2) return null;
  const before = head.slice(0, h2.index);
  const after = head.slice(h2.index + h2[0].length);
  // The code-only paragraph, read in one pass (lib/core/code-paragraph.js) as `<p[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/p>`
  // read it. The subtitle must open `after` (the regex was anchored `^\s*`): its first match, taken only when it starts
  // right after the leading blanks, which `trimStart` strips by the same definition as `\s`.
  const subCode = codeParagraphs(after, { limit: 1 })[0];
  const lead = after.length - after.trimStart().length;
  const sub = (subCode && subCode.index === lead ? [null, subCode.inner] : null) || after.match(/^\s*<p class="chart-subtitle">([\s\S]*?)<\/p>/);
  const eyebrowCode = codeParagraphs(before, { limit: 1 })[0];
  return {
    eyebrow: eyebrowCode ? eyebrowCode.inner.trim() : null,
    heading: h2[1].trim(),
    subtitle: sub ? sub[1].trim() : null,
  };
}

// The cover's material, given regions already resolved (so the builder resolves them once).
function coverFrom(inner, regions) {
  const mast = readMasthead(inner.slice(0, regions ? regions.coll.start : inner.length));
  if (!mast) return null;
  // Unwrap either shape: a lede `<p>`, or a leading key-insight `<blockquote>` whose text sits
  // in a `<p>` inside it. The cover's `.split-feat-lede` takes inline content, so a raw
  // blockquote element would nest a block inside it and carry the quote's own chrome onto the
  // accent field.
  const lede = (regions?.lede || [])
    .map((s) => s.outer
      .replace(/^<blockquote[^>]*>\s*/, '').replace(/\s*<\/blockquote>$/, '')
      .replace(/^<p[^>]*>/, '').replace(/<\/p>$/, '')
      .trim())
    .filter(Boolean)
    .join(' ');
  return { ...mast, lede: lede || null };
}

/**
 * The cover's material for a rendered section: eyebrow · title · subtitle · lede
 * (§0a). Exported so carousel.js's `cover-cards` — which re-authors its own body
 * rather than paginating it — builds the SAME cover from the SAME reader.
 * Null when there is no title.
 */
function readCover(inner, axis, cls) {
  return coverFrom(inner, splitRegions(inner, axis, cls));
}

/**
 * The shared accent COVER page. Every split — plain-partition and carousel alike —
 * opens with this one field (§0a), so a split reads identically whatever layout it
 * came from. Carries a namespaced `split-cover-<layout>` marker so a layout MAY add
 * a small signature (e.g. table's --spectrum strip) without activating its
 * `section.<layout>` base CSS. See base.modifiers.css.
 */
function coverSection(openTag, chrome, cover, layoutName) {
  const { header } = chrome;
  const eye = cover.eyebrow ? `<div class="split-feat-eye">${cover.eyebrow}</div>` : '';
  const sub = cover.subtitle ? `<div class="split-feat-sub">${cover.subtitle}</div>` : '';
  const lede = cover.lede ? `<div class="split-feat-lede">${cover.lede}</div>` : '';
  const lead = cover.intro ? `<div class="split-cover-lead">${cover.intro}</div>` : '';
  const mark = layoutName ? ` split-cover-${layoutName}` : '';
  const tag = roleOpenTag(openTag, `content lat-split-cover form${mark}`, true, 'cover', layoutName);
  return `${tag}${header}${eye}<div class="split-feat-h">${cover.heading}</div>${sub}${lede}${lead}${footerCell(openTag, chrome)}</section>`;
}

// THE LEDE'S OWN PAGE, FOR EVERY COVER (owner, 2026-11-16: "lede page, all"; fit-everywhere-model.md §25). When
// the measured split sees a run's cover overflow (verify's `N:cover`), it marks the slide `ledePage`
// (fit-measure.js measuredSplit). Split-panel's builder honored that since 2026-11-13; every other cover
// (this file's `coverSection`, the carousel strategies that call it, the envelope) ignored it, so a cover with
// a display-size title and a long lede ran into its footer at the phone step while `liftCoverText` declined
// for want of room on page one. This takes the subtitle and lede off the cover and gives them a page right after
// it, under the run's heading, on the same canvas as the body pages. Idempotent: a run that already has a lede
// page (split-panel's) or a cover with neither part is returned as it came.
/**
 * A lede too long for one page continues on the next (owner, 2026-11-17, D1 "continue at a sentence break";
 * fit-everywhere-model.md §25): `outers`, the lede page's elements in order, cut into `k` pages balanced by text
 * length. A page breaks between elements, or inside a paragraph at a sentence break (`passageCuts`, the passage rule
 * of §20, the same cut a long quote takes), and a paragraph is cut only where a page breaks, so no page holds two
 * halves of one paragraph. Returns `k` arrays of outer HTML (fewer when there are not enough breaks), or `[outers]`.
 */
function ledeGroups(outers, k) {
  if (!(k > 1) || !outers.length) return [outers];
  // A paragraph, or a text run (split-panel's lede: text and inline elements straight in its page, which may start
  // with a `<strong>`): both cut at a sentence break. Only a block element (a list, a table, a quote) is kept whole.
  const BLOCKS = ['ul', 'ol', 'div', 'table', 'blockquote', 'pre', 'figure', 'section', 'dl', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr'];
  const isP = (o) => {
    const h = o.trimStart().toLowerCase();
    if (!h.startsWith('<')) return true;
    return !BLOCKS.some((t) => h.startsWith(`<${t}>`) || h.startsWith(`<${t} `));
  };
  const units = [];
  outers.forEach((outer, i) => {
    const len = textOf(outer).length;
    const bounds = [0, ...(isP(outer) ? passageCuts(outer) : []).filter((c) => c > 0 && c < len), len];
    for (let j = 0; j + 1 < bounds.length; j++) units.push({ i, at: bounds[j], w: bounds[j + 1] - bounds[j] });
  });
  const pages = Math.min(k, units.length);
  if (pages < 2) return [outers];
  const total = units.reduce((n, u) => n + u.w, 0);
  const before = [0];
  for (const u of units) before.push(before[before.length - 1] + u.w);
  // Page j starts at the unit whose preceding text is nearest j/pages of the whole, each after the last.
  const starts = [0];
  for (let j = 1; j < pages; j++) {
    const target = (total * j) / pages;
    let best = starts[j - 1] + 1;
    for (let u = best; u <= units.length - (pages - j); u++) if (Math.abs(before[u] - target) < Math.abs(before[best] - target)) best = u;
    starts.push(best);
  }
  // Each element is cut only at the page starts that fall inside it.
  const pieces = outers.map((outer, i) => {
    const cuts = starts.filter((u) => units[u].i === i && units[u].at > 0).map((u) => units[u].at);
    return cuts.length ? splitHtmlAtText(outer, cuts) : [outer];
  });
  const next = outers.map(() => 0);
  return starts.map((from, j) => {
    const to = j + 1 < starts.length ? starts[j + 1] : units.length;
    const seen = [];
    for (let u = from; u < to; u++) if (!seen.includes(units[u].i)) seen.push(units[u].i);
    return seen.map((i) => pieces[i][next[i]++]);
  });
}

function ledeOwnPage(parts, openTag, chrome, layoutName, ledeCont = 0) {
  if (!Array.isArray(parts) || parts.length < 2) return parts;
  // A run that already has its lede page (split-panel's builder makes its own) is left as it is: the cover's
  // subtitle stays where that builder put it.
  if (parts.some((p) => p.includes('class="split-lede-page"'))) return parts;
  let cover = parts[0];
  // The two parts of a cover that are not its title, in reading order: the subtitle, then the lede (the same
  // two `liftCoverText` moves, cover-lift.js). Each keeps its own element, so the page styles it by its role.
  // The close is found depth-aware (a nested <div> must not end it), with the shared scanner, no regex.
  const moved = [];
  for (const OPEN of ['<div class="split-feat-sub">', '<div class="split-feat-lede">']) {
    const at = cover.indexOf(OPEN);
    if (at < 0) continue;
    const end = findMatchingClose(cover, 'div', at);
    if (!(end > at)) continue;
    moved.push(cover.slice(at, end));
    cover = cover.slice(0, at) + cover.slice(end);
  }
  if (!moved.length) return parts;
  const hAt = cover.indexOf('<div class="split-feat-h">');
  const hEnd = hAt < 0 ? -1 : cover.indexOf('</div>', hAt);
  const heading = hAt < 0 || hEnd < 0 ? '' : cover.slice(hAt + '<div class="split-feat-h">'.length, hEnd);
  const mark = layoutName ? ` split-lede-${layoutName}` : '';
  // A lede longer than its page continues on the next (`ledeCont`; owner, 2026-11-17, D1): `ledeGroups` breaks
  // between the subtitle and the lede, the only seam here (each is one element).
  const pages = ledeGroups(moved, ledeCont).map((g) => `${roleOpenTag(openTag, `content lat-split-lede form${mark}`, false, 'body', layoutName)}${chrome.header || ''}`
    + `${heading ? `<div class="split-runhead">${heading}</div>` : ''}<div class="split-lede-page">${g.join('')}</div>${footerCell(openTag, chrome)}</section>`);
  return [cover, ...pages, ...parts.slice(1)];
}

// Splice the hoisted trailing NOTE back into a body page's inner HTML, exactly where it
// originally sat: right after the collection, before the content cell closes. `pageInner`
// is one of `partitionAxis`'s assembled pages — it reconstructs the same masthead/stage/
// footer shape as the original `inner` (just with a different member subset), so
// `extractStage` finds the SAME cell here it would on the source slide. Falls back to
// right before a trailing `<footer>`, then the very end, for a STAGE_DEFERRED / non-Form
// layout with no `.cell-stage` — mirrors below-note.js's own STAGE_TRAILING_NOTE /
// TRAILING_NOTE fallback (HARD RULE #15 — one placement rule, not a second one authored
// here from scratch).
function injectTrailing(pageInner, noteHtml) {
  if (!noteHtml) return pageInner;
  // A coda Cell belongs BESIDE the stage, not inside it — the frame peels it out of
  // the wrap, so putting the re-marked note back inside would build a shape the
  // renderer never produces and would re-hide it from the next pass's scan (which
  // reads the sibling). Place it right after the stage's close, which is where the
  // frame would have put it. Anything that is not a cell keeps the in-stage seat.
  const stage = extractStage(pageInner);
  if (stage && isCodaCellHtml(noteHtml)) {
    const closeAt = pageInner.indexOf('</div>', stage.bodyEnd);
    const at = closeAt === -1 ? stage.bodyEnd : closeAt + '</div>'.length;
    return pageInner.slice(0, at) + noteHtml + pageInner.slice(at);
  }
  if (stage) return pageInner.slice(0, stage.bodyEnd) + noteHtml + pageInner.slice(stage.bodyEnd);
  // No stage (a STAGE_DEFERRED / non-Form layout) — insert before the page's TRAILING CHROME
  // RUN: the maximal run of `<header>`/`<footer>`/`<nav>` elements at the end. Keyed on the
  // chrome run rather than "right before the last `<footer>` if only whitespace follows it",
  // which was the earlier rule and was wrong on a real render: a rendered Form slide ends
  // `…</footer><div class="tile-progress">…</div>`, so something DID follow the footer, the
  // check failed, and the note was appended after the section's own chrome. Found while
  // building the rule-6 conservation gate. Structural (`topLevelElements`, the same
  // depth-aware walk the trailing scan uses) rather than a lazy `[\s\S]*?` regex, which
  // backtracks to the EARLIEST `<footer` that can still reach end-of-string and would
  // misplace the note inside a page whose CONTENT mentions a literal `<footer>` (found by
  // the second maker-checker pass — that property is preserved here).
  const els = topLevelElements(pageInner);
  let at = els.length;
  while (at > 0 && isChrome(els[at - 1])) at -= 1;
  if (at < els.length) return pageInner.slice(0, els[at].start) + noteHtml + pageInner.slice(els[at].start);
  return pageInner + noteHtml;
}

/**
 * `injectTrailing`, applied to a WHOLE emitted `<section>…</section>` string rather than a
 * page's inner HTML. The carousel strategies hand back finished sections, so the generic
 * trailing-note hoist in `carouselize` needs to reach inside one; unwrapping here keeps the
 * placement rule itself in one place (HARD RULE #15). Returns the section unchanged when
 * there is nothing to inject or the string is not a section.
 */
function injectTrailingInSection(section, noteHtml) {
  if (!noteHtml) return section;
  const open = section.indexOf('>');
  const closeAt = section.lastIndexOf('</section>');
  if (open < 0 || closeAt <= open) return section;
  const openTag = section.slice(0, open + 1);
  const inner = section.slice(open + 1, closeAt);
  return `${openTag}${injectTrailing(inner, noteHtml)}${section.slice(closeAt)}`;
}

/**
 * Fold a run's trailing beats (the key insight, the below-note) onto its LAST BODY PAGE, a whole
 * `<section>` string, in source order, by the trailing-note placement rule (`injectTrailing`): a
 * coda cell right after the stage, any other beat at the end of the stage. Appending them before
 * `</section>` put them after the page's own chrome, where the bar and edge injectors no longer
 * found their element last and added it a second time (2026-10-28-fit-everywhere-model.md §17).
 * The coda cells go in ONE placement, joined in source order, so the insight stays above the note
 * whichever seat the page offers. Placing them one by one in reverse assumed each lands right after
 * the stage, ahead of the one before it; a page with no stage (split-panel's feature-cover body
 * page at portrait) puts each at the same point, AFTER the one before it, so the reversal printed
 * the note above the insight (2026-11-28, measured on a portrait split-panel run).
 */
function foldBeats(section, beats) {
  const cells = beats.filter((b) => isCodaCellHtml(b));
  const inStage = beats.filter((b) => !isCodaCellHtml(b));
  let out = section;
  for (const b of inStage) out = injectTrailingInSection(out, b);
  return injectTrailingInSection(out, cells.join(''));
}

// Mark the hoisted note with the `lat-split-note` class the CSS sizes down — on its OWN
// top-level element(s), never inside a NEW wrapper div. A wrapper breaks the direct-child
// relationship a component's own CSS may key on (`section.stats > .cell-stage > p {
// text-align: center }` no longer matches `.cell-stage > .wrapper > p` — found by the
// second maker-checker pass, which also confirmed `.cell-stage > p.lat-split-note` still
// matches it unchanged). The overwhelmingly common case is ONE trailing element (a
// `.below-note` div or a raw `<p>`) — add the class to its own tag. The rare case of
// SEVERAL trailing elements (a stray `<p>` before a `.below-note`, say) has no single tag
// to mark, so those fall back to one wrapper — `existingNoteIn` below recognizes either
// shape by class alone, not by tag.
function markNote(spans) {
  if (spans.length === 0) return '';
  if (spans.length > 1) return `<div class="lat-split-note">${spans.map((s) => s.outer).join('')}</div>`;
  const [el] = spans;
  return el.outer.replace(/^<([a-zA-Z][\w-]*)((?:\s[^>]*)?)>/, (_, tag, attrs) => {
    const withClass = /\sclass="/.test(attrs)
      ? attrs.replace(/(\sclass=")([^"]*)(")/, `$1$2 lat-split-note$3`)
      : `${attrs} class="lat-split-note"`;
    return `<${tag}${withClass}>`;
  });
}

// A note this module already marked on an EARLIER pass — the measured loop can find a
// body page that already carries one still overflowing, and re-split it FURTHER
// (auto-split.js's `isSplitBody` re-split path). Depth-aware, scoped to the content cell,
// looking for the `lat-split-note` class alone (on WHICHEVER element carries it — a marked
// `.below-note`, a marked raw `<p>`, or the rare multi-element wrapper), not a specific
// tag: placement was already decided on the first cut, this only has to find it again.
// Null when the page carries no note yet (the common case).
function existingNoteIn(inner) {
  const stage = extractStage(inner);
  const cell = stage ? { start: stage.bodyStart, end: stage.bodyEnd } : { start: 0, end: inner.length };
  const MARK = /\sclass="[^"]*\blat-split-note\b[^"]*"/;
  const found = topLevelElements(inner.slice(cell.start, cell.end)).find((el) => MARK.test(el.outer));
  if (found) return { start: cell.start + found.start, end: cell.start + found.end, outer: found.outer };
  // A note injected onto a previous pass's page now rides in the coda Cell beside the
  // stage, so the in-cell scan above cannot see it. Missing it re-opens the very
  // duplication this function exists to prevent: `partitionAxis` would treat the note
  // as ordinary trailing `post` and repeat it on every piece of the re-split.
  if (!stage) return null;
  const sib = topLevelElements(inner).find((el) => isCodaCell(el) && MARK.test(el.outer));
  return sib ? { start: sib.start, end: sib.end, outer: sib.outer } : null;
}

/**
 * `partitionAxis`, but safe to call on a page that may already carry an injected NOTE.
 * `partitionAxis` repeats a collection's trailing `post` on every emitted piece — exactly
 * the FM-2 duplication this envelope exists to kill — and a note baked into a PREVIOUS
 * pass's page is part of that `post` now, indistinguishable from any other trailing markup
 * unless something strips it first. So: pull the note out (if one is there), cut, then
 * re-inject it onto the LAST resulting piece only — the same discipline `splitEnvelope`
 * applies on the very first cut, so a SECOND cut can't reopen the bug. A no-op scan (and
 * identical to a bare `partitionAxis`) when there is no note yet.
 */
function partitionKeepingNote(inner, axis, perSlide) {
  const note = existingNoteIn(inner);
  if (!note) return partitionAxis(inner, axis, perSlide);
  const parts = partitionAxis(removeSpans(inner, [note]), axis, perSlide);
  // partitionAxis's "already fits, no split" return is the STRIPPED html (a length-1 array
  // holding its input, collections.js's own tri-state contract) — returning it here as-is
  // would silently drop the note. Re-inject it onto the original, untouched `inner` instead,
  // so this stays a true no-op (byte-identical to `partitionAxis(inner, ...)` sans the
  // strip/reinject round-trip) rather than a note-losing one.
  if (!parts || parts.length < 2) return [inner];
  const last = parts.length - 1;
  return parts.map((frag, k) => (k === last ? injectTrailing(frag, note.outer) : frag));
}

/**
 * The `block` axis's cut: each page keeps everything before the first member (the masthead, the stage's
 * open tag) and after the last (the stage's close and what follows), and holds its own run of members.
 * Null when the plan does not place every member once.
 */
function partitionBlocks(trunk, sizes) {
  const { spans, sentences, count } = proseMembers(trunk);
  const groups = groupSizes(count, sizes);
  if (!groups) return null;
  // One paragraph cut at its sentence breaks: each page holds its run of sentences in the paragraph's
  // own `<p>`, the inline elements a cut falls inside closed and reopened (`splitHtmlAtText`).
  if (sentences) {
    const pieces = splitHtmlAtText(sentences.pInner, sentences.cuts);
    const head = trunk.slice(0, sentences.span.start);
    const tail = trunk.slice(sentences.span.end);
    const pages = [];
    let k = 0;
    for (const n of groups) {
      pages.push(`${head}${sentences.open}${pieces.slice(k, k + n).join('')}</p>${tail}`);
      k += n;
    }
    return pages;
  }
  const head = trunk.slice(0, spans[0].start);
  const tail = trunk.slice(spans[spans.length - 1].end);
  const out = [];
  let i = 0;
  // A page runs from its first member to the NEXT page's first member, so loose text or a comment
  // between two members rides the page before the cut instead of being dropped (found by the HARD
  // RULE #25 checker). The last page ends at the last member; the tail follows it.
  for (const n of groups) {
    const end = i + n < spans.length ? spans[i + n].start : spans[spans.length - 1].end;
    out.push(head + trunk.slice(spans[i].start, end) + tail);
    i += n;
  }
  return out;
}

// ── the envelope ──────────────────────────────────────────────────────────────
/**
 * Build the universal envelope for one rendered section, or null when it can't be
 * built (no title · no collection · the collection already fits `per`). Callers pass
 * the axis + per-page cut they resolved (a plain layout from its `capacity`, a
 * carousel recipe from `split.perPage` × the measured ratio) — this module owns the
 * SHAPE, not the pacing policy.
 *
 * `opts`: { axis, per, recipe?, layoutName? }
 */
function splitEnvelope(openTag, inner, chrome, opts) {
  const { axis, per, recipe, layoutName, foldCoda } = opts || {};
  if (axis !== 'item' && axis !== 'row' && axis !== 'block') return null;
  // Paragraphs have no count a page: a prose slide splits only on a MEASURED plan, as a passage does.
  if (axis === 'block' && !Array.isArray(per)) return null;
  if (!isCut(per)) return null;
  const regions = splitRegions(inner, axis, classOf(openTag));
  if (!regions) return null;
  // A slide with no masthead gets NO COVER PAGE — there is no heading to build one from — but
  // it still gets the rest of the envelope. Returning null here handed it to the caller's bare
  // partition, which hoists only a note a PREVIOUS pass already marked; on a first cut there is
  // none, so a title-less slide's key insight and annotation stayed in the trunk and were copied
  // onto every body page, with no closing page to land on. Measured on a real portrait render: a
  // three-member `content` slide repeated its insight three times and emitted no cover and no
  // closing. Found by the HARD RULE #25 red team.
  //
  // The cover is the only part that NEEDS a title; bodies and the closing page do not, and the
  // closing page is where that trailing material belongs. So a missing masthead costs the cover
  // and nothing else.
  const cover = coverFrom(inner, regions);
  // The BODY trunk: the section minus everything that must not repeat per page — the
  // lede (hoisted to the cover), the note (spliced back into the LAST body page below),
  // and the key insight (hoisted to its own page below).
  const trunk = removeSpans(inner, [...regions.lede, ...regions.insight, ...regions.note]);
  const count = axis === 'block' ? proseMembers(trunk).count : countAxis(trunk, axis);
  // A prose slide of one block splits only to move its beats to the closing page (§20's seam).
  const beatsOnly = axis === 'block' && count === 1 && (regions.insight.length > 0 || regions.note.length > 0);
  if (count < 2 && !beatsOnly) return null;
  // A measured plan must place exactly this slide's members; a stale one leaves it whole.
  if (Array.isArray(per) && !groupSizes(count, per)) return null;
  const pages = axis === 'block' ? partitionBlocks(trunk, per) : partitionAxis(trunk, axis, per);
  // A per-page ceiling the collection already fits leaves the slide whole. A measured plan of
  // one body page does not: the slide overflowed whole, so it still gets its cover.
  if (!pages || pages.length < (Array.isArray(per) ? 1 : 2)) return null;
  // The first member of the first body page — what the cover points at.
  const firstMember = (pages[0].match(/<li\b[\s\S]*?<\/li>|<tr\b[\s\S]*?<\/tr>/) || [''])[0];
  const parts = cover
    ? [coverSection(openTag, chrome, { ...cover, intro: introOf(recipe, count, firstMember) }, layoutName)]
    : [];
  // BODY pages — the layout's OWN native finish; partitionAxis already repeated the
  // heading (and a table's <thead>) per page. The cover kept the engine id, so every
  // body page drops it (never duplicate an id).
  // The cover kept the engine id, so every body page drops it (never duplicate an id). With no
  // cover there is nothing holding it, so the FIRST body page keeps it and the rest drop it —
  // otherwise a title-less run would emit no `id` at all and break any anchor into the deck.
  const strippedTag = withRole(addClass(openTag.replace(/\s+id="[^"]*"/, ''), 'lat-split-native'), 'body');
  const firstTag = cover ? strippedTag : withRole(addClass(openTag, 'lat-split-native'), 'body');
  // The NOTE does NOT ride a body page. Both trailing kinds — the note and the key
  // insight — land together on the run's CLOSING page (`closingPage`, below), which is the
  // owner's shape: a split run opens on a cover and ends on a page that says what the run
  // meant. This replaces the 2026-07-26 treatment that hoisted only the insight and left the
  // note riding the last body page one size down.
  // NB the RELATIONSHIP SIGNAL (§0b, §8 rule 12a) is deliberately NOT stamped here. It is a
  // RUN-level fact — page k's adornment names page k+1's first member — and a run can be cut
  // across SEVERAL measured passes, so only the converged deck knows its true membership.
  // Stamped here it went both STALE and DOUBLED on a real render: a 5-tier authority-chain cut
  // 3/2 on pass 1 and re-cut 2/1 on pass 2 emitted "governs ↓ Case law" on TWO pages, one of
  // them pointing past its actual neighbor. So it is applied post-convergence by
  // `applyRelationshipSignals` (auto-split.js), exactly as `applyRails` stamps the k-of-N rail
  // and for exactly the same reason.
  // FOLDED: a measured plan found room for the trailing beats under the last member
  // (`foldCoda`, lib/core/fit-measure.js `withFold`), so they close the LAST BODY PAGE as authored
  // — the same elements, in source order — and the run needs no closing page.
  // Placed by `foldBeats`, the trailing-note rule: a coda cell right after the stage, any other
  // beat at the stage's end, and so always before the page's own chrome (footer, rails, edges).
  const beats = foldCoda ? [...regions.insight, ...regions.note].sort((a, b) => a.start - b.start).map((r) => inner.slice(r.start, r.end)) : [];
  for (const [k, frag] of pages.entries()) {
    const last = k === pages.length - 1;
    const page = `${k === 0 ? firstTag : strippedTag}${k === 0 ? frag : withCont(frag)}</section>`;
    parts.push(last && beats.length ? foldBeats(page, beats) : page);
  }
  if (beats.length) return parts;
  // CLOSING — the run's last page, carrying every kind of trailing material the section
  // has: the below-note, the key insight, and the `<!-- annotation: -->` (which rides along
  // for free, being a comment on the section rather than an element of the collection).
  // Emitted whenever there is trailing material to carry; a run with none ends on its last
  // body page rather than on a page with nothing to say. No "(cont.)" — a closing page
  // continues no list, and marking it a continuation would undersell it.
  if (regions.insight.length || regions.note.length) parts.push(closingPage(openTag, inner, regions));
  return parts;
}

// Build the shared INSIGHT page from the ORIGINAL section — a trailing key-insight
// blockquote's own final page. Factored out of `splitEnvelope` so a strategy that does
// NOT go through it (e.g. `carousel.js`'s `cover-cards`, which re-authors its own body
// from a transposed table rather than partitioning a collection) can still attach the
// SAME insight page rather than silently dropping the blockquote (HARD RULE #15 — one
// insight-page builder, not a second one for every strategy that finds trailing insight
// material). Keeps the layout class + masthead (so the KEY INSIGHT panel CSS, scoped
// `section.<layout> > blockquote`, still applies unchanged) with the collection AND the
// note cut out — nothing else on this page.
/**
 * The trailing material of a section, WITHOUT needing a resolved collection (§8 rule 6).
 *
 * `splitRegions` requires a primary collection because the plain path splits BETWEEN its
 * members. The carousel strategies don't: `cover-code` has no list at all, and the others
 * re-author their body from parsed parts. But they still have trailing material, and every
 * one of them DROPPED a trailing key-insight blockquote outright — measured on all five
 * coverWindow/cover-code strategies with a sentinel. So the trailing scan is factored to
 * work from the content cell alone: same backward walk, same two kinds, no collection.
 */
function trailingMaterialOf(inner, cls) {
  const stage = extractStage(inner);
  const cell = stage ? { start: stage.bodyStart, end: stage.bodyEnd } : { start: 0, end: inner.length };
  const trailing = trailingSpansIn(inner, cell.start, cell.end, cls);
  // …and the coda Cell beside the stage, which `cell` cannot reach (codaSiblingSpans). A layout with no stage of its own
  // (compare-code's `.code-cols`) has the cell among the section's children too, but the backward walk stops at the
  // slide's own `<footer>` and the berths after it, so it never reached the cell: a split compare-code dropped its key
  // insight from every page (key-insight-gap-spacing.md 3 at portrait, 2026-11-22). Read only when the walk found
  // nothing, so a cell it did reach is not counted twice.
  const none = { insight: [], note: [] };
  const sibling = stage || (!trailing.insight.length && !trailing.note.length) ? codaSiblingSpans(inner) : none;
  return {
    insight: [...trailing.insight, ...sibling.insight],
    note: [...trailing.note, ...sibling.note],
  };
}

/**
 * `trailingMaterialOf`, extended one level into the layout's own CONTENT SLOT (§8 rule 12b's
 * "`.cell-stage` / the declared content slot").
 *
 * `split-panel` puts its body — and its `<footer>` — inside `.panel-right`, so a trailing
 * `.below-note` or `<blockquote>` renders THERE, not as a section-level sibling. The top-level
 * scan therefore saw nothing, and `feature-cover` (which re-authors from `readFeature`) dropped
 * it silently. Found by the rule-6 conservation gate.
 *
 * Whatever the descent finds is returned as a NOTE, never an insight — and that is a fact
 * about the CSS, not a shortcut. The KEY INSIGHT treatment is scoped `section > blockquote`
 * and `section > .cell-stage > blockquote` (base.modifiers.css), so a blockquote at this
 * depth was never a key insight even UNSPLIT; promoting it to its own insight page would
 * invent a beat the un-split slide never had. Riding the last body page as a footnote is what
 * it already looked like.
 *
 * A `<blockquote>` and a `div.below-note` are admitted unconditionally. A BARE trailing `<p>`
 * is admitted only when the element BEFORE the trailing run is a structural block — which is
 * `below-note.js`/`coda.js`'s own promotion rule, reused rather than re-invented (HARD RULE
 * #15): "a list, then a concluding sentence" is a footnote; "a paragraph, then another
 * paragraph" is prose. That test is exactly the discriminator this narrowing was reaching for
 * when it excluded every bare `<p>` outright, and the blanket exclusion cost real content: on
 * a `split-panel` deck the author's trailing sentence sits in `.panel-right` after the points
 * list, was read by nothing, and reached no page (measured on a real portrait render).
 *
 * What the structural test still refuses is the case the exclusion was written for — a
 * component's own closing prose, which follows another paragraph rather than a block.
 */
function trailingSlotMaterialOf(inner, cls) {
  const top = trailingMaterialOf(inner, cls);
  if (top.insight.length || top.note.length) return top;
  const els = topLevelElements(inner).filter((el) => !isChrome(el));
  const slot = els.at(-1);
  if (!slot || slot.name !== 'div') return top;
  const open = slot.outer.indexOf('>') + 1;
  const closeAt = slot.outer.lastIndexOf('</');
  if (open <= 0 || closeAt <= open) return top;
  const region = slot.outer.slice(open, closeAt);
  const found = trailingSpansIn(region, 0, region.length, cls);
  const run = [...found.note, ...found.insight].sort((a, b) => a.start - b.start);
  if (!run.length) return top;
  // The slot element immediately BEFORE the trailing run — `undefined` when the run is the
  // whole slot, which is prose with nothing to be a footnote OF.
  const slotEls = topLevelElements(region).filter((el) => !isChrome(el));
  const before = [...slotEls].reverse().find((el) => el.end <= run[0].start);
  const bareParagraphIsNote = Boolean(before) && STRUCTURAL.has(before.name.toUpperCase());
  const note = run
    .filter((el) => el.name === 'blockquote'
      || (el.name === 'div' && tagHasClass(openTagOf(el), 'below-note'))
      || (el.name === 'p' && bareParagraphIsNote))
    .map((el) => ({ ...el, start: slot.start + open + el.start, end: slot.start + open + el.end }));
  return { insight: [], note };
}

/**
 * The run's CLOSING page — the owner's shape: every split run ends on a page that carries
 * the section's trailing material, together, on a page of its own.
 *
 * Supersedes the 2026-07-26 "the note rides the last body page" ruling. That treatment split
 * the trailing material in two — the insight got a beat, the note got a footnote slot one
 * size down on a page already full of list items — which is exactly the packing the owner's
 * split model rejects. A note, a key insight and an `<!-- annotation: -->` are the three ways
 * a section says something ABOUT its content rather than more OF it, so they close the run
 * together and nothing else shares the page with them.
 *
 * Simpler than the retired `insightPage` by construction: that one had to surgically drop a
 * co-resident note out of a shared coda cell, which is where its half-span hazards came from
 * (it was deleted on 2026-09-02 along with `insightPageFrom`). This page
 * KEEPS both kinds, so it removes only the lede (hoisted to the cover) and the collection
 * (which is the body pages' whole job) — no shared range is ever rewritten, so a note and an
 * insight living in one coda cell need no special case at all.
 */
function closingPage(openTag, inner, regions) {
  const tag = withRole(addClass(openTag.replace(/\s+id="[^"]*"/, ''), 'lat-split-closing'), 'closing');
  // `removeSpans`, NOT `spliceSpans`. `spliceSpans` REPLACES a span with its own `outer` when the
  // span carries one, and a lede span does (`ledeSpansIn` returns `{start, end, outer}`) — so
  // handing it the raw spans substituted the lede paragraph for itself and removed nothing. The
  // collection span has no `outer`, so it went; the lede stayed. That is why a closing page
  // repeated the framing paragraph its own cover had already hoisted — measured on
  // `examples/split-relationship.md`, where the duplicated sentence is the one claiming it
  // "hoists to the run's cover instead of repeating on every body page". Found by two reviewers
  // in the QUALITY BAR sweep; no gate saw it, because conservation counts words and a duplicate
  // only ever raises a count. `removeSpans` strips `outer` for exactly this reason, and the body
  // trunk above has always used it.
  return `${tag}${removeSpans(inner, [...regions.lede, regions.coll])}</section>`;
}

/**
 * The run's CLOSING page for a strategy that RE-AUTHORS its body — built FROM the parsed
 * trailing material rather than by subtracting a span from the source section.
 *
 * `closingPage` (above) is the source-derived builder: it takes the section and splices out
 * the lede and the collection, so whatever it does not name survives by construction. That
 * shortcut is unavailable to `carousel.js`'s cover strategies, and the reason is the whole
 * point of this second builder. They re-author their pages from parsed parts — `readFeature`,
 * `readSubjects`, `readRows`, `readCode` — so there is no collection span to splice against:
 * `compare-code` resolves no collection at all, and on `split-panel` the only list sits inside
 * a panel whose sibling panel would ride onto the closing page with it. Handing those
 * strategies the subtractive builder yields either a null page (the material is then LOST) or
 * a near-copy of the whole slide. A first attempt did exactly that and failed the rule-6
 * conservation gate on 14 cases; it was reverted rather than shipped, and this builder is the
 * shape that replaces it.
 *
 * So the page is COMPOSED, and composition is safe here precisely because it carries nothing
 * but the beats: the material is the input, so nothing else can be forgotten.
 *
 *   header · a `.cell-stage` holding only the run's runhead · one `.cell-coda` holding the
 *   beats · the footer cell
 *
 * The two cells are what the closing page's own CSS addresses
 * (`section.form.lat-split-closing > .cell-stage` / `> .cell-coda`, base.modifiers.css), and
 * the coda Cell is where the KEY INSIGHT panel and the below-note hairline both attach
 * (`section .cell-coda > blockquote`, lib/forms/cell/coda/coda.css). Composing the beats as
 * bare section children instead would strand them outside every treatment they own — which is
 * the objection that kept the two beats on separate pages until now, and it is answered by
 * building the cell rather than by keeping them apart.
 *
 * The class string mirrors `coverSection`'s deliberately: a split run OPENS on
 * `content lat-split-cover form split-cover-<layout>` and CLOSES on
 * `content lat-split-closing form split-closing-<layout>` — the neutral field both times, with
 * a namespaced marker a layout MAY sign without activating its own `section.<layout>` base CSS.
 *
 * `beats` are spans in the caller's order (insight above, note below — `coda.js` BEATS).
 * Returns null when there are none.
 */
function closingPageFromMaterial(openTag, chrome, beats, layoutName, heading) {
  if (!beats?.length) return null;
  // A span that came from a real coda Cell carries the CELL as its `outer` (codaSpans rewrites
  // the cell to hold one beat), so unwrap those before merging — two cells nested in one cell
  // would double the band's padding and break the `> blockquote` child selectors the panel
  // treatment uses. A span from anywhere else is already the bare element.
  const body = beats
    .map((s) => {
      const html = s.outer || '';
      if (isCodaCellHtml(html)) {
        const open = html.indexOf('>') + 1;
        const close = html.lastIndexOf('</div>');
        return close > open ? html.slice(open, close) : html;
      }
      // A BARE `<p>` reached here through a layout's own content slot
      // (`trailingSlotMaterialOf`), which means the layout CLAIMED `trailing-paragraph` and the
      // coda harvest left it alone — `split-panel` claims it and then renders nothing, so the
      // author's sentence arrives unwrapped. The closing page is `content`-classed and claims
      // nothing, so it gets the wrapper the harvest would have given it. Without this it was
      // the one closing page in five with no hairline rule under the insight panel (seen by
      // rasterizing the run, not by any test).
      return s.name === 'p' ? wrapBelowNote(html) : html;
    })
    .join('');
  if (!body.trim()) return null;
  const mark = layoutName ? ` split-closing-${layoutName}` : '';
  const tag = roleOpenTag(openTag, `content lat-split-closing form${mark}`, false, 'closing', layoutName);
  // THE RUNHEAD, and it is not decoration. The subtractive `closingPage` keeps the section's own
  // `.cell-masthead`, so a plain-path closing page still names the slide it closes; a composed
  // one carried nothing, and rasterizing `examples/read-across-carousel.pdf` showed the cost — a
  // lone note sentence in a page-tall box with no indication of which slide it belonged to,
  // three pages after the cover that named it. It is the SAME `.split-runhead` every body page
  // of these runs already carries, so the run reads as one thing rather than three heading
  // treatments in four pages. Inside the stage rather than beside it, so the Form column's cell
  // structure is untouched.
  const runhead = heading ? `<div class="split-runhead">${heading}</div>` : '';
  // `data-dock="column"` is not copied from the source cell: dock describes the SECTION's outer
  // structure, and this page's is a `content` column whatever the source layout was (a
  // `split-panel` cell docks `row`, which here would place the band beside a stage rather than
  // under it).
  return `${tag}${chrome.header}<div class="cell-stage">${runhead}</div>`
    + `<div class="${CODA_CLASS}" data-dock="column">${body}</div>`
    + `${footerCell(openTag, chrome)}</section>`;
}

module.exports = {
  splitEnvelope,
  blockSpans,
  soleCodeBlock,
  headedListGroups,
  withGroupOrdinals,
  HEADED_GROUP_LAYOUTS,
  proseMembers,
  classOf,
  closingPage,
  closingPageFromMaterial,
  balancedPerPage,
  partitionKeepingNote,
  readCover,
  readMasthead,
  coverSection,
  ledeOwnPage,
  ledeGroups,
  roleOpenTag,
  withRole,
  SPLIT_ROLES,
  deriveAxis,
  chromeOf,
  footerCell,
  stripChrome,
  introOf,
  withCont,
  topLevelElements,
  splitRegions,
  trailingMaterialOf,
  existingNoteIn,
  trailingSlotMaterialOf,
  markNote,
  injectTrailing,
  injectTrailingInSection,
  foldBeats,
  removeSpans,
};
