/**
 * logo-marks transformer — render `logo-wall` marks as token-colored masks.
 *
 * A `logo-wall` mark is authored as a prose image (`- ![Acme](acme.svg)`), which
 * the engine renders as `<img src>`. An `<img>` shows its own pixels, so its
 * color can't follow our palette — the old treatment could only desaturate it
 * with a CSS `filter`, which is a luminance-derived gray, not a token, and on a
 * dark canvas it fell below AA. This transform converts each mark into a
 * `<span class="logo-mark">` whose silhouette rides as a CSS `mask` and whose
 * fill is `background: var(--logo-ink)` — a real palette token that resolves per
 * theme and per color-mode (`light-dark()`), so every mark is AA on both
 * grounds. The `color` variant cycles the categorical `--cat-*-edge` tokens for
 * per-mark on-palette hues. See logo-wall.styles.css + logo-wall.docs.md.
 *
 * The mask source is the SAME SVG the author referenced — only its ROLE changes
 * (rendered image → alpha stencil). The mark's accessible name moves from the
 * img `alt` to the span's `aria-label` (role="img"), so the credential still
 * reads to a screen reader.
 *
 * URL resolution mirrors the inline-image rule (lib/core/bg-image.js): the web
 * preview passes a `baseUrl`, against which the relative `acme.svg` resolves to
 * an absolute, same-origin URL the mask can fetch from inside the srcdoc iframe.
 * The CLI/emulator passes no baseUrl (Chromium blocks `file://` mask resources
 * anyway), so it leaves the URL relative and inlines the SVG as a data-URI mask
 * in a post-pass — see feybon.js.
 *
 * Two render forms, one behavior:
 *   - applyToHtml — the engine render path (playground + emulator), full HTML
 *     string. Scoped to `section.logo-wall`; rewrites each `<img>` to a span.
 *   - applyToDom  — the live runtime (marp-vscode preview), where `img.src` is
 *     already DOM-resolved to an absolute URL.
 *
 * Idempotent: once a section's marks are spans there are no `<img>` left, so a
 * second pass (engine then runtime, during a preview refresh) is a no-op.
 */

const { resolveAssetUrl } = require('../core/bg-image');
const { mapSections } = require('@laticent/ordito');
const { planWall, aspectOfMarkHtml, measureWall } = require('../core/logo-wall-pack');
const measureKit = require('../core/measure-kit');
const { cssTokens, cssUrls } = require('../core/css-tokens.js');

// Equal visual weight (lib/core/logo-wall-pack.js): the live preview measures each mark, then stamps once.
// The CLI stamps from the inlined `<svg>` instead (feybon.js), with the same `planWall`.
const PENDING_CAP_MS = measureKit.DEFAULT_CAP_MS;
// One mark's aspect per URL is kept by the measuring kit (lib/core/measure-kit.js) for the life of the
// document. The Studio swaps slides inside one resident frame, so a wall seen before stamps at once, with
// no fetch and before the first paint. A failed fetch or a non-OK response is forgotten, so a later visit
// tries again. The cost: a mark edited under the same URL while the page is open keeps its old shape
// until the page reloads, which the Studio's marks (content-hashed `sample:` files and `blob:` assets,
// never measured) cannot hit.

// One mark's width / height, or null. The CLI can read only an SVG it inlined (a local file) or a
// data: SVG, so the live path reads exactly those: an inline `<svg>` or a data: SVG in place, and an
// SVG URL on the page's own origin (a local or `sample:` mark the preview serves) by fetching its
// opening tag, parsed by the same `aspectFromSvgTag`. A raster mark or a remote one is unknown on
// both paths, and the wall keeps the old grid on both (HARD RULE #1).
// Returns the aspect (or null) when it is known now, and a Promise of it otherwise.
/**
 * The address in a mark's `--logo-mask: url(…)` declaration (the one `markHtml` writes), or null. Read by the CSS
 * tokenizer (Segno P5): the declaration is found by its name, and the address decoded, as CSS reads them.
 */
function logoMaskUrl(style) {
  const s = String(style || '');
  const toks = cssTokens(s);
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type !== 'ident' || s.slice(toks[i].from, toks[i].to) !== '--logo-mask') continue;
    let j = i + 1;
    while (toks[j]?.type === 'ws' || toks[j]?.type === 'comment') j++;
    if (toks[j]?.type !== ':') continue;
    let end = j + 1;
    while (end < toks.length && toks[end].type !== ';') end++;
    return cssUrls(s, toks[j].to, end < toks.length ? toks[end].from : s.length)[0]?.value ?? null;
  }
  return null;
}

