// THE EMPTY DECK'S START GRID: what Compose shows under its one empty line while the deck has no slide.
//
// Design: engineering/decisions/2026-11-17-compose-empty-deck.md (the owner picked design C, after an independent
// UI/UX review scored it 8.0 to the centered button's 7.0). Choosing the first slide is the whole job on an empty
// deck, so the choices are on the page, not behind a button: four starting slides drawn with the add-slide picker's
// own `Tile` and live previews (HARD RULE #15: no second picker), and a link to the whole picker. Typing is the other
// way in, and Compose's empty line takes it. Nothing here opens by itself.

import type * as React from 'react';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { PreviewPool } from './preview-pool';
import { type PickerItem, Tile } from './SlidePickerTile';

/** The starting slides, in this order: a deck opens on its title slide, so `title` leads. No Blank tile: typing makes
 *  that slide. */
export const START_SLIDES = ['title', 'content', 'cards-grid', 'big-number'] as const;

const noDetail = () => {};

/** The four tiles, from the CATALOG only: a saved local component named `title` or `content` is the author's own layout,
 *  not the starting slide this grid promises (the checker on #3273). Local entries come first in the insert list, so a
 *  plain `find` let one shadow the catalog's. */
export function startPicks(items: readonly PickerItem[]): PickerItem[] {
	return START_SLIDES.map((n) => items.find((i) => i.name === n && i.bucket !== 'local')).filter((i): i is PickerItem => !!i);
}

/** A tile's box before the catalog has loaded: the `Tile` card's own frame, slide box and name line, empty, so the grid
 *  has its final size from the first frame and the tiles fill in place (the owner's iPhone recording, 2026-12-07). */
export function TileSlot(): React.ReactElement {
	return (
		<div aria-hidden="true" data-tile-slot="" className="flex flex-col overflow-hidden rounded-xl border-2 border-border bg-card">
			<span className="block px-2 pt-2"><span className="block aspect-video w-full rounded-sm bg-muted-foreground/10" /></span>
			<span className="block px-2 pt-1.5 font-mono text-[11.5px] font-semibold">&nbsp;</span>
			<span className="pb-1.5" />
		</div>
	);
}

/** The link to the whole picker. No count until the catalog has loaded: "Browse all 0 layouts" read as an empty catalog. */
export function browseLabel(count: number): string {
	return count > 0 ? `Browse all ${count} layouts` : 'Browse all layouts';
}

const SECTION = 'flex w-full max-w-[560px] cursor-auto flex-col items-center gap-3 text-center font-sans';
const LIST = 'm-0 grid w-full list-none grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2.5 p-0 text-left';
const BROWSE = 'min-h-11 rounded-md px-2 text-[14px] font-semibold text-[var(--accent)] underline underline-offset-4 hover:text-[var(--text-heading)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

/** The heading and the hint, shared by the grid and its pre-paint copy. `quiet` (the copy) carries no ids: the app's grid owns them. */
function StartWords({ quiet }: { quiet?: boolean }): React.ReactElement {
	return (
		<>
			<h2 id={quiet ? undefined : 'cs-empty-title'} className="m-0 font-serif text-[22px] font-semibold text-[var(--text-heading)]">
				Start your deck
			</h2>
			{/* The hint is body size, not a caption: it names the other way in. A phone has no keyboard until a tap, and
			    the whole canvas is that tap (ComposeView `.cs-empty-start`). */}
			<p id={quiet ? undefined : 'cs-empty-hint'} className="m-0 text-[15px] text-[var(--text-body)]">
				Pick a first slide, or <span className="[@media(pointer:coarse)]:hidden">just start typing</span>
				<span className="hidden [@media(pointer:coarse)]:inline">tap here to start writing</span>
			</p>
		</>
	);
}

/** The grid as the pre-paint shell draws it (studio.astro), before the app or the catalog exists: the same words, four
 *  tile boxes and the link, in the app grid's boxes, so the hand-off to the live grid changes no box. */
export function EmptyDeckStartSkeleton(): React.ReactElement {
	return (
		<div aria-hidden="true" className={SECTION}>
			<StartWords quiet />
			<div className="relative w-full">
				<ul className={LIST}>
					{START_SLIDES.map((n) => (
						<li key={n} className="min-w-0"><TileSlot /></li>
					))}
				</ul>
			</div>
			<span className={`${BROWSE} inline-flex items-center`}>{browseLabel(0)}</span>
		</div>
	);
}

export function EmptyDeckStart({ items, options, frontMatter, paletteOverride, extraTheme, modeOverride, onInsert, onBrowse }: { items: readonly PickerItem[]; options: SingleSlideOptions; frontMatter?: string; paletteOverride?: string; extraTheme?: { name: string; css: string }; modeOverride?: 'light' | 'dark'; onInsert: (item: PickerItem) => void; onBrowse: () => void }): React.ReactElement {
	const picks = startPicks(items);
	return (
		<section aria-labelledby="cs-empty-title" aria-describedby="cs-empty-hint" data-empty-start="" className={SECTION}>
			<StartWords />
			{/* One frame per tile, and no more: the pool is this grid's own. */}
			<PreviewPool baseSlots={START_SLIDES.length} maxSlots={START_SLIDES.length} className="w-full">
				<ul aria-label="Starting slides" className={LIST}>
					{picks.map((item) => (
						<li key={item.name} className="min-w-0">
							<Tile item={item} options={options} frontMatter={frontMatter} paletteOverride={paletteOverride} extraTheme={extraTheme} modeOverride={modeOverride} onInsert={onInsert} onDetail={noDetail} />
						</li>
					))}
					{/* Until the catalog arrives, the rest of the four hold their places. */}
					{items.length === 0 && START_SLIDES.slice(picks.length).map((n) => (
						<li key={`slot-${n}`} aria-hidden="true" className="min-w-0"><TileSlot /></li>
					))}
				</ul>
			</PreviewPool>
			<button type="button" onClick={onBrowse} className={BROWSE}>
				{browseLabel(items.length)}
			</button>
		</section>
	);
}
