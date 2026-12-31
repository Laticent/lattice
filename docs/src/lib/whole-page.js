// A PAGE THAT BROKE OFF HALFWAY COMES BACK BY ITSELF. When the connection drops while a page's HTML is coming in, nothing on it
// ever starts: its scripts are named at its end. And no browser says so. Chromium and WebKit leave the page "loading" for good, as if
// it were only slow; Firefox calls it parsed (measured over HTTP/1 and HTTP/2, 2026-12-31). So a page carries a mark at its very end,
// and one that lacks it and got nothing new for 8 s or more asks for a second copy of itself. Then:
//   - the first copy came to its end meanwhile: nothing happens. A slow server holds back both, and the first is ahead.
//   - the second copy is whole and the first still is not: the page opens it. A browser that keeps files only asks the server whether
//     its copy is current; one that keeps none (private browsing in WebKit) loads it once more.
//   - the second copy breaks off too: a line at the foot of the page says so and offers Reload. It also comes when neither copy has
//     moved 30 s after the second was asked for; until then a slow server is left alone.
//
// WHY 8 s: a phone that changes from Wi-Fi to mobile is quiet for a few seconds. If its page then comes in after all, the first case
// holds, whatever the number; if the old connection is gone, the page really is broken off. And why five times as long as the page has
// taken so far, when that is more: a browser shows nothing of a tag until it has all of it, and the Playground carries 87 of its 118 KB
// in one, 4.6 times what comes before it. So on a slow line a page that keeps coming can look still for that long.
//
// ONCE. The copy's address carries `?__fresh=`, and a page opened at such an address never opens another by itself. The mark is in the
// address, so this holds with storage blocked; it is read from the navigation, because stale-deploy-recovery.js tidies the address at once.
//
// SELF-CONTAINED on purpose: site/WholePage.astro inlines it with `Function.prototype.toString`, high in the head, where a page that
// breaks off has it already. The line needs no style sheet and no script file.

/** @param {Window & typeof globalThis} win */
export function installWholePage(win) {
	const doc = win.document;
	const url = new URL(win.location);
	const again = /[?&]__fresh=/.test(win.performance.getEntriesByType('navigation')[0]?.name);
	// In seconds: how long the page has been coming, and when something last came.
	let now = 0;
	let last = 0;
	let had;
	let asked;
	let line;
	const open = () => win.location.replace(url);
	const tell = () => {
		if (line) return;
		line = doc.createElement('div');
		line.setAttribute('role', 'alert');
		line.style = 'position:fixed;inset:auto 0 0;z-index:9999;padding:12px;background:Canvas;color:CanvasText;border-top:1px solid;font:16px system-ui';
		doc.documentElement.append(line);
		line.innerHTML = 'Part of this page did not arrive. <button style="font:inherit;padding:8px 14px">Reload</button>';
		line.lastChild.onclick = open;
	};
	const still = () => now - last >= Math.max(8, 5 * last);
	const timer = win.setInterval(() => {
		now++;
		if (doc.getElementById('page-end')) {
			win.clearInterval(timer);
			line?.remove();
			last = now;
			if (!again) return;
			const here = new URL(win.location);
			here.searchParams.delete('__fresh');
			return win.history.replaceState(win.history.state, '', here);
		}
		if (line) return;
		// Any file that comes in counts too: the line is alive then, and may be busy with it.
		const has = doc.documentElement.textContent.length + win.performance.getEntriesByType('resource').filter((f) => !/__fresh/.test(f.name)).length;
		if (has !== had) {
			had = has;
			last = now;
			asked = false;
		}
		if (asked || !still()) return;
		asked = true;
		win.setTimeout(() => still() && tell(), 30000);
		url.searchParams.set('__fresh', Date.now());
		win.fetch(url)
			.then((r) => r.text())
			.then((copy) => win.setTimeout(() => still() && (!again && copy.trim().endsWith('</html>') ? open() : tell()), 2000))
			.catch(tell);
	}, 1000);
}
