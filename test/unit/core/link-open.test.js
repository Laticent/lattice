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
  win.eval(`${linkOpenScript()}\nfunction __feyLinkSlide(id){window.__slides.push(id);}\ndocument.addEventListener('click',__feyLinkOpen,true);document.addEventListener('auxclick',__feyLinkOpen,true);`);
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
    '<!doctype html><body><section data-feybon-slide id="one"><a id="go-two" href="#two">2</a><a id="go-h" href="#deep">h</a><a id="go-x" href="#nowhere">x</a></section><section data-feybon-slide id="two"><h2 id="deep">Deep</h2></section><div id="nowhere"></div></body>',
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

// Press and hold (frame-agents.mjs `linkGuardAgent`): Safari's link menu does not reach a link in the srcdoc preview, so
// the frame shows the address itself. A touch held still for 500 ms shows it, and the lift opens nothing; a finger that
// moves, and a mouse, show nothing. On a fake clock, so no test waits out the hold.
async function holdPage(host) {
  const { JSDOM } = await import('jsdom');
  const { linkGuardAgent } = await import('../../../lib/core/frame-agents.mjs');
  const dom = new JSDOM(
    '<!doctype html><body><section data-feybon-slide id="s1"><a id="web" href="https://example.com/docs" title="https://example.com/docs" target="_blank" rel="noopener noreferrer">web</a></section></body>',
    { runScripts: 'outside-only' },
  );
  const win = dom.window;
  // Timer ids are unique, as a browser's are: a cleared id never cancels a later timer.
  let timers = [];
  let nextId = 1;
  win.setTimeout = (fn, ms) => {
    timers.push({ id: nextId, fn, ms });
    return nextId++;
  };
  win.clearTimeout = (id) => {
    for (const t of timers) if (t.id === id) t.fn = null;
  };
  const opened = [];
  win.open = (...args) => {
    opened.push(args);
    return null;
  };
  if (host) {
    // A page that hosts the bubble (docs/src/playground/link-tip.js), and this frame in it: at (100, 200), drawn at half size.
    Object.defineProperty(win, 'parent', { value: { __feyLinkTip: host }, configurable: true });
    Object.defineProperty(win, 'frameElement', { value: { offsetWidth: 800, getBoundingClientRect: () => ({ left: 100, top: 200, width: 400 }) }, configurable: true });
  }
  win.eval(linkGuardAgent());
  const a = win.document.getElementById('web');
  const pointer = (type, pointerType = 'touch', x = 10, y = 10) => {
    const ev = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(ev, 'pointerType', { value: pointerType });
    a.dispatchEvent(ev);
  };
  const runTimers = (upTo) => {
    const due = timers;
    timers = [];
    for (const t of due) if (t.fn && t.ms <= upTo) t.fn();
  };
  const tip = () => win.document.querySelector('[data-fey-link-tip]');
  const click = () => a.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  return { win, pointer, runTimers, tip, click, opened };
}

test('a touch held still on a link shows its address, and the lift opens nothing', async () => {
  const p = await holdPage();
  p.pointer('pointerdown');
  assert.equal(p.tip(), null, 'no bubble before the hold is done');
  p.runTimers(500);
  assert.equal(p.tip()?.textContent, 'https://example.com/docs');
  assert.equal(p.tip().getAttribute('role'), 'tooltip');
  p.pointer('pointerup');
  p.click();
  assert.deepEqual(p.opened, [], 'the click a lift brings opens nothing');
  p.click();
  assert.equal(p.opened.length, 1, 'the next tap opens the page again');
});

test('a finger that moves, and a mouse, show no address bubble', async () => {
  const moved = await holdPage();
  moved.pointer('pointerdown');
  moved.pointer('pointermove', 'touch', 10, 40);
  moved.runTimers(500);
  assert.equal(moved.tip(), null, 'a finger that moved is a scroll');
  const mouse = await holdPage();
  mouse.pointer('pointerdown', 'mouse');
  mouse.runTimers(500);
  assert.equal(mouse.tip(), null, 'a mouse has the hover title');
});

test('a hold whose lift brings no click never eats a later tap on the same link', async () => {
  // iOS often ends a long press with pointercancel and no click. The lift's mark must not outlive that lift.
  for (const end of ['pointercancel', 'pointerup']) {
    const p = await holdPage();
    p.pointer('pointerdown');
    p.runTimers(500);
    assert.ok(p.tip(), 'the hold showed the address');
    p.pointer(end);
    p.runTimers(700);
    p.click();
    assert.equal(p.opened.length, 1, `after a hold that ended in ${end} with no click, the next tap opens`);
  }
  // And the next press clears it at once, timers or not.
  const q = await holdPage();
  q.pointer('pointerdown');
  q.runTimers(500);
  q.pointer('pointercancel');
  q.pointer('pointerdown');
  q.pointer('pointerup');
  q.click();
  assert.equal(q.opened.length, 1, 'a new press clears the mark');
});

