/**
 * The plain `.html` export shows its first slide before it lays out the ones nobody can see yet.
 *
 * Layout is the largest part of a long deck's time to ready, and most of it is spent on slides below the fold
 * (engineering/decisions/2026-12-05-css-architecture.md §2.9, slice L). `content-visibility: auto` skips them while the
 * page opens; a slide is a fixed box with `container-type: size`, so the page's height is right from the start.
 *
 * THE SKIP IS TEMPORARY, because a page that keeps it is not the same page. Measured on the 120-slide gallery:
 *   - a screen reader is given text the CSS hides, speaker notes included, because the browser has not worked out the
 *     styles of a skipped slide;
 *   - the paint containment the rule implies makes Chrome draw a few edge pixels of a shown slide differently.
 * So a slide drops the rule when the browser first brings it near the view, and once the page is parsed the rest drop
 * it one per idle moment, so no single task lays out the whole deck. Then the attributes go too, and what is left is
 * the page as it would be without this file.
 *
 * NOTHING MAY HOLD THE OPENING UP, because a slide still skipped has no overflow mark. It does not wait for `load` (one
 * image whose server never answers holds that back for good), it waits 2 s at most for fonts, as the overflow watcher
 * does, and an idle step runs after 100 ms on a page that is never idle. Printing finishes it on the spot.
 *
 * Scroll anchoring is off while the page opens: a slide that appeared mid-scroll made Chrome correct the position, which cut
 * the scroll short (End stopped up to 45px above the bottom, 29 times in 50 under load). Slides are fixed boxes, so there is
 * nothing to correct.
 *
 * The rule needs scripts twice over: the script sets the attribute, and the query keeps a page SAVED while it opened from
 * skipping when it is read with scripts off. It is screen-only, so print and PDF lay every slide out. It is stamped on the FINISHED file, after the CLI measured, fitted and pruned the page, so
 * no check of ours reads a skipped slide. `FEYBON_CSS_TRIM=off`, the switch of the tools that measure an export, leaves
 * it out.
 */
const STYLE = '<style id="feybon-offscreen-layout">@media screen and (scripting:enabled){[data-fey-opening] main#deck>section:not([data-fey-shown]){content-visibility:auto}[data-fey-opening]{overflow-anchor:none}}</style>';

/* v8 ignore start: runs in the exported page (test/integration/export/plain-html-offscreen.test.js) */
function opening() {
  const root = document.documentElement;
  const near = 'contentvisibilityautostatechange';
  // The overflow watcher (feybon.js) checks a slide when it hears this.
  const open = (slide) => {
    slide.setAttribute('data-fey-shown', '');
    slide.dispatchEvent(new Event('fey-slide-shown', { bubbles: true }));
  };
  // The attribute is part of the selector, so a step that runs after the opening is done finds nothing.
  const far = '[data-fey-opening] main#deck>section:not([data-fey-shown])';
  const show = (e) => {
    if (!e.skipped && e.target.matches(far)) open(e.target);
  };
  const done = () => {
    removeEventListener(near, show, true);
    removeEventListener('beforeprint', all);
    root.removeAttribute('data-fey-opening');
    for (const s of document.querySelectorAll('main#deck>section[data-fey-shown]')) s.removeAttribute('data-fey-shown');
  };
  const all = () => {
    document.querySelectorAll(far).forEach(open);
    done();
  };
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 100 }) : setTimeout(fn, 50));
  const next = () => {
    const slide = document.querySelector(far);
    if (!slide) return done();
    open(slide);
    idle(next);
  };
  root.setAttribute('data-fey-opening', '');
  addEventListener(near, show, true);
  addEventListener('beforeprint', all);
  addEventListener('DOMContentLoaded', () => {
    Promise.race([document.fonts.ready, new Promise((go) => setTimeout(go, 2000))]).then(() => idle(next));
  });
}
/* v8 ignore stop */

const OFFSCREEN_LAYOUT_HEAD = `${STYLE}<script>(${opening})()</script>`;

// Where the export's own head ends (feybon.js writes it). A deck's CSS may hold the text `</head>`, but never a `</style>`,
// which would end its sheet, so the first match is the real one.
const HEAD_END = '</style></head><body>';

/** `html` with the rule and its script as the last things in its head; unchanged when it has no such head or already carries them. */
function skipOffscreenLayout(html) {
  if (html.includes(OFFSCREEN_LAYOUT_HEAD)) return html;
  return html.replace(HEAD_END, () => `</style>${OFFSCREEN_LAYOUT_HEAD}</head><body>`);
}

module.exports = { OFFSCREEN_LAYOUT_HEAD, skipOffscreenLayout };
