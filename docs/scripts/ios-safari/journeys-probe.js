/**
 * THE JOURNEYS PROBE, run INSIDE the Studio page by WebDriver (run.mjs, PROBE=journeys) in Mobile Safari on an iPhone iOS
 * Simulator. Playwright's WebKit runs it locally first (probe.selftest.mjs). It is the iPhone half of the weekly device
 * pass (devices-weekly.yml): the core journeys in docs/e2e-live/journeys.ts that lose a person's work, the same
 * invariant as docs/e2e/typed-text-invariant.spec.ts ("text a person typed is never lost"), on the engine CI never runs.
 *
 *   latticeJourneysProbe()          J1 the Studio opens; J4 new deck, rename, switch, delete another deck; J7 import a
 *                                   deck and a picture; J8 export a PDF; J5 full storage: the person is told and the
 *                                   typed text stays on screen. Leaves deck A open, its sentence saved.
 *   latticeJourneysSecondTab(a)     run.mjs opens a second WebDriver window on /studio/: it must show deck A's sentence,
 *                                   then types its own, which the first tab must show (J5 two tabs).
 *   latticeJourneysAfterReload(r)   after a real reload of the first tab: J2 both sentences survived in deck A, the
 *                                   deleted deck stayed gone, the imported deck stayed (J5 closed tab, J7).
 *
 * Every wait is on a signal (HARD RULE #32): the vault's hash of the open deck equals the editor's, a menu item exists,
 * a notice appears. Each function resolves to a plain JSON result. Plain browser JS: WebDriver's execute-script sends
 * source text, not a module.
 */
// biome-ignore-all lint/correctness/noUnusedVariables: globals for WebDriver's execute-script and Playwright's addScriptTag

function journeysKit(result) {
	const step = (name, pass, detail) => {
		result.steps.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
		if (!pass) throw new Error(`${name}: ${detail}`);
	};
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const until = async (fn, ms, what) => {
		const t0 = Date.now();
		for (;;) {
			const v = await fn();
			if (v) return v;
			if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
			await sleep(150);
		}
	};
	// Never inside an `inert` subtree: the pre-paint skeleton draws look-alike controls that do nothing.
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const deckText = () => {
		const e = document.querySelector('[aria-label="Deck source"]');
		if (e instanceof HTMLTextAreaElement) return e.value;
		const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
		return view ? view.state.doc.toString() : (e?.innerText ?? '');
	};
	const activeId = () => {
		try {
			return JSON.parse(localStorage.getItem('lattice-studio-active') ?? 'null')?.deckId;
		} catch {
			return undefined;
		}
	};
	const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
	/** Every stored deck, `Decks/<id>.md` → SHA-256: the vault's live deck files, then any deck still in localStorage. */
	const storedDecks = async () => {
		const out = {};
		const db = await new Promise((res) => {
			const r = indexedDB.open('lattice-vault');
			r.onsuccess = () => res(r.result);
			r.onerror = () => res(null);
		});
		if (db?.objectStoreNames.contains('entries')) {
			await new Promise((res) => {
				const q = db.transaction('entries').objectStore('entries').openCursor();
				q.onsuccess = () => {
					const c = q.result;
					if (!c) return res();
					const rec = c.value;
					if (/^Decks\/[^/]+\.md$/.test(String(c.key)) && !rec.deleted && rec.sha256) out[String(c.key)] = rec.sha256;
					c.continue();
				};
				q.onerror = () => res();
			});
		}
		db?.close();
		for (const k of Object.keys(localStorage)) {
			if (!k.startsWith('lattice-studio-src-')) continue;
			try {
				const text = JSON.parse(localStorage.getItem(k) ?? 'null');
				if (typeof text === 'string') out[`Decks/${k.slice('lattice-studio-src-'.length)}.md`] = await sha(text);
			} catch {
				/* not a deck text */
			}
		}
		return out;
	};
	/** The save signal: the store's copy of the open deck holds exactly what the editor shows. */
	const saved = async (what) => {
		await until(async () => {
			const id = activeId();
			return !!id && (await storedDecks())[`Decks/${id}.md`] === (await sha(deckText()));
		}, 30000, `the store to hold ${what}`);
	};
	/** Type at the end of the deck through the editor's own input path (WebKit's insertText, as a keyboard does). */
	const type = async (text) => {
		const el = await latticeShowDeckEditor();
		el.focus();
		if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length);
		else {
			const sel = getSelection();
			sel.selectAllChildren(el);
			if (sel.rangeCount) sel.collapseToEnd();
		}
		await sleep(50);
		const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
		if (!(el instanceof HTMLTextAreaElement) && !getSelection().rangeCount && view) {
			// No caret to type at (a panel still holds the page): CodeMirror's own typed-input transaction, the change a key
			// press makes, at the end of the deck.
			view.dispatch({ changes: { from: view.state.doc.length, insert: text }, userEvent: 'input.type' });
		} else if (!document.execCommand('insertText', false, text)) el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
		await until(() => deckText().includes(text.trim().split('\n').pop()), 10000, 'the typed text in the editor');
	};
	const switcher = () => [...document.querySelectorAll('header [data-demo="deck-switcher"]')].find(visible);
	const menuItem = (re) => [...document.querySelectorAll('[role="menuitem"]')].find((m) => visible(m) && re.test(m.textContent ?? ''));
	const closeMenu = async () => {
		if (!document.querySelector('[role="menu"]')) return;
		document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await until(() => !document.querySelector('[role="menu"]'), 5000, 'the menu to close');
	};
	const openSwitcher = async () => {
		const s = await until(switcher, 30000, 'the deck switcher');
		// A Radix menu trigger opens on a primary pointerdown (a mouse's) or on a click (a touch's); send both kinds.
		s.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
		await sleep(150);
		if (!document.querySelector('[role="menu"]')) s.click();
		return until(() => document.querySelector('[role="menu"]'), 5000, `the deck menu (switcher: ${s.outerHTML.slice(0, 160)})`);
	};
	const pick = async (re, what) => {
		await openSwitcher();
		(await until(() => menuItem(re), 5000, what)).click();
	};
	/** A notice the Studio raised, drawn as a toast or kept in the notice log. */
	const noticed = (re) => re.test(document.body.innerText) || [...document.querySelectorAll('[role="status"],[role="alert"],[data-sonner-toast]')].some((n) => re.test(n.textContent ?? ''));
	const newDeck = async (title, body) => {
		const before = activeId();
		await pick(/^New deck/, 'the New deck item');
		await until(() => activeId() && activeId() !== before, 15000, 'a new deck to open');
		await type(`# ${title}\n\n${body}`);
		await saved(title);
		return activeId();
	};
	/** Put `files` into a hidden file input as a person's pick would, without the native picker. */
	const pickFiles = (input, files) => {
		const dt = new DataTransfer();
		for (const f of files) dt.items.add(f);
		input.files = dt.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));
	};
	return { step, sleep, until, visible, deckText, activeId, storedDecks, saved, type, switcher, menuItem, closeMenu, openSwitcher, pick, noticed, newDeck, pickFiles, sha };
}

