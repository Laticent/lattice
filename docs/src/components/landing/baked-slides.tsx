import * as React from 'react';
import { createFrameHosts, type FrameHosts } from '@/lib/frame-hosts';
import { type SlideFrameLift, slideFrameStyle } from '@/lib/slide-frame';
import { timeoutSignal } from '@/lib/timeout-signal';
import { sanitizeStyleText } from '../../../../lib/core/sanitize-style-text.mjs';
import { slideEdgeK } from '../../../../lib/core/slide-frame.mjs';
import { nameOrigin, restoreDefs } from './bake-defs.mjs';

// THE HOME PAGE'S SLIDES ARE BAKED, NOT BOOTED (engineering/decisions/2026-12-05-home-bake.md).
//
// Every slide the home page shows in a frame (the venue demo's three, the Thursday scene's three
// layouts, the close's three, and the expand dialog of the venue and Thursday slides) is drawn once at build time by the live engine (scripts/bake-home-slides.mjs)
// and kept: each frame's document, one stylesheet cut to the rules those documents use (gated by a
// computed-style comparison against the live render), and one small block of color tokens per palette.
// So the page loads about 30 KB gzipped for its slides, not the engine and its 1.4 MB sheet.
//
// The page shows a baked slide in an iframe sandboxed WITHOUT scripts: the document is our own build's
// output, and nothing in it needs to run. The reader's palette and mode are two style blocks the page
// rewrites in place (the frame never reloads, so motion never replays). Motion is DeckPreview's own host
// (`createFrameHosts`, lib/frame-hosts.ts), run from this page over the baked document.
//
// `?slides=live` shows the live path instead (also the fallback when the bake does not load);
// `?slides=source` is the live path with motion off: what the bake script draws from.

/**
 * The build's bake: the pruned, palette-free sheet, each slide's drawn document by id, and the one
 * block of texture definitions the documents share (bake-defs.mjs; '' when they share none).
 */
export type HomeBake = { v: 3; css: string; defs: string; slides: Record<string, string>; palettes: string[] };

/** What a frame shows: the bake (with the reader's palette block), the live path, or nothing yet. */
export type BakeState = { kind: 'pending' } | { kind: 'live' } | { kind: 'ready'; bake: HomeBake; palette: string; mode: 'light' | 'dark' };

/** The slide box every home deck renders at (the engine's default 16:9 size). */
const SLIDE_W = 1280;
const SLIDE_H = 720;

export function slidesMode(): 'baked' | 'live' | 'source' {
	const m = /[?&]slides=(live|source)(?:&|$)/.exec(location.search)?.[1];
	return m === 'live' || m === 'source' ? m : 'baked';
}

/** The deck the live path draws: in `source` mode, with its motion off, so the bake keeps the finished drawing. */
export function liveSample(deck: string): string {
	return slidesMode() === 'source' ? deck.replace(/^motion: on\n/m, '') : deck;
}

function readTheme(): { palette: string; mode: 'light' | 'dark' } {
	const root = document.documentElement;
	return { palette: root.getAttribute('data-palette') || 'cuoio', mode: root.getAttribute('data-mode') === 'dark' ? 'dark' : 'light' };
}

/** The site's palette and mode, followed live (the header picker rewrites the two attributes). */
function useSiteTheme() {
	const [theme, setTheme] = React.useState(readTheme);
	React.useEffect(() => {
		const mo = new MutationObserver(() =>
			setTheme((t) => {
				const n = readTheme();
				return n.palette === t.palette && n.mode === t.mode ? t : n;
			}),
		);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette', 'data-mode'] });
		return () => mo.disconnect();
	}, []);
	return theme;
}

// How long the page waits for the bake or a palette before it draws the slides live instead.
const FETCH_TIMEOUT_MS = 10_000;

// One fetch per visit, however many frames ask.
let bakeLoad: Promise<HomeBake> | null = null;
function loadBake(base: string): Promise<HomeBake> {
	bakeLoad ??= fetch(`${base}bake.json`, { signal: timeoutSignal(FETCH_TIMEOUT_MS) })
		.then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
		.then((b: HomeBake) => {
			if (b?.v !== 3 || typeof b.slides !== 'object' || typeof b.css !== 'string' || typeof b.defs !== 'string') throw new Error('bake shape');
			return b;
		});
	return bakeLoad;
}

const paletteLoads = new Map<string, Promise<string>>();
/** One palette's color block, fetched once per visit; the default palette's when the name is unknown. */
function loadPalette(base: string, bake: HomeBake, name: string): Promise<string> {
	const file = bake.palettes.includes(name) ? name : 'cuoio';
	let p = paletteLoads.get(file);
	if (!p) {
		p = fetch(`${base}palettes/${file}.css`, { signal: timeoutSignal(FETCH_TIMEOUT_MS) }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))));
		paletteLoads.set(file, p);
		p.catch(() => paletteLoads.delete(file));
	}
	return p;
}

/**
 * The bake and the reader's palette block, or `live` when the page shows the live path, the bake does
 * not load, or it holds no drawing for one of `ids` (the slides this caller shows).
 */
