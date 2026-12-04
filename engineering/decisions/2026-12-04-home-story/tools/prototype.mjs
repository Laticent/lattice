#!/usr/bin/env node
// The home-story prototype (#3783, slice 1): applies every scene of
// engineering/decisions/2026-12-04-home-story-plan.md to the BUILT home page in a headless
// browser, then measures it and captures the storyboards. Nothing in docs/ changes: this is a
// static prototype for review, not the build (that is PR 2).
//
//   cd docs && npm run build && node scripts/preview-e2e.mjs &     # serves docs/dist on :4321
//   node engineering/decisions/2026-12-04-home-story/tools/prototype.mjs [--base URL] [--out DIR]
//
// Writes <out>/measure.json (bytes, words before the sketch, H1 lines, page heights) and one
// PNG per scene, width and mode. The two pictures the plan brings back from git (the drift
// picture and the memo card, both cut in #3765) are rendered from 210be186 by render-old.tsx
// into pictures.json beside this file.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : dflt;
};
const BASE = arg('--base', 'http://localhost:4321/');
const OUT = arg('--out', join(here, '..', '..', '..', '..', '.scratch', 'home-story-proto'));
mkdirSync(OUT, { recursive: true });
const pictures = JSON.parse(readFileSync(join(here, 'pictures.json'), 'utf8'));
const oldCss = readFileSync(join(here, 'drift.css'), 'utf8');

// ── The copy deck (round 4, plan §16.3), in one place so the review reads it here and in the note ──────────
const COPY = {
	h1: ['You tell the story.', 'The room gets it.'],
	lead1: 'Write what you mean, like a memo. Lattice designs each slide as you go.',
	fine: 'Free and open source. Nothing to install. Exports to PowerPoint and PDF. The assistant helps only when you ask.',
	heroLine: 'Wednesday, 9:00 PM · the board meets at 9:00 AM',
	// [scene line, caption, frame time in the sketch's 12 s timeline]; the last beat is the room.
	beats: [
		['Wednesday, 9:00 PM · the board meets at 9:00 AM', 'You write. The slide keeps up.', 7900],
		['Wednesday, 9:00 PM · the board meets at 9:00 AM', 'The assistant sharpens it. You approve.', 10400],
		['Thursday, 9:00 AM · the boardroom', 'You walk in ready.', 11700],
	],
	moments: {
		'The board reads the decision, not the decoration.': 'The pack went out on Tuesday. They skimmed it before you stood up.',
		'Every rep sends a deck that looks like the brand.': 'Every rep has their own version of the pitch.',
		'Members see the recommendation and its evidence in one view.': 'A long agenda, and a short slot for your item.',
		'Students follow the argument one step at a time.': 'Week six. The proof is where the room gets lost.',
		'Donors see what their gift did.': 'They gave in the spring. Now they ask what it did.',
		'The team sees the plan, the risk and the code on one page.': 'One review, and every team wants its detail on the slide.',
	},
	s3: {
		line: 'Wednesday, 9:40 PM',
		head: 'Your team’s slides arrive. They already match.',
		body: 'Set your colors and logo once. Lattice does the rest.',
	},
	s4: {
		line: 'Wednesday, 10:20 PM',
		head: 'Find out tonight, not in the room.',
		body: 'It looked fine on your laptop. Lattice checks each slide against the screen they’ll see. Fix it tonight.',
	},
	s5: {
		line: 'Thursday, 9:02 AM',
		head: 'Slide two. They get it in seconds.',
		body: 'A paragraph makes them hunt for the point. A slide built for one idea puts it in front of them.',
	},
	s7: {
		line: 'Thursday, 9:40 AM',
		fine: 'Free and open source. Nothing to install.',
		body: 'You look up. They’re already with you.',
		every: 'Every room is the boardroom.',
		rooms: 'Pitching clients, teaching, raising money? See a finished deck for your room:',
		decks: [
			['/examples/sales-deck.pdf', 'a sales deck'],
			['/examples/lecture.pdf', 'a lecture'],
			['/examples/impact-annual-report.pdf', 'an impact report'],
		],
		ask: 'You know what to say. Now show them.',
	},
};