/** A 1×1 PNG, a picture any decoder accepts. */
const JOURNEY_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

async function latticeJourneysProbe() {
	const result = { ok: false, steps: [], ua: navigator.userAgent, width: innerWidth };
	const k = journeysKit(result);
	const stamp = Date.now().toString(36);
	const a = { title: `Journey A ${stamp}`, said: `Typed on the device ${stamp}.` };
	const b = { title: `Journey B ${stamp}`, renamed: `Journey B renamed ${stamp}` };
	const imported = `Imported journey ${stamp}`;
	try {
		await latticeShowDeckEditor();
		k.step('J1 the Studio opens and shows the deck editor', true);

		a.id = await k.newDeck(a.title, `- ${a.said}`);
		k.step('J4 a new deck holds what was typed in it', k.deckText().includes(a.said));
		b.id = await k.newDeck(b.title, '- the deck to rename and delete');
		k.step('J4 a second new deck is a different deck', b.id !== a.id, `${a.id} vs ${b.id}`);

		// Rename asks through window.prompt, which WebDriver cannot answer from inside the page: answer it here.
		const prompt = window.prompt;
		window.prompt = () => b.renamed;
		try {
			await k.pick(/^Rename/, 'the Rename item');
			await k.until(() => (k.switcher()?.textContent ?? '').includes(b.renamed), 10000, 'the renamed title');
		} finally {
			window.prompt = prompt;
		}
		k.step('J4 rename shows the new title in the switcher', true);

		await k.pick(new RegExp(a.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `the ${a.title} item`);
		await k.until(() => k.activeId() === a.id && k.deckText().includes(a.said), 15000, 'deck A to open with its sentence');
		k.step('J4 switching back opens deck A with its sentence', true);

		const before = await k.storedDecks();
		await k.openSwitcher();
		const trash = await k.until(() => [...document.querySelectorAll(`button[aria-label="Delete ${b.renamed}"]`)][0], 5000, 'the delete button');
		trash.click();
		await k.until(() => k.noticed(/Deleted “|Deck deleted/), 10000, 'the delete notice');
		await k.closeMenu();
		const now = await k.storedDecks();
		const aIntact = now[`Decks/${a.id}.md`] === before[`Decks/${a.id}.md`];
		k.step('J4 deleting another deck leaves the open deck as it was', aIntact && k.deckText().includes(a.said), aIntact ? '' : 'deck A changed in the store');

		const deckInput = document.querySelector('[data-testid="deck-import-input"]');
		k.step('J7 the deck import input is there', !!deckInput);
		k.pickFiles(deckInput, [new File([`# ${imported}\n\n- imported on the device\n`], 'journey.md', { type: 'text/markdown' })]);
		await k.until(() => k.deckText().includes(imported), 20000, 'the imported deck to open');
		k.step('J7 an imported deck opens with its text', true);
		await k.pick(new RegExp(a.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `the ${a.title} item`);
		await k.until(() => k.activeId() === a.id, 15000, 'deck A again');

		// The Library's one import takes pictures. Open the Library the way this layout does (as library-probe.js does).
		const btn = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)].find(k.visible);
		if (!document.querySelector('[data-testid="library-import-input"]')) {
			const how = await k.until(() => (btn('Open Library') ? 'toolbar' : btn('Menu') ? 'menu' : btn('More controls') ? 'more' : null), 15000, 'a way into the Library');
			if (how === 'toolbar') btn('Open Library').click();
			else if (how === 'menu') btn('Menu').click();
			else btn('More controls').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }));
			if (how !== 'toolbar') {
				const entry = await k.until(() => [...document.querySelectorAll('[role="dialog"][data-state="open"] button, [role="menuitem"]')].find((x) => k.visible(x) && (x.textContent ?? '').trim().startsWith('Library')), 15000, 'the Library entry');
				entry.click();
			}
		}
		const photoInput = await k.until(() => document.querySelector('[data-testid="library-import-input"]'), 30000, 'the Library import input');
		k.pickFiles(photoInput, [new File([JOURNEY_PNG], `journey-${stamp}.png`, { type: 'image/png' })]);
		await k.until(() => k.noticed(new RegExp(`journey-${stamp}|Imported|Added`)), 20000, 'the picture to arrive');
		k.step('J7 a picture imports', true);

		// J8: the PDF the Studio builds. iOS hands it to the share sheet (download-ios.js), which WebDriver cannot drive,
		// so record what the page hands over: the file passed to navigator.share or the blob behind the download link.
		const handed = [];
		const share = navigator.share;
		const canShare = navigator.canShare;
		const createUrl = URL.createObjectURL;
		navigator.share = async (d) => {
			for (const f of d?.files ?? []) handed.push(f);
		};
		navigator.canShare = () => true;
		URL.createObjectURL = (blob) => {
			handed.push(blob);
			return createUrl.call(URL, blob);
		};
		try {
			const shareBtn = await k.until(() => [...document.querySelectorAll('button')].find((x) => k.visible(x) && (x.getAttribute('aria-label') === 'Share' || x.textContent?.trim() === 'Share')), 15000, 'the Share button');
			shareBtn.click();
			const row = await k.until(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => k.visible(x) && /^PDF/.test(x.textContent ?? '')), 15000, 'the PDF row');
			row.click();
			const go = await k.until(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => k.visible(x) && /^Download PDF/.test(x.textContent ?? '')), 15000, 'Download PDF');
			go.click();
			// iOS needs a second tap to hand the built file over (PrintOptionsPanel "iOS tap 2"): press it when it shows.
			const pdf = await k.until(async () => {
				// The "Save" the Studio offers when the tap no longer counts (download-ios.js `offerBehindToast`), wherever it is drawn.
				const again = [...document.querySelectorAll('button')].find((x) => k.visible(x) && /^(Save|Share|Open)( PDF)?$/.test(x.textContent?.trim() ?? ''));
				if (again && !handed.length) again.click();
				return handed.find((f) => f.type === 'application/pdf' || /\.pdf$/.test(f.name ?? ''));
			}, 120000, `the PDF to be handed over (handed: ${handed.map((f) => f.type || f.name).join(',') || 'nothing'}; buttons: ${[...document.querySelectorAll('button')].filter(k.visible).map((x) => x.textContent?.trim()).filter(Boolean).slice(-12).join(' | ')})`);
			const head = new TextDecoder().decode(new Uint8Array(await pdf.slice(0, 5).arrayBuffer()));
			k.step('J8 the Studio builds a PDF', head === '%PDF-', `${head} · ${pdf.size} bytes`);
		} finally {
			navigator.share = share;
			navigator.canShare = canShare;
			URL.createObjectURL = createUrl;
			// Close the Share sheet: Escape, which Radix hears on the document (a phone has no key, but the sheet's own
			// dismissal is not what this probe tests), then its Back control if the sheet is still up.
			document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
			const sheetUp = () => [...document.querySelectorAll('[role="dialog"]')].some((d) => k.visible(d) && /Download PDF|All formats/.test(d.textContent ?? ''));
			if (sheetUp()) [...document.querySelectorAll('[role="dialog"] button')].find((x) => k.visible(x) && /Back to Deck/.test(x.getAttribute('aria-label') || x.textContent || ''))?.click();
			await k.until(() => !sheetUp(), 10000, 'the Share sheet to close');
		}

		// J5 full storage: the vault's writes are refused, as a full disk refuses them (injected: no browser lets a page set its
		// quota). The person must be told, the typed text must stay on screen, and the stored copy must stay whole.
		const kept = (await k.storedDecks())[`Decks/${a.id}.md`];
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (...args) {
			if (this.transaction.db.name === 'lattice-vault') throw new DOMException('injected full disk', 'QuotaExceededError');
			return put.apply(this, args);
		};
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (String(key).startsWith('lattice-studio-src-')) throw new DOMException('injected full disk', 'QuotaExceededError');
			return setItem.call(this, key, value);
		};
		const refused = `Typed while the disk was full ${stamp}.`;
		try {
			await k.type(`\n- ${refused} ${'more words '.repeat(25)}`);
			await k.until(() => k.noticed(/storage is full/i), 30000, 'the "storage is full" notice');
			const whole = (await k.storedDecks())[`Decks/${a.id}.md`] === kept;
			k.step('J5 full storage: the person is told, the text stays on screen, the stored copy stays whole', k.deckText().includes(refused) && whole, whole ? '' : 'the stored copy changed');
		} finally {
			IDBObjectStore.prototype.put = put;
			Storage.prototype.setItem = setItem;
		}
		// Room again: take the refused line out and let the deck save, so the reload half starts from a saved deck A.
		const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
		if (view) {
			const text = view.state.doc.toString();
			const at = text.indexOf(`\n- ${refused}`);
			if (at >= 0) view.dispatch({ changes: { from: at, to: text.length } });
		}
		await k.saved('deck A after storage came back');
		result.ok = true;
		return { ...result, deck: a, deleted: b.renamed, imported };
	} catch (e) {
		result.error = String(e?.message ?? e);
		return result;
	}
}

