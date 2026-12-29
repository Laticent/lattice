/**
 * THE JOURNEYS PROBE, run INSIDE the Studio page by WebDriver (run.mjs, PROBE=journeys) in Mobile Safari on an iPhone iOS
 * Simulator. Playwright's WebKit runs it locally first (probe.selftest.mjs). It is the iPhone half of the weekly device
 * pass (devices-weekly.yml): the core journeys in docs/e2e-live/journeys.ts that lose a person's work, the same
 * invariant as docs/e2e/typed-text-invariant.spec.ts ("text a person typed is never lost"), on the engine CI never runs.
 *
 *   feybonJourneysProbe()          J1 the Studio opens; J4 new deck, rename, switch, delete another deck; J7 import a
 *                                   deck and a picture. Leaves deck A open, its sentence saved.
 *   feybonJourneysPdf()            J8 the Studio builds a PDF (its own call: a simulator can take minutes).
 *   feybonJourneysFullStorage(r)   J5 full storage: the person is told and the typed text stays on screen.
 *   feybonJourneysSecondTab(a)     run.mjs opens a second WebDriver window on /studio/: it must show deck A's sentence,
 *                                   then types its own, which the first tab must show (J5 two tabs).
 *   feybonJourneysAfterReload(r)   after a real reload of the first tab: J2 both sentences survived in deck A, the
 *                                   deleted deck stayed gone, the imported deck stayed (J5 closed tab, J7).
 *
 * Every wait is on a signal (HARD RULE #32): the vault's hash of the open deck equals the editor's, a menu item exists,
 * a notice appears. Each function resolves to a plain JSON result. Plain browser JS: WebDriver's execute-script sends
 * source text, not a module.
 */
// biome-ignore-all lint/correctness/noUnusedVariables: globals for WebDriver's execute-script and Playwright's addScriptTag

