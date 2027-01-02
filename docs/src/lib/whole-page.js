// A PAGE THAT BROKE OFF HALFWAY SAYS SO, AND OFFERS RELOAD. When the connection drops while a page's HTML is coming in, nothing on it
// ever starts: its scripts are named at its end. And no browser says so. Chromium and WebKit leave the page "loading" for good, as if
// it were only slow; Firefox calls it parsed (measured over HTTP/1 and HTTP/2, 2026-12-31). So a page carries a mark after
// the last thing a person would miss, and one that lacks it and got nothing new for 8 s or more shows a line at its foot. The line leaves
// when the mark comes in after all. After it come only our diagnostics and a head start for the engine.
//
// WHY 8 s, and why five times as long as the page has taken so far when that is more: a browser shows nothing of a tag until it has all
// of it, and the Playground carries 87 of its 118 KB in one, 4.6 times what comes before it. So on a slow line a page that keeps coming
// can look still for that long.
//
// IT NEVER RELOADS BY ITSELF, on purpose. A page cannot tell a broken line from a slow one, so a second copy asked for in vain slows the
// first (measured, #4844). For the same reason the words are true of both, and say to wait first.
//
// SELF-CONTAINED on purpose: site/WholePage.astro inlines it with `Function.prototype.toString`, high in the head, where a page that
// breaks off has it already. The line needs no style sheet and no script file.

/** @param {Window & typeof globalThis} win */
export function installWholePage(win) {
	const doc = win.document;
	// In seconds: how long the page has been coming, and when something last came.
	let now = 0;
	let last = 0;
	let had;
	let line;
	const timer = win.setInterval(() => {
		now++;
		const mark = doc.getElementById('page-end');
		if (mark && (mark.className === 'alone' || doc.readyState !== 'loading')) {
			win.clearInterval(timer);
			return line?.remove();
		}
		if (line) return;
		// Any file that comes in counts too: the line is alive then, and may be busy with it.
		const has = doc.documentElement.textContent.length + win.performance.getEntriesByType('resource').length;
		if (has !== had) last = now;
		had = has;
		if (now - last < Math.max(8, 5 * last)) return;
		line = doc.createElement('div');
		line.setAttribute('role', 'alert');
		// The house look through the page's own tokens. Each carries cuoio's value, for a page whose style sheet never came.
		const dark = doc.documentElement.getAttribute('data-mode') === 'dark';
		const token = (name, light, night) => `var(--${name},${dark ? night : light})`;
		const bg = token('bg', '#FAF7F2', '#15110D');
		const ink = token('text-heading', '#1E1A15', '#FAF7F2');
		const edge = `1px solid ${token('border', '#8F887D', '#716454')}`;
		const accent = token('accent', '#7A5A10', '#C8A040');
		const side = (name) => `max(16px,env(safe-area-inset-${name}))`;
		line.style = `position:fixed;inset:auto 0 0;z-index:9999;display:flex;flex-wrap:wrap;gap:12px 8px;align-items:center;padding:12px ${side('right')} max(12px,env(safe-area-inset-bottom)) ${side('left')};background:${bg};color:${ink};border-top:${edge};font:500 14px/1.45 var(--font-body,Outfit,system-ui,sans-serif)`;
		doc.documentElement.append(line);
		const button = (name, look) => `<button style="font:inherit;min-height:44px;padding:0 16px;border-radius:6px;cursor:pointer;${look}">${name}</button>`;
		line.innerHTML = `<span style="margin-right:8px;text-wrap:balance">Part of this page is still missing. If nothing changes, reload it.</span> ${button('Reload', `background:${accent};color:${token('on-accent', '#FFFFFF', '#1E1A15')};border:1px solid ${accent}`)} ${button('Close', `background:${bg};color:${ink};border:${edge}`)}`;
		const [, reload, close] = line.children;
		reload.onclick = () => win.location.reload();
		// It lies over the foot of what did arrive. Once closed it stays away.
		close.onclick = () => line.remove();
	}, 1000);
}
