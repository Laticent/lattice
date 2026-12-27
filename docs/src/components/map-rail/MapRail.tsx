// A MAP OF THE DECK: a rail of small tiles, one per unit, drawn from Veduta's map window.
//
// This is the first connector for Veduta's second window (docs/src/lib/veduta). The rail never
// decides what to mount. Each time the reader scrolls it, resizes it or moves the focus, it asks
// `windowFor` for an intent and mounts exactly that: the tiles near the rail's own view, each at
// the fidelity Veduta names. A tile at `live` gets the host's picture (a pooled preview frame),
// a tile at `wireframe` gets a sketch read from the slide's source, and every other tile is an
// offset in a spacer and costs nothing. A host with no live pictures leaves `live` out, and the
// rail reports that as a live capacity of zero, so the core stops asking for them.
//
// WHY NOT ONE TILE PER UNIT. A deck of 500 slides would hold 500 buttons and, once each wanted a
// picture, 500 frames. The window holds the visible tiles plus two rows either side, so the cost
// follows the rail's size, not the deck's.
//
// The rail knows nothing about decks. It takes a count, a focus and a few callbacks. The Playground
// feeds it from the Fuoco hub and the rendered index (playground/PlaygroundMap.tsx); the Studio
// will feed it from its own hub.

import { ChevronDown, ChevronLeft, ChevronRight, ChevronsDown, ChevronsLeft, ChevronsRight, ChevronsUp, ChevronUp } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { createVeduta, type Tier } from '@/lib/veduta';
import { wheelSideways } from '@/lib/wheel-sideways';
import type { Block, Wire } from './wireframe';

export type RailStep = 'first' | 'prev' | 'next' | 'last';

export interface MapRailProps {
	/** How many units the rail maps. */
	count: number;
	/** The focused unit, 0-based. */
	focus: number;
	/** The reader picked a unit. */
	onPick: (unit: number) => void;
	/** The reader asked to move by a step; the host resolves it against the focus hub. `key` is true for an arrow, Home or End on the rail, which must not take keyboard focus away from it. */
	onStep: (action: RailStep, via?: { key: boolean }) => void;
	/** The sketch of a unit. Called only for units in the window, and the host should memoize it. */
	wire: (unit: number) => Wire;
	/** The screen-reader name of a unit ("Slide 4, Overview"). */
	label: (unit: number) => string;
	/** The picture of a unit, called only for units Veduta asks at `live`. Omit for a sketch-only rail. */
	live?: (unit: number) => React.ReactNode;
	/** A still picture of a unit (poster-cache.ts), for units Veduta asks at `poster` (a tile that misses the live budget
	 *  falls to it before the sketch) and, while `posterBudget` is above 0, as the floor under a `live` tile, so a tile
	 *  whose pooled frame has not been re-pointed to it yet shows its last picture rather than a sketch. Return null
	 *  when there is none yet: the sketch shows. */
	poster?: (unit: number) => React.ReactNode | null;
	/** How many tiles may be posters at once (default 0, so Veduta never asks for one). */
	posterBudget?: number;
	/** Wraps the tile list, so a host's frame pool can position its frames over the tiles. The pool passes its
	 *  capacity to `report` (a `PreviewPool`'s `onSettle` does), and the rail hands it to Veduta's `settle` as the
	 *  live cap, so no more tiles are asked live than the pool can hold. */
	wrap?: (tiles: React.ReactNode, report: (pool: { capacity: number }) => void) => React.ReactNode;
	/** The slide's width over its height, from the deck's box. */
	aspect: number;
	/** `vertical` is a rail beside the preview; `horizontal` is a strip under it. */
	orientation: 'vertical' | 'horizontal';
	/** The least number of tiles that may be live at once (default 8). The rail raises it to cover the tiles on screen, since the budget caps what a pool RETAINS, never what the reader sees. The pool's reported capacity caps it. */
	liveBudget?: number;
	/** STILLS FIRST: start the mount with no live tiles and promote them one at a time in idle time, nearest the focus
	 *  first, once the page has loaded. Until a tile is promoted it shows its poster, or its sketch. Each live tile is a
	 *  whole engine document, and mounting the window's worth at once was the bulk of the Studio's load-time blocking
	 *  (`npm run perf:load`, MAP=1). Off by default: a host opts in. */
	ramp?: boolean;
	/** The host's stage (the big preview beside the rail) is a live view on the same page: name what one costs and
	 *  Veduta charges it to the same live budget as the tiles, and ranks it first. The rail adds the same cost to
	 *  the budget and the cap, so it never takes a tile from the map. The Studio's stage is one frame by ruling
	 *  (Veduta README, "Why the Studio's stage is one frame"), so in production this price binds nothing. Omit it
	 *  when the stage is not priced. */
	stage?: { cost: number };
	/** A short visible caption beside a tile's number (the Studio's layout class, which the pill navigator showed
	 *  and no slide renders). Called only for mounted tiles. Return '' for none. Passing it moves the number and the
	 *  caption off the picture into a pill-shaped row under it (CAPTION_BAND), which adds to each tile's length. */
	caption?: (unit: number) => string;
	/** A small decoration for a tile's top corner (the Studio's Live presence dots), called only for mounted tiles.
	 *  Decorative: the host lists the same facts in words elsewhere. Return null for none. */
	mark?: (unit: number) => React.ReactNode | null;
	/** The units the rail has mounted, each time that set changes, so a host can pin their posters (poster-cache.ts). */
	onWindow?: (units: readonly number[]) => void;
	/** A stable React key for a unit (the Studio's slide id), so a tile follows its slide when slides are inserted or
	 *  moved before it rather than being rewritten in place. Default: the unit's index. */
	keyOf?: (unit: number) => React.Key;
	/** Something to sit beside the FOCUSED tile, outside its button (the Studio's slide menu ⋯). With a caption, it sits
	 *  at the caption's right end, which keeps room for it. Called only for the focused unit. The rail knows nothing about
	 *  what it does. */
	adorn?: (unit: number) => React.ReactNode | null;
	/** Draw first, previous, next and last and the position (default). A host that already has its own stepping beside the rail (a walk bar) turns them off. */
	controls?: boolean;
	className?: string;
}

