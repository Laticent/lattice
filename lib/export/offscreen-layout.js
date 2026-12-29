/**
 * The plain `.html` export shows its first slide before it lays out the ones nobody can see yet.
 *
 * Layout is the largest part of a long deck's time to ready, and most of it is spent on slides below the fold
 * (engineering/decisions/2026-12-05-css-architecture.md §2.9, slice L). `content-visibility: auto` skips them while the
 * page opens; a slide is a fixed box with `container-type: size`, so the page's height is right from the start.
 *
 * THE SKIP IS TEMPORARY, because a page that keeps it is not the same page. Measured on the 120-slide gallery:
 *   - a screen reader is given text the CSS hides, speaker notes included;
 *   - the paint containment the rule implies makes Chrome draw a few edge pixels of a shown slide differently.
 * So a slide drops the rule when the browser first brings it near the view, and once the page is parsed the rest drop
 * it in idle moments, so no single task lays out the whole deck. Then the attributes go too, and what is left is
 * the page as it would be without this file.
 *
 * EACH STEP WORKS FOR 50 MS, OR UNTIL A TAP OR KEY IS WAITING, not for one slide. Every step costs a wait and a repaint: with
 * one slide each a deck of 41 light slides took far longer to finish than with no skip, and with 25 ms steps the 120-slide
 * gallery's last slide came no sooner than with no skip on a slow computer, and sometimes later. Input is answered after the slide at hand.
 * Steps of 100 ms finish a little sooner still, but a deck of light slides then freezes for longer than with no skip.
 *
 * ONLY CHROMIUM SKIPS; ANY OTHER BROWSER OPENS THE PAGE AS IF THIS FILE WERE NOT THERE. The skip pays where laying a deck out
 * is slow, and a page cannot know that before it has done it, so the choice is by engine. Measured with the skip on, Firefox
 * showed the 120-slide gallery's first slide later (326 ms, not 243) and its last one too (548, not 328); WebKit's first
 * slide gained little or nothing, and its last came at 1.3 s, not 0.6 s. `performance.memory` is the test: only Chromium has
 * it, on `file:` pages too. If Chromium drops it, or another browser changes, the page opens as it always did.
 * All the script does in the others is clear the marks from a copy that Chromium saved while it opened.
 *
 * NOT WHERE THE MAIN POINTER IS A FINGER, so a phone, or a tablet used by touch, opens the page as it always did, Android Chrome
 * included: nobody has seen the skip on a real one. A tablet with a mouse counts as a computer here.
 *
 * NOTHING MAY HOLD THE OPENING UP, because a slide still skipped has no overflow mark. It starts once the page is parsed
 * and its fonts are in, or after 2 s, so an image, a script or a font whose server never answers cannot stop it; and an
 * idle step runs after 100 ms on a page that is never idle. Printing finishes it on the spot.
 *
 * A SKIPPED SLIDE IS KEPT FROM SCREEN READERS until it is laid out. The browser has no styles for it yet, so it would hand
 * over whatever the CSS hides (speaker notes, a diagram's hidden copy) and miss what the CSS adds. Slides arrive in
 * order instead, each one right. `data-fey-quiet` marks an `aria-hidden` that is ours to remove when a page saved while it
 * opened is opened again. (Read with scripts off, that copy keeps its last slides from a screen reader: a limit.)
 *
 * Scroll anchoring is off while the page opens: a slide that appeared mid-scroll made Chrome correct the position, which cut
 * the scroll short (End stopped up to 45px above the bottom, 29 times in 50 under load). Slides are fixed boxes, so there is
 * nothing to correct.
 *
 * The rule needs scripts twice over: the script sets the attribute, and the query keeps a page saved while it opened from
 * skipping when it is read with scripts off. It is screen-only, so print and PDF lay every slide out. It is stamped on the
 * FINISHED file, after the CLI measured, fitted and pruned the page, so no check of ours reads a skipped slide.
 * `FEYBON_CSS_TRIM=off`, the switch of the tools that measure an export, leaves it out.
 */
