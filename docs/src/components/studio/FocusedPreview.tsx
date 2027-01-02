// THE EDITOR'S LIVE PREVIEW, driven by the focus hub.
//
// The Studio shell decides WHAT deck the preview renders (the viewed set, the theme, the size);
// this wrapper decides WHICH slide and page of it, from the hub, and reports back what the
// preview can show. It is its own component so the one thing that changes with every caret
// line — the line the caret is on — re-renders this wrapper, not the shell. Even here it is
// read only while the shown slide can split (a portrait split, a split panes slide): elsewhere
// the line does not decide anything, and the selector returns '' so a caret move is free.
//
// Three kinds of "more than one page", one route each:
//   · a HEADING-SPLIT slide (`# A` then `## B` in one chunk, the engine's default split): its
//     rendered slides are hub SECTIONS. The per-slide count map (`paneCounts`) carries the
//     section count and `panePage` names the focused section;
//   · a split PANES slide: the same map, and the caret's pane picks the page unless navigation
//     asked for one (`pageIndex`);
//   · a STRUCTURAL split (portrait/square): the caret line picks the page, or `pageIndex`.
//
// THE LEAD (engineering/decisions/2026-12-22-preview-from-hub.md). The shell takes each keystroke in a transition, so
// its props trail the editor by a whole shell render (13 / 21 / 44 ms at 50 / 300 / 1,000 slides, the typing census).
// The hub holds the new text at once. On the hub's frame lane this wrapper draws that text, but only when it is the
// editor's newest emission (`lead()`, the text the shell is about to commit) and every input the render reads is one
// the shell would hand it for that text: the same front matter, the same units and heading parts, the focus on the
// shown slide, and no pane slides. Otherwise the preview waits for the commit, as before. A commit that pairs the shell
// with the editor clears the lead; until then the lead's text stands, so a trailing commit never draws an older text.
// The draw itself waits until that frame has been painted: the frame is the one that shows the typed letter, and a
// draw inside it held the letter back (engineering/decisions/2026-12-27-compose-typing-transition.md). It then runs
// ahead of React's render of the shell, which had been taking its turn first and held the slide back (`afterPaint`).

import * as React from 'react';
import DeckPreview, { type DeckPreviewProps, type PreviewLead } from '@/components/DeckPreview';
import type { DeckIndex } from '@/lib/deck-outline';
import type { FocusHub } from '@/lib/fuoco/hub';
import { unitText } from '@/lib/fuoco/outline';
import { useFocus } from '@/lib/fuoco/react';
import { frontMatterBlock } from '../../lib/front-matter';
import { SLIDE_SEP } from './deck-ops';
import { mayHavePaneSlides } from './pane-probe';
import { hasDrawnFence } from './slide-thumb';
import { slideRendered } from './studio-store';

type PaneMod = typeof import('./pane-pages');

/** Run `fn` right after the frame this is called in has painted, before queued work of normal priority (a React
 *  transition's slices) where the browser has priorities. Safari has none: a timer there. Returns the cancel. */
function afterPaint(fn: () => void): () => void {
	const tasks = (globalThis as { scheduler?: Partial<Scheduler> }).scheduler;
	if (typeof tasks?.postTask !== 'function') {
		const t = setTimeout(fn, 0);
		return () => clearTimeout(t);
	}
	const off = new AbortController();
	// It rejects when canceled. An error `fn` threw is still raised.
	void tasks.postTask(fn, { priority: 'user-blocking', signal: off.signal }).catch((e: unknown) => {
		if (!off.signal.aborted) throw e;
	});
	return () => off.abort();
}

export type FocusedPreviewProps = Omit<DeckPreviewProps, 'slideIndex' | 'caretText' | 'pageIndex' | 'panePage' | 'runIsSlides' | 'onSplitPage' | 'lead'> & {
	hub: FocusHub;
	index: DeckIndex;
	/** The chunks on show (full-deck indices), and which of them the preview shows. */
	viewChunks: readonly number[];
	viewIndex: number;
	/** The module that reads a split panes slide's caret page. The counts are `paneCounts`, Lente's pages per slide. */
	paneMod: PaneMod | null;
	/** The shown chunk's text. */
	slideText: string;
	/** The editor's newest text while the shell's commit of it is pending, else undefined. Passed only where the preview
	 *  may draw the hub's text first (the full lens, no live session, no local components): see THE LEAD above. */
	lead?: () => string | undefined;
	/** The shell's text, its front matter, and the front matter the preview renders with (`previewFm`). */
	source: string;
	fm: string;
	frontMatter: string;
};