/** Space round the tiles and between them, in px. */
const PAD = 8;
/** The ramp's pacing (MapRailProps `ramp`): the wait after a promotion before the next is asked for, and the longest an
 *  idle callback may wait. */
const RAMP_GAP_MS = 250;
const RAMP_IDLE_MAX_MS = 3000;
const GAP = 8;
/** The caption row under a captioned tile's picture: a 22px pill and the 6px above it. */
export const CAPTION_BAND = 28;

export interface Geometry {
	/** A tile's size along the scroll axis, and across it. */
	main: number;
	cross: number;
	/** One tile plus its gap: the distance between two tiles' starts. */
	pitch: number;
	/** The length of the scroll content. */
	total: number;
}

/** Tile geometry for a rail whose scroll axis is `viewCross` px thick. `band` is the caption row each tile carries
 *  under its picture, so the picture keeps the slide's aspect and the row adds to the tile. A captioned strip tile is
 *  never narrower than a 16:9 one, whatever the deck's shape: a portrait, square, story or phone-shape picture sits in
 *  the middle with room either side, so the caption keeps its number, name and ⋯ (the owner's call, 2026-10-30).
 *  Pure, so a test can pin it. */
export function geometryFor(count: number, viewCross: number, aspect: number, orientation: 'vertical' | 'horizontal', band = 0): Geometry {
	const a = aspect > 0 ? aspect : 16 / 9;
	const cross = Math.max(1, viewCross - PAD * 2);
	const main = orientation === 'vertical' ? cross / a + band : Math.max(1, cross - band) * (band ? Math.max(a, 16 / 9) : a);
	const pitch = main + GAP;
	return { main, cross, pitch, total: PAD * 2 + Math.max(0, count) * pitch - (count > 0 ? GAP : 0) };
}