const STYLE = '<style id="feybon-offscreen-layout">@media screen and (scripting:enabled){[data-fey-opening] main#deck>section:not([data-fey-shown]){content-visibility:auto}[data-fey-opening]{overflow-anchor:none}}</style>';

/* v8 ignore start: runs in the exported page (test/integration/export/plain-html-offscreen.test.js) */
function opening() {
  const root = document.documentElement;
  if (!performance.memory || !window.requestIdleCallback || matchMedia('(pointer:coarse)').matches) {
    // Nothing to skip, but this may be a copy that Chromium saved while it opened: take off what that one put on.
    root.removeAttribute('data-fey-opening');
    addEventListener('DOMContentLoaded', () => {
      for (const s of document.querySelectorAll('[data-fey-quiet]')) {
        s.removeAttribute('aria-hidden');
        s.removeAttribute('data-fey-quiet');
      }
      for (const s of document.querySelectorAll('[data-fey-shown]')) s.removeAttribute('data-fey-shown');
    });
    return;
  }
  const near = 'contentvisibilityautostatechange';
  // The attribute is part of the selector, so a step that runs after the opening is done finds nothing.
  const far = '[data-fey-opening] main#deck>section:not([data-fey-shown])';
  // The slides we keep from screen readers. A set, not a query: a deck's own script may move a slide, or take it out for now.
  const quiet = new Set();
  // A deck that writes `aria-hidden` on one of them takes it over.
  const theirs = new MutationObserver((seen) => {
    for (const { target } of seen) {
      if (quiet.delete(target)) target.removeAttribute('data-fey-quiet');
    }
  });
  const hush = () => {
    for (const s of document.querySelectorAll(`${far}:not([aria-hidden]),${far}[data-fey-quiet]`)) {
      if (quiet.has(s)) continue;
      s.setAttribute('aria-hidden', 'true');
      s.setAttribute('data-fey-quiet', '');
      quiet.add(s);
      theirs.observe(s, { attributeFilter: ['aria-hidden'] });
    }
  };
  const speak = (s) => {
    if (!quiet.delete(s)) return;
    s.removeAttribute('aria-hidden');
    s.removeAttribute('data-fey-quiet');
  };
  // The overflow watcher (feybon.js) checks a slide when it hears this.
  const open = (slide) => {
    slide.setAttribute('data-fey-shown', '');
    speak(slide);
    slide.dispatchEvent(new Event('fey-slide-shown', { bubbles: true }));
  };
  const show = (e) => {
    if (!e.skipped && e.target.matches(far)) open(e.target);
  };
  const parsing = new MutationObserver(hush);
  const done = () => {
    parsing.disconnect();
    removeEventListener(near, show, true);
    removeEventListener('beforeprint', all);
    root.removeAttribute('data-fey-opening');
    for (const s of quiet) speak(s);
    theirs.disconnect();
    for (const s of document.querySelectorAll('[data-fey-shown]')) s.removeAttribute('data-fey-shown');
  };
  const all = () => {
    document.querySelectorAll(far).forEach(open);
    done();
  };
  const idle = (fn) => requestIdleCallback(fn, { timeout: 100 });
  const next = () => {
    const end = performance.now() + 50;
    let slide = document.querySelector(far);
    while (slide) {
      open(slide);
      slide.getBoundingClientRect(); // lays it out here, so the clock sees what it cost
      if (performance.now() >= end || navigator.scheduling?.isInputPending?.()) {
        idle(next);
        return;
      }
      slide = document.querySelector(far);
    }
    if (document.readyState === 'loading') setTimeout(next, 100); // more slides may still be parsed
    else done();
  };
  root.setAttribute('data-fey-opening', '');
  parsing.observe(root, { childList: true, subtree: true });
  addEventListener(near, show, true);
  addEventListener('beforeprint', all);
  const ready = new Promise((go) => addEventListener('DOMContentLoaded', go)).then(() => document.fonts.ready);
  Promise.race([ready, new Promise((go) => setTimeout(go, 2000))]).then(() => idle(next));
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
