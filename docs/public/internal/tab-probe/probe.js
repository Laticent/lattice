// Which per-tab carriers does Safari bring back when it restores tabs after being killed?
// Internal probe for #4381. No network, no fingerprinting APIs.
(() => {
	const KEY = 'lattice-tab-probe';
	const LIST = 'lattice-tab-probe-list';
	const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
	const safe = (f) => {
		try {
			return f();
		} catch (e) {
			return `ERROR ${e.name}`;
		}
	};
	const url = new URL(location.href);
	const seen = {
		'window.name': safe(() => window.name || ''),
		'history.state': safe(() => history.state?.[KEY] || ''),
		sessionStorage: safe(() => sessionStorage.getItem(KEY) || ''),
		'URL ?t=': url.searchParams.get('t') || '',
	};
	const found = Object.values(seen).find((v) => v && !v.startsWith('ERROR'));
	const fresh = !found;
	const label = found || [...crypto.getRandomValues(new Uint8Array(4))].map((n) => ALPHABET[n % ALPHABET.length]).join('');

	// Write every carrier now, so the next load can tell which ones survived.
	safe(() => {
		window.name = label;
	});
	safe(() => sessionStorage.setItem(KEY, label));
	url.searchParams.set('t', label);
	safe(() => history.replaceState({ [KEY]: label }, '', url.pathname + url.search + url.hash));
	const list = safe(() => {
		const l = JSON.parse(localStorage.getItem(LIST) || '[]');
		if (!l.includes(label)) l.push(label);
		localStorage.setItem(LIST, JSON.stringify(l.slice(-20)));
		return l.join(', ');
	});

	document.getElementById('label').textContent = label;
	const ul = document.getElementById('carriers');
	const line = (t) => {
		const li = document.createElement('li');
		li.textContent = t;
		ul.appendChild(li);
	};
	line(`this load: ${fresh ? 'NEW label (no carrier had one)' : 'label found'}`);
	for (const [name, value] of Object.entries(seen)) line(`${name}: ${value || 'EMPTY'}`);
	line(`localStorage list: ${list}`);
	line(`loaded at: ${new Date().toLocaleTimeString()}`);
})();
