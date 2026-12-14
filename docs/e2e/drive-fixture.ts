import type { BrowserContext } from '@playwright/test';
import type { FakeDrive } from '../src/lib/vault/fake-drive.test-helper';

// Google, stubbed for the Drive specs (drive-auth.spec.ts, drive-sync.spec.ts): Google Identity Services at its real URL,
// the revoke endpoint, the photo host, and the fake Drive server routed to the browser context, so the TOKEN WORKER's own
// requests reach it. Nothing reaches Google.

export const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
export const PHOTO_LINK = 'https://lh3.googleusercontent.com/a/e2e-photo=s64';
// A valid 2x2 PNG (checked CRCs: WebKit paints a corrupt one transparent), so the chip's <img> shows a photo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGPYEsypJS/CAMRAFgAVhgLbF/d9zQAAAABJRU5ErkJggg==', 'base64');

// The stub Google Identity Services: the token client asks this spec for a fake Drive token through a Playwright binding.
// Not a fetch: the Studio's CSP keeps connect-src strict (#4042), and the real GIS hands its token back from its popup
// window, never from a request the page makes, so a page fetch here would test something the product never does.
const GIS_STUB = `window.google = { accounts: { oauth2: { initTokenClient(cfg) { return { requestAccessToken(o) {
	window.__e2eGisToken({ prompt: (o && o.prompt) || '', hint: (o && o.login_hint) || '', client: cfg.client_id, scope: cfg.scope })
		.then((j) => j.error_type ? cfg.error_callback && cfg.error_callback({ type: j.error_type }) : cfg.callback(j));
} }; } } } };`;

export type Google = { account: string; asks: Array<{ prompt: string; hint: string; client: string; scope: string }>; issued: string[]; revoked: string[]; gisLoads: number };

/** Stubs Google for `ctx`. `device` names the fake Drive device this context is (two contexts are two devices). */
export async function stubGoogle(ctx: BrowserContext, drive: FakeDrive, g: Google = { account: 'me', asks: [], issued: [], revoked: [], gisLoads: 0 }, device = 'a'): Promise<Google> {
	await ctx.route('https://accounts.google.com/gsi/client', (r) => {
		g.gisLoads++;
		return r.fulfill({ status: 200, contentType: 'text/javascript', body: GIS_STUB });
	});
	await ctx.exposeBinding('__e2eGisToken', (_source, ask: Google['asks'][number]) => {
		g.asks.push({ prompt: ask.prompt, hint: ask.hint, client: ask.client, scope: ask.scope });
		const token = drive.token(g.account);
		g.issued.push(token);
		return { access_token: token, expires_in: 3599, scope: DRIVE_FILE, token_type: 'Bearer' };
	});
	await ctx.route('https://oauth2.googleapis.com/revoke', (r) => {
		const token = new URLSearchParams(r.request().postData() ?? '').get('token') ?? '';
		g.revoked.push(token);
		drive.revoke(token);
		return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '' });
	});
	await ctx.route('https://lh3.googleusercontent.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
	await drive.device(device).route(ctx);
	return g;
}

