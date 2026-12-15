// Export options — what review layers ride along into an exported artifact.
//
// The deck's three channels export to their NATIVE homes automatically: the
// speaker note → the PPTX notes field, the accessibility description → the PPTX
// image alt text / HTML aria. Comments are the exception: they are app-state
// review feedback (not the deck source), so whether they enter a shared artifact
// is a per-export DECISION the author makes at export time — a wrong assumption
// either way is bad (leak private review notes into a board PDF, OR silently drop
// the feedback the recipient needs). This module models that decision + turns the
// chosen comments into the sticky-note payload the PDF exporter consumes.
//
// See engineering/decisions/2026-07-04-comments-layer.md (the PDF sticky-note
// export was the documented follow-on this delivers).

import { scanMetaSource } from '../../../../lib/core/meta-scan.mjs';
import { getFrontMatter } from '../../lib/front-matter';
import { listComments, type SlideComment } from './slide-comments';

/** Which comments ride into the export. */
export type CommentScope = 'all' | 'open';

export type ExportOptions = {
	/** Add the deck's comments to the PDF as sticky-note annotations. */
	commentsInPdf: boolean;
	/** All comments, or only the unresolved (open) ones. */
	commentScope: CommentScope;
	/** Carry the deck's `.lattice` inside the file, so it re-opens in the Studio
	 *  (embedded-source.ts). Opt-in: the source holds speaker notes and hidden slides.
	 *  Comments never ride in it, whatever `commentsInPdf` says. */
	embedSource: boolean;
	/** Office formats: every paragraph becomes a real text box (Calco), over a picture of
	 *  the slide with its text removed. Off: one picture per slide. */
	editable: boolean;
	/** Leave the speaker notes out of the file's notes pane (the CLI's `--strip-notes`). Only the
	 *  formats that write a notes pane offer it: LibreOffice, and PowerPoint with editable text.
	 *  Off by default: notes ride, so you can present your own file (#1833, the owner's 2026-11-08
	 *  ruling). The re-openable copy carries the deck's own source, notes included, so this switch
	 *  turns re-openable off. */
	stripNotes: boolean;
	/** One page per step of a `_build` / `_focusSteps` slide (the CLI's `--steps`), each keeping its slide's page
	 *  number. Off by default: a file you send reads one slide a page, at rest. Offered only when the deck steps. */
	steps: boolean;
	/** The PDF as a handout: each slide with its `@handout` notes, as the Print drawer's Handout layout prints it
	 *  (deck-export.js `buildHandoutPdf`). Never a speaker note. On by default for a deck with handout notes: it was
	 *  written to be read later (owner, 2026-12-14). Offered only on a PDF of a deck that has handout notes; a handout
	 *  carries no comments, no steps and no re-openable copy. */
	handoutNotes: boolean;
};

/** Does the deck carry a handout note (`<!-- @handout{…} -->`) on any slide? Outside code fences, where it is an
 *  example, not a note. The four notes: engineering/decisions/2026-11-20-four-notes.md. */
export function deckHasHandouts(source: string | undefined): boolean {
	if (!source) return false;
	// CommonMark fences: up to 3 spaces of indent, 3+ backticks or tildes; the closer is the same character, at least as
	// long, with nothing after it; an unclosed fence runs to the end of the document.
	let fence: { char: string; len: number } | null = null;
	const prose: string[] = [];
	for (const line of source.split(/\r?\n/)) {
		const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
		if (fence) {
			if (m && m[1][0] === fence.char && m[1].length >= fence.len && !m[2].trim()) fence = null;
			continue;
		}
		if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
			fence = { char: m[1][0], len: m[1].length };
			continue;
		}
		prose.push(line);
	}
	return /<!--\s*@handout\{/.test(prose.join('\n'));
}

/** Does any slide of `source` set `build` or `focusSteps`, in a directive comment (`<!-- _build -->`) or a record
 *  (`<!-- @meta{focus-steps="row 1 | row 2"} -->`)? Read through the shared reader (lib/core/meta-scan.mjs), so a deck
 *  written in records steps as one written in comments. A directive in a code fence is an example, not a setting. */
export function slidesStep(source: string): boolean {
	return scanMetaSource(source).slides.some(({ resolved }) => resolved.has('build') || resolved.has('focusSteps'));
}

