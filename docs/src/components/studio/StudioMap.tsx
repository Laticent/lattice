// THE STUDIO'S SLIDE MAP — a rail of the deck's slides beside (or under) the focused preview.
//
// The second connector for Veduta's map window, after the Playground's (playground/PlaygroundMap.tsx).
// The rail itself is generic (map-rail/MapRail.tsx); this host feeds it from the Studio's own pieces:
//
//   · the FOCUS HUB. The Studio's hub already holds the focused part and every view reports to it, so
//     the rail only READS it (`useFocus`) and PICKS through `onPick`, the same call a pill makes, which
//     expands a collapsed preview and moves the hub. There is no second focus and nothing to echo.
//   · the VIEWED SET. A reader lens reshapes the deck (`viewChunks`), so the rail's units are the parts of
//     the chunks on show, in order, exactly as `SlideRail` lists its pills. A unit's number is its place in
//     the view, which is what the counter and the PDF print under that lens.
//   · LIVE TILES from the Studio's pooled preview frames (preview-pool.tsx), drawn from the same look as the
//     main preview (palette, mode, finish CSS) so a tile is the slide the preview shows. The pool reports its
//     capacity and the rail passes it to Veduta's `settle`; the focused preview is priced as the stage under
//     the same live budget (`STAGE`).
//   · LIVE PRESENCE. Where the map sits beside the slide the shell hides the pill navigator (the map is the
//     navigator there), so what the pills carried moves onto the tiles: the dots that say who else is on a slide
//     (`people`) and, outside the Read stop, the slide's layout class as a caption (`classLabels`).
//   · POSTERS. Once a tile's live picture has rendered and the rail is still, the pool captures it
//     (preview-pool.tsx `onPicture`) and the picture goes into a content-addressed cache
//     (map-rail/poster-cache.ts). From then on the tile shows the poster and its frame goes back to the pool:
//     a live frame exists to make a poster, not to keep showing what one already shows. Posters are kept across
//     visits (map-rail/poster-store.ts), so a returning reader's map mounts no frames for an unchanged deck.
//     The rail's mounted window is pinned.
//
// Loaded only when the map is on (React.lazy in StudioShell): the Studio's eager bundle is budgeted.

import { EyeOff } from 'lucide-react';
import * as React from 'react';
import { MapRail, type RailStep } from '@/components/map-rail/MapRail';
import { createPosterCache, posterKey } from '@/components/map-rail/poster-cache';
import { createPosterStore } from '@/components/map-rail/poster-store';
import { useSettled } from '@/components/map-rail/use-settled';
import { wireOf } from '@/components/map-rail/wireframe';
import { SlideMenuButton, type StripActions, useStripMenuGestures } from '@/components/studio/strip-actions';
import type { DeckIndex } from '@/lib/deck-outline';
import type { FocusHub } from '@/lib/fuoco/hub';
import { flatPart, partText, type UnitId, unitText } from '@/lib/fuoco/outline';
import { useFocus } from '@/lib/fuoco/react';
import { deckDerivedFactsFor, type SingleSlideOptions } from '@/playground/single-slide-render';
import { slideSourceHidden } from '../../../../lib/diagnostics/slice-equivalence-core.mjs';
import { slideClass, slideClasses } from '../../lib/deck-lint';
import { liveColor } from './live/live-model';
import { type CapturePicture, PooledThumbFace, PreviewPool } from './preview-pool';
import type { RailPerson } from './SlideRail';
import { hasDrawnFence } from './slide-thumb';

