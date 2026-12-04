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
// picture and the memo card, both cut in #3765) are rendered from 210be186 by render-old.mjs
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

// ── The copy deck (plan §6), in one place so the review reads it here and in the note ──────────
const COPY = {
	h1: ['You tell the story.', 'The room gets it.'],
	lead1: 'Write what you mean, as you would a memo. Lattice designs each slide as you write, to a boardroom standard.',
	fine: 'Free and open source. No account, nothing to install. Export to PDF or PowerPoint. Your decks are yours.',
	lead2: 'Want help? An AI assistant drafts and tightens. By default, nothing changes until you apply it.',
	heroLine: 'Thursday · 9:00 AM · the boardroom',
	heroCap: 'A sketch of the Studio. You write and the slide keeps up. In the room, their screen shows the slide and yours shows your notes.',
	beats: [
		['Wednesday night · board at 9:00 AM', 'You pick how to show it.'],
		['Wednesday night · board at 9:00 AM', 'You write. The slide keeps up.'],
		['Wednesday night · board at 9:00 AM', 'The assistant sharpens it. You approve.'],
		['Thursday · 9:00 AM · the boardroom', 'Their screen shows the slide. Yours keeps your notes.'],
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
		line: 'Tuesday · everyone is sending slides',
		moment: 'Four people wrote four parts. In a slide tool, someone stays late to make them match.',
		beside:
			'Set your colors and logo once, and every part comes out on brand. Share a link and edit together, up to four people at once. You choose meaning; the engine owns the pixels.',
	},
	s4: {
		line: 'Wednesday, 10:20 PM · tomorrow’s room has a wall screen',
		head: 'Find out tonight, not in the room.',
		moment: 'The slide looked fine on your laptop. Pick the screen it will be shown on, and see what the back row sees.',
		beside: 'Lattice checks every slide against that screen, and names the problem and the fix. The Studio also grades how the whole deck reads.',
	},
	s5: {
		line: 'Thursday, 9:02 AM · they look up at slide two',
		beside: 'Lattice has a layout for each job a slide does. Pick the job, and it draws your list in the layout built for it.',
	},
	s6: {
		line: 'Three months on · the board meets again',
		head: 'Next quarter, you change the numbers.',
		moment: 'The deck comes back, as board decks do. The design is already done.',
		beside: 'Ask the assistant to change every “Q3” to “Q4”, one row for each slide. By default, each change waits until you apply it.',
		cap: 'A sketch of the Studio’s chat: one row for each slide it will change.',
	},
	s7: {
		line: 'Any day · any room',
		head: 'You don’t have to be presenting to the board to present like you are.',
		body: 'An analyst’s first proposal can carry the same finish as the partner’s board deck. Then the argument does the talking.',
		quote: 'I built Lattice because I can’t stand what the slide tools we all use do to the people who use them.',
		who: 'Sharmarke Aden, who builds Lattice',
		ask: 'You know what to say. Now show them.',
	},
};