/** The second tab (J5 two tabs): it opens on deck A, shows its sentence, and types one of its own. */
async function latticeJourneysSecondTab(a) {
	const result = { ok: false, steps: [], ua: navigator.userAgent, width: innerWidth };
	const k = journeysKit(result);
	try {
		await latticeShowDeckEditor();
		await k.until(() => k.activeId() === a.id && k.deckText().includes(a.said), 30000, 'the second tab to open deck A with its sentence');
		k.step('J5 a second tab opens the same deck with its text', true);
		const said = `Typed in the second tab ${Date.now().toString(36)}.`;
		await k.type(`\n- ${said}`);
		await k.saved('the second tab’s sentence');
		k.step('J5 the second tab saves what it typed', true);
		result.ok = true;
		return { ...result, said };
	} catch (e) {
		result.error = String(e?.message ?? e);
		return result;
	}
}

/** After a real reload of the first tab: nothing typed was lost, the deleted deck stayed gone, the import stayed. */
async function latticeJourneysAfterReload(run) {
	const result = { ok: false, steps: [], ua: navigator.userAgent, width: innerWidth };
	const k = journeysKit(result);
	try {
		await latticeShowDeckEditor();
		await k.until(() => k.activeId() === run.deck.id, 30000, 'deck A to reopen');
		k.step('J2 deck A reopens after the reload', true);
		k.step('J2 the sentence typed before the reload survived', k.deckText().includes(run.deck.said));
		if (run.second) k.step('J5 the second tab’s sentence survived too', await k.until(() => k.deckText().includes(run.second), 30000, 'the second tab’s sentence'));
		await k.openSwitcher();
		const items = [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent ?? '');
		await k.closeMenu();
		k.step('J4 the deleted deck stayed deleted', !items.some((t) => t.includes(run.deleted)), items.join(' | '));
		k.step('J7 the imported deck is still there', items.some((t) => t.includes(run.imported)), items.join(' | '));
		result.ok = true;
		return result;
	} catch (e) {
		result.error = String(e?.message ?? e);
		return result;
	}
}
