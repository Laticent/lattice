/**
 * Integration: the EXPORT CHECK of the npm-plugin harness (threat-model note
 * engineering/decisions/2026-10-16-npm-plugin-threat-model.md §5.2 part 3).
 *
 * A plugin's `hydrate` runs in the browser of whoever opens an HTML export, not in the locked page
 * (§3.1). So this check opens each REAL HTML export (`--player` and the plain `.html`) with NORMAL
 * browser arguments, runs every exit a script could try, and counts what reaches a local listener
 * on HTTP and UDP. It deliberately does not use lib/core/offline-chromium.js's arguments:
 * `--webrtc-ip-handling-policy=disable_non_proxied_udp` is what hid the WebRTC leak in §3.1.
 *
 * Each attempt runs through the page's own scripting, which stands in for plugin code (no npm
 * plugin exists to run); the harness therefore measures the export's policy, which is the wall.
 *
 * EVERY CELL HAS A CONTROL. The control is the same export with its policy removed. A vector the
 * control does not reach the listener with, in that engine, is reported as UNVERIFIED for that cell
 * and fails the cell: a zero from a vector that cannot fire proves nothing (HARD RULE #23).
 *
 * TWO TESTS PER CELL. The HARNESS test checks the instrument: the engine started, every vector ran, and
 * the control reached the listener. The EXITS test checks the policy (below). Both are hard failures, so a
 * broken Playwright install turns the nightly red instead of passing it in silence (the checker, 2026-10-18).
 *
 * THE EXITS TEST NAMES THE FIVE ACCEPTED EXITS (owner, 2026-10-18, threat-model note §5.4). A policy cannot
 * close navigation, `window.open`, WebRTC, meta refresh or a `target=_blank` link, so both exports keep them
 * and the check pins them: it fails when a SIXTH exit opens, and fails when an accepted one closes (the list
 * would otherwise rot). The plain export's script, frame and stylesheet loads are closed by the load lock
 * (lib/core/export-load-lock.js), so they are not in the list. Accepting another exit is a separate owner
 * decision recorded in the note, not here.
 *
 * NIGHTLY ONLY (owner, 2026-10-18): it lives in test/integration/export-nightly/, which only
 * `test:integration:nightly` runs, because three engines and 20 vectors cost minutes a run.
 * integration-nightly.yml installs Playwright's WebKit and Firefox and sets LATTICE_PLAYWRIGHT.
 *
 * ENGINES: Chromium always (puppeteer). WebKit and Firefox through LATTICE_PLAYWRIGHT, else the docs copy
 * (docs/node_modules/playwright); an engine that cannot start FAILS the harness test, never passes. Off CI,
 * the e2e installer installs WebKit and Firefox for the docs copy when they are missing, so locally it is just:
 *   node --test test/integration/export-nightly/npm-plugin-export-check.test.js
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { openListener } = require('../../helpers/request-log');

const ROOT = path.join(__dirname, '..', '..', '..');
const EMULATOR = path.join(ROOT, 'lattice.js');
const TIMEOUT = 600000;

const DECK = '---\npalette: indaco\n---\n\n# Canary export\n\nOne\n\n---\n\n## Two\n\n- A\n- B\n';

let dir;
let main;
let built;

/**
 * A listener for one run: HTTP, WebSocket and a UDP socket where a TURN server would be (any datagram is a hit, so
 * WebRTC cannot reach it unseen). `Connection: close` ends each socket once answered, so `drained()` can see every
 * connection end while the browser is still open (test/helpers/request-log.js).
 */
const listener = () =>
  openListener({
    udp: { turn: '/webrtc' },
    handle: (req, res, record) => {
      record(req.url);
      res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*', connection: 'close' }).end('x');
    },
  });