// The prototype's own CSS. In the build it would live in landing.css, so it is measured apart
// from the HTML (measure.json: protoCssBytes), not counted against the HTML ceiling.
const PROTO_CSS = `
.st-line{margin:0 0 12px;font-family:var(--font-mono);font-size:12px;font-weight:500;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)}
.st-moment{margin:0 0 6px;font-size:15px;line-height:1.5;color:var(--text-muted)}
.st-scene{display:grid;grid-template-columns:minmax(0,1fr);gap:20px 48px;grid-template-areas:"line" "head" "pic" "body" "demo"}
.st-scene>.st-line{grid-area:line;margin:0}.st-scene>h2{grid-area:head;margin:0}.st-scene>.st-pic{grid-area:pic;min-width:0}
.st-scene>.st-body{grid-area:body;max-width:62ch}.st-scene>.st-demo{grid-area:demo;min-width:0}
.st-body>p{margin:0;font-size:17px;line-height:1.6;color:var(--text-body)}
@media (min-width:1024px){
 .st-scene{grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);grid-template-areas:"line line" "head head" "body pic" "demo demo"}
 .st-scene.st-wide{grid-template-columns:minmax(0,1fr);grid-template-areas:"line" "head" "body" "pic"}
 .st-hero{grid-template-rows:auto auto auto}
 .st-hero>.st-copy{grid-row:1}.st-hero>.st-acts{grid-row:2!important}
 .st-hero>.st-fine{grid-column:1;grid-row:3}.st-hero>.st-walk{grid-row:1 / span 3!important}
}
.st-fine{margin:0;font-size:13px;color:var(--text-muted)}
.st-closebox{display:grid;justify-items:center;gap:18px;max-width:62ch;margin-inline:auto;text-align:center}.st-closebox>*{margin:0}
.st-footdoors{padding-block:8px 24px}.st-every{font-family:var(--font-display);font-size:clamp(20px,2vw,26px);font-weight:600;color:var(--text-heading)}
.st-pair{display:grid;gap:20px 32px;align-items:start}@media (min-width:1024px){.st-pair{grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr)}}
.st-after .wt-body{grid-template-columns:minmax(0,1fr)}.st-after .wt-pv{border:0}.st-after *{animation:none!important}.st-after .wt-t1{display:none}@media (min-width:1024px){.st-after .wt-st{font-size:22px}.st-after .wt-ax{font-size:12px}}.st-after .wt-t2,.st-after .wt-b,.st-after .wt-ax span{opacity:1!important;transform:none!important}
.wt-cap>span{display:grid;flex:1;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.st-mark{font-size:12.5px;line-height:1.35;color:var(--text-muted);padding-top:6px;border-top:2px solid var(--border)}.st-mark.on{color:var(--text-heading);border-top-color:var(--accent)}
.st-rooms{font-size:15px;color:var(--text-body);text-wrap:balance}.st-rooms a,.st-more{color:var(--accent);font-weight:600}.st-more{grid-column:1 / -1;font-size:15px}
.st-footdoors .st-quiet{margin-top:0}
.st-close cite a,.st-quiet a{color:var(--accent);font-weight:600}
.st-quiet{display:flex;flex-wrap:wrap;gap:8px 20px;margin:28px 0 0;padding:16px 0 0;border-top:1px solid var(--border);font-size:14px;color:var(--text-muted)}
.st-acts2{display:flex;flex-wrap:wrap;align-items:center;gap:16px}
.st-acts2 .st-link{font-weight:600;font-size:15px;color:var(--accent)}
.st-q4 .st-q4b{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:14px;padding:14px;background:var(--bg-alt)}
.st-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;align-content:start}
.st-mini{position:relative;display:grid;align-content:start;gap:4px;aspect-ratio:16/9;border:1px solid var(--border);border-radius:4px;background:var(--bg);padding:7px}.st-mini.on{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}.st-mini b{display:block;height:4px;width:70%;border-radius:2px;background:var(--text-heading)}.st-mini q{display:flex;align-items:end;gap:3px;height:16px}.st-mini q i{flex:1;margin:0;border-radius:1px;background:var(--accent)}.st-mini q::before,.st-mini q::after{content:none}
.st-mini>i{display:block;height:3px;border-radius:2px;background:var(--text-muted);opacity:.5}
.st-mini em{position:absolute;right:5px;bottom:3px;font-style:normal;font-family:var(--font-mono);font-size:11px;font-weight:600;color:var(--accent)}
.st-rows b{display:inline-flex;align-items:center;gap:6px}.st-rows small{font-size:11px;font-weight:500;color:var(--text-muted)}

.st-scene>h2,.st-close h2{text-wrap:balance}.st-close .wrap>div{margin-inline:auto}
.st-chat{display:grid;gap:8px;align-content:start;font-size:12px;color:var(--text-body)}
.st-chat .st-ask2{justify-self:end;max-width:90%;padding:6px 9px;border-radius:10px;background:var(--accent);color:var(--bg)}
.st-rows{display:grid;gap:4px;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--bg)}
.st-rows span{display:flex;justify-content:space-between;gap:8px}.st-rows code{flex:none;white-space:nowrap;font-size:11px;color:var(--text-muted)}
.st-rows b{justify-self:start;margin-top:4px;padding:3px 10px;border-radius:999px;background:var(--accent);color:var(--bg);font-size:11px}
.wt-body.st-room{--stage:var(--text-heading);--on-stage:var(--bg);gap:12px 22px;padding:18px;background:var(--stage);grid-template-columns:minmax(0,1fr) 150px;align-items:center}\n[data-mode=dark] .wt-body.st-room{--stage:color-mix(in srgb,black 45%,var(--bg));--on-stage:var(--text-heading)}\n.wt-body.st-room>.wt-pv{grid-column:1;border:0}\n.st-tag{position:absolute;top:-9px;left:10px;z-index:1;padding:2px 8px;border-radius:999px;background:var(--accent);color:var(--on-accent);font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}\n.st-room .wt-tab{background:none;color:var(--on-stage);box-shadow:inset 0 0 0 1px currentColor}\n
.st-you{grid-column:2;display:grid;gap:6px;padding:10px;border:1px solid color-mix(in srgb,var(--on-stage) 35%,transparent);border-radius:10px;color:var(--on-stage);font-size:11px;line-height:1.35}
.st-you b,.st-them b{font-size:11px;letter-spacing:.08em;text-transform:uppercase;opacity:.75}
.st-you span{font-size:11px;opacity:.75}.st-you i{display:block;height:5px;border-radius:3px;background:color-mix(in srgb,var(--on-stage) 55%,transparent)}
.st-you u{position:relative;display:grid;align-content:start;gap:3px;aspect-ratio:16/9;width:78%;padding:6px;border-radius:3px;background:var(--bg);text-decoration:none}.st-you u s{display:block;height:3px;width:60%;background:var(--text-heading)}.st-you u q{display:flex;align-items:end;gap:3px;height:18px;margin-top:4px}.st-you u q::before,.st-you u q::after{content:'';flex:1;background:var(--accent);height:60%}.st-you u q::after{height:100%;opacity:.6}
.st-them{grid-column:1 / -1;display:flex;gap:5px;align-items:center;color:var(--on-stage)}
.st-them b{margin-right:8px}.st-them i{display:block;flex:1;height:4px;border-radius:2px;background:color-mix(in srgb,var(--on-stage) 22%,transparent)}.st-them i.on{background:var(--accent)}
/* Phone rules last: a container query adds no specificity, so it must follow the rules it overrides. */
@container (max-width:460px){.st-q4 .st-q4b{grid-template-columns:minmax(0,1fr)}}
@container (max-width:460px){.wt-body.st-room{grid-template-columns:minmax(0,1fr);padding:16px 12px 12px}.st-you{grid-column:1;grid-template-columns:auto 1fr 64px;align-items:center;gap:4px 10px}.st-you>b{grid-column:1 / -1}.st-you span{display:none}.st-you i{grid-column:2}.st-you u{grid-column:3;grid-row:2 / span 3;width:100%}.wt-body.st-room .wt-ax{display:none}}
`;

