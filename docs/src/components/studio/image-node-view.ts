// THE IMAGE NODE VIEW — Compose draws a picture as a picture, and a tap opens its editor.
//
// Before this, a Library photo (`![alt](asset:harbor)`) was an `<img>` the browser could not load, so Compose showed a
// broken-image mark where the slide shows the photo. Now:
//
//   · A Library photo is drawn from the Studio's own name → URL map (media-urls.ts), the one the preview renders with, and
//     it redraws when the Library changes. A photo is drawn from a small copy of it (photo-drawing.ts).
//   · An image the author embedded as a data URI is drawn as it is: its bytes are in the document already.
//   · The Studio's own `sample:` art is drawn from the Studio's own sample folder (the one the preview resolves into), so the
//     portraits in an example like `team-profile` are pictures, not boxes. It reaches no other site (owner, 2026-11-17).
//   · Anything else (a web address, a relative file) is drawn as a stand-in that says what it is. The editor
//     fetches nothing the author did not put in the deck's own bytes, so opening a deck never reaches the network; the slide
//     preview beside Compose draws the real picture, under the Studio's own web-image setting.
//   · An old Marp `![bg right](…)` says so: Feybon draws it as a picture in the text since 2026-11-13, and Placement turns it
//     into the slide's photo.
//
// One button holds the drawing, as the inline objects do, so a press never moves the caret or raises a touch keyboard, and the
// click selects the node and opens its editor (inline-objects.ts `openObjectEditor`).
//
// Design: engineering/decisions/2026-10-21-compose-point-and-click.md §6.

import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { assetNameOf, bgKeywords, imageSourceKind, placementAt, sampleNameOf } from '@/lib/compose/image-objects';
import { openObjectEditor, repaintObjects } from '@/lib/compose/inline-objects';
import { ensureAssetUrlsFor, hasAssetName, onAssetUrlsChanged, studioSamplesBase } from './media-urls';
import { drawPhoto } from './photo-drawing';

/** The Library's name → URL map, as of the last read. Empty until the first read finishes. */
let urls: Record<string, string> = {};
let loaded = false;
const live = new Set<ImageView>();
let subscribed = false;

/** Read the map once and keep every drawn image current with the Library. The map holds the names; a photo's bytes
 *  are read when a node shows it (`requestPhoto`), not for the whole Library up front (#3644). */
function ensureMap(): void {
	if (subscribed) return;
	subscribed = true;
	const refresh = () => {
		// The Library changed: a photo that could not be read before may read now. An answer still in flight from before
		// the change must not mark it again (`generation`).
		unread.clear();
		generation++;
		void ensureAssetUrlsFor([]).then((m) => {
			urls = m;
			loaded = true;
			for (const v of live) v.paint();
			repaintObjects(); // a video's poster is a picture too
		});
	};
	onAssetUrlsChanged(refresh);
	refresh();
}

/** Read one photo's bytes, then repaint: a node asks for its own photo the first time it draws it. */
const requested = new Set<string>();
/** Names the Library holds whose bytes came back unreadable, until the Library next changes. Without it, each repaint
 *  asked again, and two such nodes repainting each other asked forever (the checker's finding on #3692). */
const unread = new Set<string>();
let generation = 0;
/** `fresh`: a node just made or edited asks once more even for a name marked unread, so one failed read does not mark
 *  it for good. A repaint is never fresh, so nodes repainting each other still never ask again. */
function requestPhoto(key: string, fresh = false): void {
	if (fresh) unread.delete(key);
	if (requested.has(key) || unread.has(key)) return;
	requested.add(key);
	const asked = generation;
	void ensureAssetUrlsFor([key])
		.then((m) => {
			urls = m;
			if (!m[key] && asked === generation) unread.add(key);
			for (const v of live) v.paint();
			repaintObjects();
		})
		.finally(() => requested.delete(key));
}

/**
 * The URL this page shows for a picture reference, the way an image node shows it: a Library photo (read on first ask, and
 * every object repaints when it lands), a sample, or a data URL. Null for a web address, which Compose never fetches, and for
 * a photo still loading. A video's `poster=` is drawn through it, so the editor shows the poster the slide shows.
 */
export function pictureUrlNow(src: string): string | null {
	ensureMap();
	const kind = imageSourceKind(src);
	const name = assetNameOf(src);
	if (kind === 'asset' && name) {
		const key = name.toLowerCase();
		if (Object.hasOwn(urls, key)) return urls[key];
		if (loaded && hasAssetName(key)) requestPhoto(key);
		return null;
	}
	if (kind === 'data') return src;
	const sample = kind === 'sample' ? sampleNameOf(src) : null;
	const samples = sample ? studioSamplesBase() : null;
	return sample && samples ? new URL(sample, samples).href : null;
}

/** What a stand-in says for an image the editor does not fetch. */
function describe(src: string, alt: string): string {
	if (alt.trim() && bgKeywords(alt) === null) return alt.trim();
	if (src.startsWith('sample:')) return `Sample art: ${src.slice(7)}`;
	if (/^https?:/i.test(src)) return `Web image: ${src.replace(/^https?:\/\//i, '').slice(0, 48)}`;
	return src.slice(0, 48);
}

/** The side a background takes, in words. */