test('the address bubble hides after a cancelled hold too', async () => {
  const p = await holdPage();
  p.pointer('pointerdown');
  p.runTimers(500);
  p.pointer('pointercancel');
  assert.ok(p.tip(), 'still up right after the cancel');
  p.runTimers(4000);
  assert.equal(p.tip(), null, 'gone after its time');
});

test('a frame whose page hosts the bubble shows the address there, at the page point, and draws none of its own', async () => {
  // One bubble, one look, in the Playground as in the Studio (owner, 2026-12-23, event cd7cd6da).
  const calls = [];
  const p = await holdPage({ show: (...args) => calls.push(['show', ...args]), hide: () => calls.push(['hide']) });
  p.pointer('pointerdown', 'touch', 10, 20);
  p.runTimers(500);
  assert.deepEqual(calls.at(-1), ['show', 'https://example.com/docs', 105, 210], 'the frame point leaves through its scale');
  assert.equal(p.tip(), null, 'the frame draws no bubble of its own');
  p.pointer('pointerup', 'touch', 10, 20);
  p.click();
  assert.deepEqual(p.opened, [], 'the lift still opens nothing');
  p.runTimers(4000);
  assert.deepEqual(calls.at(-1), ['hide'], 'the page bubble goes after its time');
});

// The Reading view's form of the rule (openWebLinkClick): the site grants no unsafe-eval, so that page calls a function
// instead of injecting the script. Owner, 2026-12-26 ("diagram links yes", event 6adc5936): a diagram link there opens
// the way every deck link does. Run beside the script on the same clicks, so the two cannot drift apart.
async function pageFn(body) {
  const { JSDOM } = await import('jsdom');
  const { openWebLinkClick } = await import('../../../lib/core/link-open.mjs');
  const dom = new JSDOM(`<!doctype html><body>${body}</body>`);
  const win = dom.window;
  const opened = [];
  const fake = { open: (...args) => opened.push(args) };
  const took = [];
  const on = (e) => took.push(openWebLinkClick(e, fake));
  win.document.addEventListener('click', on, true);
  win.document.addEventListener('auxclick', on, true);
  const click = (selector, init = {}) => {
    const type = init.button === 1 ? 'auxclick' : 'click';
    const ev = new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
    win.document.querySelector(selector).dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, took: took.at(-1) };
  };
  return { click, opened };
}

const PARITY_BODY =
  '<a id="w" href=" https://example.com/a ">w</a>' +
  '<svg><a id="sv" href="https://example.com/svg"><rect id="svr" width="9" height="9"/></a>' +
  '<a id="xl" xlink:href="https://example.com/xlink" xmlns:xlink="http://www.w3.org/1999/xlink"><rect id="xlr" width="9" height="9"/></a>' +
  '<a id="o" href="https://example.com/x"><g><a><rect id="r" width="9" height="9"/></a></g></a></svg>' +
  '<a id="m" href="mailto:a@example.com">m</a><a id="t" href="tel:+15550100">t</a><a id="h" href="http://example.com">h</a>' +
  '<a id="j" href="java&#9;script:alert(1)">j</a><span id="x">x</span>';

test('the Reading view function opens and refuses exactly what the frame script does, on every click kind', async () => {
  const targets = ['#w', '#svr', '#xlr', '#r', '#m', '#t', '#h', '#j', '#x'];
  for (const init of [...KINDS, { button: 2 }]) {
    for (const sel of targets) {
      const script = await page(PARITY_BODY);
      const fn = await pageFn(PARITY_BODY);
      const a = script.click(sel, init);
      const b = fn.click(sel, init);
      const where = `${sel} ${JSON.stringify(init)}`;
      assert.equal(b.prevented, a, where);
      assert.deepEqual(fn.opened, script.opened, where);
    }
  }
});

test('the Reading view function leaves a slide link to the page, where the frame script asks the page to move', async () => {
  const fn = await pageFn('<a id="s" href="#two">s</a>');
  const r = fn.click('#s');
  assert.equal(r.prevented, false);
  assert.equal(r.took, false);
  assert.deepEqual(fn.opened, []);
});

test('an SVG diagram link opens in a new tab with no opener and no referrer', async () => {
  const fn = await pageFn('<svg><a href="https://example.com/diagram-link"><g><text id="label">Open the report</text></g></a></svg>');
  const r = fn.click('#label');
  assert.equal(r.prevented, true);
  assert.deepEqual(fn.opened, [['https://example.com/diagram-link', '_blank', 'noopener,noreferrer']]);
});