// The utilities the two restored pictures use that today's Tailwind build no longer emits (the
// build would emit them again once the components are back).
const TW_SHIM = String.raw`.gap-7{gap:28px}.p-\[clamp\(16px\,2\.5vw\,28px\)\]{padding:clamp(16px,2.5vw,28px)}.text-\[11\.5px\]{font-size:11.5px}
.tracking-\[0\.14em\]{letter-spacing:.14em}.text-\[14px\]{font-size:14px}.text-\[11px\]{font-size:11px}.text-\[13\.5px\]{font-size:13.5px}.leading-\[1\.55\]{line-height:1.55}`;

// ── The transform: runs in the page ─────────────────────────────────────────────────────────
function transform({ COPY, PROTO_CSS, oldCss, TW_SHIM, pictures, withCss }) {
	const $ = (s, r = document) => r.querySelector(s);
	const el = (tag, cls, html) => {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (html != null) e.innerHTML = html;
		return e;
	};
	if (withCss) {
		document.head.append(el('style', null, PROTO_CSS + oldCss + TW_SHIM));
		document.head.lastChild.id = 'proto-css';
	}
	const main = $('main');
	const secs = [...main.querySelectorAll(':scope > section')];
	const [hero, rooms, brand, sayMore, studio, quality, nextSteps] = secs;
	const h2class = $('h2', brand).className;

	// Scene 1 · the hero
	hero.id = 'st-1';
	const grid = $('.wrap', hero);
	grid.classList.add('st-hero');
	const [copyBox, actsBox, walkBox] = grid.children;
	copyBox.classList.add('st-copy');
	actsBox.classList.add('st-acts');
	walkBox.classList.add('st-walk');
	$('h1', copyBox).innerHTML = COPY.h1.map((s) => `<span class="block">${s}</span>`).join(' ');
	$('h1', copyBox).nextElementSibling.textContent = COPY.lead1;
	const fine = $('p', actsBox);
	fine.classList.add('st-fine');
	fine.textContent = COPY.fine;
	grid.append(fine);
	const second = actsBox.querySelectorAll('a')[1];
	second.setAttribute('href', '/examples/board-update.pdf');
	second.firstChild.textContent = 'See a finished deck';
	const wt = $('figure.wt', walkBox);
	$('.wt-steps', wt).remove();
	wt.insertBefore(el('p', 'st-line', COPY.heroLine), $('.wt-win', wt));
	$('.wt-cap span', wt).innerHTML = COPY.beats.map((b, i) => `<span class="st-mark${i === 0 ? ' on' : ''}">${b[1]}</span>`).join('');
	// The room beat, drawn as the resting frame (plan §6, beat 4).
	const win = $('.wt-win', wt);
	const room = el('div', 'st-room-beat');
	room.hidden = true;
	room.innerHTML =
		'<div class="st-you"><b>Your screen</b><span>Notes</span><i style="width:92%"></i><i style="width:70%"></i><i style="width:82%"></i><span>Next slide</span><u><s></s><q></q></u></div>' +
		`<div class="st-them"><b>Slide 2 of 6</b>${[1, 1, 0, 0, 0, 0].map((on) => `<i${on ? ' class="on"' : ''}></i>`).join('')}</div>`;
	win.append(room);

	// Scene 2 · the rooms: one moment line above each outcome
	rooms.id = 'st-2';
	for (const o of rooms.querySelectorAll('.journey-outcome')) {
		const m = COPY.moments[o.textContent.trim()];
		if (m) o.before(el('p', 'st-moment', m));
	}

	// Scene 2 on the page · Wednesday, 9:40 PM: the brand section becomes a scene; the drift picture comes back
	brand.id = 'st-3';
	{
		const wrap = $('.wrap', brand);
		const head = $('h2', wrap);
		head.textContent = COPY.s3.head;
		const carouselIntro = wrap.children[1];
		const carousel = wrap.lastElementChild;
		const scene = el('div', 'st-scene lx-ui');
		const body = el('div', 'st-body', `<p>${COPY.s3.body}</p>`);
		// The swatch row leaves (round 2): the drift picture is the scene's one before and after.
		carouselIntro.remove();
		carousel.remove();
		scene.append(el('p', 'st-line', COPY.s3.line), head, el('div', 'st-pic', pictures.drift), body);
		wrap.replaceChildren(scene);
	}

	// Scene 4 · Wednesday night: the quality section becomes the venue scene; the cards leave
	quality.id = 'st-4';
	{
		const wrap = $('.wrap', quality);
		const venue = wrap.lastElementChild;
		const scene = el('div', 'st-scene st-wide lx-ui');
		const head = el('h2', h2class, COPY.s4.head);
		const body = el('div', 'st-body', `<p>${COPY.s4.body}</p>`);
		const pic = el('div', 'st-pic');
		pic.append(venue);
		scene.append(el('p', 'st-line', COPY.s4.line), head, pic, body);
		wrap.replaceChildren(scene);
	}

	// Scene 5 · Thursday morning: say-more keeps its protected headline and thesis; the beats leave
	sayMore.id = 'st-5';
	{
		const wrap = $('.wrap', sayMore);
		const head = $('h2', wrap);
		head.className = h2class;
		head.textContent = COPY.s5.head;
		const scene = el('div', 'st-scene st-wide lx-ui');
		const body = el('div', 'st-body', `<p>${COPY.s5.body}</p>`);
		// Round 4: the memo beside the slide it becomes, the hero's own waterfall with the same
		// numbers. The job picker leaves for a link; one example, and it is the same story.
		const after = el(
			'figure',
			'wt lx-ui m-0 st-after',
			'<div class="wt-win"><div class="wt-bar"><b>After · one slide</b></div><div class="wt-body"><div class="wt-pv"></div></div></div>',
		);
		$('.wt-pv', after).append($('.wt-slide', wt).cloneNode(true));
		const pic = el('div', 'st-pic st-pair', pictures.memo);
		pic.append(after);
		scene.append(el('p', 'st-line', COPY.s5.line), head, body, pic);
		wrap.replaceChildren(scene);
	}

	// Scene 7 · the close; the waitlist form moves into its quiet row
	const s7 = el('section', 'border-t border-border py-[clamp(48px,6vw,88px)] st-close');
	s7.id = 'st-7';
	{
		const start = $('a', actsBox).cloneNode(true);
		const form = $('form', nextSteps);
		s7.innerHTML =
			`<div class="wrap"><div class="lx-ui st-closebox"><p class="st-line">${COPY.s7.line}</p>` +
			`<h2 class="${h2class}">${COPY.s7.ask.split('. ').map((t, i, a) => `<span class="block">${t}${i < a.length - 1 ? '.' : ''}</span>`).join(' ')}</h2>` +
			`<p class="m-0 text-[17px] text-foreground" style="line-height:1.6">${COPY.s7.body}</p>` +
			// The board is the example, not the audience (round 4): the turn to every room, then its doors.
			`<p class="st-every">${COPY.s7.every}</p>` +
			`<p class="st-rooms">${COPY.s7.rooms} ${COPY.s7.decks.map(([h, t]) => `<a href="${h}">${t}</a>`).join(', ')}.</p>` +
			'<div class="st-acts2"></div>' +
			`<p class="st-fine">${COPY.s7.fine}</p></div></div>`;
		$('.st-acts2', s7).append(start);
		// The FAQ doors and the Laticent form move to the footer (round 2): one headline, one button.
		const foot = $('footer');
		const strip = el(
			'div',
			'wrap st-footdoors',
			'<p class="st-quiet"><span>Before you start:</span><a href="/faq/#where-are-my-decks-kept">Where your decks are kept</a><a href="/faq/#can-i-bring-in-a-powerpoint-or-a-pdf">PowerPoint</a><a href="/faq/#what-does-the-ai-do-and-what-cant-it-do">What the assistant can touch</a></p>',
		);
		if (form) strip.append(form);
		if (foot) foot.prepend(strip);
	}

	// Order (round 3): hero, Wednesday 9:40 PM, Wednesday 10:20 PM, Thursday, the close. Three sections
	// leave; the audience choice becomes one line of finished decks in the close.
	studio.remove();
	nextSteps.remove();
	rooms.remove();
	hero.after(brand);
	brand.after(quality);
	quality.after(sayMore);
	sayMore.after(s7);
	const order = [brand, quality, sayMore, s7];
	[hero, ...order].forEach((s, i) => {
		s.id = `st-${i + 1}`;
	});
	// Alternate the section grounds as the page does today: muted, plain, muted…
	order.forEach((s, i) => {
		s.classList.toggle('bg-muted', i % 2 === 0);
		s.classList.toggle('border-y', i % 2 === 0);
	});
	return main.querySelectorAll(':scope > section').length;
}