/** Does the deck hold a slide that steps? A `_build` or `_focusSteps` directive, or a `build:` key in the front matter
 *  (only there: a `build: npm run build` line in a slide's code is not a deck-wide build). */
export function deckSteps(source: string | undefined): boolean {
	if (!source) return false;
	if (slidesStep(source)) return true;
	const deckWide = getFrontMatter(source, 'build');
	return deckWide !== undefined && deckWide.trim() !== 'none';
}

// The re-openable switch is remembered PER DECK: a deck you share with collaborators keeps
// it on, a board deck you send outside keeps it off, and neither decision leaks into the
// other. Browser storage, because it is a convenience — a lost value only means the switch
// starts off, which is the safe default.
const EMBED_KEY = (deckId: string) => `lattice-studio-embed-source:${deckId}`;

/** Was the deck last exported re-openable? Off when unknown. */
export function loadEmbedSource(deckId: string | undefined): boolean {
	if (!deckId) return false;
	try {
		return localStorage.getItem(EMBED_KEY(deckId)) === '1';
	} catch {
		return false;
	}
}

export function saveEmbedSource(deckId: string | undefined, on: boolean): void {
	if (!deckId) return;
	try {
		if (on) localStorage.setItem(EMBED_KEY(deckId), '1');
		else localStorage.removeItem(EMBED_KEY(deckId));
	} catch {
		// Storage blocked (private window): the switch still applies to this export.
	}
}

/** A single PDF sticky note — a title (who) + the comment body. */
export type PdfAnnotation = { title: string; contents: string };

/** Does a scope admit this comment? `open` drops resolved ones. */
function inScope(c: SlideComment, scope: CommentScope): boolean {
	return scope === 'all' || !c.resolved;
}

/**
 * Is this comment placeable — in scope AND anchored to a slide that still exists?
 * `slideCount` (the deck's rendered slide count) bounds the anchor: a comment left
 * on slide 5 that now points past a shortened deck (slides deleted after commenting,
 * the documented index-anchoring limit) has no page to land on. Both the panel count
 * and the export payload use THIS predicate, so "N notes" always equals N embedded —
 * the two can never disagree. Omit `slideCount` to skip the upper bound.
 */
function placeable(c: SlideComment, scope: CommentScope, slideCount?: number): boolean {
	if (!inScope(c, scope)) return false;
	if (c.slide < 1) return false;
	if (slideCount != null && c.slide > slideCount) return false;
	return true;
}

/** How many comments a deck would contribute under a scope (for the panel count). */
export function commentCount(deckId: string | undefined, scope: CommentScope, slideCount?: number): number {
	if (!deckId) return 0;
	return listComments(deckId).filter((c) => placeable(c, scope, slideCount)).length;
}

/**
 * Build the per-page sticky-note payload for the PDF exporter. The result is
 * index-aligned to the deck's slides: `annotations[i]` is the note list for the
 * (0-based) page i / 1-based slide i+1 — the same 1-based slide index a comment is
 * anchored to and the deck rail shows. Empty/absent entries mean "no notes on that
 * page". A resolved comment is tagged in its title so the reader can tell state.
 *
 * Note on alignment: comments anchor to the SOURCE slide index (front matter
 * stripped — the rail's basis), which is 1:1 with the rendered PDF pages for a
 * normal deck. A layout that auto-splits one source slide into several rendered
 * pages (`split: headings`) can drift here — the same known index-anchoring limit
 * the comments decision doc records; reorder-stable anchoring is the Yjs-era fix.
 * `slideCount` bounds the anchor so a comment pointing past a shortened deck is
 * dropped rather than silently lost off the end (see `placeable`); pass it so the
 * embedded count matches the panel's.
 */
export function buildCommentAnnotations(deckId: string | undefined, scope: CommentScope, slideCount?: number): PdfAnnotation[][] {
	const byPage: PdfAnnotation[][] = [];
	if (!deckId) return byPage;
	for (const c of listComments(deckId)) {
		if (!placeable(c, scope, slideCount)) continue;
		const page = c.slide - 1;
		(byPage[page] ||= []).push({
			title: c.resolved ? `${c.author} · resolved` : c.author,
			contents: c.body,
		});
	}
	return byPage;
}
