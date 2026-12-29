/**
 * The email form probe (PROBE=email-form, #4751): the home page's form, sent by a real press in Mobile Safari, under the
 * page's own security policy. The iPhone alone; run through the warm harness, not a registered suite.
 *
 * NOTHING REACHES THE REAL LIST. Safari posts to the real address, https://buttondown.com, but run.sh points that name at
 * this Mac and has the simulator trust a throwaway certificate for it, so the stand-in below answers. Before anything is
 * typed, and again before each send, Safari itself must load the stand-in's page with this run's token; otherwise the
 * probe stops without touching the form.
 *
 * Two copies of the built home page, each on its own port so a service worker cannot mix them up:
 *   - the CONTROL has `main`'s policy (`form-action 'self'`): Safari must report the refusal, and nothing may arrive;
 *   - the page as built: exactly one POST arrives with the address, a new tab opens, and the home page stays put.
 * `way` says how the phone is held, upright or sideways. Each has a session of its own, and sideways turns the phone before
 * the form is touched or a tab opens: turned after that, Safari got stuck on its old page in two runs (see `arrive`).
 *
 * One sequence, two drivers, as in player-charts.mjs: run.mjs (Mobile Safari) and probe.selftest.mjs (Chromium, which maps
 * the name with a flag). A driver hands in: go(url), call(expr) over PAGE below, presses, here(), tabs(), use(tab), open(),
 * url(), title(), and turn(), which resolves to '' when it could not turn the screen.
 *
 * PRESSING THE BUTTON. `presses` is a list of { by, top, press(point) }, tried in order, and the next one is used only when
 * the page heard NO click from the last. safaridriver loses presses: it takes the page's scroll off every touch, so a touch on
 * this form, at the foot of a long page, never arrived (harness run 52443986728; engineering/gotchas/studio-playground.md). A
 * press that was heard is never sent again, so a form that ignores its click still fails. `top` first moves the form to the
 * top of the page by hiding everything around it, so there is no scroll to lose, and Safari's first-run tip, which covers half
 * the button on a phone turned sideways, is clear of it; the form and the policy stay as they are.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

const LIST = '/api/emails/embed-subscribe/feybon';
const ADDRESS = 'reader@example.com';
const FIXED = `form-action 'self' https://buttondown.com${LIST}`;
const MAIN = "form-action 'self'";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' };

/** The page side: where to tap, once the page has stopped growing under the button, and what the page saw. */
export const PAGE = `const feybonEmail = {
	fresh: () => !window.__email && document.readyState === 'complete',
	arm() {
		if (window.__email) return true;
		window.__email = { refused: [], clicks: 0, touches: [] };
		document.addEventListener('securitypolicyviolation', (e) => window.__email.refused.push(e.effectiveDirective + ' ' + e.blockedURI));
		const button = document.querySelector('#bd-email').form.querySelector('button[type=submit]');
		button.addEventListener('click', () => window.__email.clicks++);
		document.addEventListener('touchstart', (e) => window.__email.touches.push(Math.round(e.touches[0].clientX) + ',' + Math.round(e.touches[0].clientY)), { capture: true, passive: true });
		document.querySelector('#bd-email').value = '${ADDRESS}';
		return true;
	},
	button: () => document.querySelector('#bd-email').form.querySelector('button[type=submit]'),
	top() {
		for (let el = document.querySelector('#bd-email').form; el !== document.body; el = el.parentElement)
			for (const other of el.parentElement.children) if (other !== el) other.style.setProperty('display', 'none', 'important');
		scrollTo(0, 0);
		return true;
	},
	point: () => new Promise((resolve) => {
		const button = document.querySelector('#bd-email').form.querySelector('button[type=submit]');
		const t0 = performance.now();
		let last = '', still = 0, since = t0;
		const look = () => {
			button.scrollIntoView({ block: 'center', behavior: 'instant' });
			const r = button.getBoundingClientRect();
			const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
			const key = [x, y, document.documentElement.scrollHeight].join();
			still = key === last ? still + 1 : 0;
			if (!still) since = performance.now();
			// The scene beside the form loads late and grows (followups.d/4751-p1): a tap before that can miss the button.
			const loaded = !!document.querySelector('astro-island[component-export=CloseScreensLive]:not([ssr])');
			const held = Math.round(performance.now() - since);
			last = key;
			const under = document.elementFromPoint(x, y);
			const hit = !!under && button.contains(under);
			if ((loaded && still >= 5 && held >= 1000 && hit) || performance.now() - t0 > 60000) resolve({ x, y, scroll: Math.round(scrollY), loaded, held, hit, width: innerWidth, height: innerHeight, ua: navigator.userAgent });
			else requestAnimationFrame(look);
		};
		look();
	}),
	seen: () => ({ ...window.__email, policy: document.querySelector('meta[http-equiv=Content-Security-Policy i]').content.match(/form-action[^;]*/)[0] }),
};`;

