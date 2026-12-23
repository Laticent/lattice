/**
 * The kit site's own script, on every page, a plain file with no build step (tools/build-ui-kit.mjs copies it). Everything
 * it wires works or stays out of the way without it: the list and its links are static, the drawer is a native popover,
 * and the switch, the filter and the copy buttons stay hidden until this runs.
 */
(() => {
	const root = document.documentElement;
	const $ = (sel) => document.querySelector(sel);
	/** Storage can be off (private mode): the page works, and forgets. */
	const store = (area, key, value) => {
		try {
			if (value === undefined) return window[area].getItem(key);
			window[area].setItem(key, value);
		} catch {}
		return null;
	};

	// ── The light/dark switch. The head script set `data-mode` before first paint; this keeps the reader's choice. ──
	const mode = $('[data-site-mode]');
	if (mode) {
		const sync = () => mode.setAttribute('aria-pressed', String(root.dataset.mode === 'dark'));
		mode.hidden = false;
		mode.addEventListener('click', () => {
			root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
			store('localStorage', 'lx-kit-mode', root.dataset.mode);
			sync();
		});
		sync();
		// A page the browser brings back from its cache takes the choice made since.
		window.addEventListener('pageshow', (e) => {
			const saved = store('localStorage', 'lx-kit-mode');
			if (e.persisted && saved) root.dataset.mode = saved;
			sync();
		});
	}

	// ── Copy buttons. Each copies the code in its own panel. ──
	for (const button of document.querySelectorAll('[data-demo-copy]')) {
		const panel = button.closest('[data-demo-panel]');
		const status = panel.querySelector('[data-demo-copy-status]');
		let timer;
		button.hidden = false;
		button.addEventListener('click', async () => {
			let said = 'Copied';
			try {
				await navigator.clipboard.writeText(panel.querySelector('[data-demo-code]').textContent);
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

	// ── The list of parts: a sidebar on a wide window, a drawer (popover) below it. ──
	const nav = $('#browse');
	const filter = $('[data-nav-filter]');
	if (!nav || !filter) return;
	const links = [...nav.querySelectorAll('[data-part]')];
	const groups = [...nav.querySelectorAll('[data-group]')];
	const count = $('[data-nav-count]');
	const none = $('[data-nav-none]');
	const opener = $('.browse-open');
	/** The drawer was opened with "/": there is a keyboard, so the field takes focus even on a touch screen. */
	let byKey = false;
	const isDrawer = () => nav.matches(':popover-open');

	const apply = () => {
		const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
		let shown = 0;
		for (const a of links) {
			// The words of a purpose match from their start, so "tab" finds tabs, never "suitable".
			const hit = words.every((w) => a.dataset.part.includes(w) || a.dataset.words.includes(` ${w}`));
			a.parentElement.hidden = !hit;
			if (hit) shown++;
		}
		for (const g of groups) g.hidden = !g.querySelector('li:not([hidden])');
		none.hidden = shown > 0;
		count.textContent = words.length ? `${shown} ${shown === 1 ? 'match' : 'matches'}` : '';
	};
	const visible = () => links.filter((a) => !a.parentElement.hidden);
	/** The match Enter opens: a name that starts with the words first, then the list's order. */
	const best = () => {
		const q = filter.value.trim().toLowerCase();
		const v = visible();
		return v.find((a) => a.dataset.part === q) ?? v.find((a) => a.dataset.part.startsWith(q)) ?? v.find((a) => a.dataset.part.includes(q)) ?? v[0];
	};

	filter.closest('[data-nav-search]').hidden = false;
	filter.addEventListener('input', apply);
	filter.addEventListener('keydown', (e) => {
		if (e.isComposing) return;
		if (e.key === 'Enter' && filter.value.trim()) best()?.click();
		else if (e.key === 'ArrowDown') {
			e.preventDefault();
			e.stopPropagation(); // the list's own arrow handler would step past the first match
			visible()[0]?.focus();
		} else if (e.key === 'Escape' && filter.value) {
			// The first Escape clears the words; in the drawer, the next one closes it.
			e.preventDefault();
			e.stopPropagation();
			filter.value = '';
			apply();
		}
	});
	nav.addEventListener('keydown', (e) => {
		const at = links.indexOf(document.activeElement);
		if (at < 0 || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
		e.preventDefault();
		const v = visible();
		const next = v[v.indexOf(links[at]) + (e.key === 'ArrowDown' ? 1 : -1)];
		if (next) next.focus();
		else if (e.key === 'ArrowUp') filter.focus();
	});

	// "/" goes to the filter from anywhere but a field, as in the kit's own use-shortcut rule for a bare key.
	document.addEventListener('keydown', (e) => {
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
		if (e.target.closest?.('input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]')) return;
		e.preventDefault();
		if (getComputedStyle(nav).display === 'none') {
			byKey = true;
			nav.showPopover();
		} else filter.focus();
	});

	// The list keeps its place from page to page, and always shows the page you are on.
	const here = nav.querySelector('[aria-current=page]');
	const reveal = () => {
		if (!here) return;
		const box = nav.getBoundingClientRect();
		const r = here.getBoundingClientRect();
		// The search field sticks to the list's top, so a row under it counts as hidden.
		if (r.height && (r.top < box.top + 72 || r.bottom > box.bottom - 24)) nav.scrollTop += r.top - box.top - nav.clientHeight / 2;
	};
	nav.scrollTop = Number(store('sessionStorage', 'lx-kit-nav')) || 0;
	reveal();
	window.addEventListener('pagehide', () => store('sessionStorage', 'lx-kit-nav', String(nav.scrollTop)));
	nav.addEventListener('toggle', () => {
		if (isDrawer()) {
			reveal();
			// Focus goes in by hand: from the button, Tab reaches the drawer in Chromium only. On a touch screen it goes to
			// the list, not the field, so no keyboard comes up over the list.
			(matchMedia('(pointer: coarse)').matches && !byKey ? nav : filter).focus({ preventScroll: true });
			byKey = false;
			return;
		}
		// And back to the button by hand: Safari does not focus a button on a click, so it has nothing to go back to.
		if (document.activeElement === document.body || nav.contains(document.activeElement)) opener.focus({ preventScroll: true });
		if (filter.value) {
			filter.value = '';
			apply();
		}
	});
	// Tab past either end leaves the drawer, so it closes: focus never sits on a page the drawer covers.
	nav.addEventListener('focusout', (e) => {
		if (isDrawer() && e.relatedTarget && !nav.contains(e.relatedTarget)) nav.hidePopover();
	});
	// A pick closes the drawer: a link to a place on this page would otherwise leave it open over that place.
	nav.addEventListener('click', (e) => {
		if (e.target.closest('a') && isDrawer()) nav.hidePopover();
	});
	// A drawer left open while the window grows would sit in the top layer over the sidebar's place.
	matchMedia('(min-width: 1024px)').addEventListener('change', (e) => {
		if (e.matches && isDrawer()) nav.hidePopover();
	});
})();
