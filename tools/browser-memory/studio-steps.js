// The Studio's steps for run.mjs. They run in the page, so they use only what a person at the screen could: its buttons,
// its fields and its editors. Phone and desktop widths both work.
window.__steps = (() => {
	const DIALOG = '[role=dialog]';
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const until = async (test, what, ms = 60_000) => {
		for (const end = performance.now() + ms; performance.now() < end; await sleep(200)) {
			const found = test();
			if (found) return found;
		}
		throw new Error(`timed out waiting for ${what}`);
	};
	const find = (selector, text) =>
		[...document.querySelectorAll(selector)].find((el) => !el.disabled && el.getClientRects().length && (!text || text.test((el.getAttribute('aria-label') || el.textContent).trim())));
	const press = async (selector, text, ms = 15_000) => {
		const el = await until(() => find(selector, text), `${selector} ${text ?? ''}`, ms);
		el.focus();
		const pointer = { bubbles: true, cancelable: true, pointerId: 1, button: 0, pointerType: 'mouse' };
		el.dispatchEvent(new PointerEvent('pointerdown', pointer));
		el.dispatchEvent(new PointerEvent('pointerup', pointer));
		el.click();
	};
	const closeDialogs = async () => {
		for (let i = 0; i < 6 && document.querySelector(DIALOG); i++) {
			(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
			await sleep(600);
		}
		if (document.querySelector(DIALOG)) throw new Error('a dialog stayed open');
	};
	/** The Preview tab exists at phone width only; wider, the preview is always on screen. */
	const showPreview = async () => {
		if (find('button', /^Preview$/)) await press('button', /^Preview$/);
		await sleep(1200);
	};
	const showCompose = async () => {
		await press('button', /^Compose . rich editor/);
		const editor = await until(() => document.querySelector('.ProseMirror p') && document.querySelector('.ProseMirror'), 'Compose');
		await sleep(1500);
		return editor;
	};
	/** What the preview's own document loaded: a run whose preview lacks its script or fonts did not measure the real Studio. */
	const previewLoaded = () => {
		const { contentWindow, contentDocument } = document.querySelector('[aria-label="Live deck preview"] iframe.live');
		const fonts = (status) => [...contentDocument.fonts].filter((font) => font.status === status).length;
		return `preview script ${'__feybonFontsReady' in contentWindow ? 'ran' : 'MISSING'}, fonts: ${fonts('loaded')} loaded, ${fonts('error')} failed`;
	};
	const deckName = () => document.querySelector('header [data-demo="deck-switcher"]')?.innerText.trim().split('\n')[0];

	// A finished download is counted, not saved: nobody is there to answer a save prompt.
	let downloads = 0;
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function () {
		if (this.hasAttribute('download')) downloads++;
		else click.call(this);
	};
	const exportAs = async (row, button) => {
		const before = downloads;
		const started = performance.now();
		await press('button', /^Share/);
		await press(`${DIALOG} button`, row);
		await press(`${DIALOG} button`, button);
		await until(() => downloads > before, 'the file', 9 * 60_000);
		const seconds = ((performance.now() - started) / 1000).toFixed(1);
		await closeDialogs();
		return `${seconds}s`;
	};

	return {
		async ready() {
			await until(() => document.querySelector('.ProseMirror p') || document.querySelector('[aria-label="Live deck preview"] iframe.live')?.contentDocument?.querySelector('.feybon section'), 'the first deck');
			await sleep(6000);
			return `${document.documentElement.getAttribute('data-device-tier')} device, ${innerWidth}x${innerHeight} at ${devicePixelRatio}x`;
		},
		/** Replace the deck: `deck=@path/to/deck.md`. */
		async deck(text) {
			await press('button', /^Markdown source/);
			const el = await until(() => document.querySelector('.cm-content'), 'the source editor');
			await sleep(800);
			const { view } = el.cmTile ?? el.cmView;
			view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
			await sleep(6000);
			await showPreview();
			await sleep(4000);
			return previewLoaded();
		},
		/** Open another deck and come back. */
		async decks() {
			const own = deckName();
			const pick = async (test) => {
				await press('header [data-demo="deck-switcher"]');
				await until(() => document.querySelectorAll('[role=menuitem]').length > 1, 'the deck list');
				await press('[role=menuitem]', test);
				await sleep(3000);
			};
			await pick(/Q3 Board/);
			if (deckName() === own) throw new Error('the deck did not change');
			await pick(new RegExp(own.replace(/[^\w ]/g, '.').slice(0, 16)));
			if (deckName() !== own) throw new Error('did not come back to the first deck');
		},
		/** Add a photo in Compose, each time after another paragraph: `photo=@path/to/photo.jpg`. */
		async photo(dataUrl) {
			const editor = await showCompose();
			const places = [...editor.querySelectorAll('.cs-slide p')].filter((p) => p.textContent.length > 20 && !p.closest('li, table, blockquote'));
			this.photos = (this.photos ?? 0) + 1;
			const place = places[this.photos % places.length];
			place.scrollIntoView();
			editor.focus();
			getSelection().selectAllChildren(place);
			getSelection().collapseToEnd();
			await sleep(500);
			await press('button', /^Insert$/);
			await sleep(700);
			await press(`[role=menuitem], [role=option], ${DIALOG} button, [data-slot=popover-content] button`, /^(Image|Photo)/);
			const input = await until(() => document.querySelector(`${DIALOG} input[type=file]`), 'the photo field');
			const files = new DataTransfer();
			files.items.add(new File([Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0))], `photo ${this.photos}.jpg`, { type: 'image/jpeg' }));
			input.files = files.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
			await press(`${DIALOG} button`, /^Add photo/, 30_000);
			await until(() => !document.querySelector(`${DIALOG} input[type=file]`), 'the photo to land', 40_000);
			await sleep(3000);
			await closeDialogs();
			await showPreview();
		},
		/** Type and delete a letter 30 times in Compose. */
		async type() {
			const editor = await showCompose();
			for (let i = 0; i < 30; i++) {
				editor.focus();
				document.execCommand('insertText', false, 'x');
				await sleep(250);
				document.execCommand('delete');
				await sleep(350);
			}
			await showPreview();
		},
		pdf: () => exportAs(/^PDF/, /^Download PDF/),
		pptx: () => exportAs(/^PowerPoint/, /^Download PowerPoint/),
		images: () => exportAs(/^Images/, /^Download images/),
	};
})();