export interface StudioMapProps {
	hub: FocusHub;
	index: DeckIndex;
	/** The chunk indices on show, in order: every chunk, or a reader lens's set. */
	view: readonly number[];
	/** Move the focus to a part; the shell's own rail pick (it expands a collapsed preview first). */
	/** A pick names the slide by its Lente id, never its position: an id still names the same slide after an edit. */
	onPick: (unit: UnitId, section: number, via?: { key: boolean }) => void;
	options: SingleSlideOptions;
	/** The viewed deck as the main preview renders it, and its front matter. */
	sample: string;
	front: string;
	paletteOverride?: string;
	extraTheme?: { name: string; css: string };
	modeOverride?: 'light' | 'dark';
	extraCss?: string;
	/** The slide's width over its height. */
	aspect: number;
	orientation: 'vertical' | 'horizontal';
	/** People on each chunk (full-deck index), drawn as dots on the chunk's first tile, as the pills draw them. */
	people?: ReadonlyMap<number, readonly RailPerson[]>;
	/** Caption each tile with its slide's layout class, as the pills label them outside the Read stop. */
	classLabels?: boolean;
	/** Called once the map has mounted, so the shell hides the pills only when there is a map to replace them. */
	onReady?: () => void;
	/** The slide menu and its doors (components/studio/strip-actions), on the full view only; absent, the map only navigates. */
	actions?: StripActions;
	/** An empty deck's one tile, "+ Add your first slide", where the map edits. */
	onAddFirst?: () => void;
}

/** The focused preview beside the rail is one live document on the same page, so Veduta charges it to the same
 *  live budget as the tiles and the rail reports the pool's capacity plus this one frame. */
const STAGE = { cost: 1 };

/** How many tiles may show a poster at once, and how many bytes of posters the cache keeps beyond the pinned window.
 *  A poster is a JPEG at tile size, measured at about 6 to 15 KB, so 8 MB holds several hundred slides. */
const POSTER_TILES = 24;
const POSTER_BYTES = 8 * 1024 * 1024;

/** The posters kept across visits (map-rail/poster-store.ts): a returning reader's map paints them before any live frame
 *  mounts. One store for the module, opened on first use; its keys are complete addresses, so it is shared safely. */
const STORE = createPosterStore('feybon-studio-posters');

/** The capture's own version, in every poster key. The engine build is already in the key (`options.themeBase`), but the
 *  capture pipeline is not: bump this when pool-capture.ts, its font sheet or the slide camera change what a poster
 *  looks like, so stored posters are retired with it. 3: the slide camera replaced html-to-image, whose posters drew every
 *  chart black (2026-12-11). 4: a poster could be taken before the slide's diagram was drawn (2026-12-31). */
const POSTER_FORMAT = 4;

/** A library photo reference anywhere in a slide's inputs, matched as the resolver matches it (case-insensitive). */
const ASSET = /asset:/i;

/** A plain (non-underscore) directive comment carries onto every later slide, Marp's rule, so it is part of what a
 *  slide looks like even though it is not in the slide's text. `header` and `footer` set their own slide
 *  only (audit §11r), so they are not carried. */