/** The wireframe's shapes, as SVG in a 0-100 box high and `100 * aspect` wide. */
function Sketch({ wire, aspect }: { wire: Wire; aspect: number }) {
	const w = 100 * (aspect > 0 ? aspect : 16 / 9);
	const m = 7;
	const shapes: React.ReactNode[] = [];
	let y = m;
	if (wire.title) {
		shapes.push(<rect key="t" x={m} y={y} width={Math.min(w - m * 2, 28 + wire.title.length * 1.6)} height={8} rx={1.5} className="fill-current opacity-70" />);
		y += 14;
	}
	const draw = (b: Block, k: number) => {
		const left = w - m * 2;
		switch (b) {
			case 'text':
				shapes.push(<rect key={k} x={m} y={y} width={left} height={3.2} rx={1} className="fill-current opacity-35" />, <rect key={`${k}b`} x={m} y={y + 6} width={left * 0.8} height={3.2} rx={1} className="fill-current opacity-35" />);
				y += 14;
				break;
			case 'list':
				for (let i = 0; i < 3; i++) shapes.push(<circle key={`${k}d${i}`} cx={m + 2} cy={y + 2 + i * 8} r={1.6} className="fill-current opacity-55" />, <rect key={`${k}l${i}`} x={m + 7} y={y + i * 8} width={left * (0.7 - i * 0.1)} height={3.6} rx={1} className="fill-current opacity-35" />);
				y += 26;
				break;
			case 'table':
				shapes.push(<rect key={k} x={m} y={y} width={left} height={22} rx={1.5} className="fill-none stroke-current opacity-45" strokeWidth={0.9} />, <path key={`${k}p`} d={`M${m} ${y + 7.3}H${m + left}M${m} ${y + 14.7}H${m + left}M${m + left / 3} ${y}V${y + 22}M${m + (left * 2) / 3} ${y}V${y + 22}`} className="stroke-current opacity-35" strokeWidth={0.8} fill="none" />);
				y += 28;
				break;
			case 'image':
				shapes.push(<rect key={k} x={m} y={y} width={left} height={26} rx={1.5} className="fill-current opacity-18" />, <path key={`${k}p`} d={`M${m} ${y + 26}L${m + left * 0.35} ${y + 10}L${m + left * 0.6} ${y + 20}L${m + left * 0.8} ${y + 13}L${m + left} ${y + 26}Z`} className="fill-current opacity-30" />);
				y += 32;
				break;
			case 'code':
				shapes.push(<rect key={k} x={m} y={y} width={left} height={24} rx={1.5} className="fill-current opacity-30" />, <rect key={`${k}a`} x={m + 3} y={y + 4} width={left * 0.5} height={2.6} rx={1} className="fill-current opacity-45" />, <rect key={`${k}c`} x={m + 3} y={y + 11} width={left * 0.7} height={2.6} rx={1} className="fill-current opacity-45" />);
				y += 30;
				break;
			case 'quote':
				shapes.push(<rect key={k} x={m} y={y} width={2} height={16} rx={1} className="fill-current opacity-60" />, <rect key={`${k}q`} x={m + 6} y={y + 1} width={left * 0.7} height={3.4} rx={1} className="fill-current opacity-35" />);
				y += 22;
				break;
		}
	};
	wire.blocks.forEach(draw);
	return (
		<svg viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" role="presentation" aria-hidden className="absolute inset-0 size-full text-[var(--text-muted)]">
			{shapes}
		</svg>
	);
}

interface Plan {
	units: number[];
	tiers: Map<number, Tier>;
	sig: string;
}
const EMPTY: Plan = { units: [], tiers: new Map(), sig: '' };