// The prototype's own CSS. In the build it would live in landing.css, so it is measured apart
// from the HTML (measure.json: protoCssBytes), not counted against the HTML ceiling.
const PROTO_CSS = `
.st-line{margin:0 0 12px;font-family:var(--font-mono);font-size:12px;font-weight:500;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)}
.st-beside{margin:14px 0 0;padding-left:14px;border-left:3px solid var(--accent);font-size:16px;line-height:1.55;color:var(--text-body)}
.st-beside b{color:var(--accent);font-weight:600}
.st-moment{margin:0 0 6px;font-size:15px;line-height:1.5;color:var(--text-muted)}
.st-scene{display:grid;grid-template-columns:minmax(0,1fr);gap:20px 48px;grid-template-areas:"line" "head" "pic" "body" "demo"}
.st-scene>.st-line{grid-area:line;margin:0}.st-scene>h2{grid-area:head;margin:0}.st-scene>.st-pic{grid-area:pic;min-width:0}
.st-scene>.st-body{grid-area:body;max-width:62ch}.st-scene>.st-demo{grid-area:demo;min-width:0}
.st-body>p{margin:0;font-size:17px;line-height:1.6;color:var(--text-body)}.st-body>p.st-beside{margin-top:14px;font-size:16px}
@media (min-width:1024px){
 .st-scene{grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);grid-template-areas:"line line" "head head" "body pic" "demo demo"}
 .st-scene.st-wide{grid-template-columns:minmax(0,1fr);grid-template-areas:"line" "head" "body" "pic"}
 .st-hero{grid-template-rows:auto auto auto auto}
 .st-hero>.st-copy{grid-row:1}.st-hero>.st-help{grid-column:1;grid-row:2}.st-hero>.st-acts{grid-row:3!important}
 .st-hero>.st-fine{grid-column:1;grid-row:4}.st-hero>.st-walk{grid-row:1 / span 4!important}
}
.st-help{margin:0;max-width:46ch;font-size:clamp(17px,1.5vw,20px);color:var(--text-body)}
.st-fine{margin:0;font-size:13px;color:var(--text-muted)}
.st-close .st-ask{margin:40px 0 18px}
.st-close blockquote{margin:22px 0 0;padding-left:14px;border-left:3px solid var(--accent);font-size:16px;line-height:1.55;color:var(--text-body)}
.st-close blockquote p{margin:0}.st-close cite{display:block;margin-top:6px;font-style:normal;color:var(--text-muted);font-size:14px}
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
	const besideHtml = (t, label) => (label ? `<b>Lattice, beside you.</b> ${t}` : t);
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
	const help = el('p', 'st-help', COPY.lead2);
	const fine = $('p', actsBox);
	fine.classList.add('st-fine');
	fine.textContent = COPY.fine;
	grid.append(help, fine);
	const second = actsBox.querySelectorAll('a')[1];
	second.setAttribute('href', '/examples/board-update.pdf');
	second.firstChild.textContent = 'See a finished deck';
	const wt = $('figure.wt', walkBox);
	$('.wt-steps', wt).remove();
	wt.insertBefore(el('p', 'st-line', COPY.heroLine), $('.wt-win', wt));
	$('.wt-cap span', wt).textContent = COPY.heroCap;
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

	// Scene 3 · Tuesday: the brand section becomes a scene; the drift picture comes back
	brand.id = 'st-3';
	{
		const wrap = $('.wrap', brand);
		const head = $('h2', wrap);
		const carouselIntro = wrap.children[1];
		const carousel = wrap.lastElementChild;
		const scene = el('div', 'st-scene lx-ui');
		const body = el('div', 'st-body', `<p>${COPY.s3.moment}</p><p class="st-beside">${besideHtml(COPY.s3.beside, true)}</p>`);
		const demo = el('div', 'st-demo');
		demo.append(carouselIntro, carousel);
		carouselIntro.style.marginTop = '8px';
		scene.append(el('p', 'st-line', COPY.s3.line), head, el('div', 'st-pic', pictures.drift), body, demo);
		wrap.replaceChildren(scene);
	}

	// Scene 4 · Wednesday night: the quality section becomes the venue scene; the cards leave
	quality.id = 'st-4';
	{
		const wrap = $('.wrap', quality);
		const venue = wrap.lastElementChild;
		const scene = el('div', 'st-scene st-wide lx-ui');
		const head = el('h2', h2class, COPY.s4.head);
		const body = el('div', 'st-body', `<p>${COPY.s4.moment}</p><p class="st-beside">${besideHtml(COPY.s4.beside)}</p>`);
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
		const thesis = head.nextElementSibling;
		const picker = wrap.children[1];
		const scene = el('div', 'st-scene lx-ui');
		const body = el('div', 'st-body');
		body.append(thesis, el('p', 'st-beside', besideHtml(COPY.s5.beside)));
		const demo = el('div', 'st-demo');
		demo.append(picker);
		picker.style.marginTop = '8px';
		scene.append(el('p', 'st-line', COPY.s5.line), head, el('div', 'st-pic', pictures.memo), body, demo);
		wrap.replaceChildren(scene);
	}

	// Scene 6 · three months on: a new small sketch
	const s6 = el('section', 'border-t border-border py-[clamp(48px,6vw,88px)]');
	s6.id = 'st-6';
	{
		const minis = [1, 2, 3, 4, 5, 6]
			.map((n) => {
				const on = [1, 4, 6].includes(n);
				const motif = n === 4 ? '<q><i style="height:55%"></i><i style="height:80%"></i><i style="height:100%"></i></q>' : '<i style="width:80%"></i><i style="width:55%"></i>';
				return `<span class="st-mini${on ? ' on' : ''}"><b></b>${motif}</span>`;
			})
			.join('');
		const sketch =
			'<figure class="wt lx-ui m-0 st-q4"><div class="wt-win" aria-hidden="true"><div class="wt-bar"><i class="wt-logo"></i><b>Q4 board update</b><span class="wt-tab">Write</span><span class="wt-present">Present</span></div>' +
			`<div class="st-q4b"><div class="st-strip">${minis}</div><div class="st-chat"><b>Chat</b><p class="st-ask2" style="margin:0">Change every Q3 to Q4.</p>` +
			'<div class="st-rows"><span>Slide 1 · title <code>Q3 → Q4</code></span><span>Slide 4 · chart <code>Q3 → Q4</code></span><span>Slide 6 · next steps <code>Q3 → Q4</code></span><b>Apply all</b></div></div></div></div>' +
			`<figcaption class="wt-cap"><span>${COPY.s6.cap}</span></figcaption></figure>`;
		s6.innerHTML =
			`<div class="wrap"><div class="st-scene lx-ui"><p class="st-line">${COPY.s6.line}</p><h2 class="${h2class}">${COPY.s6.head}</h2>` +
			`<div class="st-pic">${sketch}</div><div class="st-body"><p>${COPY.s6.moment}</p><p class="st-beside">${besideHtml(COPY.s6.beside)}</p></div></div></div>`;
	}

	// Scene 7 · the close; the waitlist form moves into its quiet row
	const s7 = el('section', 'border-t border-border py-[clamp(48px,6vw,88px)] st-close');
	s7.id = 'st-7';
	{
		const start = $('a', actsBox).cloneNode(true);
		const form = $('form', nextSteps);
		s7.innerHTML =
			`<div class="wrap"><div class="lx-ui" style="max-width:62ch"><p class="st-line">${COPY.s7.line}</p><h2 class="${h2class}">${COPY.s7.head}</h2>` +
			`<p class="m-0 text-[17px] text-foreground" style="line-height:1.6">${COPY.s7.body}</p>` +
			`<blockquote><p>“${COPY.s7.quote}”</p><cite>${COPY.s7.who} · <a href="/story/">Read the story</a></cite></blockquote>` +
			`<h2 class="${h2class} st-ask">${COPY.s7.ask.split('. ').map((t, i, a) => `<span class="block">${t}${i < a.length - 1 ? '.' : ''}</span>`).join(' ')}</h2><div class="st-acts2"></div>` +
			`<p class="st-fine" style="margin-top:14px">${COPY.fine}</p>` +
			'<p class="st-quiet"><span>Before you start:</span><a href="/faq/#where-are-my-decks-kept">Where your decks are kept</a><a href="/faq/#can-i-bring-in-a-powerpoint-or-a-pdf">PowerPoint</a><a href="/faq/#what-does-the-ai-do-and-what-cant-it-do">What the assistant can touch</a></p>' +
			'<div class="st-wait"></div></div></div>';
		$('.st-acts2', s7).append(start, el('a', 'st-link', 'See a finished deck'));
		$('.st-link', s7).setAttribute('href', '/examples/board-update.pdf');
		if (form) $('.st-wait', s7).append(form);
	}

	// Order: hero, rooms, Tuesday, Wednesday, Thursday, three months, close. Two sections leave.
	studio.remove();
	nextSteps.remove();
	sayMore.before(quality);
	sayMore.after(s6);
	s6.after(s7);
	// Alternate the section grounds as the page does today: muted, plain, muted…
	const order = [rooms, brand, quality, sayMore, s6, s7];
	order.forEach((s, i) => {
		s.classList.toggle('bg-muted', i % 2 === 0);
		s.classList.toggle('border-y', i % 2 === 0);
	});
	return main.querySelectorAll(':scope > section').length;
}

// Show one beat of the hero: 0-2 freeze the real sketch at its frame; 3 is the room beat. Nothing
// is re-parented (that would restart its animation on frame 0): the room's two panels are added
// to the sketch's own body, and the editor is hidden.
function showBeat({ beat, COPY }) {
	const wt = document.querySelector('#st-1 figure.wt');
	wt.classList.remove('wt-hold');
	const room = wt.querySelector('.st-room-beat');
	const body = wt.querySelector('.wt-body');
	wt.querySelector('.st-line').textContent = COPY.beats[beat][0];
	for (const a of wt.getAnimations({ subtree: true })) {
		a.pause();
		a.currentTime = [2100, 7900, 10400, 11700][beat];
	}
	const on = beat === 3;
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
	if (on) body.append(...room.children);
	else room.append(...body.querySelectorAll('.st-you,.st-them'));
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
		// The sticky header would sit over every element capture; the page itself is unchanged.
		await page.addStyleTag({ content: 'body>header,.site-header{position:static!important}' });
		const tag = `${w}-${mode}`;
		for (const beat of [0, 1, 2, 3]) {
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
		if (mode === 'light') result[`first${w}`] = await page.evaluate(measureWords);
		await page.screenshot({ path: join(OUT, `first-screen-${tag}.png`) });
		shots.push(`first-screen-${tag}.png`);
		for (let i = 1; i <= 7; i++) {
			const f = `scene-${i}-${tag}.png`;
			await page.locator(`#st-${i}`).scrollIntoViewIfNeeded();
			await sleep(i === 1 ? 200 : 1200);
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