function journeysKit(result) {
	// The shared basics (show-editor.js `feybonProbeBasics`): step, until, the inert-skeleton-proof `visible`, the editor text.
	const { step, sleep, until, visible, deckText, focusEnd } = feybonProbeBasics(result);
	const activeId = () => {
		try {
			return JSON.parse(localStorage.getItem('feybon-studio-active') ?? 'null')?.deckId;
		} catch {
			return undefined;
		}
	};
	const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
	/** Opens a database only if the Studio already made it: a bare `indexedDB.open` would create an empty one and alter what we measure. */
	const openExisting = async (name) => {
		const names = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
		if (!names.includes(name)) return null;
		return new Promise((res) => {
			const r = indexedDB.open(name);
			r.onsuccess = () => res(r.result);
			r.onerror = () => res(null);
		});
	};
	/** Every stored deck, `Decks/<id>.md` → SHA-256: the vault's live deck files, then any deck still in localStorage. */
	const storedDecks = async () => {
		const out = {};
		const db = await openExisting('feybon-vault');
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
			if (!k.startsWith('feybon-studio-src-')) continue;
			try {
				const text = JSON.parse(localStorage.getItem(k) ?? 'null');
				// A leftover localStorage copy counts only for a deck the vault does not hold: the vault is the store.
				const path = `Decks/${k.slice('feybon-studio-src-'.length)}.md`;
				if (typeof text === 'string' && !(path in out)) out[path] = await sha(text);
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
		const el = await focusEnd();
		const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
		// CodeMirror puts its own caret back when it takes the focus. On a loaded machine that came after `focusEnd`, and the
		// text went in at the start of the deck. So the editor itself is told where the caret is.
		if (!(el instanceof HTMLTextAreaElement)) view?.dispatch({ selection: { anchor: view.state.doc.length } });
		if (!(el instanceof HTMLTextAreaElement) && !getSelection().rangeCount && view) {
			// No caret to type at (a panel still holds the page): CodeMirror's own typed-input transaction, the change a key
			// press makes, at the end of the deck.
			view.dispatch({ changes: { from: view.state.doc.length, insert: text }, userEvent: 'input.type' });
		} else if (!document.execCommand('insertText', false, text)) el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
		await until(() => deckText().trimEnd().endsWith(text.trim().split('\n').pop()), 10000, 'the typed text at the end of the deck');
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
		// The menu opening is the signal; only a trigger that did not open on pointerdown gets the click (a second open
		// would toggle it shut).
		const opened = await until(() => s.getAttribute('aria-expanded') === 'true' || document.querySelector('[role="menu"]'), 2000, 'the menu').catch(() => null);
		if (!opened) s.click();
		return until(() => document.querySelector('[role="menu"]'), 5000, `the deck menu (switcher: ${s.outerHTML.slice(0, 160)})`);
	};
	const pick = async (re, what) => {
		await openSwitcher();
		(await until(() => menuItem(re), 5000, what)).click();
	};
	/** A notice the Studio raised, drawn as a toast or kept in the notice log. */
	// Drawn as a toast, or kept in the Studio's notice log once the probe has turned recording on (lib/notify.ts).
	const noticed = (re) =>
		re.test(document.body.innerText) ||
		[...document.querySelectorAll('[role="status"],[role="alert"],[data-sonner-toast]')].some((n) => re.test(n.textContent ?? '')) ||
		(globalThis.__feybonNotices ?? []).some((n) => re.test(String(n?.message ?? '')));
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
	return { step, sleep, until, visible, deckText, activeId, openExisting, storedDecks, saved, type, switcher, menuItem, closeMenu, openSwitcher, pick, noticed, newDeck, pickFiles, sha };
}

/** A 1×1 PNG, a picture any decoder accepts. */
const JOURNEY_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One probe half: a fresh result, the kit, and every throw turned into a failed result rather than a WebDriver error. */
async function journeysRun(body) {
	const result = { ok: false, steps: [], ua: navigator.userAgent, width: innerWidth };
	try {
		const extra = await body(journeysKit(result));
		result.ok = true;
		return { ...result, ...extra };
	} catch (e) {
		result.error = String(e?.message ?? e);
		return result;
	}
}

/** J4: two new decks; rename the second, switch back to the first, delete the second. The first must not change. */
async function journeysDecks(k, a, b) {
	a.id = await k.newDeck(a.title, `- ${a.said}`);
	k.step('J4 a new deck holds what was typed in it', k.deckText().includes(a.said));
	b.id = await k.newDeck(b.title, '- the deck to rename and delete');
	k.step('J4 a second new deck is a different deck', b.id !== a.id, `${a.id} vs ${b.id}`);
	// Rename turns the switcher into a field holding the old name, selected (DeckRenameField.tsx): type over it, Enter keeps it.
	await k.pick(/^Rename/, 'the Rename item');
	const field = await k.until(() => [...document.querySelectorAll('header [data-deck-rename]')].find(k.visible), 5000, 'the deck name field');
	k.step('J4 rename offers the name the deck has', field.value === b.title, field.value);
	field.focus();
	field.select();
	// As `type` does for the editor: WebKit's own insertText, or, where it is refused, the text and the event it would send.
	if (!document.execCommand('insertText', false, b.renamed) || field.value !== b.renamed) {
		field.setRangeText(b.renamed, 0, field.value.length, 'end');
		field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: b.renamed }));
	}
	await k.until(() => field.value === b.renamed, 5000, `the new name in the field (it holds "${field.value}")`);
	field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
	await k.until(() => (k.switcher()?.textContent ?? '').includes(b.renamed), 10000, 'the renamed title');
	// A rename is the deck's own text, so the store must hold it too, not only the bar.
	await k.saved('the renamed deck');
	k.step('J4 rename writes the new name into the deck', k.deckText().includes(b.renamed), k.deckText().slice(0, 120));
	k.step('J4 rename shows the new title in the switcher', true);
	await k.pick(new RegExp(escapeRe(a.title)), `the ${a.title} item`);
	await k.until(() => k.activeId() === a.id && k.deckText().includes(a.said), 15000, 'deck A to open with its sentence');
	k.step('J4 switching back opens deck A with its sentence', true);
	const before = await k.storedDecks();
	await k.openSwitcher();
	(await k.until(() => document.querySelector(`button[aria-label="Delete ${b.renamed}"]`), 5000, 'the delete button')).click();
	await k.until(() => k.noticed(/Deleted “|Deck deleted/), 10000, 'the delete notice');
	await k.closeMenu();
	const intact = (await k.storedDecks())[`Decks/${a.id}.md`] === before[`Decks/${a.id}.md`];
	k.step('J4 deleting another deck leaves the open deck as it was', intact && k.deckText().includes(a.said), intact ? '' : 'deck A changed in the store');
}