const CARRIED = /<!--\s*(?!_|(?:header|footer|paginate)\s*:)[A-Za-z][\w-]*\s*:[\s\S]*?-->/g;
/** The record spelling of the same carry (`<!-- @meta{class=dark, carry} -->`). Over-matching is fine: this is a cache key. */
const CARRIED_RECORD = /<!--\s*(?:@meta)?\{(?:(?!-->)[\s\S])*?\bcarry\b[\s\S]*?-->/g;

/**
 * A DIAGNOSTIC CEILING for the map's frame pool, read once from `localStorage['feybon-studio-map-slots']` (an
 * integer, clamped by the pool to 1..HARD_MAX_SLOTS). Unset, the pool keeps its own ceiling and nothing changes.
 * It exists so the capacity report can be shown binding on the real Studio (e2e/studio-map.spec.ts): no shipped
 * setting lowers the ceiling, so without it the report always carries 28 and never limits what the rail asks for.
 */
function diagnosticSlots(): number | undefined {
	try {
		const n = Number.parseInt(window.localStorage.getItem('feybon-studio-map-slots') ?? '', 10);
		return Number.isFinite(n) && n > 0 ? n : undefined;
	} catch {
		return undefined;
	}
}

interface Item {
	unit: number;
	section: number;
	flat: number;
}

// At the Read stop the caption row still runs, holding the number alone, so every stop draws the same picture size in
// the same 116px strip (StudioShell.tsx).
const NO_CLASS = () => '';

interface Look {
	index: DeckIndex;
	items: readonly Item[];
}

// These two are made OUT HERE because a closure keeps every value that any closure of its render reads. The pictures' callbacks change
// when typing pauses and the text's on every keystroke, so made in the component each kept the render holding the other's
// last version, and every past deck stayed in memory (#4609).

/** The poster key of part `i` in this look. */
const posterKeys =
	(look: Look, lookHash: string, carriedAt: readonly string[]) =>
	(i: number): string => {
		const it = look.items[i];
		return it ? posterKey(partText(look.index, it.unit, it.section), `${POSTER_FORMAT}\u0000${lookHash}\u0000${i}\u0000${carriedAt[i]}`) : '';
	};

/** A tile's picture handler. The tile outlives the render that made it (`liveCache`). */
const pictureOf = (onPicture: (i: number, capture: CapturePicture) => void, i: number) => (capture: CapturePicture) => onPicture(i, capture);

export default function StudioMap({ hub, index, view, onPick, options, sample, front, paletteOverride, extraTheme, modeOverride, extraCss, aspect, orientation, people, classLabels = false, onReady, actions, onAddFirst }: StudioMapProps) {
	const items = React.useMemo(() => {
		const out: Item[] = [];
		for (const unit of view) {
			const parts = index.units[unit]?.parts.length ?? 0;
			for (let section = 0; section < parts; section++) out.push({ unit, section, flat: flatPart(index, unit, section) });
		}
		return out;
	}, [index, view]);

	// The focused part's place in the view. A focus a lens hides sits on the nearest shown part before it, or on
	// none (-1) when the lens shows nothing before it: Next then goes to the first shown slide.
	const flat = useFocus(hub, (f) => f.flat);
	const focus = React.useMemo(() => {
		let at = -1;
		for (let i = 0; i < items.length; i++) if (items[i].flat <= flat) at = i;
		return at;
	}, [items, flat]);

	const textOf = React.useCallback((i: number) => (items[i] ? partText(index, items[i].unit, items[i].section) : ''), [items, index]);
	const wire = React.useCallback((i: number) => wireOf(textOf(i)), [textOf]);

	const go = React.useCallback(
		(i: number, via?: { key: boolean }) => {
			const it = items[Math.max(0, Math.min(items.length - 1, i))];
			if (it) onPick(index.units[it.unit].id, it.section, via);
		},
		[items, index, onPick],
	);
	const onStep = React.useCallback(
		(a: RailStep, via?: { key: boolean }) => go(a === 'first' ? 0 : a === 'last' ? items.length - 1 : a === 'next' ? focus + 1 : focus - 1, via),
		[go, items.length, focus],
	);
	// The pictures follow the deck once typing pauses (use-settled.ts); the sketches follow it at once.
	const input = React.useMemo(() => ({ sample, front, index, items, options, paletteOverride, extraTheme, modeOverride, extraCss }), [sample, front, index, items, options, paletteOverride, extraTheme, modeOverride, extraCss]);
	const look = useSettled(input);
	// ── POSTERS ── keyed by the slide's text and everything outside it that changes its picture: the look (theme,
	// palette, mode, finish CSS, front matter), the slide's place and the deck's length (a page number), and the plain
	// directives carried from earlier slides. A deck that trips a deck-derived fact (a divider's rail and total, a proof
	// run's ordinal, `glossary: auto`, an expander: single-slide-render.ts `DECK_DERIVED_FACTS`) draws a slide from the
	// whole deck, so its key carries the whole deck and any edit retires its posters.
	// Hashed once per look, so a key is a hash of the slide's text and a short string, not of the theme CSS again.
	const lookHash = React.useMemo(() => {
		const whole = deckDerivedFactsFor(look.sample).length > 0 ? look.sample : '';
		return posterKey(whole, JSON.stringify([look.front, look.paletteOverride ?? '', look.modeOverride ?? '', look.extraTheme?.name ?? '', look.extraTheme?.css ?? '', look.extraCss ?? '', look.options.themeBase, look.items.length]));
	}, [look]);
	const carriedAt = React.useMemo(() => {
		const out: string[] = [];
		let acc = '';
		for (const it of look.items) {
			out.push(acc);
			const text = partText(look.index, it.unit, it.section);
			for (const found of [text.match(CARRIED), text.match(CARRIED_RECORD)]) if (found) acc += found.join('');
		}
		return out;
	}, [look]);
	const keyOf = React.useMemo(() => posterKeys(look, lookHash, carriedAt), [look, lookHash, carriedAt]);
	const keyOfRef = React.useRef(keyOf);
	keyOfRef.current = keyOf;
	const [cache] = React.useState(() => createPosterCache<string>({ budget: POSTER_BYTES, release: (url) => URL.revokeObjectURL(url) }));
	// A capture that finishes after the map unmounts must not mint an object URL nothing will revoke.
	const mounted = React.useRef(true);
	React.useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			cache.clear();
		};
	}, [cache]);
	const [posterRev, setPosterRev] = React.useState(0);
	const inflight = React.useRef(new Set<string>());
	const onPicture = React.useCallback(
		(i: number, capture: CapturePicture) => {
			const key = keyOfRef.current(i);
			if (!key || cache.has(key) || inflight.current.has(key)) return;
			inflight.current.add(key);
			capture().then((blob) => {
				inflight.current.delete(key);
				if (!blob || !mounted.current) return;
				cache.set(key, URL.createObjectURL(blob), blob.size);
				setPosterRev((r) => r + 1);
				void STORE.put(key, blob);
			});
		},
		[cache],
	);
	// READ BACK what an earlier visit stored, for the tiles the rail has mounted. One re-render for the whole batch, and a key
	// is asked for once per mount: a miss stays a miss until a capture fills it.
	const asked = React.useRef(new Set<string>());
	const restore = React.useCallback(
		(keys: readonly string[]) => {
			const want = keys.filter((k) => k && !cache.has(k) && !asked.current.has(k));
			if (!want.length) return;
			for (const k of want) asked.current.add(k);
			Promise.all(want.map((k) => STORE.get(k).then((blob) => [k, blob] as const))).then((rows) => {
				if (!mounted.current) return;
				let got = 0;
				for (const [k, blob] of rows) {
					if (!blob || cache.has(k)) continue;
					cache.set(k, URL.createObjectURL(blob), blob.size);
					got++;
				}
				if (got) setPosterRev((r) => r + 1);
			});
		},
		[cache],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `posterRev` is the trigger (a poster arrived); the body reads the cache.
	const poster = React.useCallback(
		(i: number) => {
			// The same rule as a live tile: a slide edited since the pictures settled shows its sketch, never an old poster.
			const it = look.items[i];
			if (!it || partText(look.index, it.unit, it.section) !== textOf(i)) return null;
			const url = cache.get(keyOf(i));
			return url ? <img src={url} alt="" draggable={false} className="block size-full object-cover" /> : null;
		},
		[look, textOf, keyOf, cache, posterRev],
	);
	// The pinned window follows the rail's mounted tiles, and is re-keyed when the look changes under them.
	const windowUnits = React.useRef<readonly number[]>([]);
	const onWindow = React.useCallback(
		(units: readonly number[]) => {
			windowUnits.current = units;
			const keys = units.map((i) => keyOfRef.current(i)).filter(Boolean);
			cache.pin('map', keys);
			restore(keys);
		},
		[cache, restore],
	);
	React.useEffect(() => {
		const keys = windowUnits.current.map(keyOf).filter(Boolean);
		cache.pin('map', keys);
		restore(keys);
	}, [cache, keyOf, restore]);

	// One element per tile per look: React then skips a tile whose input did not change, so a keystroke does not
	// re-point the pool's frames (the pool's props effect runs after every render of a tile).
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new look is what empties the cache.
	const liveCache = React.useMemo(() => new Map<number, React.ReactNode>(), [look]);
	// A library photo named outside the slide's text (the front matter, the finish CSS) is in every slide's picture.
	// Case-insensitive, as the resolver is (lib/core/media-sources.js ASSET_REF), and the custom theme's CSS too.
	const usesAsset = React.useMemo(() => ASSET.test(`${look.front}${look.extraCss ?? ''}${look.extraTheme?.css ?? ''}`), [look]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `posterRev` is the trigger (a poster arrived); the body reads the cache.
	const live = React.useCallback(
		(i: number) => {
			const it = look.items[i];
			const text = it ? partText(look.index, it.unit, it.section) : '';
			// Until the pictures catch up with an edit, a tile whose slide changed keeps its sketch: a stale
			// picture of another slide, or one past the settled deck's end, is worse than none.
			if (!it || text !== textOf(i)) return null;
			// STILLS STAY STILLS. A tile whose poster is fresh shows it and mounts no frame: the poster is a capture of this
			// same slide in this same look (the key says so) with the slide's own fonts embedded (pool-capture.ts), so a frame
			// would draw the same picture at the cost of a whole engine document. A frame mounts only to make a poster: a
			// first visit, an edited slide, a new look. Measured with `npm run perf:load` (RETURN=1 CPU=4): a returning
			// reader's map went from 7 live frames to none, and the load's Speed Index from 3.4 s to 2.7 s.
			//
			// A slide that shows a library photo (`asset:name`) is the exception: the photo can be replaced under the same name, so
			// its slide text, and with it the poster's key, does not change when its picture does. Its frame keeps drawing.
			// The slide's text and the directives carried onto it from earlier slides (`carriedAt`, in its key too).
			if (!usesAsset && !ASSET.test(text) && !ASSET.test(carriedAt[i] ?? '') && cache.has(keyOf(i))) return null;
			const hit = liveCache.get(i);
			if (hit) return hit;
			const face = <PooledThumbFace options={look.options} sample={look.sample} slideIndex={i} slideCount={look.items.length} slideMarkdown={look.front + text} drawn={hasDrawnFence(text)} paletteOverride={look.paletteOverride} extraTheme={look.extraTheme} modeOverride={look.modeOverride} extraCss={look.extraCss} className="size-full" onPicture={pictureOf(onPicture, i)} />;
			liveCache.set(i, face);
			return face;
		},
		[look, liveCache, textOf, cache, keyOf, posterRev, usesAsset, carriedAt],
	);

	// A hidden slide (`@meta{hide}`) wears the eye-off mark on its tile, as its pill does (SlideRail.tsx): it stays in
	// the editor's order, and Present and every export leave it out (2026-11-06-hidden-slides.md). Cached by text.
	const hiddenByText = React.useRef(new Map<string, boolean>());
	const hiddenAt = React.useCallback(
		(i: number) => {
			// The `---` block's text: hiding belongs to the block, so a heading-split part shares it.
			const text = items[i] ? unitText(index, items[i].unit) : '';
			let h = hiddenByText.current.get(text);
			if (h === undefined) {
				if (hiddenByText.current.size > 4096) hiddenByText.current.clear();
				h = slideSourceHidden(text);
				hiddenByText.current.set(text, h);
			}
			return h;
		},
		[items, index],
	);
	const mark = React.useCallback(
		(i: number) => {
			const it = items[i];
			const here = it && it.section === 0 ? people?.get(it.unit) : undefined;
			const hidden = hiddenAt(i);
			if (!hidden && (!here || here.length === 0)) return null;
			return (
				<span className="flex items-center gap-1">
					{hidden && (
						<span data-map-hidden="" className="grid size-5 place-items-center rounded-md border border-border bg-[var(--bg)] text-muted-foreground">
							<EyeOff className="size-3" />
						</span>
					)}
					{here && here.length > 0 && (
						<span className="flex -space-x-1">
							{here.slice(0, 3).map((x) => (
								<span key={x.id} className="size-2.5 rounded-full border border-[var(--bg)]" style={{ background: liveColor(x.color) }} />
							))}
						</span>
					)}
				</span>
			);
		},
		[items, people, hiddenAt],
	);

	// Every engine slide's class in deck order, so a slide that only inherits a running `class:` is named by it (PR #3239).
	const deckClasses = React.useMemo(() => {
		const texts: string[] = [];
		for (let u = 0; u < index.units.length; u++) for (let k = 0; k < index.units[u].parts.length; k++) texts.push(partText(index, u, k));
		return slideClasses(texts);
	}, [index]);
	// A markdown parse per slide, so cached by text: a keystroke re-derives only the slide it touched.
	const classes = React.useRef(new Map<string, string>());
	const caption = React.useCallback(
		(i: number) => {
			const it = items[i];
			const inDeck = it ? deckClasses[flatPart(index, it.unit, it.section)] : undefined;
			if (inDeck !== undefined) return inDeck;
			const text = textOf(i);
			let c = classes.current.get(text);
			if (c === undefined) {
				if (classes.current.size > 4096) classes.current.clear();
				c = slideClass(text);
				classes.current.set(text, c);
			}
			return c;
		},
		[textOf, items, index, deckClasses],
	);

	// The accessible name carries the class too, as a pill's does outside Read; the visible caption is aria-hidden.
	const label = React.useCallback(
		(i: number) => {
			const title = wire(i).title;
			const cls = classLabels ? caption(i) : '';
			return `Slide ${i + 1}${hiddenAt(i) ? ', hidden' : ''}${title ? `, ${title.slice(0, 80)}` : ''}${cls ? ` (${cls})` : ''}`;
		},
		[wire, classLabels, caption, hiddenAt],
	);

	const onReadyRef = React.useRef(onReady);
	onReadyRef.current = onReady;
	React.useEffect(() => onReadyRef.current?.(), []);

	// ── THE SLIDE MENU (components/studio/strip-actions) ── on the rail's container, so MapRail, which the Playground shares, stays a
	// pure navigator: the menu's doors are native listeners here, and its ⋯ goes in the rail's one slot by the focus.
	const wrapRef = React.useRef<HTMLDivElement>(null);
	const slideOf = React.useCallback((el: Element) => {
		const it = items[Number((el as HTMLElement).dataset.unit)];
		return it ? { unit: it.unit, part: it.section } : null;
	}, [items]);
	const here = items[focus];
	useStripMenuGestures(wrapRef, {
		actions,
		slideOf,
		current: here && here.flat === flat ? { unit: here.unit, part: here.section } : null,
		rev: index.rev,
		count: items.length,
		scroller: () => wrapRef.current?.querySelector<HTMLElement>('[data-map-rail] .overflow-x-scroll, [data-map-rail] .overflow-y-scroll') ?? null,
		vertical: orientation === 'vertical',
	});
	// Tiles follow their slide's id, so a slide inserted or moved near the start moves the tiles after it instead of
	// rewriting every mounted tile in place (2026-10-27-slide-structure-strip.md §12 item 10 measures it).
	const tileKey = React.useCallback((i: number) => {
		const it = items[i];
		return it ? `${index.units[it.unit]?.id ?? it.unit}:${it.section}` : i;
	}, [items, index]);
	// The ⋯ is the caption pill's right-hand segment, as it is on the current pill (SlideRail.tsx), so it reuses the pill's
	// INSET shape. Every captioned tile is at least 16:9 wide (MapRail geometryFor), so it always has the room. On touch it
	// is 44px wide and its ::after lifts the hit area to 44px tall over the 22px caption.
	const adorn = React.useCallback(
		(i: number) => {
			const it = items[i];
			return actions && it ? <SlideMenuButton inset actions={actions} at={{ unit: it.unit, part: it.section }} className="absolute bottom-px right-px z-20 h-5 rounded-r-[5px] [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-y-3 [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:content-['']" /> : null;
		},
		[items, actions],
	);

	const [maxSlots] = React.useState(diagnosticSlots);
	return (
		<div ref={wrapRef} data-strip="map" className="relative size-full min-h-0 min-w-0">
			{!items.length && onAddFirst ? (
				<div className="flex size-full items-center border-t border-border bg-[var(--bg-alt)] px-2">
					<button type="button" onClick={onAddFirst} className="grid h-[72px] w-32 place-items-center rounded-md border border-dashed border-[var(--accent)] text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]">
						+ Add your first slide
					</button>
				</div>
			) : (
				<MapRail count={items.length} focus={focus} onPick={(i) => go(i)} onStep={onStep} wire={wire} label={label} live={live} poster={poster} posterBudget={POSTER_TILES} onWindow={onWindow} caption={classLabels ? caption : NO_CLASS} mark={mark} adorn={actions ? adorn : undefined} keyOf={tileKey} wrap={(tiles, report) => <PreviewPool maxSlots={maxSlots} onSettle={report}>{tiles}</PreviewPool>} aspect={aspect} orientation={orientation} stage={STAGE} ramp controls={orientation === 'vertical'} />
			)}
		</div>
	);
}
