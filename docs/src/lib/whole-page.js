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
	let room;
	let end = 0;
	const root = doc.documentElement;
	// Keeps it off every button, asked again every second: the page may still be coming, and a phone turns. It stands at the lowest place where
	// no button is under it. A page that scrolls, or has no such place, gets room at its end instead, so all of it can be scrolled clear.
	// It writes only what changed, so a finger already on Reload finds the card as it was.
	const place = () => {
		// A page cut off in its head has no body yet, and no button the card could lie on.
		if (!doc.body) return;
		// Pinched larger, or moved up by its keyboard, iPhone Safari counts every height from the part in view, and how far the page is scrolled
		// can't be told from that. A page that has its room keeps it until then. One without has nothing to scroll.
		const part = win.visualViewport?.scale > 1 || win.visualViewport?.offsetTop > 0;
		if (part && end) return;
		const at = line.getBoundingClientRect();
		const gone = -root.getBoundingClientRect().top;
		const scrolled = part ? 0 : gone;
		// A page pinched larger says it is less high than it is, and one whose bars have slid away the other way round.
		const view = Math.max(win.innerHeight, root.clientHeight);
		// How long the page is without the room: asked of the body, which doesn't hold it.
		const long = Math.max(view, Math.ceil(doc.body.getBoundingClientRect().top + gone + doc.body.scrollHeight));
		let full = long > view + 1;
		let up = 0;
		if (!full) {
			const buttons = [...doc.querySelectorAll('a[href],button,input,select,textarea')].filter((b) => !line.contains(b) && win.getComputedStyle(b).visibility === 'visible').map((b) => b.getBoundingClientRect());
			for (;;) {
				const bottom = at.bottom + lift - up;
				// Where they stand when nothing is scrolled, so scrolling through the room doesn't take it away again.
				const tops = buttons.filter((b) => b.width && b.left < at.right && b.right > at.left && b.top + scrolled < bottom && b.bottom + scrolled > bottom - at.height).map((b) => b.top + scrolled);
				if (!tops.length) break;
				const top = Math.min(...tops);
				if (top - at.height < 33) {
					full = true;
					up = 0;
					break;
				}
				// 21: the edge of the bar a button stands in is 9 px above it, and the card keeps 12 px from that as from everything.
				up += bottom - top + 21;
			}
		}
		if (up !== lift) line.style.marginBottom = `${up}px`;
		lift = up;
		const to = full ? long + Math.ceil(at.height + Number.parseFloat(win.getComputedStyle(line).bottom) + 12) : 0;
		if (to === end) return;
		end = to;
		// A point that far down, not padding: a page of a fixed height would swallow part of that.
		room ??= root.appendChild(doc.createElement('div'));
		room.style = `position:absolute;top:${Math.max(0, end - 1)}px;left:0;width:1px;height:1px;visibility:hidden`;
	};
	const leave = () => {
		win.clearInterval(timer);
		line?.remove();
		room?.remove();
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
		// The svg shows nothing. Safari keeps the page before this one on the screen until the new one is whole, or has 200 letters or more than 32 by
		// 32 px of pictures. A half Studio on a sideways iPhone has neither. It counts an svg as soon as it is added; an <img> only once it is
		// decoded, and then it waits for the next layout, which may never come.
		line.innerHTML = `<svg width="64" height="64" aria-hidden="true" style="position:absolute;pointer-events:none"></svg><span style="flex:1 1 7.5em;min-width:0;margin-right:8px;text-wrap:balance">Part of this page is missing. Reload if it stays that way.</span> <span style="display:flex;align-items:center;gap:8px">${button('Reload', `padding:0 16px;background:${accent};color:${token('on-accent', '#FFFFFF', '#1E1A15')};border:1px solid ${accent}`, 'Reload')}${button('Close', 'width:44px;padding:0;display:grid;place-items:center;background:none;border:0;color:inherit', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>')}</span>`;
		const [reload, close] = line.querySelectorAll('button');
		reload.onclick = () => win.location.reload();
		// It lies over the foot of what did arrive. Once closed it stays away.
		close.onclick = leave;
		place();
	}, 1000);
}
