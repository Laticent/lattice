/**
 * The email form probe (PROBE=email-form, #4751): the home page's form, sent by a real touch in Mobile Safari, under the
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
 * Both run upright and, in the simulator, sideways.
 *
 * One sequence, two drivers, as in player-charts.mjs: run.mjs (Mobile Safari) and probe.selftest.mjs (Chromium, which maps
 * the name with a flag). A driver hands in: go(url), call(expr) over PAGE below, tap(x, y), here(), tabs(), use(tab), close(),
 * url(), title(), and turn(), which resolves to '' when it could not turn the screen, or null when there is no such verb.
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
	arm() {
		if (window.__email) return true;
		window.__email = { refused: [], clicks: 0, down: 0, hold: null };
		document.addEventListener('securitypolicyviolation', (e) => window.__email.refused.push(e.effectiveDirective + ' ' + e.blockedURI));
		const button = document.querySelector('#bd-email').form.querySelector('button[type=submit]');
		button.addEventListener('click', () => window.__email.clicks++);
		document.addEventListener('touchstart', (e) => { window.__email.down = e.timeStamp; }, { capture: true, passive: true });
		document.addEventListener('touchend', (e) => { window.__email.hold = Math.round(e.timeStamp - window.__email.down); }, { capture: true, passive: true });
		document.querySelector('#bd-email').value = '${ADDRESS}';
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
			if ((loaded && still >= 5 && held >= 1000 && hit) || performance.now() - t0 > 60000) resolve({ x, y, loaded, held, hit, width: innerWidth, height: innerHeight, ua: navigator.userAgent });
			else requestAnimationFrame(look);
		};
		look();
	}),
	seen: () => ({ ...window.__email, policy: document.querySelector('meta[http-equiv=Content-Security-Policy i]').content.match(/form-action[^;]*/)[0] }),
};`;

/** The stand-in for Buttondown: answers every request with a page that carries this run's token, and records each POST. */
async function standIn(port, dir) {
	const token = `stand-in ${randomUUID()}`;
	const posts = [];
	const key = path.join(dir, 'stand-in.key');
	const cert = path.join(dir, 'stand-in.crt');
	if (!fs.existsSync(cert)) throw new Error(`no ${cert}: makeCertificate() first`);
	const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
		let body = '';
		req.on('data', (d) => { body += d; });
		req.on('end', () => {
			if (req.method === 'POST') posts.push({ host: req.headers.host, path: req.url, type: req.headers['content-type'], body });
			res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(`<!doctype html><title>${token}</title><p>Not Buttondown.`);
		});
	});
	await new Promise((ok, bad) => server.once('error', bad).listen(port, ok));
	return { token, posts, close: () => server.close() };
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

export async function runEmailForm({ go, call, tap, here, tabs, use, close, url, title, turn, shot, dist, certDir, port = 443 }) {
	const steps = [];
	const step = (name, pass, detail = '') => { steps.push({ name, pass: !!pass, detail: String(detail) }); return !!pass; };
	let page = {};
	const done = (error) => {
		const failed = steps.filter((s) => !s.pass).map((s) => s.name);
		return { ok: !error && steps.length > 0 && failed.length === 0, error: error || failed.join('; ') || undefined, ua: page.ua, width: page.width, steps };
	};
	if (!fs.readFileSync(path.join(dist, 'index.html'), 'utf8').includes(FIXED)) return done("the built home page does not carry this branch's policy");
	const list = await standIn(port, certDir);
	const servers = [list];
	/** Safari must see the stand-in, by this run's token, or the form is never touched. */
	const safe = async () => {
		await go('https://buttondown.com/');
		const seen = await title();
		return step('buttondown.com is the stand-in, not the real site', seen === list.token, seen.slice(0, 60));
	};
	const send = async (at) => {
		await go(at.url);
		await call('feybonEmail.arm()');
		for (let n = 1; n <= 2; n++) {
			page = await call('feybonEmail.point()');
			if (!page.hit || !page.loaded) return { ...(await call('feybonEmail.seen()')), tapped: false };
			await tap(page.x, page.y);
			const seen = await until(async () => { const s = await call('feybonEmail.seen()'); return (s.clicks || s.refused.length) && s; }, 5000);
			// A slow simulator can stretch a tap into a long press, which clicks nothing (tap-guard.mjs). Only that is sent again.
			const last = seen || (await call('feybonEmail.seen()'));
			if (seen || !(last.hold >= 500) || n === 2) return { ...last, tapped: true };
		}
	};
	const both = async (way) => {
		const home = await here();
		if (!(await safe())) return false;
		let n = list.posts.length;
		let seen = await send(control);
		step(`${way}: the control page has main's policy`, seen.policy === MAIN, seen.policy);
		step(`${way}: main's policy: the tap presses the button`, seen.clicks === 1, `${seen.clicks} clicks at ${page.x},${page.y} on ${page.width}x${page.height}, hold ${seen.hold} ms, scene ${page.loaded ? 'loaded' : 'NOT loaded'}, still for ${page.held} ms`);
		seen = (await until(async () => { const s = await call('feybonEmail.seen()'); return s.refused.length && s; }, 5000)) || seen;
		step(`${way}: main's policy: the browser refuses the form`, seen.refused.some((r) => r.startsWith('form-action https://buttondown.com')), seen.refused.join(' | ') || 'no refusal reported');
		step(`${way}: main's policy: nothing is sent`, list.posts.length === n, `${list.posts.length - n} posts`);
		for (const t of (await tabs()).filter((x) => x !== home)) { await use(t); await close(); }
		await use(home);

		if (!(await safe())) return false;
		n = list.posts.length;
		seen = await send(built);
		step(`${way}: the built page has this branch's policy`, seen.policy === FIXED, seen.policy);
		step(`${way}: the tap presses the button`, seen.clicks === 1, `${seen.clicks} clicks at ${page.x},${page.y} on ${page.width}x${page.height}, hold ${seen.hold} ms, scene ${page.loaded ? 'loaded' : 'NOT loaded'}, still for ${page.held} ms`);
		await until(() => list.posts.length > n, 15000);
		const opened = (await until(async () => { const t = (await tabs()).filter((x) => x !== home); return t.length && t; }, 10000)) || [];
		step(`${way}: a new tab opens`, opened.length === 1, `${opened.length} new tabs`);
		if (opened.length) {
			await use(opened[0]);
			step(`${way}: the new tab shows the list's answer`, await until(async () => (await title()) === list.token, 10000));
			await shot?.(`email-form-${way}-answer`);
			await close();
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
		if (!(await both('upright'))) return done();
		const by = await turn();
		if (by !== null && step('the screen is turned sideways', by, by)) await both('sideways');
	} catch (e) {
		return done(String(e.message || e));
	} finally {
		for (const s of servers) s.close();
	}
	return done();
}
