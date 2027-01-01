/**
 * logo-marks transformer — render `logo-wall` marks: each in its own colors on a tile, or as a token-colored mask.
 *
 * THE TILE (engineering/decisions/2027-01-01-logo-tiles.md) is the default: the image stays an `<img>`, inside a
 * `<span class="logo-tile">`. `planTiles` gives every tile on the wall one size from the number of logos; a look at each
 * logo (lib/core/logo-look.js) then gives its tile a ground and puts its drawn part in the middle. A logo that cannot be
 * read is drawn as a mask, without a ground.
 *
 * THE MASK is what `bare` and `color` draw. A `logo-wall` mark is authored as a prose image (`- ![Acme](acme.svg)`), which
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
const { planTiles, planWall, aspectOfMarkHtml, measureWall } = require('../core/logo-wall-pack');
const { lookAt } = require('../core/logo-look');
const { setAttr } = require('../core/collections');
const { placeStyle, stampOf } = require('../core/logo-tile');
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

/** True for a wall whose logos stand on tiles: every wall the author did not ask `bare` or `color` of. */
const onTiles = (cls) => !/(?:^|\s)(?:bare|color)(?:\s|$)/.test(cls || '');

/** What a look says about a wall's tile: its ground, and the style that colors it and places the logo. */
function tileOf(found) {
  const stamp = stampOf(found.facts, { calm: true });
  return { tile: stamp.tile, style: [stamp.style, placeStyle(found.facts, found.aspect)].filter(Boolean).join(';') };
}

/**
 * A logo nobody could look at stands in the tile's place without a ground. It is a mask, as on a `bare` wall, except when it
 * comes from a site that does not share it: no browser draws a mask from such a file, so the image itself stays.
 */
const staysImage = (src, base) => {
  try {
    const url = new URL(src, base);
    return /^https?:$/.test(url.protocol) && url.origin !== new URL(base).origin;
  } catch {
    return false;
  }
};

/** A tile's answer, on the live page. */
function dressTile(tile, found) {
  const img = tile.querySelector(':scope > img');
  if (!img) return;
  if (!found) {
    tile.setAttribute('data-tile', 'none');
    if (!staysImage(img.src, tile.ownerDocument.baseURI)) img.replaceWith(maskOf(img));
    return;
  }
  const answer = tileOf(found);
  tile.setAttribute('data-tile', answer.tile);
  tile.setAttribute('style', answer.style);
  if (found.src !== img.src) img.src = found.src;
}

/** The same answer as HTML, for the command line: `imgTag` is the tile's image, `src` its address. */
function dressedTile(imgTag, src, found) {
  if (!found) return `<span class="logo-tile" data-tile="none">${staysImage(src, 'file:///') ? imgTag : markSpan(imgTag, '')}</span>`;
  const answer = tileOf(found);
  return `<span class="logo-tile" data-tile="${answer.tile}" style="${answer.style}">${found.src === src ? imgTag : setAttr(imgTag, 'src', found.src)}</span>`;
}

/**
 * On a `bare` or `color` wall, a file with no clear part (a JPEG, a logo on a white fill) would be a solid box as a mask.
 * This attribute draws the file itself in the mark's place (logo-wall.styles.css).
 */
const OWN_COLORS = 'data-own-colors';