/**
 * The stand-in for Buttondown: answers every request with a page that carries this run's token, and records each POST. The
 * answer to `/?look=n` carries n too, so a page left open from an earlier check cannot stand for a new one.
 */
async function standIn(port, dir) {
	const token = `stand-in ${randomUUID()}`;
	const posts = [];
	const looks = [];
	const key = path.join(dir, 'stand-in.key');
	const cert = path.join(dir, 'stand-in.crt');
	if (!fs.existsSync(cert)) throw new Error(`no ${cert}: makeCertificate() first`);
	const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
		let body = '';
		req.on('data', (d) => { body += d; });
		req.on('end', () => {
			const look = new URL(req.url, 'https://x').searchParams.get('look');
			if (look) looks.push(look);
			if (req.method === 'POST') posts.push({ host: req.headers.host, path: req.url, type: req.headers['content-type'], body });
			res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(`<!doctype html><title>${token}${/^\d+$/.test(look || '') ? ` look ${look}` : ''}</title><p>Not Buttondown.`);
		});
	});
	await new Promise((ok, bad) => server.once('error', bad).listen(port, ok));
	return { token, posts, looks, close: () => server.close() };
}

/**
 * A throwaway root (root.crt, which run.sh has the simulator trust) and a two-day certificate it signs for buttondown.com.
 * Both keys stay in `dir`, which run.sh deletes with the job.
 */