export function useHomeBake(base: string | undefined, ids: readonly string[]): BakeState {
	const [mode] = React.useState(() => (base ? slidesMode() : 'live'));
	const theme = useSiteTheme();
	const [bake, setBake] = React.useState<HomeBake | 'failed' | null>(null);
	const [palette, setPalette] = React.useState<string | 'failed' | null>(null);
	const want = ids.join('\n');
	React.useEffect(() => {
		if (mode !== 'baked' || !base) return;
		let on = true;
		loadBake(base).then(
			(b) => on && setBake(want.split('\n').every((id) => typeof b.slides[id] === 'string') ? b : 'failed'),
			() => on && setBake('failed'),
		);
		return () => {
			on = false;
		};
	}, [base, mode, want]);
	React.useEffect(() => {
		if (!bake || bake === 'failed' || !base) return;
		let on = true;
		loadPalette(base, bake, theme.palette).then(
			(css) => on && setPalette(css),
			// A palette that will not load keeps the one on screen. With none yet, the slides draw live: the
			// base sheet alone has no colors.
			() => on && setPalette((p) => p ?? 'failed'),
		);
		return () => {
			on = false;
		};
	}, [bake, base, theme.palette]);
	if (mode !== 'baked' || bake === 'failed' || palette === 'failed') return { kind: 'live' };
	if (!bake || palette === null) return { kind: 'pending' };
	return { kind: 'ready', bake, palette, mode: theme.mode };
}

/** The three style blocks a baked frame carries after the frame's own: the base, the palette, the mode. */
function themeStyles(css: string, palette: string, mode: 'light' | 'dark'): string {
	return `<style id="bk-base">${sanitizeStyleText(css)}</style><style id="bk-pal">${sanitizeStyleText(palette)}</style><style id="bk-mode">:root{color-scheme:${mode}}</style>`;
}

/**
 * One baked slide, scaled to its box. The frame is written once (a rewrite would replay the motion); a
 * palette or mode change rewrites its two theme blocks in place. `onReady` fires once the slide's faces
 * are in, so a caller that reveals the frame never shows a fallback font. Renders nothing for an id the
 * bake does not hold.
 */
export function BakedSlide({
	state,
	id,
	deck,
	title,
	frame,
	className,
	onReady,
}: {
	state: Extract<BakeState, { kind: 'ready' }>;
	id: string;
	deck: string;
	title: string;
	/** The host box's lift, as DeckPreview's `frame` (lib/slide-frame.ts). */
	frame?: SlideFrameLift;
	className?: string;
	onReady?: () => void;
}) {
	const doc = state.bake.slides[id];
	const boxRef = React.useRef<HTMLDivElement>(null);
	const frameRef = React.useRef<HTMLIFrameElement>(null);
	const [scale, setScale] = React.useState(0);
	// The first palette and mode go into the srcdoc; later ones are written into the live document.
	// The slide's texture definitions go back first: the bake keeps one copy for all its slides. Then this site is
	// named in the slide's policy, or Firefox refuses its fonts.
	const [srcdoc] = React.useState(() => doc && nameOrigin(restoreDefs(doc, state.bake.defs), location.origin).replace('</head>', () => `${themeStyles(state.bake.css, state.palette, state.mode)}</head>`));
	// Writes the current palette and mode into the frame's document. Run on a change and again on load:
	// a change that lands before the frame loads finds only the blank document the frame starts with.
	const theme = React.useRef({ palette: state.palette, mode: state.mode });
	theme.current = { palette: state.palette, mode: state.mode };
	const paint = React.useCallback((palette: string, mode: 'light' | 'dark') => {
		const d = frameRef.current?.contentDocument;
		const pal = d?.getElementById('bk-pal');
		const md = d?.getElementById('bk-mode');
		const css = sanitizeStyleText(palette);
		if (pal && pal.textContent !== css) pal.textContent = css;
		if (md) md.textContent = `:root{color-scheme:${mode}}`;
	}, []);
	React.useEffect(() => paint(state.palette, state.mode), [paint, state.palette, state.mode]);
	// The engine draws the slide's 1px edge from the on-screen scale, as single-slide-render tells it.
	const edge = React.useCallback(() => {
		const w = boxRef.current?.clientWidth;
		if (w) frameRef.current?.contentDocument?.documentElement?.style.setProperty('--slide-edge-k', String(slideEdgeK(w)));
	}, []);
	React.useLayoutEffect(() => {
		const box = boxRef.current;
		if (!box) return;
		const size = () => {
			setScale(box.clientWidth / SLIDE_W);
			edge();
		};
		size();
		const ro = new ResizeObserver(size);
		ro.observe(box);
		return () => ro.disconnect();
	}, [edge]);
	const motionRef = React.useRef<FrameHosts | null>(null);
	React.useEffect(() => () => motionRef.current?.dispose(), []);
	const readyRef = React.useRef(onReady);
	readyRef.current = onReady;
	const onLoad = React.useCallback(() => {
		const d = frameRef.current?.contentDocument;
		if (!d) return;
		paint(theme.current.palette, theme.current.mode);
		edge();
		motionRef.current ??= createFrameHosts(
			() => frameRef.current,
			() => deck,
		);
		motionRef.current.sync();
		const ready = () => readyRef.current?.();
		void d.fonts.ready.then(ready, ready);
	}, [deck, edge, paint]);
	if (!srcdoc) return null;
	return (
		<div ref={boxRef} className={className ?? 'relative aspect-video w-full overflow-hidden'} style={frame ? slideFrameStyle(frame) : undefined} data-slide-frame={frame ? '' : undefined}>
			<iframe
				ref={frameRef}
				title={title}
				tabIndex={-1}
				sandbox="allow-same-origin"
				srcDoc={srcdoc}
				onLoad={onLoad}
				data-baked={id}
				className="pointer-events-none absolute top-0 left-0 border-0"
				style={{ width: SLIDE_W, height: SLIDE_H, transform: `scale(${scale})`, transformOrigin: '0 0', visibility: scale ? 'visible' : 'hidden' }}
			/>
		</div>
	);
}