/** Open the Library the way this layout does (as library-probe.js does): its one import takes pictures. */
async function journeysOpenLibrary(k) {
	if (document.querySelector('[data-testid="library-import-input"]')) return;
	const btn = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)].find(k.visible);
	const how = await k.until(() => (btn('Open Library') ? 'toolbar' : btn('Menu') ? 'menu' : btn('More controls') ? 'more' : null), 15000, 'a way into the Library');
	if (how === 'toolbar') return btn('Open Library').click();
	if (how === 'menu') btn('Menu').click();
	else btn('More controls').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }));
	const entry = await k.until(() => [...document.querySelectorAll('[role="dialog"][data-state="open"] button, [role="menuitem"]')].find((x) => k.visible(x) && (x.textContent ?? '').trim().startsWith('Library')), 15000, 'the Library entry');
	entry.click();
}

/** J7: import a deck (it opens), go back to deck A, then import a picture into the Library. */
async function journeysImports(k, a, imported, stamp) {
	const deckInput = document.querySelector('[data-testid="deck-import-input"]');
	k.step('J7 the deck import input is there', !!deckInput);
	const was = k.activeId();
	k.pickFiles(deckInput, [new File([`# ${imported}\n\n- imported on the device\n`], 'journey.md', { type: 'text/markdown' })]);
	// The signal is the Studio's own: a new open deck named for the file's title. A phone may be on the preview pane, where
	// the editor is not mounted, so the switcher is read first and the editor only once it is shown again.
	await k.until(() => k.activeId() !== was && (k.switcher()?.textContent ?? '').includes(imported), 60000, `the imported deck to open (open: ${was}; the switcher reads "${(k.switcher()?.textContent ?? '').trim()}")`);
	await feybonShowDeckEditor();
	await k.until(() => k.deckText().includes(imported), 20000, 'the imported deck’s text in the editor');
	k.step('J7 an imported deck opens with its text', true);
	await k.pick(new RegExp(escapeRe(a.title)), `the ${a.title} item`);
	await k.until(() => k.activeId() === a.id, 15000, 'deck A again');
	await journeysOpenLibrary(k);
	const photoInput = await k.until(() => document.querySelector('[data-testid="library-import-input"]'), 30000, 'the Library import input');
	k.pickFiles(photoInput, [new File([JOURNEY_PNG], `journey-${stamp}.png`, { type: 'image/png' })]);
	// The Studio asks which format to keep ("Add 1 photo", photo-format.ts): keep the original, then add it.
	const ask = await k.until(() => [...document.querySelectorAll('[role="dialog"]')].find((d) => k.visible(d) && /^Add \d+ photos?/.test(d.getAttribute('aria-label') || d.querySelector('h2')?.textContent || '')), 20000, 'the photo format dialog');
	[...ask.querySelectorAll('[role="radio"]')].find((r) => (r.textContent ?? '').trim() === 'Keep original' || r.getAttribute('aria-label') === 'Keep original')?.click();
	(await k.until(() => [...ask.querySelectorAll('button')].find((x) => k.visible(x) && /^Add photo/.test(x.textContent?.trim() ?? '')), 5000, 'the Add photo button')).click();
	// The signal: the picture is a stored image in the Library's database (library-images.spec.ts `storedMedia`).
	const stored = async () => {
		const db = await k.openExisting('feybon-workbench');
		if (!db?.objectStoreNames.contains('assets')) {
			db?.close();
			return false;
		}
		return new Promise((res) => {
			const q = db.transaction('assets').objectStore('assets').getAll();
			q.onsuccess = () => {
				res(q.result.some((a) => a.kind === 'image' && String(a.name).includes(`journey-${stamp}`)));
				db.close();
			};
			q.onerror = () => res(false);
		});
	};
	await k.until(stored, 30000, 'the picture to be stored in the Library');
	k.step('J7 a picture imports into the Library', true);
	// Close the Library: on a phone it is a sheet over the Studio (the Menu's), and the next stage needs the bar.
	const sheet = () => [...document.querySelectorAll('[role="dialog"]')].find(k.visible);
	await k.until(() => {
		if (!sheet()) return true;
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
		return false;
	}, 15000, 'the Library sheet to close');
}