function measureMark(span) {
  const known = aspectOfMarkHtml(span.outerHTML);
  if (known) return known;
  const mask = logoMaskUrl(span.getAttribute('style'));
  const view = span.ownerDocument.defaultView || globalThis;
  let url = null;
  try {
    url = mask ? new URL(mask, span.ownerDocument.baseURI) : null;
  } catch {
    url = null;
  }
  // The document's base, not `location`: a preview is a srcdoc frame, whose location is
  // `about:srcdoc` (origin "null") while its base is the page that made it.
  let base = null;
  try {
    base = new URL(span.ownerDocument.baseURI).origin;
  } catch {
    base = null;
  }
  const sameOrigin = url && base && base !== 'null' && url.origin === base;
  if (!url || !sameOrigin || !/\.svg$/i.test(url.pathname) || typeof view.fetch !== 'function') return null;
  return measureKit.remember(url.href, () =>
    view
      .fetch(url.href)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => aspectOfMarkHtml(t)),
    // A fetched SVG with no readable size stays unreadable: remember that, so a revisit stamps the grid at once.
    { keepNull: true },
  );
}

// The slide's shape from its SIZE, not its layout: a hidden section lays out at 0×0, and a plan
// made then would stick (the stamp runs once).
function slideAspectOf(section) {
  const view = section.ownerDocument.defaultView;
  const cs = view?.getComputedStyle ? view.getComputedStyle(section) : null;
  const w = cs ? parseFloat(cs.width) : NaN;
  const h = cs ? parseFloat(cs.height) : NaN;
  if (w > 0 && h > 0) return w / h;
  return section.offsetWidth > 0 && section.offsetHeight > 0 ? section.offsetWidth / section.offsetHeight : undefined;
}

function stampLive(section, list) {
  const items = Array.from(list.children).filter((el) => el.tagName === 'LI');
  const marks = items.map((li) => li.querySelector(':scope > .logo-mark'));
  // The author's own styles, kept so a re-plan replaces only what a stamp wrote.
  const ownList = list.getAttribute('style');
  const ownItems = items.map((li) => li.getAttribute('style'));
  const apply = (plan) => {
    const join = (stamp, own) => (stamp && own ? `${stamp};${own}` : stamp || own);
    const listStyle = join(plan.listStyle || '', ownList || '');
    if (listStyle) list.setAttribute('style', listStyle); else list.removeAttribute('style');
    items.forEach((li, i) => {
      const style = join(plan.mode === 'packed' ? plan.itemStyles[i] : '', ownItems[i] || '');
      if (style) li.setAttribute('style', style); else li.removeAttribute('style');
    });
    list.setAttribute('data-logo-wall', plan.mode);
  };
  const finish = (aspects) => {
    const cls = section.getAttribute('class') || '';
    const opts = {
      dense: /(?:^|\s)dense(?:\s|$)/.test(cls),
      compact: /(?:^|\s)compact(?:\s|$)/.test(cls),
      family: section.getAttribute('data-family'),
      slideAspect: slideAspectOf(section),
      captions: items.some((li) => li.querySelector(':scope > ul')),
    };
    apply(planWall(aspects, opts));
    // MEASURED COLUMNS (owner, 2026-11-15; fit-everywhere-model.md §25), as the CLI export does: once the
    // wall is drawn in its own fonts, a captioned wall whose caption runs into its neighbor or whose rows
    // run past the stage is re-planned from what the page measured, when that plan packs. A wall that fits
    // keeps the plan above. A wall on a slide not laid out yet (a hidden Studio slide) is measured once it
    // is: until then it has no width to measure.
    if (!opts.captions) return;
    const refit = () => {
      const measured = measureWall(list);
      if (!measured) return false;
      if (measured.over) {
        const plan = planWall(aspects, { ...opts, measured });
        if (plan.mode === 'packed') apply(plan);
      }
      return true;
    };
    const whenLaidOut = () => {
      if (refit() || typeof ResizeObserver !== 'function') return;
      const ro = new ResizeObserver(() => {
        if (refit()) ro.disconnect();
      });
      ro.observe(list);
    };
    const fonts = list.ownerDocument.fonts;
    if (fonts && fonts.ready && typeof fonts.ready.then === 'function') fonts.ready.then(whenLaidOut, whenLaidOut);
    else whenLaidOut();
  };
  // The kit marks the list `measuring`, waits (capped) and calls `finish` once. A mark whose shape
  // is not known by the cap reads null, which sends the whole wall to the old grid (planWall).
  measureKit.run({ list, attr: 'data-logo-wall', sources: marks.map((span) => () => (span ? measureMark(span) : null)), finish });
}