const isSvgAddress = (url) => url.startsWith('data:image/svg') || (!url.startsWith('data:') && /\.svg$/i.test(url.split(/[?#]/)[0]));

/** A mark's file, as an address this page can load, or null. */
function liveAddress(span) {
  const mask = logoMaskUrl(span.getAttribute('style'));
  try {
    return mask && new URL(mask, span.ownerDocument.baseURI).href;
  } catch {
    return null;
  }
}

/** The mark as a mask, for a mark the page shows as an `<img>`. */
function maskOf(img) {
  const span = img.ownerDocument.createElement('span');
  span.className = 'logo-mark';
  span.setAttribute('role', 'img');
  if (img.getAttribute('alt')) span.setAttribute('aria-label', img.getAttribute('alt'));
  // img.src is the DOM-resolved absolute URL — exactly what the mask needs.
  span.setAttribute('style', `--logo-mask:url('${img.src.replace(/'/g, '%27')}')`);
  return span;
}

function stampLive(section, list) {
  const items = Array.from(list.children).filter((el) => el.tagName === 'LI');
  const tiles = items.map((li) => li.querySelector(':scope > .logo-tile'));
  const tiled = tiles.some(Boolean);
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
    const planFor = (o) => (!tiled ? planWall(aspects, o) : list.previousElementSibling ? { mode: 'fallback' } : planTiles(items.length, o));
    apply(planFor(opts));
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
        const plan = planFor({ ...opts, measured });
        if (plan.mode !== 'fallback') apply(plan);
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
  if (tiled) {
    const found = tiles.map(() => null);
    // The kit keeps only numbers, so each look is kept here and the kit is told that it is done.
    const sources = tiles.map((tile, i) => () => {
      const got = tile && lookAt(tile.querySelector(':scope > img')?.src, tile.ownerDocument);
      const keep = (v) => {
        found[i] = v;
        return v ? 1 : null;
      };
      return typeof got?.then === 'function' ? got.then(keep) : keep(got);
    });
    const dress = () => {
      tiles.forEach((tile, i) => { if (tile) dressTile(tile, found[i]); });
      finish([]);
    };
    measureKit.run({ list, attr: 'data-logo-wall', sources, finish: dress });
    return;
  }
  // After the shapes, a look at each file: one with a background of its own keeps its colors (`OWN_COLORS`).
  // An SVG with an address of its own has been read already, for its shape, so a wall seen before still appears at once.
  const looks = marks.map((span) => () => {
    const own = (found) => {
      if (found?.facts.ground === 'own') span.setAttribute(OWN_COLORS, '');
      return 1;
    };
    const address = span && liveAddress(span);
    const got = address && !isSvgAddress(address) && lookAt(address, span.ownerDocument);
    return typeof got?.then === 'function' ? got.then(own) : own(got);
  });
  // The kit marks the list `measuring`, waits (capped) and calls `finish` once. A mark whose shape
  // is not known by the cap reads null, which sends the whole wall to the old grid (planWall).
  measureKit.run({ list, attr: 'data-logo-wall', sources: [...marks.map((span) => () => (span ? measureMark(span) : null)), ...looks], finish: (read) => finish(read.slice(0, marks.length)) });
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

/** The mark on its tile: the author's image, at the address the page can load. */
function tileSpan(imgAttrs, baseUrl) {
  const src = resolveAssetUrl(attr(imgAttrs, 'src'), baseUrl);
  return `<span class="logo-tile"><img src="${src}" alt="${attr(imgAttrs, 'alt')}"></span>`;
}

function applyToHtml(html, ctx) {
  if (typeof html !== 'string' || html.indexOf('logo-wall') === -1) return html;
  const baseUrl = ctx?.baseUrl;
  // `mapSections`, not a lazy `<section…</section>` regex: a `</section>` quoted
  // in a comment ended the slide there, and the marks after it stayed `<img>`.
  return mapSections(html, (openTag, _cls, inner) => {
    // A wall already on tiles keeps its images: a second pass changes nothing.
    if (!/\blogo-wall\b/.test(openTag) || inner.indexOf('<img') === -1 || inner.includes('class="logo-tile"')) return null;
    const draw = onTiles(attr(openTag, 'class')) ? tileSpan : markSpan;
    return inner.replace(IMG_RE, (m, a) => (isMark(a) ? draw(a, baseUrl) : m));
  });
}

/** Put one mark on its tile, or make it a mask on a `bare` or `color` wall. */
function seatMark(img, tiled) {
  if (!tiled) {
    img.replaceWith(maskOf(img));
    return;
  }
  const tile = img.ownerDocument.createElement('span');
  tile.className = 'logo-tile';
  img.replaceWith(tile);
  tile.append(img);
}

// Only genuine marks (a plain `<img src alt>`) are drawn as marks. The deck-logo and any emoji img carry a class (and the
// deck-logo is aria-hidden), so the guard leaves them, and the mark's role and color, untouched. A plugin's picture is the
// plugin's: its address is never re-emitted as a mask (spec/FPM.md §10).
const isLiveMark = (img) =>
  img.getAttribute('src') && !img.className && !img.hasAttribute('aria-hidden') && !img.closest('[data-feybon-plugin]') && !img.closest('.logo-tile');

/**
 * The list to stamp. It must open the stage, as the CLI's stamp requires (lib/core/logo-wall-pack.js WALL_UL_RE): a wall
 * with a lede paragraph keeps the old grid on both paths, and its tiles still get their grounds.
 */
function wallList(section) {
  const list = section.querySelector(':scope > .cell-stage > ul:first-child') || section.querySelector(':scope > .cell-stage > ul:has(> li > .logo-tile)');
  return list && !list.hasAttribute('data-logo-wall') && list.querySelector(':scope > li > :is(.logo-mark, .logo-tile)') ? list : null;
}

function applyToDom(root) {
  const scope = root?.querySelectorAll ? root : root?.ownerDocument;
  if (!scope?.querySelectorAll) return;
  for (const section of scope.querySelectorAll('section.logo-wall')) {
    const tiled = onTiles(section.getAttribute('class'));
    for (const img of [...section.querySelectorAll('img')].filter(isLiveMark)) seatMark(img, tiled);
    const list = wallList(section);
    if (list) stampLive(section, list);
  }
}

module.exports = {
  name: 'logo-marks',
  selector: 'section.logo-wall img',
  applyToHtml,
  applyToDom,
  logoMaskUrl,
  markSpan, // exported for unit tests
  tileSpan,
  dressedTile,
  OWN_COLORS,
  PENDING_CAP_MS,
};