/** A visible button in the Share sheet whose text starts with `re`. */
const sheetButton = (k, re) => [...document.querySelectorAll('[role="dialog"] button')].find((x) => k.visible(x) && re.test(x.textContent ?? ''));

/**
 * J8: Share → PDF → Download PDF. iOS hands the file to the share sheet (download-ios.js), which WebDriver cannot drive,
 * so record what the page hands over (the file given to navigator.share, or the blob behind a download link).
 */
async function journeysPdf(k) {
	// Record what the Studio says from here (lib/notify.ts "Record mode": the log's presence is the switch), so a stalled
	// PDF names the notice it raised, a toast or not.
	globalThis.__feybonNotices ??= [];
	const handed = [];
	const saved = { share: navigator.share, canShare: navigator.canShare, createUrl: URL.createObjectURL };
	// defineProperty, not assignment: Safari keeps share and canShare on Navigator.prototype, and a plain assignment
	// to them can be dropped there.
	Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => void handed.push(...(d?.files ?? [])) });
	Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
	URL.createObjectURL = (blob) => {
		handed.push(blob);
		return saved.createUrl.call(URL, blob);
	};
	let sample;
	let pressed = false;
	try {
		(await k.until(() => [...document.querySelectorAll('button')].find((x) => k.visible(x) && (x.getAttribute('aria-label') === 'Share' || x.textContent?.trim() === 'Share')), 15000, 'the Share button')).click();
		(await k.until(() => sheetButton(k, /^PDF/), 15000, 'the PDF row')).click();
		(await k.until(() => sheetButton(k, /^Download PDF/), 15000, 'Download PDF')).click();
		// The build's own progress text, sampled, so a slow or stuck build shows where it stood (a simulator is slow).
		const trail = [];
		const t0 = Date.now();
		sample = setInterval(() => {
			const b = sheetButton(k, /PDF|Building|Preparing|Rendering/);
			const text = b?.textContent?.trim() ?? 'none';
			if (trail.at(-1)?.text !== text) trail.push({ text, s: Math.round((Date.now() - t0) / 1000) });
		}, 1000);
		const pdf = await k
			.until(() => {
				// When the tap no longer counts, the Studio offers its "Save" on the ready notice (download-ios.js
				// `offerBehindToast`). With recording on, the notice is a log entry: press its action as a tap would.
				if (!handed.length && !pressed) {
					const ready = (globalThis.__feybonNotices ?? []).find((n) => n.open && n.actions?.some((x) => /^(Save|Share|Open)( PDF)?$/.test(x)));
					const label = ready?.actions.find((x) => /^(Save|Share|Open)( PDF)?$/.test(x));
					if (ready && label) {
						pressed = true;
						ready.press?.(label);
					}
				}
				// The Studio's own failure notice ends the wait at once: a failed build hands nothing over, and a 5-minute wait
				// for it would spend the simulator job's 30-minute limit (run 49471234539 was cancelled that way).
				const failed = (globalThis.__feybonNotices ?? []).find((n) => /^PDF failed/.test(String(n?.message ?? '')));
				if (failed) throw new Error(`the Studio said "${failed.message}"`);
				return handed.find((f) => f.type === 'application/pdf' || /\.pdf$/.test(f.name ?? ''));
			}, 300000, 'the PDF to be handed over')
			.catch((e) => {
				// Name what the phone showed at the deadline, so a red device run says where the PDF went.
				const buttons = [...document.querySelectorAll('button')].filter(k.visible).map((x) => x.getAttribute('aria-label') || x.textContent?.trim()).filter(Boolean).slice(0, 25);
				const notes = [
					...(globalThis.__feybonNotices ?? []).map((n) => n?.message ?? JSON.stringify(n).slice(0, 120)),
					...[...document.querySelectorAll('[role="status"],[role="alert"],[data-sonner-toast]')].map((n) => n.textContent?.trim()).filter(Boolean),
				];
				throw new Error(`${e.message}; build text: ${trail.map((t) => `${t.s}s ${t.text}`).join(' → ')}; handed: ${handed.map((f) => `${f.type || '?'} ${f.name || ''} ${f.size}`).join(', ') || 'nothing'}; notices: ${notes.join(' | ') || 'none'}; buttons: ${buttons.join(' | ')}`);
			});
		const head = new TextDecoder().decode(new Uint8Array(await pdf.slice(0, 5).arrayBuffer()));
		k.step('J8 the Studio builds a PDF', head === '%PDF-', `${head} · ${pdf.size} bytes in ${Math.round((Date.now() - t0) / 1000)} s`);
	} finally {
		clearInterval(sample);
		delete navigator.share;
		delete navigator.canShare;
		URL.createObjectURL = saved.createUrl;
		// Close the sheet: Escape, which Radix hears on the document, then its Back control if it is still up.
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
		const up = () => [...document.querySelectorAll('[role="dialog"]')].some((d) => k.visible(d) && /Download PDF|All formats/.test(d.textContent ?? ''));
		if (up()) sheetButton(k, /Back to Deck/)?.click();
		await k.until(() => !up(), 10000, 'the Share sheet to close');
	}
}