class ImageView implements NodeView {
	dom: HTMLElement;
	private btn: HTMLButtonElement;
	private node: PMNode;
	// The placement last painted: the slide's class decides it, so a change to the slide repaints the badge.
	private placed = '';
	// True from the node's creation or an edit until its next paint: that paint may ask once more (`requestPhoto`).
	private fresh = false;
	private stopDrawing = () => {};

	constructor(
		node: PMNode,
		private view: EditorView,
		private getPos: () => number | undefined,
	) {
		this.node = node;
		this.dom = document.createElement('span');
		this.dom.contentEditable = 'false';
		this.btn = document.createElement('button');
		this.btn.type = 'button';
		this.btn.className = 'cs-img-btn';
		// A press must not move the caret or raise a touch keyboard: the selection becomes the node, in the click below.
		this.btn.addEventListener('mousedown', (e) => e.preventDefault());
		this.btn.addEventListener('click', (e) => {
			e.preventDefault();
			const pos = this.getPos();
			if (typeof pos === 'number') openObjectEditor(this.view, pos);
		});
		this.dom.append(this.btn);
		live.add(this);
		ensureMap();
		this.fresh = true;
		this.paint();
	}

	/** The stand-in for a picture the editor does not draw: a tile that says what it is. */
	private standIn(text: string, missing: boolean): HTMLElement {
		const tile = document.createElement('span');
		tile.className = `cs-img-stand${missing ? ' cs-img-missing' : ''}`;
		const label = document.createElement('span');
		label.className = 'cs-img-stand-label';
		label.textContent = text;
		tile.append(label);
		return tile;
	}

	paint(): void {
		const fresh = this.fresh;
		this.fresh = false;
		const src = String(this.node.attrs.src ?? '');
		const alt = String(this.node.attrs.alt ?? '');
		const kind = imageSourceKind(src);
		const name = assetNameOf(src);
		const bg = bgKeywords(alt) !== null;
		// Where the slide puts this picture: an old `![bg …]` by its keywords, anything else by the slide's class (placementAt).
		const pos = this.getPos();
		const placement = typeof pos === 'number' ? placementAt(this.view.state, pos).placement : 'none';
		this.placed = placement;
		const placedHere = placement !== 'none';
		this.stopDrawing();
		this.btn.replaceChildren();
		this.dom.className = `cs-img${bg ? ' cs-img-bg' : ''}`;
		this.btn.title = 'Edit this image';
		this.btn.setAttribute('aria-label', `Edit ${bg ? 'image written with Marp\'s retired bg keyword' : 'image'}${alt && !bg ? `: ${alt}` : ''}`);

		// The engine matches a name without regard to case, and a name is never an object's own property (`asset:constructor`).
		const key = name?.toLowerCase() ?? '';
		const sample = kind === 'sample' ? sampleNameOf(src) : null;
		const samples = sample ? studioSamplesBase() : null;
		const url = kind === 'asset' && name ? (Object.hasOwn(urls, key) ? urls[key] : null) : kind === 'data' ? src : sample && samples ? new URL(sample, samples).href : null;
		if (url) {
			// The alt is the author's description of the picture; a background's alt is a directive, not a description.
			// A sample name that is not in the folder (a typo) 404s: show the stand-in that names it, never a broken image.
			const typo = kind === 'sample' ? () => this.btn.querySelector('img')?.replaceWith(this.standIn(describe(src, alt), false)) : null;
			this.stopDrawing = drawPhoto(this.btn, url, bg ? '' : alt, this.view.dom?.closest('.cs-host') ?? null, typo);
		} else {
			const known = kind === 'asset' && loaded && hasAssetName(key);
			if (known) requestPhoto(key, fresh);
			const missing = kind === 'asset' && loaded && !known;
			const label = missing ? `Photo not in this Library: ${name}` : unread.has(key) ? `Photo could not be read: ${name}` : `Loading ${name}…`;
			this.btn.append(this.standIn(kind === 'asset' ? label : describe(src, alt), missing || unread.has(key)));
		}
		if (placedHere) {
			const badge = document.createElement('span');
			badge.className = 'cs-img-badge';
			// Short, so it fits a small tile on one line: a longer badge wrapped and covered the picture's own label.
			badge.textContent = placement === 'full' ? 'Background' : `Panel · ${placement === 'left' ? 'Left' : 'Right'}`;
			this.btn.append(badge);
		}
	}

	update(node: PMNode): boolean {
		if (node.type !== this.node.type) return false;
		const changed = node.attrs.src !== this.node.attrs.src || node.attrs.alt !== this.node.attrs.alt;
		this.node = node;
		const pos = this.getPos();
		const placement = typeof pos === 'number' ? placementAt(this.view.state, pos).placement : 'none';
		if (changed) this.fresh = true;
		if (changed || placement !== this.placed) this.paint();
		return true;
	}

	// Events on the button are ours (the click above); the editor leaves them alone.
	stopEvent(e: Event): boolean {
		return e.target instanceof Node && this.btn.contains(e.target);
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		live.delete(this);
		this.stopDrawing();
	}
}

/** The `nodeViews` entry for the image node. */
export function imageNodeView(node: PMNode, view: EditorView, getPos: () => number | undefined): NodeView {
	return new ImageView(node, view, getPos);
}