// An `<img …>` (self-closing or not); captures its attribute run.
const IMG_RE = /<img\b([^>]*?)\/?>/gi;

function attr(attrs, name) {
  const m = attrs.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i'));
  return m ? m[1] : '';
}

// Only a genuine MARK becomes a mask: a plain `<img src alt>` from `- ![Acme](…)`.
// Chrome the engine injects into a logo-wall section — the corner `img.deck-logo`
// (aria-hidden) or an `img.emoji` in the title — carries a class or aria-hidden
// and must be left alone (masking it would recolour it and strip its role). A
// srcless `![]()` is skipped too (an empty mask paints nothing).
function isMark(attrs) {
  return Boolean(attr(attrs, 'src')) && !/\sclass\s*=|\saria-hidden\b/i.test(attrs);
}

function markSpan(imgAttrs, baseUrl) {
  const src = resolveAssetUrl(attr(imgAttrs, 'src'), baseUrl).replace(/'/g, '%27');
  const alt = attr(imgAttrs, 'alt');
  const label = alt ? ` aria-label="${alt}"` : '';
  return `<span class="logo-mark" role="img"${label} style="--logo-mask:url('${src}')"></span>`;
}

function applyToHtml(html, ctx) {
  if (typeof html !== 'string' || html.indexOf('logo-wall') === -1) return html;
  const baseUrl = ctx?.baseUrl;
  // `mapSections`, not a lazy `<section…</section>` regex: a `</section>` quoted
  // in a comment ended the slide there, and the marks after it stayed `<img>`.
  return mapSections(html, (openTag, _cls, inner) => {
    if (!/\blogo-wall\b/.test(openTag) || inner.indexOf('<img') === -1) return null;
    return inner.replace(IMG_RE, (m, a) => (isMark(a) ? markSpan(a, baseUrl) : m));
  });
}

function applyToDom(root) {
  const scope = root?.querySelectorAll ? root : root?.ownerDocument;
  if (!scope?.querySelectorAll) return;
  for (const section of scope.querySelectorAll('section.logo-wall')) {
    // Only genuine marks (a plain `<img src alt>`) are masked. The deck-logo and
    // any emoji img carry a class (and the deck-logo is aria-hidden), so the
    // guard leaves them — and the mark's role/color — untouched.
    for (const img of [...section.querySelectorAll('img')]) {
      // A plugin's picture is the plugin's: its address is never re-emitted as a mask (spec/FPM.md §10).
      if (!img.getAttribute('src') || img.className || img.hasAttribute('aria-hidden') || img.closest('[data-feybon-plugin]')) continue;
      const span = section.ownerDocument.createElement('span');
      span.className = 'logo-mark';
      span.setAttribute('role', 'img');
      if (img.getAttribute('alt')) span.setAttribute('aria-label', img.getAttribute('alt'));
      // img.src is the DOM-resolved absolute URL — exactly what the mask needs.
      span.setAttribute('style', `--logo-mask:url('${img.src.replace(/'/g, '%27')}')`);
      img.replaceWith(span);
    }
    // The list must open the stage, as the CLI's stamp requires (lib/core/logo-wall-pack.js
    // WALL_UL_RE): a wall with a lede paragraph keeps the old grid on both paths.
    const list = section.querySelector(':scope > .cell-stage > ul:first-child');
    if (list && !list.hasAttribute('data-logo-wall') && list.querySelector(':scope > li > .logo-mark')) stampLive(section, list);
  }
}

module.exports = {
  name: 'logo-marks',
  selector: 'section.logo-wall img',
  applyToHtml,
  applyToDom,
  logoMaskUrl,
  markSpan, // exported for unit tests
  PENDING_CAP_MS,
};