export function FocusedPreview({ hub, index, viewChunks, viewIndex, paneMod, slideText, sample, lead, source, fm, frontMatter, ...rest }: FocusedPreviewProps) {
	const chunk = viewChunks[viewIndex] ?? -1;
	const ahead = React.useRef<PreviewLead>({ inputs: null }).current;
	// The props this preview last COMMITTED, for the hub's frame lane to check the lead against.
	const at = `${viewIndex}|${rest.slideCount}|${rest.paneCounts?.join(',') ?? ''}`;
	const held = React.useRef({ source, fm, frontMatter, index, chunk, at, lead, panes: !!rest.paneCounts });
	React.useLayoutEffect(() => {
		held.current = { source, fm, frontMatter, index, chunk, at, lead, panes: !!rest.paneCounts };
		// A commit paired with the editor (or a shell that stopped leading) wins over the lead's text. It may change no
		// input the change trigger sees (a trailing commit already carried its shape), so it draws once here; when that
		// is what the frame shows, the change trigger's check makes it free.
		const next = lead?.();
		if (ahead.inputs && (next === undefined || next === source)) {
			ahead.inputs = null;
			ahead.settle?.();
		}
	});
	const leads = !!lead;
	React.useEffect(() => {
		if (!leads) return;
		let cancel: (() => void) | null = null;
		const draw = () => {
			cancel = null;
			// By the time it runs, a commit may have drawn the text and cleared the lead.
			if (ahead.inputs) ahead.run?.();
		};
		const off = hub.subscribe(
			(f) => f.rev,
			() => {
				const o = hub.outline();
				const p = held.current;
				const f = hub.get();
				const ix = p.index;
				if (!o || o.source !== p.lead?.() || o.source === p.source || f.unitIndex !== p.chunk || o.units.length !== ix.units.length) return;
				if (p.panes || o.units.some((u, i) => u.parts.length !== ix.units[i].parts.length) || mayHavePaneSlides(o.source) || frontMatterBlock(o.source) !== p.fm) return;
				const slides = o.units.map((_, i) => unitText(o, i));
				const text = p.frontMatter + slides.join(SLIDE_SEP);
				ahead.inputs = { sample: text, slideMarkdown: p.frontMatter + slides[f.unitIndex], drawn: hasDrawnFence(text), at: p.at };
				// The last key's draw is still waiting: keys come faster than the browser gets to it (a held key). Draw in this
				// frame, or every key would put the draw off again and the slide would stand still until the typing stops.
				if (cancel) {
					cancel();
					draw();
				} else cancel = afterPaint(draw);
			},
			{ edits: true },
		);
		return () => {
			cancel?.();
			off();
		};
	}, [hub, leads, ahead]);
	const sections = index.units[chunk]?.parts.length ?? 1;
	// A slide's panes split when it makes more pages than it has heading parts (Lente's `pageRuns`).
	const counts = rest.paneCounts;
	const panesSplitAt = (i: number) => (counts?.[i] ?? 1) > (index.units[viewChunks[i] ?? -1]?.parts.length ?? 1);
	const paneSplit = panesSplitAt(viewIndex);
	// Whether the caret line decides anything about the shown slide. Learned from the preview's own
	// report (a structural split is known only once rendered at this size) or the pane map.
	const [splits, setSplits] = React.useState(false);
	const caretMatters = sections === 1 && (splits || paneSplit);
	const line = useFocus(hub, (f) => (caretMatters ? f.line : ''));
	const focusChunk = useFocus(hub, (f) => f.unitIndex);
	const section = useFocus(hub, (f) => f.part);
	const page = useFocus(hub, (f) => f.page);
	const onThis = focusChunk === chunk;

	let panePage: number | undefined;
	let pageIndex: number | undefined;
	if (sections > 1) panePage = onThis ? section : 0;
	else {
		pageIndex = onThis && page !== null ? page : undefined;
		if (paneSplit && paneMod) panePage = paneMod.panePageOfCaret(slideText, sample, line);
	}

	const deckRuns = sections > 1 || !!counts?.some((_, i) => panesSplitAt(i));
	const onSplitPage = React.useCallback<NonNullable<DeckPreviewProps['onSplitPage']>>(
		(report) => {
			const c = viewChunks[report.slide];
			const ch = c === undefined ? undefined : index.units[c];
			const many = (ch?.parts.length ?? 1) > 1;
			setSplits(report.canSplit);
			// A one-part slide the render split counts as it rendered, wherever the deck's pages are named (studio-store
			// `deckPages`): stored under the slide's text with the deck's front matter, the text this render drew, when it
			// differs from Lente's count (`counts`). Not while the hub's newer text leads (THE LEAD above): the shell's index
			// still holds the older slide; and not for a render issued for another deck (a switch while it drew).
			if (c !== undefined && !many && report.page && !ahead.inputs && report.deck === (rest.deckId ?? '')) slideRendered(fm, unitText(index, c), report.page.count, counts?.[report.slide] ?? 1);
			// A heading-split slide's "pages" are hub sections, so it reports a run of one.
			hub.pages('preview', {
				unit: ch?.id ?? null,
				part: many ? hub.get().part : 0,
				count: many ? 1 : (report.page?.count ?? 1),
				shown: many ? 0 : (report.page?.index ?? 0),
				canSplit: report.canSplit || deckRuns,
			});
		},
		[hub, index, viewChunks, deckRuns, fm, ahead, counts, rest.deckId],
	);

	return <DeckPreview {...rest} lead={ahead} sample={sample} slideIndex={viewIndex} caretText={line} panePage={panePage} pageIndex={pageIndex} runIsSlides={sections > 1} onSplitPage={onSplitPage} />;
}
