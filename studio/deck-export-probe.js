// Runs INSIDE the Studio page: exports the open deck through Share, as a person does, and hands the file back in pieces.
const deUntil = async (test, ms, what) => { const t0 = Date.now(); for (;;) { const v = await test(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`); await new Promise((r) => setTimeout(r, 250)); } };
const deSeen = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const deButton = (re) => [...document.querySelectorAll('button, [role=button]')].find((el) => deSeen(el) && (re.test((el.textContent || '').trim()) || re.test(el.getAttribute('aria-label') || '')));
const dePage = () => ({ ua: navigator.userAgent, width: innerWidth, height: innerHeight, tier: document.documentElement.dataset.deviceTier || 'full' });
globalThis.deckExportSetup = async (deck) => {
	const st = { saved: [], errors: [] }; globalThis.__de = st;
	// The file goes to the test, not to the share sheet: the Studio is told sheets cannot take files, and the anchor it uses instead is held back.
	try { Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }); } catch {}
	const make = URL.createObjectURL; URL.createObjectURL = (o) => { if (o instanceof Blob && /pdf|presentation/.test(o.type)) st.saved.push(o); return make.call(URL, o); };
	const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download') && /^blob:/.test(this.href)) return; return click.call(this); };
	const err = console.error; console.error = (...a) => { st.errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 300)); return err.apply(console, a); };
	addEventListener('error', (e) => st.errors.push(`error: ${e.message}`)); addEventListener('unhandledrejection', (e) => st.errors.push(`rejection: ${e.reason?.message || e.reason}`));
	const editor = await feybonShowDeckEditor(); editor.focus(); document.execCommand('selectAll');
	const dt = new DataTransfer(); dt.setData('text/plain', deck); editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	return dePage();
};
globalThis.deckExportReady = async (slides) => {
	// The Studio's own count of the open deck's slides, which it writes once it has taken the deck.
	const count = () => { try { return Object.values(JSON.parse(localStorage.getItem('feybon-studio-list-titles') || '{}')).map((d) => d[3]); } catch { return []; } };
	const n = await deUntil(() => count().find((c) => c >= slides), 240000, `the Studio to count ${slides} slides or more`);
	return { ...dePage(), slides: n };
};
const DE_KIND = { pdf: [/^PDF/, /^Download PDF/], print: [/^Print deck/, /^Download PDF/], pptx: [/^PowerPoint/, /^Download PowerPoint/], editable: [/^PowerPoint/, /^Download PowerPoint/], odp: [/^LibreOffice/, /^Download LibreOffice/] };
globalThis.deckExportOpen = async (kind) => {
	const st = globalThis.__de, [row, go] = DE_KIND[kind]; let tapped = 0;
	// PDF and Print share a button name, so a change of format always goes back through the list.
	if (st.kind && st.kind !== kind) await deUntil(() => { if (deButton(row)) return true; if (Date.now() - tapped > 5000) { tapped = Date.now(); deButton(/^All formats$/)?.click(); } return false; }, 60000, 'the list of formats');
	st.kind = kind; tapped = 0;
	// Share may be closed, on its list of formats, or open on another format, where "All formats" leads back to the list.
	const r = await deUntil(() => { const b = deButton(go) || deButton(row); if (b) return b; if (Date.now() - tapped > 5000) { tapped = Date.now(); (deButton(/^All formats$/) || deButton(/^Share$/))?.click(); } return null; }, 90000, `the ${kind} row in Share`);
	if (!deButton(go)) r.click();
	return deUntil(() => { const x = deButton(go); return x && !x.disabled ? x : null; }, 60000, `the ${kind} download button`).then(() => dePage());
};
globalThis.deckExportStart = async (kind) => {
	const st = globalThis.__de; st.at = st.saved.length; st.errors.length = 0; await deckExportOpen(kind);
	const go = DE_KIND[kind][1];
	if (/^(pptx|editable|odp)$/.test(kind)) { const on = String(kind !== 'pptx'); const sw = [...document.querySelectorAll('[role=switch]')].find((x) => deSeen(x) && /Editable text/.test(`${x.getAttribute('aria-label') || ''} ${x.closest('label, div')?.textContent || ''}`)); if (!sw) throw new Error('no Editable text switch'); if (sw.getAttribute('aria-checked') !== on) { sw.click(); await deUntil(() => sw.getAttribute('aria-checked') === on, 10000, `${kind} PowerPoint chosen`); } }
	st.t0 = Date.now(); deButton(go).click(); return dePage();
};
globalThis.deckExportWait = async (ms) => {
	const st = globalThis.__de; const blob = await deUntil(() => st.saved[st.at], ms, 'the file').catch(() => null);
	if (!blob) return { pending: true, seconds: Math.round((Date.now() - st.t0) / 1000), errors: st.errors.slice(), says: document.body.innerText.replace(/\s+/g, ' ').slice(-400) };
	const seconds = (Date.now() - st.t0) / 1000; const f = new FileReader(); st.b64 = await new Promise((res) => { f.onload = () => res(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
	return { bytes: blob.size, chars: st.b64.length, seconds, errors: st.errors.slice() };
};
globalThis.deckExportPiece = async (from, size) => globalThis.__de.b64.slice(from, from + size);
globalThis.deckExportClose = async () => { globalThis.__de.kind = null; let last = 0; await deUntil(() => { if (!document.querySelector('[role=dialog]')) return true; if (Date.now() - last > 2000) { last = Date.now(); const c = deButton(/^(Close|Done|Cancel)$/); if (c) c.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } return false; }, 20000, 'Share to close').catch(() => {}); return dePage(); };
// Where and how large each word of the slide on screen is, in 1280-wide slide pixels, so two builds can be compared.
const deFrames = (label) => (label ? [...document.querySelectorAll(`[aria-label="${label}"] iframe.live`)] : [...document.querySelectorAll('iframe')]).filter((f) => f.contentDocument);
const deWords = (doc) => {
	const out = [];
	for (const s of doc.querySelectorAll('.feybon > section, section[data-feybon-slide]')) {
		const b = s.getBoundingClientRect(); if (b.width < 20) continue; const k = 1280 / b.width; const words = [];
		const w = doc.createTreeWalker(s, NodeFilter.SHOW_TEXT);
		while (w.nextNode()) { if (w.currentNode.parentElement.closest('style, script, svg, .katex-mathml')) continue; for (const m of w.currentNode.data.matchAll(/\S+/g)) { const r = doc.createRange(); r.setStart(w.currentNode, m.index); r.setEnd(w.currentNode, m.index + m[0].length); const q = r.getBoundingClientRect(); if (q.width) words.push([m[0], ...[q.left - b.left, q.top - b.top, q.width, q.height].map((n) => Math.round(n * k * 10) / 10)]); } }
		if (words.length) out.push(words);
	}
	return out;
};
globalThis.deckWordsRead = async (label) => {
	let last = '', same = 0; const read = () => (label === 'this page' ? deWords(document) : deFrames(label).flatMap((f) => deWords(f.contentDocument)));
	return deUntil(() => { const v = read(), j = JSON.stringify(v); same = v.length && j === last ? same + 1 : 0; last = j; return same >= 8 ? v : null; }, 120000, `still words in ${label || 'the page'}`);
};
globalThis.deckTap = async (re, ms = 60000) => { const b = await deUntil(() => { const all = [...document.querySelectorAll('button')].filter((x) => deSeen(x) && !x.disabled && new RegExp(re).test(x.getAttribute('aria-label') || x.textContent.trim())); return all.at(-1); }, ms, re); b.click(); return true; };
globalThis.deckSlideCount = async (n) => deUntil(() => { const c = Object.values(JSON.parse(localStorage.getItem('feybon-studio-list-titles') || '{}')).map((d) => d[3]); return c.includes(n) && n; }, 120000, `a deck of ${n} slides`);
// The boxes the browser reports for each word that follows a line break in code: the cause of #4698, read directly.
globalThis.deckLineBoxes = async () => {
	const out = [];
	for (const pre of document.querySelectorAll('pre')) { if (!deSeen(pre)) continue; const w = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT); while (w.nextNode()) for (const m of w.currentNode.data.matchAll(/(?<=\n)\S+/g)) { const r = document.createRange(); r.setStart(w.currentNode, m.index); r.setEnd(w.currentNode, m.index + m[0].length); out.push([m[0], ...[...r.getClientRects()].map((q) => [q.left, q.top, q.width, q.height].map((n) => Math.round(n * 10) / 10).join(' '))]); } }
	return out;
};
