const test = require('node:test');
const assert = require('node:assert/strict');

// The one rule for opening a deck link (lib/core/link-open.mjs), run in a DOM: every click kind on a web link opens a
// new tab with no opener or referrer, an email or phone link goes to the browser, a slide link asks the page to move,
// and any other address opens nothing. The real browsers are docs/e2e/link-safety.spec.ts; this is the same script
// text, driven event by event.

async function page(body) {
  const { JSDOM } = await import('jsdom');
  const { linkOpenScript } = await import('../../../lib/core/link-open.mjs');
  const dom = new JSDOM(`<!doctype html><body>${body}</body>`, { runScripts: 'outside-only' });
  const win = dom.window;
  const opened = [];
  const slides = [];
  win.open = (...args) => {
    opened.push(args);
    return null;
  };
  win.eval(`${linkOpenScript()}\nfunction __latLinkSlide(id){window.__slides.push(id);}\ndocument.addEventListener('click',__latLinkOpen,true);document.addEventListener('auxclick',__latLinkOpen,true);`);
  win.__slides = slides;
  /** Click `selector` one way; true when the page took the event (its default was prevented). */
  const click = (selector, init = {}) => {
    const type = init.button === 1 ? 'auxclick' : 'click';
    const ev = new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
    win.document.querySelector(selector).dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  return { click, opened, slides };
}

const KINDS = [{}, { button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }];

test('every click on a web link opens it in a new tab with no opener and no referrer', async () => {
  for (const init of KINDS) {
    const p = await page('<a id="w" href=" https://example.com/a ">web</a>');
    assert.equal(p.click('#w', init), true, JSON.stringify(init));
    assert.deepEqual(p.opened, [['https://example.com/a', '_blank', 'noopener,noreferrer']], JSON.stringify(init));
  }
});

test('a click inside an address-less <a> nested in a link is the outer link\'s', async () => {
  const p = await page('<svg><a id="o" href="https://example.com/x"><g><a><rect id="r" width="9" height="9"/></a></g></a></svg>');
  assert.equal(p.click('#r'), true);
  assert.deepEqual(p.opened, [['https://example.com/x', '_blank', 'noopener,noreferrer']]);
});

test('an email or phone link goes to the browser; a slide link asks the page; any other address opens nothing', async () => {
  const p = await page('<a id="m" href="mailto:a@example.com">m</a><a id="t" href="tel:+15550100">t</a><a id="s" href="#2">s</a><a id="h" href="http://example.com">h</a><a id="j" href="java&#9;script:alert(1)">j</a><span id="x">x</span>');
  assert.equal(p.click('#m'), false);
  assert.equal(p.click('#t'), false);
  assert.equal(p.click('#s'), true);
  assert.deepEqual(p.slides, ['2']);
  assert.equal(p.click('#h'), true, 'a refused address is taken, and opens nothing');
  assert.equal(p.click('#j'), true);
  assert.equal(p.click('#x'), false, 'a click off any link is the page\'s');
  assert.deepEqual(p.opened, []);
});

test('a right click is never a link click', async () => {
  const p = await page('<a id="w" href="https://example.com">w</a>');
  assert.equal(p.click('#w', { button: 2 }), false);
  assert.deepEqual(p.opened, []);
});

test('a slide link asks for the id as the predicate read it: a tab, LF or CR deleted, the ends trimmed', async () => {
  const p = await page('<a id="s" href=" #intro&#9;duction &#10;">s</a>');
  assert.equal(p.click('#s'), true);
  assert.deepEqual(p.slides, ['introduction']);
});

test('a preview scrolls a slide link to the slide with that id, else to the slide holding it, as the player does', async () => {
  const { JSDOM } = await import('jsdom');
  const { linkGuardAgent } = await import('../../../lib/core/frame-agents.mjs');
  const dom = new JSDOM(
    '<!doctype html><body><section data-lattice-slide id="one"><a id="go-two" href="#two">2</a><a id="go-h" href="#deep">h</a><a id="go-x" href="#nowhere">x</a></section><section data-lattice-slide id="two"><h2 id="deep">Deep</h2></section><div id="nowhere"></div></body>',
    { runScripts: 'outside-only' },
  );
  const win = dom.window;
  const scrolled = [];
  win.HTMLElement.prototype.scrollIntoView = function () {
    scrolled.push(this.id);
  };
  // jsdom has no CSS.escape, which every browser does; the ids here need no escaping.
  win.CSS = win.CSS || {};
  win.CSS.escape = win.CSS.escape || ((v) => v);
  win.eval(linkGuardAgent());
  const click = (sel) => win.document.querySelector(sel).dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  click('#go-two');
  click('#go-h');
  click('#go-x');
  assert.deepEqual(scrolled, ['two', 'two'], 'an id outside every slide moves nothing');
});