/**
 * J5 full storage: the store's writes are refused, as a full disk refuses them (injected: no browser lets a page set its
 * quota). The person must be told, the typed text must stay on screen, and the stored copy must stay whole. Then room
 * again: the refused line goes and deck A saves, so the reload half starts from a saved deck.
 */
async function journeysFullStorage(k, a, stamp) {
	const kept = (await k.storedDecks())[`Decks/${a.id}.md`];
	const put = IDBObjectStore.prototype.put;
	const setItem = Storage.prototype.setItem;
	const full = () => {
		throw new DOMException('injected full disk', 'QuotaExceededError');
	};
	IDBObjectStore.prototype.put = function (...args) {
		return this.transaction.db.name === 'feybon-vault' ? full() : put.apply(this, args);
	};
	Storage.prototype.setItem = function (key, value) {
		return String(key).startsWith('feybon-studio-src-') ? full() : setItem.call(this, key, value);
	};
	const refused = `Typed while the disk was full ${stamp}.`;
	const line = `\n- ${refused} ${'more words '.repeat(25)}`;
	try {
		await k.type(line);
		await k.until(() => k.noticed(/storage is full/i), 30000, 'the "storage is full" notice');
		const whole = (await k.storedDecks())[`Decks/${a.id}.md`] === kept;
		k.step('J5 full storage: the person is told, the text stays on screen, the stored copy stays whole', k.deckText().includes(refused) && whole, whole ? '' : 'the stored copy changed');
	} finally {
		IDBObjectStore.prototype.put = put;
		Storage.prototype.setItem = setItem;
	}
	const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
	const at = view ? view.state.doc.toString().indexOf(line) : -1;
	// Only the refused line: cutting from it to the end once emptied the deck, when the line had gone in at the start.
	if (at >= 0) view.dispatch({ changes: { from: at, to: at + line.length } });
	k.step('J5 the refused line is out again, and the rest of deck A is still there', !k.deckText().includes(refused) && k.deckText().includes(a.said), k.deckText().slice(0, 200));
	await k.saved('deck A after storage came back');
}

