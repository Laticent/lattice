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
// first (measured, #4844). For the same reason the words are true of both: it may come yet, so reload if it stays that way.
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
	// The lowest place where it lies on no button. What is under it on a page that can still scroll comes out by scrolling. Asked again
	// every second: the page may still be coming, and a phone turns.
	const place = () => {
		line.style.marginBottom = '0px';
		// A page pinched larger says it is less high than it is, and one whose bars have slid away the other way round.
		const root = doc.documentElement;
		if (win.scrollY + Math.max(win.innerHeight, root.clientHeight) < root.scrollHeight - 1) return;
		const buttons = [...doc.querySelectorAll('a[href],button,input,select,textarea')].filter((b) => !line.contains(b) && win.getComputedStyle(b).visibility === 'visible').map((b) => b.getBoundingClientRect());
		let up = 0;
		// Counted, so no page can hold it here for good.
		for (let tries = 0; tries < 20; tries++) {
			const at = line.getBoundingClientRect();
			const under = buttons.filter((b) => b.width && b.left < at.right && b.right > at.left && b.top < at.bottom && b.bottom > at.top);
			if (!under.length) return;
			const top = Math.min(...under.map((b) => b.top));
			if (top - at.height < 33) break;
			// By how far it is from there, so it holds whatever height a pinched page reports.
			// 21: the edge of the bar a button stands in is 9 px above it, and the card keeps 12 px from that as from everything.
			up += at.bottom - top + 21;
			line.style.marginBottom = `${up}px`;
		}
		// No free place: the foot is the least bad one.
		line.style.marginBottom = '0px';
	};
	const timer = win.setInterval(() => {
		now++;
		const mark = doc.getElementById('page-end');
		if (mark && (mark.className === 'alone' || doc.readyState !== 'loading')) {
			win.clearInterval(timer);
			return line?.remove();
		}
		if (line) return place();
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
		const accent = token('accent', '#7A5A10', '#C8A040');
		const edge = (name) => `max(12px,env(safe-area-inset-${name}))`;
		line.style = `position:fixed;bottom:${edge('bottom')};left:${edge('left')};right:${edge('right')};z-index:9999;box-sizing:border-box;width:fit-content;margin:0 auto;display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;padding:8px 8px 8px 16px;border:1px solid ${token('border', '#8F887D', '#716454')};border-radius:12px;box-shadow:0 10px 15px -3px rgb(0 0 0/.1),0 4px 6px -4px rgb(0 0 0/.1);background:${bg};color:${ink};font:500 .875rem/1.4 var(--font-body,Outfit,system-ui,sans-serif)`;
		doc.documentElement.append(line);
		const button = (name, look, inside) => `<button aria-label="${name}" style="font:inherit;box-sizing:border-box;min-height:44px;border-radius:6px;cursor:pointer;${look}">${inside}</button>`;
		line.innerHTML = `<span style="flex:1 1 7.5em;min-width:0;margin-right:8px;text-wrap:balance">Part of this page is missing. Reload if it stays that way.</span> <span style="display:flex;align-items:center;gap:8px">${button('Reload', `padding:0 16px;background:${accent};color:${token('on-accent', '#FFFFFF', '#1E1A15')};border:1px solid ${accent}`, 'Reload')}${button('Close', 'width:44px;padding:0;display:grid;place-items:center;background:none;border:0;color:inherit', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>')}</span>`;
		const [reload, close] = line.querySelectorAll('button');
		reload.onclick = () => win.location.reload();
		// It lies over the foot of what did arrive. Once closed it stays away.
		close.onclick = () => {
			line.remove();
			win.clearInterval(timer);
		};
		place();
	}, 1000);
}
