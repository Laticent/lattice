/**
 * THE IMPORT QUALITY PROBE, run INSIDE the Studio page by WebDriver (run.mjs, PROBE=import-quality) on Mobile Safari in
 * the iOS Simulator, and by the Playwright self-test (probe.selftest.mjs) on WebKit. It reaches Apple's own JPEG encoder:
 * Safari's `canvas.toBlob` writes through ImageIO, whose 0 to 1 quality is not the libjpeg scale, and no Linux runner has
 * it. The owner's picture policy (2026-12-12, #3581; PR #4153) says a JPEG is stored at its own quality and never above
 * 90, and never bigger than it came. This probe imports two JPEGs through the Library's real file input with the
 * dialog's JPEG choice, and hands their STORED bytes back; run.mjs reads each one's quality with lastra `jpegQuality`
 * and judges (the page has no copy of lastra, and must not grow one).
 *
 * `images` is [{ name, b64 }]: a q98 and a q60 JPEG written by lastra's encoder in run.mjs, so their quality is exact.
 * The stored bytes are read as the e2e fixture reads them (docs/e2e/studio-fixture.ts `__latticeRowBlob`): the Workbench
 * row's Blob or ArrayBuffer, or the storage vault's file it names. The steps that open the Library mirror
 * library-probe.js. Plain browser JS: WebDriver's execute-script sends source text, not a module.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script and Playwright's addScriptTag
async function latticeImportQualityProbe(images, big) {
	const result = { ua: navigator.userAgent, width: innerWidth, steps: [], stored: {}, ok: false };
	const step = (name, pass, detail) => {
		result.steps.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
		if (!pass) throw new Error(`${name}: ${detail}`);
	};
	const until = async (what, test, ms = 30000) => {
		const t0 = performance.now();
		for (;;) {
			const v = await test();
			if (v) return v;
			if (performance.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
			await new Promise((r) => setTimeout(r, 100));
		}
	};
	const live = (el) => !!el && !el.closest('[inert], [aria-hidden="true"]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const button = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)].find(live);
	const open = (name) =>
		new Promise((res, rej) => {
			const r = indexedDB.open(name);
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
	const get = (db, store, key) =>
		new Promise((res, rej) => {
			const q = db.transaction(store).objectStore(store).get(key);
			q.onsuccess = () => res(q.result);
			q.onerror = () => rej(q.error);
		});
	const rowBlob = async (row) => {
		if (row.blob) return row.blob;
		if (row.data) return new Blob([row.data], { type: row.mime });
		const index = await open('lattice-vault');
		const rec = await get(index, 'entries', row.vault);
		const backing = await get(index, 'meta', 'blobBacking');
		index.close();
		if (backing === 'indexeddb') {
			const blobs = await open('lattice-vault-blobs');
			const r = await get(blobs, 'blobs', rec.sha256);
			blobs.close();
			return r.blob ?? new Blob([r.data]);
		}
		const top = await navigator.storage.getDirectory();
		const shard = await (await (await top.getDirectoryHandle('lattice-vault')).getDirectoryHandle('blobs')).getDirectoryHandle(rec.sha256.slice(0, 2));
		return (await shard.getFileHandle(rec.sha256)).getFile();
	};
	const b64 = async (blob) => {
		const bytes = new Uint8Array(await blob.arrayBuffer());
		let s = '';
		for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
		return btoa(s);
	};
	try {
		await until("the Studio's first render", () => window.__latticeRenderMetrics, 150000);
		// 1. Open the Library the way this layout does (library-probe.js).
		const how = await until('a way into the Library', () => (button('Open Library') ? 'toolbar' : button('Menu') ? 'menu' : button('More controls') ? 'more-controls' : null));
		// The menu can open while the Studio is still settling and close on the next render (harness #1 on 6805f27 timed out
		// on the Library entry at a width four earlier runs passed): open it, wait for the entry, and open it again if the
		// entry has not shown (#32: wait for the signal, not a fixed time).
		const openMenu = async () => {
			if (how === 'menu') return button('Menu')?.click();
			const trigger = button('More controls');
			if (!trigger) return;
			trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }));
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
			if (trigger.getAttribute('aria-expanded') !== 'true') {
				trigger.focus();
				trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
			}
		};
		if (how === 'toolbar') button('Open Library').click();
		else {
			const entryNow = () => [...document.querySelectorAll('[role="dialog"][data-state="open"] button, [role="menuitem"]')].find((b) => live(b) && b.textContent.trim().startsWith('Library'));
			let entry = null;
			for (let attempt = 1; attempt <= 4 && !entry; attempt++) {
				await openMenu();
				entry = await until('the Library entry', entryNow, 8000).catch(() => null);
				if (!entry) result.steps.push({ name: `the Library entry did not show (attempt ${attempt}); opening the menu again`, pass: true, detail: '' });
			}
			if (!entry) throw new Error('timed out waiting for the Library entry after 4 openings');
			entry.click();
		}
		const input = await until("the Library's file input", () => document.querySelector('[data-testid="library-import-input"]'));
		step('the Library opens', true, `via ${how} at ${innerWidth}px`);

		// 2. Pick the two JPEGs, as the picker hands them over.
		const dt = new DataTransfer();
		for (const { name, b64: data } of images) {
			const bin = atob(data);
			const bytes = new Uint8Array(bin.length);
			for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
			dt.items.add(new File([bytes], name, { type: 'image/jpeg' }));
		}
		input.files = dt.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));

		// 3. The format dialog: the JPEG choice (the policy's path through the dialog), then Add.
		const nameOf = (d) => (d.getAttribute('aria-label') || document.getElementById(d.getAttribute('aria-labelledby') || '')?.textContent || '').trim();
		const dialog = await until('the Add photos dialog', () => [...document.querySelectorAll('[role="dialog"]')].find((d) => live(d) && /^Add \d+ photos?$/.test(nameOf(d))));
		const jpeg = await until('the JPEG choice', () => [...dialog.querySelectorAll('[role="radio"]')].find((r) => live(r) && /^JPEG\b/.test((r.getAttribute('aria-label') || r.textContent || '').trim())));
		jpeg.click();
		await until('the JPEG choice to be checked', () => jpeg.getAttribute('aria-checked') === 'true');
		const add = await until('the Add button', () => [...dialog.querySelectorAll('button')].find((b) => live(b) && /^Add photo/.test(b.textContent.trim()) && !b.disabled));
		add.click();
		step('the two JPEGs go in with the JPEG choice', true, images.map((i) => i.name).join(', '));

		// 4. Both land in the Library, and their stored bytes come back.
		const names = images.map((i) => i.name.replace(/\.jpe?g$/i, '').toLowerCase());
		const rows = await until(
			'both photos in the Library store',
			async () => {
				const db = await open('lattice-workbench');
				const all = await new Promise((res) => {
					const r = db.transaction('assets').objectStore('assets').index('kind').getAll('image');
					r.onsuccess = () => res(r.result);
					r.onerror = () => res([]);
				});
				db.close();
				return names.every((n) => all.some((row) => row.name === n)) ? all : null;
			},
			60000,
		);
		for (const n of names) {
			const row = rows.find((r) => r.name === n);
			const blob = await rowBlob(row);
			result.stored[n] = { mime: row.mime, original: !!row.original, bytes: blob.size, b64: await b64(blob) };
		}
		step('both photos are stored', true, names.map((n) => `${n}: ${result.stored[n].mime}, ${result.stored[n].bytes} B`).join('; '));

		// 5. TIMING (`big`, #4153's last raise): a slide-sized photo saved loose, imported alone with the JPEG choice, timed
		// from Add to stored; then ONE canvas encode of the same picture at 0.9, which is what the import cost before the
		// quality search (the old importer encoded once). Reported, never judged here (HARD RULE #32): run.mjs records both.
		if (big) {
			const bin = atob(big.b64);
			const bytes = new Uint8Array(bin.length);
			for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
			const file = new File([bytes], big.name, { type: 'image/jpeg' });
			const dt2 = new DataTransfer();
			dt2.items.add(file);
			input.files = dt2.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
			const dialog2 = await until('the Add photos dialog, again', () => [...document.querySelectorAll('[role="dialog"]')].find((d) => live(d) && /^Add 1 photo$/.test(nameOf(d))));
			const jpeg2 = await until('the JPEG choice, again', () => [...dialog2.querySelectorAll('[role="radio"]')].find((r) => live(r) && /^JPEG\b/.test((r.getAttribute('aria-label') || r.textContent || '').trim())));
			jpeg2.click();
			await until('the JPEG choice to be checked, again', () => jpeg2.getAttribute('aria-checked') === 'true');
			const add2 = await until('the Add button, again', () => [...dialog2.querySelectorAll('button')].find((b) => live(b) && /^Add photo/.test(b.textContent.trim()) && !b.disabled));
			const key = big.name.replace(/\.jpe?g$/i, '').toLowerCase();
			const t0 = performance.now();
			add2.click();
			const row = await until(
				'the big photo in the Library store',
				async () => {
					const db = await open('lattice-workbench');
					const all = await new Promise((res) => {
						const q = db.transaction('assets').objectStore('assets').index('kind').getAll('image');
						q.onsuccess = () => res(q.result);
						q.onerror = () => res([]);
					});
					db.close();
					return all.find((x) => x.name === key) || null;
				},
				120000,
			);
			const importMs = Math.round(performance.now() - t0);
			const blob = await rowBlob(row);
			result.stored[key] = { mime: row.mime, original: !!row.original, bytes: blob.size, b64: await b64(blob) };
			const bitmap = await createImageBitmap(file);
			const canvas = document.createElement('canvas');
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			canvas.getContext('2d').drawImage(bitmap, 0, 0);
			const e0 = performance.now();
			const one = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
			const oneEncodeMs = Math.round(performance.now() - e0);
			// The most the quality search adds where an engine's scale runs high: seven more encodes, at the settings a search
			// down from 0.9 visits (media-import.ts `encodeAtMostQuality`: 7 halvings of [0.01, 0.9]), timed together.
			let lo = 0.01;
			let hi = 0.9;
			const s0 = performance.now();
			for (let i = 0; i < 7; i++) {
				const mid = (lo + hi) / 2;
				await new Promise((res) => canvas.toBlob(res, 'image/jpeg', mid));
				if (i % 2) hi = mid;
				else lo = mid;
			}
			const searchMs = Math.round(performance.now() - s0);
			result.timing = { importMs, oneEncodeMs, searchMs, width: bitmap.width, height: bitmap.height, oneEncodeBytes: one ? one.size : 0 };
			step('the big photo imports, timed', true, `${bitmap.width}x${bitmap.height}: import ${importMs} ms; one encode at 0.9 ${oneEncodeMs} ms; seven more (the search's most) ${searchMs} ms`);
		}
		result.ok = true;
	} catch (e) {
		result.error = String(e.message || e);
	}
	return result;
}