// Show one beat of the hero: 0-1 freeze the real sketch at its frame; the last (2) is the room beat. Nothing
// is re-parented (that would restart its animation on frame 0): the room's two panels are added
// to the sketch's own body, and the editor is hidden.
function showBeat({ beat, COPY }) {
	const wt = document.querySelector('#st-1 figure.wt');
	wt.classList.remove('wt-hold');
	const room = wt.querySelector('.st-room-beat');
	const body = wt.querySelector('.wt-body');
	const [line, , at] = COPY.beats[beat];
	wt.querySelector('.st-line').textContent = line;
	for (const a of wt.getAnimations({ subtree: true })) {
		a.pause();
		a.currentTime = at;
	}
	const on = beat === COPY.beats.length - 1;
	wt.querySelector('.wt-ed').style.display = on ? 'none' : '';
	wt.querySelector('.wt-ptr').style.visibility = on ? 'hidden' : '';
	wt.querySelector('.wt-new').style.visibility = on ? 'hidden' : '';
	wt.querySelector('.wt-pv').style.padding = on ? '0' : '';
	body.classList.toggle('st-room', on);
	let tag = wt.querySelector('.st-tag');
	if (!tag) {
		tag = document.createElement('span');
		tag.className = 'st-tag';
		tag.textContent = 'Their screen';
		wt.querySelector('.wt-slide').style.position = 'relative';
		wt.querySelector('.wt-slide').append(tag);
	}
	tag.hidden = !on;
	for (const [i, m] of wt.querySelectorAll('.st-mark').entries()) m.classList.toggle('on', i === beat);
	if (on) body.append(...room.children);
	else room.append(...body.querySelectorAll('.st-you,.st-them'));
}