/** The first half: J1, J4 and J7. Leaves deck A open, its sentence saved. */
function feybonJourneysProbe() {
	const stamp = Date.now().toString(36);
	const a = { title: `Journey A ${stamp}`, said: `Typed on the device ${stamp}.` };
	const b = { title: `Journey B ${stamp}`, renamed: `Journey B renamed ${stamp}` };
	const imported = `Imported journey ${stamp}`;
	return journeysRun(async (k) => {
		await feybonShowDeckEditor();
		k.step('J1 the Studio opens and shows the deck editor', true);
		await journeysDecks(k, a, b);
		await journeysImports(k, a, imported, stamp);
		return { deck: a, deleted: b.renamed, imported, stamp };
	});
}

/** J8, a WebDriver call of its own: a simulator can take minutes to build a PDF, and one call is capped at 360 s. */
function feybonJourneysPdf() {
	return journeysRun((k) => journeysPdf(k));
}

/** J5 full storage, its own call too. Leaves deck A open and saved for the second tab and the reload. */
function feybonJourneysFullStorage(run) {
	return journeysRun((k) => journeysFullStorage(k, run.deck, run.stamp));
}

/** The second tab (J5 two tabs): it opens on deck A, shows its sentence, and saves one of its own. */
function feybonJourneysSecondTab(a) {
	return journeysRun(async (k) => {
		await feybonShowDeckEditor();
		await k.until(() => k.activeId() === a.id && k.deckText().includes(a.said), 30000, 'the second tab to open deck A with its sentence');
		k.step('J5 a second tab opens the same deck with its text', true);
		const said = `Typed in the second tab ${Date.now().toString(36)}.`;
		await k.type(`\n- ${said}`);
		await k.saved('the second tab’s sentence');
		k.step('J5 the second tab saves what it typed', true);
		return { said };
	});
}

/**
 * Back in the first tab: it must show what the second tab saved before anyone reloads it, as
 * docs/e2e/typed-text-invariant.spec.ts waits too. A reload before that sync is a different, rarer case (a stale tab
 * saving over a newer save), recorded by studio-watch, not tested here.
 */
function feybonJourneysSeen(said) {
	return journeysRun(async (k) => {
		await k.until(() => k.deckText().includes(said), 30000, 'the first tab to show the second tab’s sentence');
		k.step('J5 the first tab shows what the second tab typed', true);
		await k.saved('deck A with both tabs’ text');
	});
}

/** After a real reload of the first tab: nothing typed was lost, the deleted deck stayed gone, the import stayed. */
function feybonJourneysAfterReload(run) {
	return journeysRun(async (k) => {
		await feybonShowDeckEditor();
		await k.until(() => k.activeId() === run.deck.id, 30000, 'deck A to reopen');
		k.step('J2 deck A reopens after the reload', true);
		k.step('J2 the sentence typed before the reload survived', k.deckText().includes(run.deck.said), k.deckText().slice(0, 200));
		if (run.second) k.step('J5 the second tab’s sentence survived too', await k.until(() => k.deckText().includes(run.second), 30000, 'the second tab’s sentence'));
		await k.openSwitcher();
		const items = [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent ?? '');
		await k.closeMenu();
		k.step('J4 the deleted deck stayed deleted', !items.some((t) => t.includes(run.deleted)), items.join(' | '));
		k.step('J7 the imported deck is still there', items.some((t) => t.includes(run.imported)), items.join(' | '));
	});
}