export function MapRail({ count, focus, onPick, onStep, wire, label, live, poster, posterBudget = 0, caption, mark, adorn, keyOf, onWindow, wrap, aspect, orientation, liveBudget = 8, ramp = false, stage, controls = true, className }: MapRailProps) {
	const vertical = orientation === 'vertical';
	const scrollerRef = React.useRef<HTMLDivElement>(null);
	const veduta = React.useRef<ReturnType<typeof createVeduta>>(null as unknown as ReturnType<typeof createVeduta>);
	if (!veduta.current) veduta.current = createVeduta();
	const [viewCross, setViewCross] = React.useState(0);
	const [plan, setPlan] = React.useState<Plan>(EMPTY);
	// `data-plan-at` on the scroller: the offset the plan ON SCREEN was asked for. A scroll reaches the tiers a frame
	// later (onScroll → requestAnimationFrame → refresh → setPlan → React commit), so a reader of `data-tier` right after
	// setting `scrollTop` sees the previous position's tiers. A test that waits on a tier waits on this first
	// (docs/e2e/studio-map-posters.spec.ts: its walk moved on before a tile that was about to go live was captured; #3045).
	// Written to the DOM, not to state, so a scroll that keeps the same plan does not re-render the rail.
	const askedSig = React.useRef<string | null>(null); // null until a plan has been asked for
	const shownSig = React.useRef('');
	const askedAt = React.useRef(0);
	// The tile a step key was pressed on, until the step lands; null when no key is waiting.
	const keyNav = React.useRef<number | null>(null);
	const keyNavTimer = React.useRef(0);
	React.useEffect(() => () => window.clearTimeout(keyNavTimer.current), []);
	const band = caption ? CAPTION_BAND : 0;
	const geo = React.useMemo(() => geometryFor(count, viewCross, aspect, orientation, band), [count, viewCross, aspect, orientation, band]);
	// A strip picture narrower than its tile (a deck taller than 16:9) is centered, with this much room either side.
	const side = band && !vertical ? Math.max(0, (geo.main - Math.max(1, geo.cross - band) * (aspect > 0 ? aspect : 16 / 9)) / 2) : 0;
	const liveOn = !!live;
	const stageOn = !!stage;
	const posterOn = !!poster;
	const stageCost = stage && Number.isFinite(stage.cost) ? Math.max(0, stage.cost) : 0;
	// How many map tiles the ramp lets go live so far (see `ramp`). Infinity once it has finished, or with no ramp.
	const [rampLive, setRampLive] = React.useState(ramp ? 0 : Number.POSITIVE_INFINITY);
	// What the window would ask for with no ramp: the ramp stops there.
	const rampWant = React.useRef(0);
	// Read through a ref, not a dependency of `refresh`: a step must re-ask Veduta, but must not re-run the scroll-to-focus
	// effect below, which keys on `refresh` and pulls a hand-scrolled rail back to the focused tile.
	const rampRef = React.useRef(rampLive);
	rampRef.current = rampLive;
	// The pool's capacity, as it reported it (undefined until a pool has, or with no pool at all).
	const [poolCap, setPoolCap] = React.useState<number | undefined>(undefined);
	const report = React.useCallback((pool: { capacity: number }) => {
		if (!Number.isFinite(pool.capacity)) return;
		const cap = Math.max(0, Math.floor(pool.capacity));
		setPoolCap((c) => (c === cap ? c : cap));
	}, []);

	/** Ask Veduta what the rail's view needs and keep the answer if it changed. */
	const refresh = React.useCallback(() => {
		const el = scrollerRef.current;
		if (!el || !count || viewCross <= 0) {
			// No plan to stand behind: an empty rail claims no offset.
			askedSig.current = null;
			if (el) delete el.dataset.planAt;
			setPlan((p) => (p.sig === '' ? p : EMPTY));
			return;
		}
		const pos = vertical ? el.scrollTop : el.scrollLeft;
		const len = vertical ? el.clientHeight : el.clientWidth;
		const intent = veduta.current.windowFor({
			policy: 'pip',
			stage: 'paged',
			count,
			focus: Math.max(0, Math.min(count - 1, focus)),
			viewports: { map: { y: pos, h: len, top: PAD, pitch: geo.pitch, cols: 1 } },
			// The budget covers the tiles on screen, plus the stage when the host prices it. It is not capped here: the
			// pool's reported capacity reaches the core through `settle` (below) and caps it there.
			budget: {
				live: (liveOn ? Math.min(rampRef.current, (rampWant.current = Math.max(liveBudget, Math.ceil(len / geo.pitch) + 1))) : 0) + stageCost,
				poster: posterOn && Number.isFinite(posterBudget) ? Math.max(0, posterBudget) : 0,
				wireframe: Infinity,
				stageTier: stageOn ? 'live' : 'placeholder',
				mapTile: liveOn ? 'live' : 'wireframe',
				cost: { stage: stageCost, map: 1 },
			},
		});
		const sig = intent.mapUnits.map((i) => `${i}${intent.tiers.map.get(i)}`).join(',');
		askedAt.current = pos;
		if (sig === askedSig.current && sig === shownSig.current) el.dataset.planAt = String(Math.round(pos));
		askedSig.current = sig;
		setPlan((p) => (p.sig === sig ? p : { units: intent.mapUnits, tiers: intent.tiers.map, sig }));
	}, [count, focus, geo.pitch, liveBudget, liveOn, posterOn, posterBudget, stageOn, stageCost, vertical, viewCross]);


	// Measure the rail's thickness (the axis the tiles scale to) and re-ask when it changes.
	// The scroller shows NO scrollbar (`data-scrollbar="none"`, native-widgets.css), so the thickness read here
	// cannot change when the tiles start to overflow: a scrollbar that came and went with the content made the
	// tiles shrink and grow in a loop (React #185 wherever scrollbars take space). It used to reserve a permanent
	// track (`overflow-*-scroll`) for the same reason, an empty strip whenever nothing scrolled; the owner chose no
	// bar at all (2026-11-21). The wheel (lib/wheel-sideways.ts), a trackpad swipe and the keys navigate it; only a rail with `controls` also has first/last chevrons. `refresh` is read through a ref so
	// this effect does not re-run, and so re-measure, every time it changes.
	// A horizontal rail scrolls sideways under a mouse wheel (lib/wheel-sideways.ts); a vertical rail scrolls natively.
	React.useEffect(() => {
		const el = scrollerRef.current;
		if (!el || vertical) return;
		return wheelSideways(el);
	}, [vertical]);

	const refreshRef = React.useRef(refresh);
	refreshRef.current = refresh;

	// THE RAMP: one more live tile per step. The first step waits for the page's `load` and then for idle time, so the stage
	// and the rest of the page are drawn and answering before any tile's document is built. Each later step waits
	// RAMP_GAP_MS and then for idle time again: the gap lets the tile just promoted fetch and start its document, which
	// is when it blocks, so the next promotion lands after that work instead of on top of it. An idle callback never
	// waits past RAMP_IDLE_MAX_MS, so a page that is never idle still fills its map.
	React.useEffect(() => {
		if (!liveOn || !Number.isFinite(rampLive)) return;
		// Each step re-asks the plan with the new budget (through the ref, see `rampRef`).
		refreshRef.current();
		// Nothing to promote on an empty or unmeasured rail: wait for it, or the ramp would count up forever and then
		// promote every tile at once when the rail appears.
		if (!count || viewCross <= 0) return;
		if (rampWant.current > 0 && rampLive >= rampWant.current) {
			setRampLive(Number.POSITIVE_INFINITY);
			return;
		}
		let gap = 0;
		let idle = 0;
		let alive = true;
		const step = () => {
			if (alive) setRampLive((n) => n + 1);
		};
		const whenIdle = () => {
			if (!alive) return;
			if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(step, { timeout: RAMP_IDLE_MAX_MS });
			else gap = window.setTimeout(step, 0);
		};
		const onLoad = () => {
			gap = window.setTimeout(whenIdle, rampLive === 0 ? 0 : RAMP_GAP_MS);
		};
		if (document.readyState === 'complete') onLoad();
		else window.addEventListener('load', onLoad, { once: true });
		return () => {
			alive = false;
			window.removeEventListener('load', onLoad);
			window.clearTimeout(gap);
			if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
		};
	}, [liveOn, rampLive, count, viewCross]);
	React.useLayoutEffect(() => {
		const el = scrollerRef.current;
		if (!el) return;
		const read = () => setViewCross(vertical ? el.clientWidth : el.clientHeight);
		read();
		if (typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver(() => {
			read();
			refreshRef.current();
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, [vertical]);

	const raf = React.useRef(0);
	const onScroll = React.useCallback(() => {
		if (raf.current) return;
		raf.current = requestAnimationFrame(() => {
			raf.current = 0;
			refresh();
		});
	}, [refresh]);
	React.useEffect(
		() => () => {
			if (raf.current) cancelAnimationFrame(raf.current);
		},
		[],
	);

	// The focus moved, or the list or its geometry did: bring the focused tile into view if it is not
	// (a reader scrolling the rail by hand is left alone while their tile is on screen), then re-ask.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the focus, the pitch and the count are the triggers; the body reads the DOM.
	React.useLayoutEffect(() => {
		const el = scrollerRef.current;
		if (el && count && focus >= 0 && geo.pitch > 0 && viewCross > 0) {
			const start = PAD + focus * geo.pitch;
			const end = start + geo.main;
			const pos = vertical ? el.scrollTop : el.scrollLeft;
			const len = vertical ? el.clientHeight : el.clientWidth;
			if (start < pos || end > pos + len) {
				const to = Math.max(0, start - (len - geo.main) / 2);
				if (vertical) el.scrollTop = to;
				else el.scrollLeft = to;
			}
		}
		refresh();
	}, [focus, geo.pitch, count, viewCross, refresh]);

	// Tell Veduta what is mounted. Only `cap` changes what it asks next (the core reads `map` and `live` only
	// under a test switch), so this keeps the held run for the hysteresis band and reports the live capacity:
	// zero for a host with no pictures, which keeps every tile at the sketch, and otherwise what the pool
	// reported, plus the stage's cost when the host prices its stage, since the cap is page-wide. The very
	// first ask of a mount runs before any settle, so it is uncapped; the settle after it carries the cap and,
	// because that changes what Veduta holds, re-asks at once (the pool clamps the extra meanwhile, so nothing
	// shows). A capacity that changes later re-asks the same way, so a smaller pool is never left over-asked.
	// THE FOCUSED TILE IS ALWAYS RENDERED, even when a hand scroll has taken it out of Veduta's window (2026-10-27-slide-
	// structure-strip.md §9). It is the rail's one tab stop, and a focused button that unmounts drops keyboard focus to
	// the page. Rendered outside the window, not added to it: it costs one sketch (or its poster) at its own offset, and
	// Veduta's plan, its hysteresis and the live budget are untouched.
	const pinned = focus >= 0 && focus < count && !plan.units.includes(focus);
	const units = pinned ? [...plan.units, focus] : plan.units;
	const tabStop = focus >= 0 && focus < count ? focus : (plan.units[0] ?? -1);
	const liveMounted = liveOn ? plan.units.filter((i) => plan.tiers.get(i) === 'live').length : 0;
	const liveCap = !liveOn ? 0 : poolCap === undefined ? undefined : poolCap + stageCost;
	const heldCap = React.useRef<number | undefined>(undefined);
	React.useEffect(() => {
		const next = veduta.current.settle({ map: plan.units, live: liveMounted, ...(liveCap === undefined ? {} : { cap: { live: liveCap } }) });
		const held = next ? next.caps.live : undefined;
		if (held !== heldCap.current) {
			heldCap.current = held;
			refreshRef.current();
		}
	}, [plan, liveMounted, liveCap]);

	React.useLayoutEffect(() => {
		shownSig.current = plan.sig;
		const el = scrollerRef.current;
		if (el && askedSig.current !== null && plan.sig === askedSig.current) el.dataset.planAt = String(Math.round(askedAt.current));
	}, [plan]);

	const onWindowRef = React.useRef(onWindow);
	onWindowRef.current = onWindow;
	React.useEffect(() => {
		onWindowRef.current?.(plan.units);
	}, [plan]);
	const posterFloor = posterOn && posterBudget > 0;

	// After a key moved the focus, put keyboard focus on the new current tile. A jump (Home, End) lands on a tile
	// the window has not mounted yet, so the request waits for it, and gives up after a second.
	// A new plan can land BEFORE the step does (the map still laying out): the current tile is then still the old one, and
	// taking it would leave the focus a slide behind, so the request also waits for the focus to move. And a person who has
	// gone elsewhere since the key (a click into the editor, after an arrow at the deck's end) keeps the focus there.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the focus and the plan are the triggers (the tile may not be mounted until the plan lands); the body reads the DOM.
	React.useEffect(() => {
		if (keyNav.current === null || keyNav.current === focus) return;
		const at = document.activeElement;
		if (at && at !== document.body && !scrollerRef.current?.contains(at)) {
			keyNav.current = null;
			return;
		}
		const tile = scrollerRef.current?.querySelector<HTMLElement>('button[aria-current="true"]');
		if (tile) {
			keyNav.current = null;
			tile.focus({ preventScroll: true });
			return;
		}
		const t = window.setTimeout(() => {
			keyNav.current = null;
		}, 1000);
		return () => window.clearTimeout(t);
	}, [focus, plan]);

	const onKeyDown = (e: React.KeyboardEvent) => {
		// A modified arrow is someone else's chord (a host's ⇧⌘→), and a key a host already answered is not a step.
		if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
		const next = vertical ? 'ArrowDown' : 'ArrowRight';
		const prev = vertical ? 'ArrowUp' : 'ArrowLeft';
		const action: RailStep | null = e.key === next || e.key === (vertical ? 'ArrowRight' : 'ArrowDown') ? 'next' : e.key === prev || e.key === (vertical ? 'ArrowLeft' : 'ArrowUp') ? 'prev' : e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : null;
		if (!action) return;
		e.preventDefault();
		// The request lasts a second at most, so a key that moves nothing (at the end of the deck) cannot leave it
		// armed to take keyboard focus from wherever the reader goes next.
		keyNav.current = focus;
		window.clearTimeout(keyNavTimer.current);
		keyNavTimer.current = window.setTimeout(() => {
			keyNav.current = null;
		}, 1000);
		onStep(action, { key: true });
	};

	const Prev = vertical ? ChevronUp : ChevronLeft;
	const Next = vertical ? ChevronDown : ChevronRight;
	const First = vertical ? ChevronsUp : ChevronsLeft;
	const Last = vertical ? ChevronsDown : ChevronsRight;
	const atStart = count === 0 || focus <= 0;
	// With no focused tile (a reader lens hides the focus before every shown slide) First is still a move.
	const atFirst = count === 0 || focus === 0;
	const atEnd = count === 0 || focus >= count - 1;
	const btn = 'grid min-h-8 min-w-8 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11';

	const tiles = (
		<ol className="relative m-0 list-none p-0" style={vertical ? { height: geo.total, width: '100%' } : { width: geo.total, height: '100%' }}>
			{units.map((i) => {
				const tier = plan.tiers.get(i) ?? (posterFloor ? 'poster' : 'wireframe');
				// What the tile DRAWS, which a host can narrow below its tier: a live tile whose host returns no frame (the
				// Studio, once a poster exists) shows its poster. `data-tier` stays the plan; `data-shows` is the picture.
				const liveNode = tier === 'live' && live ? live(i) : null;
				const posterNode = poster && (tier === 'poster' || (tier === 'live' && posterFloor)) ? poster(i) : null;
				const shows = liveNode ? 'live' : posterNode ? 'poster' : tier === 'placeholder' ? 'placeholder' : 'sketch';
				const on = i === focus;
				const at = PAD + i * geo.pitch;
				// The window mounts a few tiles of a long deck, so each says where it sits in the whole list: a screen reader
				// then hears "4 of 40", as it did on the pill navigator, which listed every slide.
				return (
					<li key={keyOf ? keyOf(i) : i} aria-setsize={count} aria-posinset={i + 1} className="absolute" style={vertical ? { top: at, left: PAD, width: geo.cross, height: geo.main } : { left: at, top: PAD, height: geo.cross, width: geo.main }}>
						<button
							type="button"
							onClick={() => onPick(i)}
							aria-current={on ? 'true' : undefined}
							aria-label={label(i)}
							tabIndex={i === tabStop ? 0 : -1}
							data-tier={tier}
							data-shows={shows}
							data-unit={i}
							className={cn(
								'group relative block size-full select-none text-left outline [-webkit-touch-callout:none] outline-2 outline-offset-[3px] transition-[outline-color]',
								band ? 'outline-transparent focus-visible:outline-[var(--accent)]' : on ? 'outline-[var(--accent)]' : 'outline-transparent hover:outline-[color-mix(in_srgb,var(--accent)_45%,var(--border))] focus-visible:outline-[var(--accent)]',
							)}
						>
							{/* With a caption the picture is a box above it and carries the ring; without one it fills the tile. */}
							<span
								className={cn('absolute top-0 block', band ? 'transition-shadow' : 'inset-x-0 bottom-0', band && (on ? 'shadow-[0_0_0_2px_var(--accent)]' : 'group-hover:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_45%,var(--border))]'))}
								style={band ? { bottom: band, left: side, right: side } : undefined}
							>
								{/* The sketch is the floor: it is there before a picture and under one. */}
								{tier !== 'placeholder' && (
									<span className="absolute inset-0 block bg-card">
										<Sketch wire={wire(i)} aspect={aspect} />
									</span>
								)}
								{posterNode ? <span className="pointer-events-none absolute inset-0 block">{posterNode}</span> : null}
								{liveNode ? <span className="pointer-events-none absolute inset-0 block">{liveNode}</span> : null}
								{mark ? <span aria-hidden className={cn('pointer-events-none absolute top-1 z-10 flex', band ? 'left-1' : 'right-1')}>{mark(i)}</span> : null}
							</span>
							{band ? (
								// THE CAPTION IS THE PILL: the same number badge, name and current-slide fill as the pill strip
								// (SlideRail.tsx), so the two strips differ only by the picture. It hugs its text, like a pill; on the
								// current tile with an adornment (the ⋯, outside this button) it runs to the tile's right edge and leaves
								// the ⋯ room there.
								<span className={cn('absolute bottom-0 left-0 flex h-[22px] min-w-0 items-center gap-1.5 rounded-md border pl-[3px] pr-1.5 transition-colors', on && adorn ? 'right-0' : 'max-w-full', on ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-transparent group-hover:border-border', on && adorn && 'pr-7 [@media(pointer:coarse)]:pr-11')}>
									<span className={cn('grid h-4 min-w-4 shrink-0 place-items-center rounded px-0.5 font-mono text-[10px] font-bold tabular-nums', on ? 'bg-primary text-primary-foreground' : 'bg-[color-mix(in_srgb,var(--border)_22%,transparent)] text-muted-foreground')}>{i + 1}</span>
									{caption?.(i) ? <span aria-hidden className={cn('min-w-0 truncate font-mono text-[11px] leading-4', on ? 'text-[var(--accent)]' : 'text-muted-foreground')}>{caption(i)}</span> : null}
								</span>
							) : (
								<span className="absolute bottom-1 left-1 right-1 z-10 flex min-w-0 items-end gap-1">
									<span className="shrink-0 rounded-sm bg-[color-mix(in_srgb,var(--bg)_85%,transparent)] px-1 font-mono text-[10px] font-bold leading-4 text-[var(--text-heading)]">{i + 1}</span>
								</span>
							)}
						</button>
						{on && adorn ? adorn(i) : null}
					</li>
				);
			})}
		</ol>
	);

	return (
		<nav aria-label="Slide map" data-map-rail={orientation} className={cn('flex min-h-0 min-w-0 bg-[var(--bg-alt)]', vertical ? 'h-full flex-col border-l border-border' : 'h-full w-full flex-row border-t border-border', className)}>
			{controls && (
			<div className={cn('shrink-0 gap-1 p-1', vertical ? 'grid grid-cols-4 [@media(pointer:coarse)]:grid-cols-2' : 'grid grid-cols-2 content-center')}>
				<button type="button" className={btn} aria-label="Map, first slide" disabled={atFirst} onClick={() => onStep('first')}>
					<First className="size-4" aria-hidden />
				</button>
				<button type="button" className={btn} aria-label="Map, previous slide" disabled={atStart} onClick={() => onStep('prev')}>
					<Prev className="size-4" aria-hidden />
				</button>
				<button type="button" className={btn} aria-label="Map, next slide" disabled={atEnd} onClick={() => onStep('next')}>
					<Next className="size-4" aria-hidden />
				</button>
				<button type="button" className={btn} aria-label="Map, last slide" disabled={atEnd} onClick={() => onStep('last')}>
					<Last className="size-4" aria-hidden />
				</button>
				{vertical && (
					<span className="col-span-4 text-center font-mono text-[10px] text-muted-foreground [@media(pointer:coarse)]:col-span-2" >
						{count ? `${focus >= 0 ? Math.min(count, focus + 1) : '-'} / ${count}` : ''}
					</span>
				)}
			</div>
			)}
			{/* `data-ramp`: "on" while the ramp is still promoting tiles, "done" once the window holds what it asks for (or with no
			    ramp). A test that counts a full map's frames waits for "done" (docs/e2e/studio-map.spec.ts `poolFilled`). */}
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys are the roving-tabindex pattern over the tile buttons inside it; the buttons are the interactive elements */}
			<div ref={scrollerRef} data-scrollbar="none" data-ramp={liveOn && Number.isFinite(rampLive) ? 'on' : 'done'} onScroll={onScroll} onKeyDown={onKeyDown} className={cn('min-h-0 min-w-0 flex-1', vertical ? 'overflow-y-scroll overflow-x-hidden' : 'overflow-x-scroll overflow-y-hidden')}>
				{wrap ? wrap(tiles, report) : tiles}
			</div>
		</nav>
	);
}