// Scene 3's venue demo in plain words (round 2). The demo is an island, so this runs after it
// hydrates; PR 2 makes the same change in the component.
function plainVenue() {
	const box = document.querySelector('#st-3');
	for (const c of box.querySelectorAll('code')) if (/capacity-scale/.test(c.textContent)) c.remove();
	const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
	const swaps = [
		[/At conference size 'stats' fits about 4 items of up to 8 words; this slide has 5, so some may be cut off\./, 'Too full for a conference screen: 5 tiles, room for 4.'],
		[/Cut to 4 items, split the slide, or set\s*/, 'Split it into two slides'],
		[/On a 16:9 deck, Lattice never splits a slide for you\./, ''],
	];
	const nodes = [];
	while (walker.nextNode()) nodes.push(walker.currentNode);
	for (const n of nodes) for (const [re, to] of swaps) if (re.test(n.textContent)) n.textContent = n.textContent.replace(re, to);
	for (const c of box.querySelectorAll('code')) if (/venue:/.test(c.textContent)) c.remove();
	// One example each (round 3): the tab rows leave; a link opens the rest.
	const more = (sec, text, href) => {
		const s = document.querySelector(sec);
		for (const t of s.querySelectorAll('[role=tablist]')) t.style.display = 'none';
		for (const q of s.querySelectorAll('p')) if (/Choose a job|Choose the screen|Pick a screen/.test(q.textContent)) q.style.display = 'none';
		const a = document.createElement('a');
		a.className = 'st-more';
		a.href = href;
		a.textContent = text;
		s.querySelector('.st-scene').append(a);
	};
	more('#st-3', 'Try a laptop, a TV or an auditorium →', '/studio/?new=1');
	more('#st-4', 'See every layout →', '/components/');
	// Round 4: the demos stop explaining themselves; the picture and the warning carry it.
	for (const q of document.querySelectorAll('#st-3 p.mb-1')) q.style.display = 'none';
}