export function makeCertificate(dir) {
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	const at = (name) => path.join(dir, name);
	const openssl = (...args) => execFileSync('openssl', args, { stdio: 'pipe' });
	fs.writeFileSync(at('root.cnf'), '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=Feybon email form probe\n[ext]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
	fs.writeFileSync(at('leaf.cnf'), '[req]\nprompt=no\ndistinguished_name=dn\n[dn]\nCN=buttondown.com\n[ext]\nsubjectAltName=DNS:buttondown.com\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n');
	openssl('req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '2', '-config', at('root.cnf'), '-keyout', at('root.key'), '-out', at('root.crt'));
	openssl('req', '-new', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-config', at('leaf.cnf'), '-keyout', at('stand-in.key'), '-out', at('stand-in.csr'));
	openssl('x509', '-req', '-sha256', '-days', '2', '-in', at('stand-in.csr'), '-CA', at('root.crt'), '-CAkey', at('root.key'), '-set_serial', String(Date.now()), '-extfile', at('leaf.cnf'), '-extensions', 'ext', '-out', at('stand-in.crt'));
}
if (process.argv[2] && process.argv[1]?.endsWith('email-form.mjs')) makeCertificate(process.argv[2]);

/** The built site on a port of its own. `policy` replaces the home page's form-action. */
async function site(dist, policy) {
	const server = http.createServer((req, res) => {
		let file = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
		if (!file.startsWith(dist)) return res.writeHead(403).end();
		if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
		if (!fs.existsSync(file)) return res.writeHead(404).end();
		let body = fs.readFileSync(file);
		if (file === path.join(dist, 'index.html')) body = Buffer.from(String(body).replace(FIXED, policy));
		res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
	});
	await new Promise((ok) => server.listen(0, 'localhost', ok));
	return { url: `http://localhost:${server.address().port}/`, close: () => server.close() };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, ms) {
	for (const t0 = Date.now(); ; await sleep(200)) {
		const v = await test();
		if (v || Date.now() - t0 > ms) return v;
	}
}

export async function runEmailForm({ way = 'upright', go, call, presses, here, tabs, use, open, url, title, turn, shot, dist, certDir, port = 443 }) {
	const steps = [];
	const step = (name, pass, detail = '') => { steps.push({ name, pass: !!pass, detail: String(detail) }); return !!pass; };
	let page = {};
	let home;
	let looks = 0;
	const done = (error) => {
		const failed = steps.filter((s) => !s.pass).map((s) => s.name);
		return { ok: !error && steps.length > 0 && failed.length === 0, error: error || failed.join('; ') || undefined, ua: page.ua, width: page.width, steps };
	};
	if (!fs.readFileSync(path.join(dist, 'index.html'), 'utf8').includes(FIXED)) return done("the built home page does not carry this branch's policy");
	const list = await standIn(port, certDir);
	const servers = [list];
	/**
	 * Load `address` and wait until `there()` says the browser shows it, because safaridriver's answer alone proves nothing.
	 * With the phone turned in the middle of a session, it answered three loads while the home tab kept its old page (harness
	 * runs 52450474587, 52465003943). In both, a new tab had been opened and closed before the turn; in 52443986728 none had,
	 * and pages loaded. Why it sticks is unknown. Hence a session for each way, no tab closed, and a fresh tab for the third
	 * load. Nothing is pressed until the page is the right one. A load that lands later than the wait can still replace the
	 * page under the probe, and the run can then fail. Returns how the page came, or '' when it never showed; `missed` then
	 * says what the browser showed after each load.
	 */
	let missed = [];
	const arrive = async (address, there) => {
		missed = [];
		for (let n = 1; n <= 3; n++) {
			if (n === 3) home = await open();
			if (n > 1) await use(home);
			await go(address);
			// A page that is still changing can refuse the question: that is a no, not an error.
			if (await until(() => there().catch(() => false), 20000)) return `shown after load ${n}${n === 3 ? ', in a fresh tab' : ''}${missed.length ? `; before that, ${missed.join('; ')}` : ''}`;
			const read = async (what) => { try { return await what(); } catch (e) { return `unreadable: ${String(e.message || e).slice(0, 80)}`; } };
			missed.push(`load ${n} showed "${String(await read(title)).slice(0, 60)}" at ${await read(url)}, ${await read(() => call('document.visibilityState'))}, ${await read(async () => (await tabs()).length)} tabs`);
			await read(async () => shot?.(`email-form-${way}-missed-${n}`));
		}
		return '';
	};
	/** Safari must see the stand-in, by this run's token, or the form is never touched. */
	const safe = async () => {
		const want = `${list.token} look ${++looks}`;
		const how = await arrive(`https://buttondown.com/?look=${looks}`, async () => (await title()) === want);
		const seen = await title();
		return step('buttondown.com is the stand-in, not the real site', seen === want, how ? `${seen.slice(0, 60)}; ${how}` : `never shown in 3 loads; the stand-in was asked ${list.looks.filter((n) => n === String(looks)).length} times; ${missed.join('; ')}`);
	};
	const send = async (at) => {
		// A fresh copy of the page: the right address, and no trace of an earlier send.
		const how = await arrive(at.url, async () => (await url()) === at.url && (await call('feybonEmail.fresh()')));
		if (!how) throw new Error(`the home page never loaded: ${missed.join('; ')}`);
		await call('feybonEmail.arm()');
		const tried = [`page ${how}`];
		let seen;
		for (const { by, top, press } of presses) {
			if (top) await call('feybonEmail.top()');
			page = await call('feybonEmail.point()');
			if (!page.hit || !page.loaded) return { ...(await call('feybonEmail.seen()')), how: `the button was never ready: ${JSON.stringify(page)}` };
			const before = (await call('feybonEmail.seen()')).touches.length;
			// A press the driver refuses is a press the page never heard: say so and try the next way.
			const refused = await (async () => press(page))().then(() => '', (e) => `, the driver said ${String(e.message || e).slice(0, 120)}`);
			seen = (await until(async () => { const s = await call('feybonEmail.seen()'); return s.clicks && s; }, 5000)) || (await call('feybonEmail.seen()'));
			tried.push(`${by} at ${page.x},${page.y} on ${page.width}x${page.height}, scrolled ${page.scroll}: ${seen.clicks ? 'heard' : 'NOT heard'}, touches ${seen.touches.slice(before).join(' ') || 'none'}${refused}`);
			if (seen.clicks) break;
		}
		return { ...seen, how: tried.join('; then ') };
	};
	const both = async () => {
		home = await here();
		if (!(await safe())) return false;
		let n = list.posts.length;
		let seen = await send(control);
		step(`${way}: the control page has main's policy`, seen.policy === MAIN, seen.policy);
		step(`${way}: main's policy: one press reaches the button`, seen.clicks === 1, `${seen.clicks} clicks: ${seen.how}`);
		seen = (await until(async () => { const s = await call('feybonEmail.seen()'); return s.refused.length && s; }, 5000)) || seen;
		step(`${way}: main's policy: the browser refuses the form`, seen.refused.some((r) => r.startsWith('form-action https://buttondown.com')), seen.refused.join(' | ') || 'no refusal reported');
		step(`${way}: main's policy: nothing is sent`, list.posts.length === n, `${list.posts.length - n} posts`);

		if (!(await safe())) return false;
		n = list.posts.length;
		const before = await tabs();
		seen = await send(built);
		// A fresh tab could come up the other way round.
		step(`${way}: the page is ${way}`, way === 'sideways' ? page.width > page.height : page.height > page.width, `${page.width}x${page.height}`);
		step(`${way}: the built page has this branch's policy`, seen.policy === FIXED, seen.policy);
		step(`${way}: one press reaches the button`, seen.clicks === 1, `${seen.clicks} clicks: ${seen.how}`);
		await until(() => list.posts.length > n, 15000);
		const opened = (await until(async () => { const t = (await tabs()).filter((x) => x !== home && !before.includes(x)); return t.length && t; }, 10000)) || [];
		step(`${way}: a new tab opens`, opened.length === 1, `${opened.length} new tabs`);
		if (opened.length) {
			await use(opened[0]);
			step(`${way}: the new tab shows the list's answer`, await until(async () => (await title()) === list.token, 10000));
			await shot?.(`email-form-${way}-answer`);
			await use(home);
		}
		const got = list.posts.slice(n);
		step(`${way}: exactly one post arrives, with the address`, got.length === 1 && got[0].host === 'buttondown.com' && got[0].path === LIST && got[0].body === `email=${encodeURIComponent(ADDRESS)}&embed=1`, JSON.stringify(got));
		const after = await call('feybonEmail.seen()');
		step(`${way}: the policy refuses nothing`, after.refused.length === 0, after.refused.join(' | '));
		step(`${way}: the home page stays put`, (await url()) === built.url, await url());
		await shot?.(`email-form-${way}`);
		return true;
	};
	let control;
	let built;
	try {
		control = await site(dist, MAIN);
		built = await site(dist, FIXED);
		servers.push(control, built);
		if (way === 'sideways') {
			// A page to turn: the turn is judged by the page's own width, which Safari's start page may not report.
			await go(built.url);
			const by = await turn();
			if (!step('the screen is turned sideways', by, by)) return done();
		}
		await both();
	} catch (e) {
		return done(String(e.message || e));
	} finally {
		for (const s of servers) s.close();
	}
	return done();
}
