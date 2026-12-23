/**
 * resolve-component — the DEFAULT LAYOUT rule.
 *
 * A slide names its layout with `<!-- _class: kpi -->`. A slide that names none
 * used to render with no layout class at all, so none of the layout CSS
 * applied and the slide came out unstyled — raw markdown defaults on a Lattice
 * canvas (#1292). There is no such thing as a slide without a layout: the
 * catch-all IS a layout, and it is `content` ("heading plus paragraphs or a
 * short list" — lib/layouts/statement/content/content.docs.md).
 *
 * So: a section whose resolved class list contains NO layout name gets
 * `content` appended. The rule is deliberately about the RESOLVED list, not
 * about the presence of a `_class:` comment: a slide that wrote `_class: dark`
 * (a modifier, no layout) must not end up unstyled, and a mid-deck global
 * `<!-- class: diagram -->` names the layout for a whole RUN of slides that
 * declare nothing themselves. (The deck-wide FRONT-MATTER `class:` cannot name
 * a layout — it is refused there, because that register is appended over a
 * slide's own `_class:` and would collide rather than compose. See
 * lib/core/deck-class-register.js.)
 *
 * WHY THE STAGE CATALOG IS THE NAME SOURCE — the layout manifests live behind
 * `fs` (lib/layouts/index.js `loadAll`), which the browser engine bundle
 * cannot call. `stage-catalog.generated.js` is the same manifest set, already
 * generated for exactly this reason (the masthead kernel needs the names in the
 * browser), already bundled into lattice-runtime.js, and already staleness-gated
 * by tools/build-stage-catalog.js. Its KEYS are the component-name vocabulary,
 * verified 1:1 against `loadAll()` by resolve-component.test.js — so this rule
 * cannot silently drift as layouts are added or renamed.
 */

const STAGE_CATALOG = require('../forms/cell/masthead/stage-catalog.generated.js');
const PANE_CATALOG = require('../forms/cell/pane/pane-catalog.generated.js');

/** Every layout name the engine ships, from the generated stage catalog. */
const LAYOUT_NAMES = Object.freeze(Object.keys(STAGE_CATALOG).sort());
const LAYOUT_SET = new Set(LAYOUT_NAMES);

/** The catch-all layout a slide falls back to when it names no layout. */
const DEFAULT_LAYOUT = 'content';

/** A slide whose body is split into two layout panes (lib/core/panes.js HOST_CLASS).
 *  It names no layout of its own, and must not fall back to `content`, whose
 *  descendant rules would reach into both panes. */
const PANES_HOST = 'lat-pane-host';

/** The HOST layouts (`columns`, `rows`): their body is two panes, which the pane carve
 *  (lib/core/panes.js) turns into a `lat-pane-host` section. A slide that names a host but has
 *  fewer than two panes is not carved, keeps the host's class, and has nothing of the host's to
 *  render with (a host ships no styles of its own), so it still takes `content`, as it did when
 *  the host words were not layout names. */
const HOSTS = new Set(Object.keys(PANE_CATALOG).filter((n) => PANE_CATALOG[n].host));

/** Is `token` a layout name (as opposed to a modifier, variant, or register token)? */
function isLayoutToken(token) {
  return LAYOUT_SET.has(token);
}

/** Does this resolved class list already name a layout? */
function hasLayout(tokens) {
  for (const t of tokens) if ((LAYOUT_SET.has(t) && !HOSTS.has(t)) || t === PANES_HOST) return true;
  return false;
}

/**
 * The class list a section should carry, with the default layout applied.
 * Returns the SAME array instance when nothing changes, so callers can cheaply
 * skip a write. Never reorders or removes: `content` is appended, so an author's
 * own tokens keep their authored order and CSS source order is undisturbed.
 */
function withDefaultLayout(tokens) {
  return hasLayout(tokens) ? tokens : [...tokens, DEFAULT_LAYOUT];
}

module.exports = {
  LAYOUT_NAMES,
  DEFAULT_LAYOUT,
  isLayoutToken,
  hasLayout,
  withDefaultLayout,
};