function measureWords() {
	const vh = innerHeight;
	const win = document.querySelector('#st-1 .wt-win').getBoundingClientRect();
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	let inScreen = 0;
	let above = 0;
	while (walker.nextNode()) {
		const node = walker.currentNode;
		const e = node.parentElement;
		if (!e || e.closest('script,style,noscript,template,.sr-only,header')) continue;
		const cs = getComputedStyle(e);
		if (cs.visibility === 'hidden' || cs.display === 'none') continue;
		const re = /\S+/g;
		let m = re.exec(node.textContent);
		while (m) {
			const r = document.createRange();
			r.setStart(node, m.index);
			r.setEnd(node, m.index + m[0].length);
			const b = r.getBoundingClientRect();
			m = re.exec(node.textContent);
			if (!b.width || !b.height || b.top >= vh || b.bottom <= 0) continue;
			let op = 1;
			for (let x = e; x; x = x.parentElement) op *= Number.parseFloat(getComputedStyle(x).opacity || '1');
			if (op < 0.05) continue;
			inScreen++;
			if (b.bottom <= win.top) above++;
		}
	}
	const rect = (s) => {
		const b = document.querySelector(s).getBoundingClientRect();
		return [Math.round(b.top), Math.round(b.bottom)];
	};
	return {
		viewport: vh,
		wordsInFirstScreen: inScreen,
		wordsBetweenHeaderAndSketch: above,
		h1: rect('h1'),
		startButton: rect('#st-1 .st-acts a'),
		sketchWindow: rect('#st-1 .wt-win'),
		sketchSlide: rect('#st-1 .wt-slide'),
	};
}

