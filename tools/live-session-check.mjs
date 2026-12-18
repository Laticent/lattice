#!/usr/bin/env node
/**
 * Live-session check: drives a REAL two-browser Live session in the Studio, end to end.
 *
 * Two separate headless Chromium processes, the real Tavola + Trystero transport, the public
 * Nostr relays and real WebRTC — no mocks. The host starts a session and copies the link; the
 * guest opens it, waits in the lobby, knocks; the host admits; both type in the editor and see
 * each other's edits and carets; the guest undoes only its own edit, and the host does the same
 * with ⌘Z pressed from the page body (the Studio's root keymap) and redoes it, then types in
 * Compose and undoes that from inside Compose; chat crosses; the host
 * removes the guest, whose copy of the deck stays; a second guest joins, both sides reload; then the
 * host's tab closes and the second guest takes over as host after the grace period, lets a third
 * person in, and ends the session. Each step logs its elapsed time, and the
 * screenshots land in the output directory.
 *
 * It reaches third-party relays, so it is ON-DEMAND only and never part of the test suite or CI
 * (engineering/decisions/2026-10-06-studio-live-collaboration.md §8).
 *
 * Keep the output as the run's evidence: `node tools/live-session-check.mjs light | tee <out>/check.log`.
 *
 * Usage (start the docs dev server first: `cd docs && npm run dev`):
 *   node tools/live-session-check.mjs [light|dark] [--out .scratch/live-check] [--base http://127.0.0.1:4321/studio/] [--video]
 *
 * `--video` records each browser to a .webm in the output directory (the walkthrough evidence).
 */
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'docs', 'node_modules', 'playwright', 'index.mjs')).href);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:4321/studio/');
const OUT = `${path.resolve(ROOT, arg('--out', '.scratch/live-check'))}/`;
mkdirSync(OUT, { recursive: true });
const proxy = process.env.HTTPS_PROXY;
// The cloud sandbox ships Chromium at /opt/pw-browsers; elsewhere Playwright finds its own.
const executablePath = process.env.LIVE_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const launch = () => chromium.launch({ ...(executablePath ? { executablePath } : {}), args: [...(proxy ? [`--proxy-server=${proxy}`, '--proxy-bypass-list=127.0.0.1;localhost'] : []), '--disable-features=WebRtcHideLocalIpsWithMdns', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const seedFn = (m) => {
  localStorage.setItem('lattice-studio-settings', JSON.stringify({ posture: 'craft' }));
  localStorage.setItem('lattice-docs-mode', m);
  // Keep every RTCPeerConnection the page makes, so the check can report which network path the
  // connection actually took (host / srflx / relay) instead of only that it worked.
  const Native = window.RTCPeerConnection;
  window.__livePcs = [];
  // `__rtcBlocked` stands in for a phone losing its network: a connection made meanwhile finds no
  // route (no ICE servers, relay-only), so it fails the way it would offline, and the library retries.
  // biome-ignore lint/complexity/useArrowFunction: it is called with `new`, which an arrow cannot be.
  window.RTCPeerConnection = function (...a) { if (window.__rtcBlocked) a[0] = { ...(a[0] ?? {}), iceServers: [], iceTransportPolicy: 'relay' }; const pc = new Native(...a); window.__livePcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Native.prototype;
  // Keep every GainNode the page makes, so the check can see the call's volume stage engage.
  window.__liveGains = [];
  const NativeGain = window.AudioContext?.prototype.createGain;
  if (NativeGain) window.AudioContext.prototype.createGain = function (...a) { const g = NativeGain.apply(this, a); window.__liveGains.push(g); return g; };
};
/** The candidate types of every connected pair on `page`, e.g. ["srflx→srflx (udp)"]. */
const pathsOf = (page) => page.evaluate(async () => {
  const out = [];
  for (const pc of window.__livePcs ?? []) {
    if (pc.connectionState !== 'connected') continue;
    const stats = [...(await pc.getStats()).values()];
    const byId = new Map(stats.map((s) => [s.id, s]));
    const pair = stats.find((s) => s.type === 'candidate-pair' && s.state === 'succeeded' && s.nominated);
    if (!pair) continue;
    const l = byId.get(pair.localCandidateId);
    const r = byId.get(pair.remoteCandidateId);
    out.push(`${l?.candidateType}→${r?.candidateType} (${l?.protocol})`);
  }
  return out;
});
const t0 = Date.now();
const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const mode = process.argv[2] === 'dark' ? 'dark' : 'light';
const video = process.argv.includes('--video') ? { recordVideo: { dir: OUT, size: { width: 1440, height: 900 } } } : {};

const hb = await launch();
const hctx = await hb.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write', 'microphone'], ...video });
await hctx.addInitScript(seedFn, mode);
// `--hifi`: the host's microphone is a generated 48 kHz signal (voice-like harmonics, a 9 kHz and a
// 14 kHz tone, and white noise so Opus has enough to fill a bitrate cap), and every capture's
// constraints are recorded. The fake device's beep is too quiet to show a send rate or a tone.
if (process.argv.includes('--hifi')) await hctx.addInitScript(() => {
  window.__gumCalls = [];
  navigator.mediaDevices.getUserMedia = async (c) => {
    window.__gumCalls.push(c.audio);
    const ctx = new AudioContext({ sampleRate: 48000 });
    const out = ctx.createMediaStreamDestination();
    const mix = ctx.createGain(); mix.gain.value = 0.12; mix.connect(out);
    for (const f of [220, 440, 660, 880, 1320, 2200, 9000, 14000]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(mix); o.start(); }
    const buf = ctx.createBuffer(1, 48000, 48000); for (let i = 0; i < 48000; i++) buf.getChannelData(0)[i] = Math.random() * 2 - 1;
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; const ng = ctx.createGain(); ng.gain.value = 0.25; n.connect(ng); ng.connect(mix); n.start();
    return out.stream;
  };
});
const host = await hctx.newPage();
host.on('pageerror', (e) => log(`host pageerror ${e.message}`));
await host.goto(BASE, { waitUntil: 'networkidle' });
await host.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click({ timeout: 30000 });
await host.locator('#live-start-name').fill('Sharmarke');
await host.getByRole('button', { name: 'Start live session' }).click();
await host.waitForSelector('text=In this session (1/4)', { timeout: 30000 });
// The clipboard read in headless Chromium sometimes comes back empty; the panel shows the same link.
const link = (await host.evaluate(() => navigator.clipboard.readText()).catch(() => '')) || (await host.locator('input[aria-label="Invite link"]').inputValue());
log(`host live; link ${link.replace(/(#live=[^.]+)\.[^.]+\./, '$1.<secret>.')}`);
await host.screenshot({ path: `${OUT}real-host-start-${mode}.png` });

const gb = await launch();
const gctx = await gb.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone', 'clipboard-read', 'clipboard-write'], ...video });
await gctx.addInitScript(seedFn, mode);
const guest = await gctx.newPage();
guest.on('pageerror', (e) => log(`guest pageerror ${e.message}`));
const tOpen = Date.now();
await guest.goto(link, { waitUntil: 'networkidle' });
await guest.waitForSelector('#live-lobby-name', { timeout: 60000 });
log(`guest lobby ready after ${Date.now() - tOpen} ms; url now ${guest.url()}`);
await guest.locator('#live-lobby-name').fill('Amina');
await guest.screenshot({ path: `${OUT}real-lobby-${mode}.png` });
await guest.getByRole('button', { name: 'Ask to join' }).click();
await host.waitForSelector('button[aria-label="Admit Amina"]', { timeout: 30000 });
log('host sees the knock');
await host.screenshot({ path: `${OUT}real-knock-${mode}.png` });
await host.locator('button[aria-label="Admit Amina"]').click();
await guest.waitForSelector('[data-live-pill]', { timeout: 30000 });
log(`guest admitted and bound after ${Date.now() - tOpen} ms from opening the link`);
log(`network path (guest's connections): ${JSON.stringify(await pathsOf(guest))}`);
await guest.waitForTimeout(1500);

// The Studio opens in Compose; the typing steps drive the Markdown source editor, so each page switches to it after
// it loads (here, and again after every reload or new page below).
const toSource = async (page) => {
	if (await page.locator('.cm-content').first().isVisible()) return;
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await page.locator('.cm-content').first().waitFor({ timeout: 15000 });
};
await toSource(host);
await toSource(guest);

// Guest types in the editor; the host must see it.
const gEditor = guest.locator('.cm-content').first();
await gEditor.click();
await guest.keyboard.press('Control+Home');
await guest.keyboard.type('<!-- hello from Amina -->\n');
await host.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('hello from Amina'), null, { timeout: 15000 });
log('host editor shows the guest edit');
// Host types; the guest must see it.
const hEditor = host.locator('.cm-content').first();
await hEditor.click();
await host.keyboard.press('Control+Home');
await host.keyboard.type('<!-- reply from Sharmarke -->\n');
await guest.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('reply from Sharmarke'), null, { timeout: 15000 });
log('guest editor shows the host edit');
log(`guest sees ${await guest.locator('.cm-ySelectionCaret').count()} remote caret(s); host sees ${await host.locator('.cm-ySelectionCaret').count()}`);
// Undo on the guest must undo only the guest's own edit.
await gEditor.click();
for (let i = 0; i < 12; i++) {
  await guest.keyboard.press('Control+z');
  await guest.waitForTimeout(150);
  if (!(await guest.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')).includes('hello from Amina')) break;
}
await guest.waitForTimeout(800);
log('guest top lines after undo: ' + JSON.stringify((await guest.evaluate(() => [...document.querySelectorAll('.cm-line')].slice(0, 3).map((l) => l.textContent))).join(' | ')));
const gText = await guest.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
log(`guest undo: own edit gone=${!gText.includes('hello from Amina')} host edit kept=${gText.includes('reply from Sharmarke')}`);
await guest.waitForTimeout(800);
await host.waitForFunction(() => !document.querySelector('.cm-content')?.textContent?.includes('hello from Amina'), null, { timeout: 10000 });
log('the guest undo reached the host too');

// Undo from OUTSIDE the editor: the Studio's root keymap (Filo, PR #2940) sends ⌘Z with focus on the
// page body to the session's own undo manager, so it still undoes only this browser's edits.
await hEditor.click();
await host.keyboard.press('Control+Home');
await host.keyboard.type('<!-- second from Sharmarke -->\n');
await gEditor.click();
await guest.keyboard.press('Control+Home');
await guest.keyboard.type('<!-- second from Amina -->\n');
await host.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('second from Amina'), null, { timeout: 30000 });
await guest.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('second from Sharmarke'), null, { timeout: 30000 });
await host.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
log(`host focus before the body undo: ${await host.evaluate(() => document.activeElement?.tagName)}`);
for (let i = 0; i < 12; i++) {
  await host.keyboard.press('Control+z');
  await host.waitForTimeout(150);
  if (!(await host.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')).includes('second from Sharmarke')) break;
}
await guest.waitForFunction(() => !document.querySelector('.cm-content')?.textContent?.includes('second from Sharmarke'), null, { timeout: 30000 });
const hBody = await host.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
const gBody = await guest.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
log(`body undo (host, focus on the page): own edit gone=${!hBody.includes('second from Sharmarke')} guest edit kept on host=${hBody.includes('second from Amina')} on guest=${gBody.includes('second from Amina')} first host edit kept=${hBody.includes('reply from Sharmarke')}`);
await host.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
await host.keyboard.press('Control+Shift+z');
await guest.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('second from Sharmarke'), null, { timeout: 30000 });
log(`body redo (host): own edit back on both=${(await host.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')).includes('second from Sharmarke')}`);
await host.screenshot({ path: `${OUT}real-body-undo-${mode}.png` });

// Undo IN COMPOSE during the session: Compose keeps no undo of its own (Filo, PR #2940), so ⌘Z
// with focus in Compose goes to the session's undo manager and the result is mirrored back into
// Compose. The host types in Compose; the guest must see it, then must see it go on the undo, and
// the guest's own edit must stay.
await host.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
const hCompose = host.locator('.cs-host .ProseMirror').first();
await hCompose.waitFor({ timeout: 15000 });
await host.waitForTimeout(800);
await hCompose.locator('h1, h2, p').first().click();
await host.keyboard.press('End');
await host.keyboard.type(' third from Sharmarke');
await guest.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('third from Sharmarke'), null, { timeout: 30000 });
log('guest editor shows the host Compose edit');
log(`host focus in Compose before the undo: ${await host.evaluate(() => !!document.activeElement?.closest('.cs-host .ProseMirror'))}`);
for (let i = 0; i < 12; i++) {
  await host.keyboard.press('Control+z');
  await host.waitForTimeout(150);
  if (!(await hCompose.textContent())?.includes('third from Sharmarke')) break;
}
await guest.waitForFunction(() => !document.querySelector('.cm-content')?.textContent?.includes('third from Sharmarke'), null, { timeout: 30000 });
const hC = (await hCompose.textContent()) ?? '';
const gC = await guest.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
log(`compose undo (host, focus in Compose): own edit gone in Compose=${!hC.includes('third from Sharmarke')} on guest=${!gC.includes('third from Sharmarke')} guest edit kept on guest=${gC.includes('second from Amina')} focus still in Compose=${await host.evaluate(() => !!document.activeElement?.closest('.cs-host .ProseMirror'))}`);
await host.screenshot({ path: `${OUT}real-compose-undo-${mode}.png` });
await host.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
await host.locator('.cm-content').first().waitFor({ timeout: 15000 });

// Chat.
await guest.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
await guest.locator('textarea[aria-label="Message everyone"]').fill('Can we cut slide 5?');
await guest.keyboard.press('Enter');
await host.waitForSelector('text=Can we cut', { timeout: 15000 });
log('host sees the chat message');
const carets = await host.locator('.cm-ySelectionCaret').count();
log(`host sees ${carets} remote caret(s)`);
// The panel's own readout (what the owner screenshots on two real devices): it must agree with stats.
await host.waitForSelector('[data-live-link]', { timeout: 15000 });
const readout = (page) => page.locator('[data-live-link]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
log(`panel connection readout: host=${JSON.stringify(await readout(host))} guest=${JSON.stringify(await readout(guest))}`);
await host.locator('button[aria-label="Options for Amina"]').click();
await host.waitForSelector('[data-live-link-detail]');
await host.waitForTimeout(400);
await host.screenshot({ path: `${OUT}real-connection-${mode}.png` });
await host.keyboard.press('Escape');
await host.screenshot({ path: `${OUT}real-host-live-${mode}.png` });
await guest.screenshot({ path: `${OUT}real-guest-live-${mode}.png` });

// Audio (S4), with Chromium's fake microphone (a periodic beep): both join, each hears the other,
// the speaking ring follows the beep, mute stops it, and the bitrate is measured.
const panel = (page) => page.locator('[data-live-panel]');
await panel(guest).getByRole('button', { name: 'Join audio' }).click();
await panel(host).getByRole('button', { name: 'Join audio' }).click();
await host.waitForSelector('[data-live-call]', { timeout: 20000 });
await guest.waitForSelector('audio[data-live-audio]', { state: 'attached', timeout: 20000 });
await host.waitForSelector('audio[data-live-audio]', { state: 'attached', timeout: 20000 });
log(`audio: both in the call; playing elements host=${await host.locator('audio[data-live-audio]').count()} guest=${await guest.locator('audio[data-live-audio]').count()}`);
// The ring on the OTHER person's row: a remote stream measured here, not this page's own microphone.
const ringOn = (page, name) => page.waitForFunction((n) => [...document.querySelectorAll('[data-live-panel] li[data-live-speaking="true"]')].some((li) => li.textContent?.includes(n) && !li.textContent.includes('You ·')), name, { timeout: 15000 }).then(() => true, () => false);
log(`speaking ring on the other person's row: host sees Amina's=${await ringOn(host, 'Amina')} guest sees Sharmarke's=${await ringOn(guest, 'Sharmarke')}`);
const micOf = (page, name) => page.evaluate((n) => [...document.querySelectorAll('[data-live-panel] li')].find((li) => li.textContent?.includes(n) && !li.textContent.includes('You ·'))?.querySelector('[aria-label="Mic on"], [aria-label="Muted"]')?.getAttribute('aria-label') ?? 'not on the call', name);
log(`tab title while on air: ${JSON.stringify(await host.title())}`);
await host.screenshot({ path: `${OUT}real-call-host-${mode}.png` });
await guest.screenshot({ path: `${OUT}real-call-guest-${mode}.png` });
const audioBytes = (page) => page.evaluate(async () => {
  let sent = 0;
  for (const pc of window.__livePcs ?? []) for (const st of (await pc.getStats()).values()) if (st.type === 'outbound-rtp' && st.kind === 'audio') sent += st.bytesSent;
  return sent;
});
// What the browser itself says it hears: the readout in the person's menu must match this.
const audioIn = (page) => page.evaluate(async () => {
  const o = { bytes: 0, got: 0, lost: 0, jitterMs: 0 };
  for (const pc of window.__livePcs ?? []) for (const st of (await pc.getStats()).values()) if (st.type === 'inbound-rtp' && st.kind === 'audio') { o.bytes += st.bytesReceived; o.got += st.packetsReceived; o.lost += st.packetsLost; o.jitterMs = st.jitter * 1000; }
  return o;
});
const b0 = await audioBytes(host);
const i0 = await audioIn(host);
await host.waitForTimeout(10000);
const b1 = await audioBytes(host);
const i1 = await audioIn(host);
log(`getStats, host hearing the guest: ${(((i1.bytes - i0.bytes) * 8) / 10 / 1000).toFixed(1)} kbit/s, ${i1.lost} of ${i1.got + i1.lost} packets lost in all, jitter ${i1.jitterMs.toFixed(1)} ms`);
await host.getByRole('button', { name: 'Volume for Amina' }).click();
await host.waitForSelector('[data-live-quality]', { timeout: 15000 }).catch(() => {});
log(`the host's audio popover for Amina reads: ${JSON.stringify(await host.locator('[data-live-quality]').allInnerTexts())}`);
await host.screenshot({ path: `${OUT}call-quality-popover-${mode}.png` });
// Volume (P3): the slider in the same popover. Past 100 % the element is muted and a gain stage plays the voice.
const vol = host.locator('[data-live-volume] input[type=range]');
const player = () => host.evaluate(() => { const el = document.querySelector('audio[data-live-audio]'); return { muted: el.muted, volume: el.volume, paused: el.paused, gains: window.__liveGains.map((g) => g.gain.value) }; });
log(`volume slider at ${await vol.inputValue()} %, player ${JSON.stringify(await player())}`);
await vol.focus();
for (let i = 0; i < 10; i++) await host.keyboard.press('ArrowRight');
log(`volume slider at ${await vol.inputValue()} %, player ${JSON.stringify(await player())}`);
await host.screenshot({ path: `${OUT}call-volume-popover-${mode}.png` });
await vol.focus();
for (let i = 0; i < 10; i++) await host.keyboard.press('ArrowLeft');
log(`volume slider back at ${await vol.inputValue()} %, player ${JSON.stringify(await player())}`);
await host.keyboard.press('Escape');
await host.waitForSelector('[data-live-person-audio]', { state: 'detached' });
// Hearing: one volume for everyone, multiplied into each person's (here Amina at 100 %).
await panel(host).getByRole('button', { name: 'Your audio', exact: true }).click();
await host.waitForSelector('[data-live-master]');
const master = host.locator('[data-live-master] input[type=range]');
const setMaster = async (pct) => { await master.focus(); await host.keyboard.press('Home'); for (let i = 0; i < pct / 10; i++) await host.keyboard.press('ArrowRight'); await host.waitForTimeout(400); };
for (const pct of [200, 50, 100]) { await setMaster(pct); log(`everyone at ${pct} %, player ${JSON.stringify(await player())}`); }
log(`speaker picker: ${await host.locator('[data-live-output-list], [data-live-output-note]').first().innerText()}`);
await host.screenshot({ path: `${OUT}call-hearing-${mode}.png` });
await host.keyboard.press('Escape');
await host.waitForSelector('[data-live-your-audio]', { state: 'detached' });
// What you share: the host withholds their slide, and the GUEST's view of the host must change (then change back).
const hostRowOnGuest = () => guest.evaluate(() => [...document.querySelectorAll('[data-live-panel] li')].find((li) => li.textContent?.includes('Sharmarke') && !li.textContent.includes('You ·'))?.textContent ?? 'not found');
log(`guest sees the host as: ${JSON.stringify(await hostRowOnGuest())}`);
await panel(host).getByRole('button', { name: 'Your settings', exact: true }).click();
await host.waitForSelector('[data-live-your-settings]');
await host.locator('#live-share-slide').click();
await guest.waitForFunction(() => [...document.querySelectorAll('[data-live-panel] li')].some((li) => li.textContent?.includes('Sharmarke') && li.textContent.includes('Slide hidden')), null, { timeout: 15000 });
log(`host turned "Show my slide" off; guest sees the host as: ${JSON.stringify(await hostRowOnGuest())}`);
await host.screenshot({ path: `${OUT}call-your-settings-${mode}.png` });
await host.locator('#live-share-slide').click();
await guest.waitForFunction(() => [...document.querySelectorAll('[data-live-panel] li')].some((li) => li.textContent?.includes('Sharmarke') && !li.textContent.includes('Slide hidden') && /Slide \d/.test(li.textContent)), null, { timeout: 15000 });
log(`host turned it back on; guest sees the host as: ${JSON.stringify(await hostRowOnGuest())}`);
await host.keyboard.press('Escape');
await host.waitForSelector('[data-live-your-settings]', { state: 'detached' });
// Name: the GUEST renames themselves after joining, and the HOST's roster must show the new name.
await panel(guest).getByRole('button', { name: 'Your settings', exact: true }).click();
await guest.waitForSelector('[data-live-your-settings]');
const oldName = await guest.locator('#live-your-name').inputValue();
await guest.locator('#live-your-name').fill('Amina Okafor');
await guest.locator('#live-your-name').press('Enter');
await host.waitForFunction(() => [...document.querySelectorAll('[data-live-panel] li')].some((li) => li.textContent?.includes('Amina Okafor')), null, { timeout: 15000 });
log(`guest renamed "${oldName}" -> "Amina Okafor"; host's roster now: ${JSON.stringify(await host.evaluate(() => [...document.querySelectorAll('[data-live-panel] li')].map((li) => li.textContent?.slice(0, 40))))}`);
// And back (a second rename inside a second is ignored by design, so wait it out): later steps look her up as "Amina".
await guest.waitForTimeout(1200);
await guest.locator('#live-your-name').fill('Amina');
await guest.locator('#live-your-name').press('Enter');
await host.waitForFunction(() => ![...document.querySelectorAll('[data-live-panel] li')].some((li) => li.textContent?.includes('Amina Okafor')), null, { timeout: 15000 });
log('guest renamed back to "Amina"; the host no longer shows "Amina Okafor"');
await guest.keyboard.press('Escape');
await guest.waitForSelector('[data-live-your-settings]', { state: 'detached' });
const copyLogOf = async (pg) => { await panel(pg).getByRole('button', { name: 'Your settings', exact: true }).click(); await pg.waitForSelector('[data-live-your-settings]'); await pg.getByRole('button', { name: 'Copy connection log' }).click(); const t = await pg.evaluate(() => navigator.clipboard.readText()); await pg.keyboard.press('Escape'); await pg.waitForSelector('[data-live-your-settings]', { state: 'detached' }); return t; };
for (const [who, pg] of [['host', host], ['guest', guest]]) log(`${who}'s connection log (log lines): ${JSON.stringify((await copyLogOf(pg)).split('\n').filter((l) => /online|restart|recover|role:|candidate pairs|^\s+\S+\s+(succeeded|failed|waiting|in-progress|frozen)|sample rtt|created|gathered|ice (checking|connected|completed|failed|disconnected)|ICE server error|wake lock|joined|left/i.test(l)).map((l) => l.trim()))}`);
// High fidelity (P4): the host's send rate and what the guest hears of a 14 kHz tone, switch off, on, off.
if (process.argv.includes('--hifi')) {
  const sentRate = async (secs) => { const a = await audioBytes(host); await host.waitForTimeout(secs * 1000); return ((await audioBytes(host)) - a) * 8 / secs / 1000; };
  // dBFS of the strongest bin within 14 kHz +/- 100 Hz, and the mean level of 18-20 kHz, of what the guest hears.
  const heard = (secs) => guest.evaluate(async (t) => {
    const el = document.querySelector('audio[data-live-audio]'); const ctx = new AudioContext({ sampleRate: 48000 });
    const an = ctx.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0; ctx.createMediaStreamSource(el.srcObject).connect(an);
    const bins = new Float32Array(an.frequencyBinCount); const hz = (b) => (b * 48000) / an.fftSize; let tone = -200, floor = 0, k = 0;
    const end = Date.now() + t * 1000;
    while (Date.now() < end) { an.getFloatFrequencyData(bins); let peak = -200, sum = 0, c = 0; for (let b = 0; b < bins.length; b++) { const f = hz(b); if (f >= 13900 && f <= 14100) peak = Math.max(peak, bins[b]); if (f >= 18000 && f <= 20000) { sum += Math.max(-140, bins[b]); c++; } } tone = Math.max(tone, peak); floor += sum / c; k++; await new Promise((r) => setTimeout(r, 100)); }
    await ctx.close(); return { toneDb: +tone.toFixed(1), floorDb: +(floor / k).toFixed(1) };
  }, secs);
  // The popover stays open after a tap and animates out on close, so these ENSURE a settled state rather than toggling.
  const audioOpen = '[data-live-your-audio][data-state=open]';
  const openMicMenu = async () => { if ((await host.locator(audioOpen).count()) === 0) { await host.waitForSelector('[data-live-your-audio]', { state: 'detached' }).catch(() => {}); await panel(host).getByRole('button', { name: 'Your audio', exact: true }).click(); } await host.waitForSelector(audioOpen); await host.waitForTimeout(300); };
  const closeMicMenu = async () => { await host.keyboard.press('Escape'); await host.waitForSelector('[data-live-your-audio]', { state: 'detached' }); };
  const setHifi = async (on) => { await openMicMenu(); const item = host.locator('[data-live-high-fidelity]'); if ((await item.getAttribute('aria-checked')) !== String(on)) await item.click(); else await host.keyboard.press('Escape'); await host.waitForFunction((o) => window.__gumCalls.at(-1)?.echoCancellation === !o, on, { timeout: 15000 }); await host.waitForTimeout(3000); };
  for (const on of [false, true, false]) {
    if (on || (await host.evaluate(() => window.__gumCalls.length)) > 1) await setHifi(on);
    const [kbps, h] = await Promise.all([sentRate(8), heard(8)]);
    log(`high fidelity ${on ? 'ON ' : 'off'}: capture ${JSON.stringify(await host.evaluate(() => { const c = window.__gumCalls.at(-1); return { echoCancellation: c.echoCancellation, noiseSuppression: c.noiseSuppression, autoGainControl: c.autoGainControl }; }))}; host sends ${kbps.toFixed(1)} kbit/s; guest hears the 14 kHz tone at ${h.toneDb} dBFS, 18-20 kHz floor ${h.floorDb} dBFS`);
    if (on) { await openMicMenu(); await host.screenshot({ path: `${OUT}call-high-fidelity-menu-${mode}.png` }); await closeMicMenu(); }
  }
  // Mic level: what the GUEST hears must follow the host's slider (it changes what everyone receives).
  // Average power of the inbound audio over a window, from the browser's own counters.
  const power = (secs) => guest.evaluate(async (t) => {
    const read = async () => { let e = 0, d = 0; for (const pc of window.__livePcs ?? []) for (const st of (await pc.getStats()).values()) if (st.type === 'inbound-rtp' && st.kind === 'audio') { e += st.totalAudioEnergy; d += st.totalSamplesDuration; } return { e, d }; };
    const a = await read(); await new Promise((r) => setTimeout(r, t * 1000)); const b = await read();
    return (b.e - a.e) / Math.max(1e-9, b.d - a.d);
  }, secs);
  await openMicMenu();
  const levelSlider = host.locator('[data-live-mic-level] input[type=range]');
  const setLevelPct = async (pct) => { await levelSlider.focus(); await host.keyboard.press('Home'); for (let i = 0; i < pct / 10; i++) await host.keyboard.press('ArrowRight'); await host.waitForTimeout(2500); };
  const meterNow = () => host.locator('[data-live-meter]').getAttribute('aria-valuenow');
  const readings = {};
  for (const pct of [100, 200, 50, 100]) { await setLevelPct(pct); readings[pct] = readings[pct] ?? []; const w = await power(6); readings[pct].push(w); log(`mic level ${pct} %: guest hears average power ${w.toExponential(2)}; host meter reads ${await meterNow()}`); }
  const r2 = readings[200][0] / readings[100][0]; const r05 = readings[50][0] / readings[100][0];
  log(`mic level, what the guest hears vs 100 %: 50 % = ${r05.toFixed(2)}x power (a halved amplitude is 0.25x). 200 % reads ${r2.toFixed(2)}x because this synthetic signal is already at ${readings[100][0].toFixed(2)} of full scale, so doubling it clips at 1.0 (the host meter turns red); a quieter source would show the full 4x.`);
  await host.screenshot({ path: `${OUT}call-your-audio-${mode}.png` });
  await closeMicMenu();
  // Two quick taps (on, then off), then Leave call during the second capture: the last tap wins, and Leave is not undone.
  const tap = async () => { await openMicMenu(); await host.locator('[data-live-high-fidelity]').click(); };
  await tap(); await tap();
  await host.waitForTimeout(4000);
  log(`two quick taps (on, off): last capture echoCancellation=${await host.evaluate(() => window.__gumCalls.at(-1).echoCancellation)}, captures in all ${await host.evaluate(() => window.__gumCalls.length)}`);
  await tap(); await panel(host).getByRole('button', { name: 'Leave call' }).click();
  await host.waitForTimeout(4000);
  log(`tap then Leave call: still on the call = ${await panel(host).getByRole('button', { name: 'Join audio' }).count() === 0}`);
  await panel(host).getByRole('button', { name: 'Join audio' }).click();
}
log(`audio bitrate, host to guest: ${(((b1 - b0) * 8) / 10 / 1000).toFixed(1)} kbit/s (${(((b1 - b0) / 10) * 3600 / 1e6).toFixed(1)} MB per hour per stream, payload + RTP headers)`);
log(`before mute, the host shows Amina's mic as: ${await micOf(host, 'Amina')}`);
await panel(guest).getByRole('button', { name: 'Mute', exact: true }).click();
await host.waitForFunction(() => [...document.querySelectorAll('[data-live-panel] li')].some((li) => li.textContent?.includes('Amina') && li.querySelector('[aria-label="Muted"]')), null, { timeout: 15000 });
log(`guest muted; the host now shows Amina's mic as: ${await micOf(host, 'Amina')}`);
await panel(guest).getByRole('button', { name: 'Leave call' }).click();
await panel(host).getByRole('button', { name: 'Leave call' }).click();
log('both left the call');

// Remove the guest.
await host.locator('button[aria-label="Options for Amina"]').click();
await host.getByRole('menuitem', { name: /Remove from session/ }).click();
await guest.waitForFunction(() => !document.querySelector('[data-live-pill]'), null, { timeout: 15000 });
log('guest removed; its deck copy stays: ' + (await guest.evaluate(() => document.querySelector('.cm-content')?.textContent?.includes('reply from Sharmarke'))));

// A second guest, then the host RELOADS: the session must resume with the guest still in, and
// then the host's End must reach the guest (red-team finding 2).
const g2ctx = await gb.newContext({ viewport: { width: 1440, height: 900 } });
await g2ctx.addInitScript(seedFn, mode);
const guest2 = await g2ctx.newPage();
await guest2.goto(link, { waitUntil: 'networkidle' });
await guest2.waitForSelector('#live-lobby-name', { timeout: 60000 });
await guest2.locator('#live-lobby-name').fill('Chen');
await guest2.getByRole('button', { name: 'Ask to join' }).click();
await host.waitForSelector('button[aria-label="Admit Chen"]', { timeout: 30000 });
await host.locator('button[aria-label="Admit Chen"]').click();
await guest2.waitForSelector('[data-live-pill]', { timeout: 30000 });
log('second guest in');
await toSource(guest2);
// No secret at rest: the link's secret must not appear in either browser's storage (CodeQL).
const secret = link.split('#live=')[1].split('.')[1];
const leaks = async (page) => page.evaluate((sec) => [localStorage, sessionStorage].some((st) => Object.keys(st).some((k) => (st.getItem(k) ?? '').includes(sec))), secret);
log(`secret in storage: host=${await leaks(host)} guest=${await leaks(guest2)}`);
if ((await leaks(host)) || (await leaks(guest2))) throw new Error('the link secret is stored in the clear');
const tReload = Date.now();
// `load`, not `networkidle`: a tab that resumes a live session keeps fetching, so a 500 ms quiet period may never come
// (2026-12-14, on the built Studio: the reload timed out at 30 s while the session had already resumed). The waits after
// each reload name what the step needs.
await host.reload({ waitUntil: 'load' });
await host.waitForSelector('[data-live-pill]', { timeout: 60000 });
await host.waitForFunction(() => document.querySelector('[data-live-pill] button')?.getAttribute('aria-label')?.includes('Chen'), null, { timeout: 60000 });
log(`host reloaded and the session resumed with Chen in, after ${Date.now() - tReload} ms`);
await toSource(host);
await host.locator('.cm-content').first().click();
await host.keyboard.press('Control+Home');
await host.keyboard.type('<!-- after reload -->\n');
await guest2.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('after reload'), null, { timeout: 20000 });
log('guest sees the reloaded host typing');
const tGuestReload = Date.now();
await guest2.reload({ waitUntil: 'load' });
await guest2.waitForSelector('[data-live-pill]', { timeout: 60000 });
log(`guest reloaded and rejoined without a knock, after ${Date.now() - tGuestReload} ms`);
await toSource(guest2);
// Regency: the host's network drops (its connections close, and no new one can form), so Chen, the
// heir, hosts; a line is written meanwhile; the network comes back and the host takes the session
// back, with the line.
await host.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
await host.waitForSelector('[data-live-heir]', { timeout: 30000 });
await host.evaluate(() => { window.__rtcBlocked = true; for (const pc of window.__livePcs ?? []) pc.close(); });
const tDrop = Date.now();
await guest2.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
await guest2.waitForSelector('input[aria-label="Invite link"]', { timeout: 90000 });
log(`regency: host's network down; Chen hosts ${Date.now() - tDrop} ms later`);
await guest2.locator('textarea[aria-label="Message everyone"]').fill('said during the regency');
await guest2.keyboard.press('Enter');
await guest2.waitForTimeout(1000);
await host.evaluate(() => { window.__rtcBlocked = false; });
const tBack = Date.now();
await guest2.waitForFunction(() => !document.querySelector('input[aria-label="Invite link"]') && document.body.textContent.includes('no longer hosting'), null, { timeout: 150000 });
await host.waitForSelector('text=said during the regency', { timeout: 30000 });
log(`regency: the host is back and hosting ${Date.now() - tBack} ms after its network returned, with the regency's chat line`);
await host.screenshot({ path: `${OUT}real-reclaim-host-${mode}.png` });
await guest2.screenshot({ path: `${OUT}real-reclaim-guest-${mode}.png` });
await guest2.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();

// Host handoff: the host's tab closes for good. Chen is the heir (the first editor); after the grace
// period Chen hosts, and a newcomer can knock and be let in by Chen.
await guest2.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
await guest2.waitForSelector('[data-live-panel]', { timeout: 15000 });
const tClose = Date.now();
await hctx.close();
await guest2.waitForSelector('[data-live-away-note]', { timeout: 30000 });
log(`host tab closed; Chen sees: ${JSON.stringify(await guest2.locator('[data-live-away-note]').textContent())}`);
await guest2.screenshot({ path: `${OUT}real-host-away-${mode}.png` });
await guest2.waitForSelector('input[aria-label="Invite link"]', { timeout: 60000 });
log(`Chen hosts now, ${Date.now() - tClose} ms after the host's tab closed`);
await guest2.screenshot({ path: `${OUT}real-took-over-${mode}.png` });
const g3ctx = await gb.newContext({ viewport: { width: 1440, height: 900 } });
await g3ctx.addInitScript(seedFn, mode);
const guest3 = await g3ctx.newPage();
await guest3.goto(link, { waitUntil: 'networkidle' });
await guest3.waitForSelector('#live-lobby-name', { timeout: 60000 });
await guest3.locator('#live-lobby-name').fill('Dana');
await guest3.getByRole('button', { name: 'Ask to join' }).click();
await guest2.waitForSelector('button[aria-label="Admit Dana"]', { timeout: 30000 });
await guest2.locator('button[aria-label="Admit Dana"]').click();
await guest3.waitForSelector('[data-live-pill]', { timeout: 30000 });
await toSource(guest3);
await guest2.locator('.cm-content').first().click();
await guest2.keyboard.press('Control+Home');
await guest2.keyboard.type('<!-- Chen hosting -->\n');
await guest3.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('Chen hosting'), null, { timeout: 20000 });
log('a newcomer knocked at the new host, was let in, and sees its edits');
await guest2.locator('button[aria-label="Session options"]').click();
await guest2.getByRole('menuitem', { name: /End session for everyone/ }).click();
// Ending asks first: one stray tap must not end the session for everyone.
await guest2.locator('[data-live-confirm]').getByRole('button', { name: 'End session' }).click();
await guest3.waitForFunction(() => !document.querySelector('[data-live-pill]'), null, { timeout: 15000 });
log('the new host ended the session and the newcomer left it');
await g3ctx.close();
await gctx.close();
await g2ctx.close();
await hb.close();
await gb.close();
log('done');
