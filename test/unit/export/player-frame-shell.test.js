/**
 * The player frame shell (lib/export/player-frame-shell.mjs): the same-origin file the Studio's Webpage export opens the
 * assembled player in, so the player's per-deck script runs under its own policy instead of being refused by the page's.
 *
 * The shell's own `script-src` admits any inline script, so the WRITER's guard, `playerPolicyOk`, is what keeps a document
 * without the player's strict policy out of it. These pin the guard against a real assembled player (it must pass) and
 * against every shape that would leave the written document less strict than the export (each must fail). What the
 * browser does with the shell (the hashed script runs, an unhashed one is refused, nothing is inherited from the page) was
 * measured in Chromium, WebKit and Gecko (engineering/decisions/2026-12-11-studio-csp.md §2); the e2e drives it through
 * the Studio's export (docs/e2e/site-csp.spec.ts).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPlayerHtml } = require('../../../lib/export/html-player.js');

const load = () => import('../../../lib/export/player-frame-shell.mjs');

const DOC = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Shell</title>
<style>section[data-lattice-slide]{color:red}</style>
</head><body>
<section data-lattice-slide="1" id="1"><h1>One</h1></section>
<section data-lattice-slide="2" id="2"><h1>Two</h1></section>
</body></html>`;

const HASH = "'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='";
const withPolicy = (policy, before = '') => `<!DOCTYPE html><html><head><meta charset="utf-8">${before}<meta http-equiv="Content-Security-Policy" content="${policy}"></head><body><script>go()</script></body></html>`;

test('a real assembled player passes the guard', async () => {
	const { playerPolicyOk } = await load();
	const { html } = await buildPlayerHtml({ docHtml: DOC, source: '# One\n\n---\n\n# Two\n', now: 0 });
	assert.equal(playerPolicyOk(html), true);
});

test('the guard refuses every document less strict than the player', async () => {
	const { playerPolicyOk } = await load();
	const refused = {
		'no policy at all': '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>go()</script></body></html>',
		'a script before the policy': withPolicy(`default-src 'none'; script-src ${HASH}`, '<script>early()</script>'),
		'no default-src': withPolicy(`script-src ${HASH}`),
		'a default-src that is not none': withPolicy(`default-src 'self'; script-src ${HASH}`),
		"'none' beside a source (which ignores the 'none')": withPolicy(`default-src 'none' *; script-src ${HASH}`),
		'no script-src': withPolicy("default-src 'none'"),
		"'unsafe-inline'": withPolicy(`default-src 'none'; script-src ${HASH} 'unsafe-inline'`),
		'a host': withPolicy(`default-src 'none'; script-src ${HASH} https://cdn.example`),
		'a wildcard': withPolicy(`default-src 'none'; script-src ${HASH} *`),
		'a scheme': withPolicy(`default-src 'none'; script-src ${HASH} data:`),
		"'strict-dynamic'": withPolicy(`default-src 'none'; script-src ${HASH} 'strict-dynamic'`),
		"'unsafe-eval'": withPolicy(`default-src 'none'; script-src ${HASH} 'unsafe-eval'`),
		'a script-src-elem override': withPolicy(`default-src 'none'; script-src ${HASH}; script-src-elem *`),
		'a script-src-attr override': withPolicy(`default-src 'none'; script-src ${HASH}; script-src-attr 'unsafe-inline'`),
		'a character reference the browser decodes first': withPolicy(`default-src 'none'; script-src ${HASH} &#42;`),
		'not a string': null,
		// Only a policy that is a child of <head> applies; each of these reads as text or sits in <body> (found by the checker).
		'the policy inside a comment': `<!DOCTYPE html><html><head><meta charset="utf-8"><!--<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${HASH}">--></head><body><script>evil()</script></body></html>`,
		'the policy inside <title>': `<!DOCTYPE html><html><head><meta charset="utf-8"><title><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${HASH}"></title></head><body><script>evil()</script></body></html>`,
		'the policy inside <template>': `<!DOCTYPE html><html><head><meta charset="utf-8"><template><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${HASH}"></template></head><body><script>evil()</script></body></html>`,
		'the policy in <body>': `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${HASH}"><script>evil()</script></body></html>`,
	};
	for (const [why, html] of Object.entries(refused)) assert.equal(playerPolicyOk(html), false, why);
});

test('a later duplicate directive does not count: the browser keeps the first', async () => {
	const { playerPolicyOk } = await load();
	// The browser ignores a repeated directive, so the first `script-src` is the one that applies.
	assert.equal(playerPolicyOk(withPolicy(`default-src 'none'; script-src 'unsafe-inline'; script-src ${HASH}`)), false);
	assert.equal(playerPolicyOk(withPolicy(`default-src 'none'; script-src ${HASH}; script-src 'unsafe-inline'`)), true);
});

test('the shell file carries its own policy, closed everywhere the player needs nothing, and no script', async () => {
	const { playerFrameShellHtml, PLAYER_FRAME_CSP } = await load();
	const html = playerFrameShellHtml();
	assert.match(html, /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="/);
	assert.ok(html.includes(PLAYER_FRAME_CSP));
	assert.doesNotMatch(html, /<script/i);
	assert.match(PLAYER_FRAME_CSP, /^default-src 'none'; /);
	for (const closed of ['connect-src', 'frame-src', 'child-src', 'worker-src', 'object-src', 'form-action', 'base-uri']) assert.match(PLAYER_FRAME_CSP, new RegExp(`${closed} 'none'`));
	// No network source anywhere: the player's media are data: and blob:, and a prune runs offline.
	assert.doesNotMatch(PLAYER_FRAME_CSP, /https?:|\*|'self'/);
});