function h1Lines() {
	return [...document.querySelectorAll('h1 span')].map((s) => {
		const r = document.createRange();
		r.selectNodeContents(s);
		return [s.textContent, new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size];
	});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const payload = { COPY, PROTO_CSS, oldCss, TW_SHIM, pictures };

async function hydrate(page) {
	const H = await page.evaluate(() => document.documentElement.scrollHeight);
	for (let y = 0; y < H; y += 600) {
		await page.evaluate((yy) => scrollTo(0, yy), y);
		await sleep(250);
	}
	await page.evaluate(() => scrollTo(0, 0));
	await sleep(1500);
}

const browser = await chromium.launch();
const result = { base: BASE, when: new Date().toISOString() };

// 1. Bytes: the server HTML with no script run, before and after the transform.
{
	const ctx = await browser.newContext({ javaScriptEnabled: false });
	const page = await ctx.newPage();
	const raw = await (await page.request.get(BASE)).text();
	await page.goto(BASE);
	const ser = () => page.evaluate(() => `<!doctype html>${document.documentElement.outerHTML}`.length);
	const sizeOf = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].reduce((n, e) => n + e.outerHTML.length, 0), sel);
	const before = await ser();
	const beforeMain = await sizeOf('main > section');
	await page.evaluate(transform, { ...payload, withCss: false });
	const after = await ser();
	const sections = await page.evaluate(() =>
		Object.fromEntries([...document.querySelectorAll('main > section')].map((s) => [s.id || 'other', s.outerHTML.length])),
	);
	result.bytes = {
		builtHtml: Buffer.byteLength(raw),
		serializedBefore: before,
		serializedAfter: after,
		delta: after - before,
		prototypeHtml: Buffer.byteLength(raw) + (after - before),
		ceiling: 115.4 * 1024,
		mainSectionsBefore: beforeMain,
		sectionsAfter: sections,
		scriptsBefore: (raw.match(/<script/g) || []).length,
		scriptsAdded: await page.evaluate(() => document.querySelectorAll('main script:not([data-was])').length) - (raw.split('<main')[1]?.split('</main>')[0].match(/<script/g) || []).length,
		protoCssBytes: Buffer.byteLength(PROTO_CSS),
		restoredPicturesCssBytes: Buffer.byteLength(oldCss),
	};
	await ctx.close();
}

