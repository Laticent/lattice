/**
 * The kit site's own script, on every page, a plain file with no build step (tools/build-ui-kit.mjs copies it). The pages
 * work without it: "All parts" is a link to the home page, which lists every part, and what needs it stays hidden until
 * it runs. The live parts and the theme menu are the page's own bundle (mount.tsx).
 */
(() => {
	const root = document.documentElement;
	const $ = (sel) => document.querySelector(sel);
	const all = (sel, from = document) => [...from.querySelectorAll(sel)];
	/** Storage can be off (private mode): the page works, and forgets. */
	const store = (key, value) => {
		try {
			if (value === undefined) return localStorage.getItem(key);
			localStorage.setItem(key, value);
		} catch {}
		return null;
	};

	// ── Light and dark. The head script set `data-mode` before first paint; this keeps the reader's choice. ──
	const mode = $('[data-site-mode]');
	const showMode = () => mode?.setAttribute('aria-pressed', String(root.dataset.mode === 'dark'));
	if (mode) {
		mode.hidden = false;
		mode.addEventListener('click', () => {
			root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
			store('lx-kit-mode', root.dataset.mode);
			showMode();
		});
		showMode();
	}
	// A page the browser brings back from its cache takes the choices made since.
	window.addEventListener('pageshow', (e) => {
		if (!e.persisted) return;
		const [m, p] = [store('lx-kit-mode'), store('lx-kit-palette')];
		if (m) root.dataset.mode = m;
		if (p && p !== root.dataset.palette) location.reload(); // the theme menu shows the name it started with
		showMode();
	});

	// ── The "What it is made of" picture is a page in a frame: it wears this page's theme and mode. ──
	const frames = all('iframe[data-picture]');
	const dress = (frame) => {
		const inner = frame.contentDocument?.documentElement;
		if (!inner) return;
		for (const k of ['mode', 'palette']) {
			if (root.dataset[k]) inner.dataset[k] = root.dataset[k];
		}
	};
	for (const f of frames) f.addEventListener('load', () => dress(f));
	if (frames.length) new MutationObserver(() => frames.forEach(dress)).observe(root, { attributes: true, attributeFilter: ['data-mode', 'data-palette'] });

	// ── Copy buttons. Each copies the code in its own panel. ──
	for (const button of all('[data-copy]')) {
		const panel = button.closest('.code');
		const status = panel.querySelector('[role=status]');
		let timer;
		button.hidden = false;
		button.addEventListener('click', async () => {
			let said = 'Copied';
			try {
				await navigator.clipboard.writeText(panel.querySelector('pre code').textContent);
				button.dataset.copied = 'true';
			} catch {
				said = 'Copy failed: select the code and copy it';
			}
			status.textContent = said;
			clearTimeout(timer);
			timer = setTimeout(() => {
				delete button.dataset.copied;
				status.textContent = '';
			}, 2000);
		});
	}

	// ── Finding a part: by its name, its file's name, or what it is for. The same for the menu and the home page. ──
	const words = (s) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
	/** Every word typed starts some word of the part's (`data-words`), so "tab" finds Tabs, never "suitable". */
	const isHit = (el, typed) => typed.every((w) => el.dataset.words.includes(` ${w}`));
	/** Hides what does not match in `box`, and returns how many parts are left. */
	const filter = (box, query) => {
		const typed = words(query);
		const parts = all('[data-words]', box);
		for (const p of parts) p.hidden = !isHit(p, typed);
		for (const g of all('[data-group]', box)) {
			g.hidden = !g.querySelector('[data-words]:not([hidden])');
			g.classList.toggle('filtered', typed.length > 0);
		}
		const left = parts.filter((p) => !p.hidden).length;
		const none = box.querySelector('[data-none]');
		none.hidden = left > 0;
		none.querySelector('q').textContent = query.trim();
		return left;
	};
	/** The part Enter opens: a name that starts with what was typed, else the first one left. */
	const best = (box, query) => {
		// A tile's live part comes before its name and can hold links of its own.
		const left = all('[data-words]:not([hidden])', box).map((p) => p.querySelector('.cap a') ?? p.querySelector('a'));
		const q = query.trim().toLowerCase();
		return left.find((a) => a.textContent.trim().toLowerCase().startsWith(q)) ?? left[0];
	};
	const search = (input, box, after = () => {}) => {
		const status = box.querySelector('[data-count]');
		const run = () => {
			const left = filter(box, input.value);
			status.textContent = input.value.trim() ? `${left} ${left === 1 ? 'part' : 'parts'} found` : '';
			after(input.value.trim());
		};
		input.closest('[data-find]').hidden = false;
		input.addEventListener('input', run);
		input.addEventListener('keydown', (e) => {
			if (e.isComposing) return;
			if (e.key === 'Enter' && input.value.trim()) best(box, input.value)?.click();
			else if (e.key === 'Escape' && input.value) {
				// The first Escape clears the words; in the menu, the next one closes it.
				e.preventDefault();
				e.stopPropagation();
				input.value = '';
				run();
			}
		});
		if (input.value) run(); // a reload can bring the words back
		return run;
	};

	const home = $('[data-home]');
	const homeInput = home?.querySelector('[data-find] input');
	if (home) {
		const aside = all('[data-unfiltered]', home);
		search(homeInput, home, (q) => {
			for (const el of aside) el.hidden = q !== '';
		});
	}

	// ── All parts: the menu, from the header or the phone's bar. ──
	const menu = $('[data-menu]');
	const input = menu.querySelector('[data-find] input');
	const run = search(input, menu);
	const open = (byKey) => {
		menu.showModal();
		// On a touch screen the field would bring the keyboard up over the list.
		if (byKey || !matchMedia('(pointer: coarse)').matches) input.focus();
		else menu.querySelector('.body').focus();
		menu.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
	};
	for (const link of all('[data-open-menu]')) {
		link.setAttribute('role', 'button');
		link.setAttribute('aria-haspopup', 'dialog');
		link.addEventListener('click', (e) => {
			if (e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab still works
			e.preventDefault();
			open(e.detail === 0);
		});
		link.addEventListener('keydown', (e) => {
			if (e.key !== ' ') return;
			e.preventDefault();
			link.click();
		});
	}
	menu.addEventListener('click', (e) => {
		if (e.target === menu || e.target.closest('[data-close]') || e.target.closest('a')) menu.close();
	});
	menu.addEventListener('close', () => {
		if (!input.value) return;
		input.value = '';
		run();
	});

	// "/" goes to the search from anywhere but a field, as in the kit's own use-shortcut rule for a bare key.
	document.addEventListener('keydown', (e) => {
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
		if (e.target.closest?.('input,textarea,select,[contenteditable],dialog,[role=dialog],[role=menu],[role=listbox]')) return;
		e.preventDefault();
		if (homeInput) homeInput.focus();
		else open(true);
	});
})();
