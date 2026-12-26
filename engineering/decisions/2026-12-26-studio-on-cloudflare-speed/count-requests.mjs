// One repeat visit, service worker blocked: prime, relaunch on the same profile (optionally with the network service's
// clock shifted, e.g. +5h), and count the requests that left the browser's caches. Unthrottled, desktop viewport.
// Usage: node count-requests.mjs <url> [+0|+5h]
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire('/home/user/feybon/docs/package.json');
const puppeteer = require('puppeteer-core');
const url = process.argv[2]; const prof = fs.mkdtempSync(process.cwd() + '/w-');
const open = () => puppeteer.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--headless=new', `--proxy-server=${process.env.HTTPS_PROXY}`], userDataDir: prof });
let b = await open(); let p = await b.newPage(); await p.goto(url, { waitUntil: 'networkidle0' }); await b.close();
const FT = process.argv[3]; const openF = () => puppeteer.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--headless=new', `--proxy-server=${process.env.HTTPS_PROXY}`, ...(FT ? [`--utility-cmd-prefix=env LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 FAKETIME=${FT} FAKETIME_DONT_FAKE_MONOTONIC=1`] : [])], userDataDir: prof });
b = await openF(); p = await b.newPage(); const c = await p.createCDPSession(); await c.send('Network.enable'); await c.send('Network.setBlockedURLs', { urls: ['*/sw.js'] });
const reqs = new Map(); const mem = new Set();
c.on('Network.requestWillBeSent', (e) => reqs.set(e.requestId, { url: e.request.url, type: e.type, init: e.initiator.type, cache: e.request.headers['Cache-Control'] || e.request.headers['Pragma'] || '' }));
c.on('Network.requestServedFromCache', (e) => mem.add(e.requestId));
c.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId); if (r) Object.assign(r, { status: e.response.status, disk: e.response.fromDiskCache, pf: e.response.fromPrefetchCache, ehc: e.response.fromEarlyHints, proto: e.response.protocol, rcc: e.response.headers['cache-control'] }); });
await p.goto(url, { waitUntil: 'networkidle0' });
const net = [...reqs.entries()].filter(([id, r]) => r.status && !r.disk && !mem.has(id));
const by = {}; for (const [, r] of net) { const k = `${r.init}|${r.type}|ehc=${r.ehc}|pf=${r.pf}|${r.status}`; by[k] = (by[k] || 0) + 1; }
console.log(net.length, by); const astro = net.filter(([, r]) => r.url.includes("/_astro/")).length, pg = net.filter(([, r]) => r.url.includes("/playground/v/")).length; console.log(JSON.stringify({ url, FT, network: net.length, astro, playground: pg }));
await b.close(); fs.rmSync(prof, { recursive: true, force: true });