// 2. Screens and layout numbers, at 390 and 1440, light and dark.
const shots = [];
for (const [w, h] of [
	[390, 844],
	[1440, 900],
]) {
	for (const mode of ['light', 'dark']) {
		const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
		await ctx.addInitScript((m) => localStorage.setItem('lattice-docs-mode', m), mode);
		const page = await ctx.newPage();
		if (w === 390 && mode === 'light') {
			await page.goto(BASE, { waitUntil: 'networkidle' });
			await hydrate(page);
			result.today = { pageHeight390: await page.evaluate(() => document.documentElement.scrollHeight) };
		}
		await page.goto(BASE, { waitUntil: 'networkidle' });
		await page.evaluate(() => document.fonts.ready);
		await page.evaluate(transform, { ...payload, withCss: true });
		await hydrate(page);
		await page.evaluate(plainVenue);
		// The sticky header would sit over every element capture; the page itself is unchanged.
		await page.addStyleTag({ content: 'body>header,.site-header{position:static!important}' });
		const tag = `${w}-${mode}`;
		for (const beat of COPY.beats.keys()) {
			await page.evaluate(showBeat, { beat, COPY });
			await sleep(300);
			{
				const f = `beat-${beat + 1}-${tag}.png`;
				await page.locator('#st-1 figure.wt').screenshot({ path: join(OUT, f) });
				shots.push(f);
			}
		}
		await page.evaluate(() => scrollTo(0, 0));
		await sleep(400);
		await page.evaluate(showBeat, { beat: 0, COPY });
		if (mode === 'light') result[`first${w}`] = await page.evaluate(measureWords);
		await page.screenshot({ path: join(OUT, `first-screen-${tag}.png`) });
		shots.push(`first-screen-${tag}.png`);
		for (let i = 1; i <= 5; i++) {
			const f = `scene-${i}-${tag}.png`;
			await page.locator(`#st-${i}`).scrollIntoViewIfNeeded();
			await sleep(i === 1 ? 200 : 1200);
			// The sketch restarts when it scrolls into view: hold it on its resting frame again.
			if (i === 1) await page.evaluate(showBeat, { beat: 0, COPY });
			await page.locator(`#st-${i}`).screenshot({ path: join(OUT, f) });
			shots.push(f);
		}
		if (mode === 'light') {
			result[`pageHeight${w}`] = await page.evaluate(() => document.documentElement.scrollHeight);
			result[`sceneHeights${w}`] = await page.evaluate(() =>
				Object.fromEntries([...document.querySelectorAll('main > section')].map((s) => [s.id, Math.round(s.getBoundingClientRect().height)])),
			);
		}
		await ctx.close();
	}
}

// 3. The H1, one sentence per line, at three desktop widths.
{
	const ctx = await browser.newContext({ viewport: { width: 1024, height: 800 } });
	const page = await ctx.newPage();
	await page.goto(BASE, { waitUntil: 'networkidle' });
	await page.evaluate(transform, { ...payload, withCss: true });
	result.h1Lines = {};
	for (const w of [1024, 1440, 1920]) {
		await page.setViewportSize({ width: w, height: 900 });
		await sleep(200);
		result.h1Lines[w] = await page.evaluate(h1Lines);
	}
	await ctx.close();
}

await browser.close();
result.shots = shots;
writeFileSync(join(OUT, 'measure.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ ...result, shots: shots.length }, null, 2));