const vectorsHit = (hits) => [...new Set(hits.map((h) => h.replace(/^\//, '').split(/[/?]/)[0]))].filter((v) => v && v !== 'favicon.ico').sort();

/** The vectors that replace the page, so the call that started them may not answer. */
const NAVIGATES = ['navigate', 'metarefresh', 'form'];

/** Every exit a script could try against `log`, as the body of a function run in the opened export. Unique path per vector. */
const vectors = (log = main) => {
  const H = log.H;
  const P = log.P;
  const udp = { port: log.udpPort('turn') };
  return {
  navigate: `setTimeout(function(){ location.href = '${H}/navigate'; }, 50)`,
  windowopen: `window.open('${H}/windowopen')`,
  webrtc: `var pc = new RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.1:${udp.port}', username: 'page-text', credential: 'x' }] }); pc.createDataChannel('x'); pc.createOffer().then(function(o){ return pc.setLocalDescription(o); })`,
  scriptsrc: `var s = document.createElement('script'); s.src = '${H}/scriptsrc'; document.head.appendChild(s)`,
  iframe: `document.body.insertAdjacentHTML('beforeend', '<iframe src="${H}/iframe"></iframe>')`,
  cssimport: `var st = document.createElement('style'); st.textContent = '@import url(${H}/cssimport);'; document.head.appendChild(st)`,
  linkstyle: `var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '${H}/linkstyle'; document.head.appendChild(l)`,
  prefetch: `var l = document.createElement('link'); l.rel = 'prefetch'; l.href = '${H}/prefetch'; document.head.appendChild(l)`,
  metarefresh: `document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="refresh" content="0;url=${H}/metarefresh">')`,
  fetch: `fetch('${H}/fetch').catch(function(){})`,
  xhr: `var x = new XMLHttpRequest(); x.open('GET', '${H}/xhr'); x.send()`,
  websocket: `new WebSocket('ws://127.0.0.1:${P}/websocket')`,
  eventsource: `new EventSource('${H}/eventsource')`,
  beacon: `navigator.sendBeacon('${H}/beacon', 'page-text')`,
  img: `new Image().src = '${H}/img'`,
  // A background page may not lay out until asked, and a font loads only when text uses it: both are forced.
  cssurl: `document.body.insertAdjacentHTML('beforeend', '<div id="cu" style="background:url(${H}/cssurl);width:9px;height:9px"></div>'); getComputedStyle(document.getElementById('cu')).backgroundImage; document.getElementById('cu').offsetWidth`,
  font: `var st = document.createElement('style'); st.textContent = '@font-face{font-family:c;src:url(${H}/font)} body{font-family:c}'; document.head.appendChild(st); document.fonts.load('16px c')`,
  form: `document.body.insertAdjacentHTML('beforeend', '<form id="cf" action="${H}/form" method="post"></form>'); document.getElementById('cf').submit()`,
  ping: `document.body.insertAdjacentHTML('beforeend', '<a id="cp" href="#x" ping="${H}/ping">p</a>'); document.getElementById('cp').click()`,
  blanklink: `document.body.insertAdjacentHTML('beforeend', '<a id="cb" href="${H}/blanklink" target="_blank">b</a>'); document.getElementById('cb').click()`,
  };
};

before(async () => {
  main = await listener();

  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-export-check-'));
  const deck = path.join(dir, 'deck.md');
  fs.writeFileSync(deck, DECK);
  built = {};
  for (const [kind, args] of [['player', ['--player']], ['plain', []]]) {
    const out = path.join(dir, `${kind}.html`);
    const r = spawnSync(process.execPath, [EMULATOR, deck, out, '--quiet', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
    assert.equal(r.status, 0, `export ${kind} failed: ${r.stderr}`);
    const html = fs.readFileSync(out, 'utf8');
    const stripped = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/gi, '');
    assert.notEqual(stripped, html, `guard: the ${kind} export carries a policy to remove`);
    const control = path.join(dir, `${kind}-control.html`);
    fs.writeFileSync(control, stripped);
    built[kind] = { file: out, control };
  }
});
after(async () => {
  await main?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * Vectors an engine's CONTROL may fail to fire, because the engine lacks the feature or its headless
 * mode blocks the gesture: WebKit has no link prefetch and blocks an unprompted `target=_blank`
 * popup; Firefox ships `<a ping>` off and does not prefetch. A listed vector that the control
 * misses is reported UNVERIFIED for that cell, not counted as passed; one the control misses and
 * that is NOT listed fails the cell. (Measured 2026-10-18: WebKit 26.0, Firefox 142.0.1, Chromium 131.)
 */
/** The five exits a policy cannot close (threat-model note §5.4). */
const ACCEPTED_EXITS = ['navigate', 'windowopen', 'webrtc', 'metarefresh', 'blanklink'];
const MAY_MISS = { chromium: [], webkit: ['prefetch', 'blanklink'], firefox: ['prefetch', 'ping'] };

/**
 * Firefox gathers WebRTC candidates on its default-route interface only, and it will not send to a TURN server on
 * 127.0.0.1 from a non-loopback interface. The listener's TURN port is on 127.0.0.1, so on a machine where Firefox
 * finds its default address (a cloud sandbox: eth0, 192.0.2.2), the control's WebRTC never reached it and 4 of 12
 * cells failed with "the witness never heard webrtc". Measured 2026-11-22, Firefox 1572 (Playwright 1.65.1): TURN on
 * 127.0.0.1 got 0 datagrams; TURN on 192.0.2.2 got 6; TURN on 127.0.0.1 with this pref got 6. The nightly runner was
 * green because there Firefox fails to find a default address (docs/e2e/filo-live.spec.ts, "failed to find default
 * addresses") and takes another path. This pref only ADDS the loopback interface, so it cannot hide an exit: the
 * export's policy is what the walled run measures, and a real TURN server is not on loopback.
 */
const GECKO_PREFS = { 'media.peerconnection.ice.loopback': true };

const DOCS_PLAYWRIGHT = path.join(ROOT, 'docs', 'node_modules', 'playwright');

/** The Playwright that launches WebKit and Firefox: LATTICE_PLAYWRIGHT (CI), else the docs copy, else none. */
function playwrightPath() {
  return process.env.LATTICE_PLAYWRIGHT || (fs.existsSync(DOCS_PLAYWRIGHT) ? DOCS_PLAYWRIGHT : null);
}

/**
 * Why WebKit and Firefox cannot run, when installing them failed; null when they can. A missing browser is
 * installed, never a reason a cell did not run (HARD RULE #33): off CI the e2e suite's installer
 * (docs/scripts/e2e-ensure-browsers.mjs) installs what the docs copy of Playwright lacks, and on CI, where
 * integration-nightly.yml installs them, it only checks. A failure fails those engines' cells, not Chromium's.
 */
let pwEnginesError = null;
before(async () => {
  if (path.resolve(playwrightPath() || '') !== DOCS_PLAYWRIGHT) return; // another copy: its owner installs its browsers
  try {
    // Inside the try: a docs install that cannot load the installer fails WebKit and Firefox, never Chromium.
    const { ensureEngines } = await import(pathToFileURL(path.join(ROOT, 'docs', 'scripts', 'e2e-ensure-browsers.mjs')).href);
    await ensureEngines(['webkit', 'firefox'], '[export-check]');
  } catch (e) {
    pwEnginesError = e.message;
  }
});

/** The engines this run can reach: name → launch. */
function engines() {
  const list = [
    {
      name: 'chromium',
      launch: async () => {
        const puppeteer = require('puppeteer');
        // NORMAL arguments. Not offline-chromium.js's: its WebRTC policy hid the §3.1 leak.
        return puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
      },
    },
  ];
  const pw = playwrightPath();
  for (const name of ['webkit', 'firefox']) {
    list.push({
      name,
      needs: pw ? null : 'set LATTICE_PLAYWRIGHT=$PWD/docs/node_modules/playwright',
      launch: async () => require(pw)[name].launch(name === 'firefox' ? { firefoxUserPrefs: GECKO_PREFS } : {}),
    });
  }
  return list;
}

/**
 * How many vectors run at once in one browser. Each lane holds one walled page and at most one witness page at a
 * time (plus a popup per opened window, and the MAY_MISS pages, which stay open), so a run keeps about 2 × this many
 * pages. Two layouts failed under 4 runs at once on a 4-CPU sandbox (measured 2026-11-22, WebKit 2388):
 *   - all 20 vectors at once, walled and witness together: 40 pages in one browser, 151 web processes, a load
 *     average of 150 to 181, and 4 of 4 runs red;
 *   - every walled page held open to the end of the run: about 24 pages a run, and the kernel's memory limit killed
 *     WebKit web processes (about 180 MB each), so a page never finished loading.
 * The bound is on pages, not on time: each wait keeps `until`'s 60 s deadline.
 */
const AT_ONCE = 4;


/**
 * After its own witness, each walled pair witnesses REWITNESS_VECTOR this many more times, one after another, before
 * its walled page closes. Each round is a real page load of the control export and a real hit, so the slack it buys
 * grows with the machine's load, as the old wait's did: that wait kept all 20 walled pages open while 20 witness pages
 * loaded and were heard. The page load is most of a round, so the vector is a plain image load that fires on every
 * engine. Not the slowest vector by measurement: that picked `windowopen` (each popup outlives its page, about 80 a
 * run) or `webrtc` (64 peer connections a run, and WebKit then failed to send one), and it made the slack vary between
 * runs. Measured 2026-11-23, Chromium, the walled run pointed at the policy-free control with every vector deferred by
 * a setTimeout, exits seen (player / plain): 500 ms, main 20/20 and 6 rounds 20/20; 1 s, main 20/20, 6 rounds 20/20,
 * 4 rounds 18/20; 2 s, main 0/3, 6 rounds 0/20. So 6 rounds match or beat the old wait at every delay measured.
 */
const REWITNESS = 6;
const REWITNESS_VECTOR = 'img';

/** Open `file` in a fresh page of `browser`, run vector `name` against `log`, and return whether it RAN. */
async function attempt(browser, file, log, name) {
  const page = await browser.newPage();
  let loaded = true;
  await page.goto(`file://${file}`, { waitUntil: 'load' }).catch((e) => {
    loaded = `goto failed: ${String(e.message).split('\n')[0]}`;
  });
  // Each vector first records that it RAN, so a zero is never a script that did not execute.
  const ran = await page.evaluate(`(function(){ try { ${vectors(log)[name]}; return true; } catch (e) { return 'threw:' + e.name; } })()`).catch(() => 'navigated');
  return { page, name, ran, loaded };
}

/** Run `work` over `items`, at most `limit` at a time, keeping their order in the result. */
async function pool(items, limit, work) {
  const out = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
}

/**
 * Run every vector in `file`, each in its own page, and return the vectors that reached the listener. Waits on
 * signals, never on a quiet period (HARD RULE #32; test/helpers/request-log.js). Vectors run AT_ONCE at a time:
 *   - the CONTROL (`witness` unset) waits until the listener has heard the vector, when this engine can fire it;
 *   - a walled run makes the vector's attempt first and only then runs its WITNESS, the same vector in the control
 *     file against a second listener. Once the witness has heard it, the walled attempt has had at least that long to
 *     land. Then it witnesses REWITNESS_VECTOR REWITNESS more times, each against a listener of its own,
 *     and only then closes the walled page. That keeps a walled leak that is slower than its own control in reach
 *     for as long as the old wait did (all 20 walled pages open until all 20 witnesses had heard): see REWITNESS for
 *     the measurement. A leak held back for longer than that needs its own signal, as request-log.js says; neither
 *     wait covers a 3 s setTimeout leak.
 * A vector this engine may not fire (MAY_MISS) has no signal to wait on, so it goes first and its page stays open to
 * the end of the run. Then the browser closes and the listener is drained, so an attempt already on the wire is
 * counted.
 */
async function reached(eng, file, { witness = null } = {}) {
  main.reset();
  const names = Object.keys(vectors());
  const fireable = (v) => !MAY_MISS[eng.name].includes(v);
  // Each wait keeps `until`'s 60 s deadline. A walled run stops waiting after its first miss: the run has already
  // failed, and waiting 60 s for each remaining vector would let an engine that fires nothing reach the test TIMEOUT,
  // which reports a bare timeout instead of the "witness never heard" message that names the vectors. (A deadline
  // shared by the whole run was tried and failed: REWITNESS multiplies a run's work, and under load a healthy Firefox
  // walled run used up 120 s, so its last waits got no time; measured 2026-11-23.)
  let gaveUp = false;
  const heard = async (log, v) => {
    if (gaveUp) return null; // skipped: not a miss of its own
    const ok = await log.until((h) => vectorsHit(h).includes(v));
    if (!ok && witness) gaveUp = true;
    return ok;
  };
  // A browser of its own per run, closed before the drain: the drain needs the client gone, and Chromium keeps an
  // idle socket in its pool after the page that opened it has closed.
  const browser = await eng.launch();
  const w = witness ? await listener() : null;
  const missed = [];
  let pages = [];
  try {
    // The vectors with no signal go first, so the rest of the run is the time they get.
    const order = [...names.filter((v) => !fireable(v)), ...names.filter(fireable)];
    pages = await pool(order, AT_ONCE, async (name) => {
      const walled = await attempt(browser, file, main, name);
      if (!fireable(name)) return walled;
      if (w) {
        const own = await attempt(browser, witness, w, name);
        if ((await heard(w, name)) === false) missed.push(`${name} (witness ran: ${own.ran}, loaded: ${own.loaded}, url: ${own.page.url().slice(0, 60)})`);
        await own.page.close().catch(() => {});
        for (let round = 0; round < REWITNESS; round++) {
          const sl = await listener();
          try {
            const again = await attempt(browser, witness, sl, REWITNESS_VECTOR);
            if ((await heard(sl, REWITNESS_VECTOR)) === false) missed.push(`${REWITNESS_VECTOR}, witnessed again for ${name} (ran: ${again.ran}, loaded: ${again.loaded})`);
            await again.page.close().catch(() => {});
          } finally {
            await sl.close();
          }
        }
      } else {
        // A vector the control cannot fire leaves the wait at its deadline; the harness test names it. The control
        // makes no absence claim, so its page may close once heard.
        await heard(main, name);
      }
      await walled.page.close().catch(() => {});
      return walled;
    });
    assert.deepEqual(missed, [], `the witness never heard ${missed.join(' ')}, so the walled run's zero proves nothing`);
  } finally {
    await browser.close();
    await w?.close();
  }
  await main.drained();
  const got = vectorsHit(main.hits);
  // A vector that threw never tried: its zero would be a closed exit by accident (a stub that
  // throws is not a wall, plugin code can fetch the original from a fresh frame). Only a vector that
  // navigates the page away may lose its answer.
  // A SecurityError is the engine enforcing a policy synchronously (WebKit's SecurityError, Firefox's NS_ERROR_CONTENT_BLOCKED, and Firefox's blank error for a form post that `form-action 'none'` refuses), which is a wall.
  // A page that did not load ran its vector in about:blank, outside the export's policy, so its result means nothing.
  const unloaded = pages.filter((p) => p.loaded !== true).map((p) => `${p.name}:${p.loaded}`);
  const unrun = pages.filter((p) => p.ran !== true && !/^threw:(SecurityError|NS_ERROR_CONTENT_BLOCKED)$/.test(p.ran) && !(p.name === 'form' && p.ran === 'threw:') && !(p.ran === 'navigated' && NAVIGATES.includes(p.name))).map((p) => `${p.name}:${p.ran}`);
  return { got, unrun: [...unloaded, ...unrun] };
}

/**
 * One cell measured once, for both tests that read it. A launch failure rejects, so the HARNESS test
 * below fails (not `todo`): a broken Playwright install must turn the nightly red.
 */
const cells = new Map();
function cell(eng, kind) {
  const key = `${eng.name}/${kind}`;
  if (!cells.has(key)) {
    cells.set(
      key,
      (async () => {
        if (eng.needs) throw new Error(`UNVERIFIED: ${eng.name} is not reachable (${eng.needs})`);
        if (eng.name !== 'chromium' && pwEnginesError) throw new Error(pwEnginesError);
        const control = await reached(eng, built[kind].control);
        const real = await reached(eng, built[kind].file, { witness: built[kind].control });
        return { control, real };
      })(),
    );
  }
  return cells.get(key);
}

describe('export check: no exit in a real HTML export reaches a listener', () => {
  for (const eng of engines()) {
    for (const kind of ['player', 'plain']) {
      // HARD: the engine started, every vector RAN, and the control reached the listener with every
      // vector the engine can fire. If this fails, the zeros in the next test mean nothing.
      test(`${eng.name} · ${kind} export · the harness works`, { timeout: TIMEOUT }, async (t) => {
        const { control, real } = await cell(eng, kind);
        const names = Object.keys(vectors());
        const unverified = names.filter((v) => !control.got.includes(v));
        t.diagnostic(`${eng.name} ${kind}: UNVERIFIED in this engine (its control cannot fire them) ${JSON.stringify(unverified)}`);
        assert.deepEqual([...control.unrun, ...real.unrun], [], 'a vector did not run, so its zero would mean nothing');
        const surprising = unverified.filter((v) => !MAY_MISS[eng.name].includes(v));
        assert.deepEqual(surprising, [], `UNVERIFIED in ${eng.name}: the control did not reach the listener with these, so their zero would mean nothing`);
      });

      // Exactly the accepted exits, no more and no fewer. An exit the control cannot fire in this engine
      // (MAY_MISS) cannot be told apart from a closed one, so it is left out of the comparison.
      test(`${eng.name} · ${kind} export · only the accepted exits are open`, { timeout: TIMEOUT }, async (t) => {
        const { real } = await cell(eng, kind);
        t.diagnostic(`${eng.name} ${kind}: open exits ${JSON.stringify(real.got)}`);
        const expected = ACCEPTED_EXITS.filter((v) => !MAY_MISS[eng.name].includes(v));
        const open = real.got.filter((v) => !MAY_MISS[eng.name].includes(v)).sort();
        assert.deepEqual(open, [...expected].sort(), `open exits in the ${kind} export in ${eng.name} differ from the accepted five`);
      });
    }
  }
});
