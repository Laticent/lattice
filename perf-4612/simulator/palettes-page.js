// Runs INSIDE the page (plain browser JS; run.mjs's show-editor.js goes ahead of it). Every wait is for a state, with a bound.
const fpUntil = async (test, ms, what) => { const t0 = Date.now(); for (;;) { let v; try { v = await test(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`); await new Promise((r) => setTimeout(r, 60)); } };
const fpSeen = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const fpName = (el) => el.getAttribute('aria-label') || (el.textContent || '').trim();
const fpFind = (re) => [...document.querySelectorAll('button, [role=button], [role=combobox], [role=option], [role=switch]')].filter((el) => fpSeen(el) && new RegExp(re).test(fpName(el))).at(-1);
const fpDocs = (where) => [...document.querySelectorAll(where ? `[aria-label="${where}"] iframe.live` : 'iframe')].map((f) => { try { return f.contentDocument; } catch { return null; } }).filter((d) => d?.querySelector('section'));
const fpHash = (s) => { let a = 2166136261, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) ^ c) | 0; } return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`; };
const fpTokens = ['--accent', '--bg', '--cat-1', '--cat-2', '--warn-signal'];
const fpStyle = (d, el) => ['', '::before', '::after'].map((q) => { const c = d.defaultView.getComputedStyle(el, q || null); const names = []; for (let i = 0; i < c.length; i++) names.push(c[i]); names.sort(); return [...names, ...fpTokens].map((k) => `${k}:${c.getPropertyValue(k)}`).join(';'); }).join('|').replace(/(blob:)?https?:\/\/[\w.[\]:-]+?:\d+/g, '').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22,}/g, '').replace(/\/v\/[0-9a-f]+\//g, '/v/');
globalThis.fpPage = async () => ({ w: innerWidth, h: innerHeight, marker: globalThis.__fpMarker || null, controlled: !!navigator.serviceWorker?.controller, ua: navigator.userAgent });
globalThis.fpMark = async (v) => { globalThis.__fpMarker = v; return v; };
globalThis.fpReady = async () => { await fpUntil(() => globalThis.__feybonRenderMetrics?.latest?.() && fpDocs('Live deck preview')[0], 180000, "the Studio's first slide"); return fpPage(); };
// Replace the deck as a paste does, and go back to the preview pane.
globalThis.fpPaste = async (text) => {
	// Selected through the editor: on a phone WebKit's own "select all" takes only the lines on screen, and the old deck stays below.
	const el = await feybonShowDeckEditor(); const view = await fpUntil(() => el.cmTile?.view || el.cmTile?.root?.view || el.cmView?.view, 20000, 'the editor view'); view.focus(); view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
	const dt = new DataTransfer(); dt.setData('text/plain', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	await fpUntil(() => view.state.doc.toString() === text, 10000, 'the pasted deck, whole');
	const b = [...document.querySelectorAll('button[aria-label="Preview"]')].find(fpSeen); if (b) b.click(); return true;
};
// Wait for the slide that holds `title`, painted and with its fonts, then say what it looks like. `spoil` makes one deliberate difference.
globalThis.fpLook = async (where, title, ms, spoil) => {
	const d = await fpUntil(() => { for (const x of fpDocs(where)) { const s = [...x.querySelectorAll('section')].find((y) => y.textContent.includes(title)); if (s && x.defaultView.getComputedStyle(s).getPropertyValue('--accent')) return x; } return null; }, ms || 60000, `the slide "${title}"`);
	const quiet = async () => { await d.fonts.ready; await new Promise((r) => setTimeout(r, 250)); return d.fonts.status === 'loaded'; }; await fpUntil(quiet, 30000, 'the fonts');
	const s = [...d.querySelectorAll('section')].find((y) => y.textContent.includes(title)); const cs = d.defaultView.getComputedStyle(s);
	const extra = spoil ? d.createElement('style') : null; if (extra) { extra.textContent = 'section h2{letter-spacing:.013px!important}'; d.head.append(extra); }
	const els = [s, ...s.querySelectorAll('*')]; const styles = els.map((e) => `${e.tagName} ${fpHash(fpStyle(d, e))}`); extra?.remove();
	const link = d.getElementById('feybon-sheet'); const fam = [...new Set([...d.fonts].filter((f) => f.status === 'loaded').map((f) => f.family))].length;
	return { tokens: fpTokens.map((k) => cs.getPropertyValue(k).trim()).join(' | '), accent: cs.getPropertyValue('--accent').trim(), scheme: cs.colorScheme, els: els.length, fonts: fam, sheet: link?.getAttribute('href') || link?.tagName || 'none', styles, w: innerWidth, h: innerHeight };
};
globalThis.fpStyleOf = async (where, title, i) => { for (const d of fpDocs(where)) { const s = [...d.querySelectorAll('section')].find((y) => y.textContent.includes(title)); if (s) return fpStyle(d, [s, ...s.querySelectorAll('*')][i]); } return ''; };
globalThis.fpGone = async (where, title) => !fpDocs(where).some((d) => d.body.textContent.includes(title));
// Where a finger has to tap.
globalThis.fpAt = async (re, ms) => { const el = await fpUntil(() => { const x = fpFind(re); return x && !x.disabled ? x : null; }, ms || 60000, `a control named ${re}; on screen: ${[...document.querySelectorAll('button')].filter(fpSeen).map(fpName).join(', ').slice(0, 300)}`); el.scrollIntoView({ block: 'center' }); await new Promise((r) => setTimeout(r, 400)); const b = el.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2), name: fpName(el) }; };
globalThis.fpHas = async (re, ms) => fpUntil(() => fpFind(re), ms, re).then(() => true, () => false);
globalThis.fpText = async (re, ms) => fpUntil(() => new RegExp(re).exec(document.body.innerText)?.[0], ms, `the text ${re}`);
globalThis.fpPresent = async (ms) => fpUntil(() => { const d = document.querySelector('[role="dialog"][aria-label="Present"]'); const m = /(\d+) \/ (\d+)/.exec(d?.textContent || ''); return m ? { at: +m[1], total: +m[2] } : null; }, ms || 150000, 'Present with its counter');
globalThis.fpPresentAt = async (n) => fpUntil(async () => { const p = await fpPresent(1000); return p.at === n ? p : null; }, 60000, `Present on slide ${n}`);
globalThis.fpPresentGone = async () => fpUntil(() => !document.querySelector('[role="dialog"][aria-label="Present"]'), 30000, 'Present to close');
// A saved palette arrives as a person brings one: a file into the Library's import.
globalThis.fpImport = async (name, b64) => { const input = await fpUntil(() => document.querySelector('[data-testid="library-import-input"]'), 60000, "the Library's import"); const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bytes], name, { type: 'application/zip' })); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; };
globalThis.fpStored = async (key, value) => { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); return true; };
globalThis.fpCached = async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; };
globalThis.fpFetch = async (url) => fetch(url, { cache: 'no-store' }).then((r) => r.status, () => 'failed');
globalThis.fpErrors = async (arm) => { if (arm) { const e = (globalThis.__fpErrors = []); addEventListener('error', (x) => e.push(`error: ${x.message}`)); addEventListener('unhandledrejection', (x) => e.push(`rejection: ${x.reason?.message || x.reason}`)); } return globalThis.__fpErrors || null; };
// The webpage export's file is kept in the page instead of the share sheet or a download.
globalThis.fpHoldFiles = async () => { const kept = (globalThis.__fpFiles = []); try { Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }); } catch {} const make = URL.createObjectURL; URL.createObjectURL = (o) => { if (o instanceof Blob && /html/.test(o.type) && o.size > 50000) kept.push(o); return make.call(URL, o); }; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download') && /^blob:/.test(this.href)) return; return click.call(this); }; return true; };
globalThis.fpFile = async (n) => { const b = await fpUntil(() => globalThis.__fpFiles[n], 240000, 'the exported webpage'); const t = await b.text(); return { bytes: b.size, hash: `${fpHash(t)}-${fpHash([...t].reverse().join(''))}`, accent: /--accent:[^;}]+/.exec(t)?.[0] }; };
globalThis.fpFrames = async (n, scroll) => {
	if (scroll) for (let y = 0; y <= document.body.scrollHeight; y += innerHeight * 0.7) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 350)); }
	const read = () => [...document.querySelectorAll('iframe')].map((f) => { try { const d = f.contentDocument, s = d.querySelector('section'); return s ? `${f.title || f.getAttribute('aria-label') || f.parentElement?.getAttribute('aria-label') || 'preview'}: ${d.defaultView.getComputedStyle(s).getPropertyValue('--accent').trim()} ${s.textContent.trim().length > 0}` : null; } catch { return null; } }).filter(Boolean);
	await fpUntil(() => read().length >= n, 120000, `${n} previews, saw ${read().length}`); await new Promise((r) => setTimeout(r, 1500)); return read();
};

// Whether the engine on this page holds a stylesheet. The server cannot say: the offline worker may answer in its place.
globalThis.fpHolds = async (name) => !!window.FeybonPlayground?.hasTheme(name);
// Forget the offline worker and its files, so the next page asks the server for everything.
globalThis.fpForget = async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); return true; };
