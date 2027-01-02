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
	let lift = 0;
	let room = 0;
	const root = doc.documentElement;
	// Keeps it off every button, asked again every second: the page may still be coming, and a phone turns. A page that scrolls gets room at its
	// end, so all of it can be scrolled clear. On one that doesn't, the card stands at the lowest place where no button is under it.
	// It writes only what changed, so a finger already on Reload finds the card as it was.
	const place = () => {
		const at = line.getBoundingClientRect();
		// A page pinched larger says it is less high than it is, and one whose bars have slid away the other way round.
		const scrolls = root.scrollHeight - room > Math.max(win.innerHeight, root.clientHeight) + 1;
		const end = scrolls ? Math.ceil(at.height + Number.parseFloat(win.getComputedStyle(line).bottom) + 12) : 0;
		if (end !== room) root.style.paddingBottom = end ? `${end}px` : '';
		room = end;
		let up = 0;
		if (!scrolls) {
			const buttons = [...doc.querySelectorAll('a[href],button,input,select,textarea')].filter((b) => !line.contains(b) && win.getComputedStyle(b).visibility === 'visible').map((b) => b.getBoundingClientRect());
			for (;;) {
				const bottom = at.bottom + lift - up;
				const tops = buttons.filter((b) => b.width && b.left < at.right && b.right > at.left && b.top < bottom && b.bottom > bottom - at.height).map((b) => b.top);
				if (!tops.length) break;
				const top = Math.min(...tops);
				// No free place: the foot is the least bad one.
				if (top - at.height < 33) {
					up = 0;
					break;
				}
				// 21: the edge of the bar a button stands in is 9 px above it, and the card keeps 12 px from that as from everything.
				up += bottom - top + 21;
			}
		}
		if (up !== lift) line.style.marginBottom = `${up}px`;
		lift = up;
	};
	const leave = () => {
		win.clearInterval(timer);
		line?.remove();
		root.style.paddingBottom = '';
	};
	const timer = win.setInterval(() => {
		now++;
		const mark = doc.getElementById('page-end');
		if (mark && (mark.className === 'alone' || doc.readyState !== 'loading')) {
			return leave();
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
		// The image shows nothing. Safari keeps the page before this one on the screen until the new one is whole, or has 200 letters or an
		// image of more than 32 by 32 px. A half Studio on a sideways iPhone has neither: this lets it, and the card, be seen.
		line.innerHTML = `<img alt="" style="position:absolute;width:1px;height:1px" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'/%3E"><span style="flex:1 1 7.5em;min-width:0;margin-right:8px;text-wrap:balance">Part of this page is missing. Reload if it stays that way.</span> <span style="display:flex;align-items:center;gap:8px">${button('Reload', `padding:0 16px;background:${accent};color:${token('on-accent', '#FFFFFF', '#1E1A15')};border:1px solid ${accent}`, 'Reload')}${button('Close', 'width:44px;padding:0;display:grid;place-items:center;background:none;border:0;color:inherit', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>')}</span>`;
		const [reload, close] = line.querySelectorAll('button');
		reload.onclick = () => win.location.reload();
		// It lies over the foot of what did arrive. Once closed it stays away.
		close.onclick = leave;
		place();
	}, 1000);
}
