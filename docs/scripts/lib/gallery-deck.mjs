// The first `n` slides of the gallery deck, for a benchmark that needs charts, diagrams, code, math and photos.
import fs from 'node:fs';

const GALLERY = new URL('../../../test/integration/baseline-decks/gallery.md', import.meta.url);

/** Split fence-aware: a bare /\n---\n/ cuts inside a mermaid block. */
export function galleryDeck(n) {
	const src = fs.readFileSync(GALLERY, 'utf8');
	const fm = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/.exec(src)?.[0] ?? '';
	const chunks = [[]];
	let fence = false;
	for (const line of src.slice(fm.length).split('\n')) {
		if (/^\s*(```|~~~)/.test(line)) fence = !fence;
		if (!fence && /^-{3,}\s*$/.test(line)) chunks.push([]);
		else chunks[chunks.length - 1].push(line);
	}
	const slides = chunks.map((c) => c.join('\n').trim()).filter(Boolean).slice(0, n);
	return `${fm}${slides.join('\n\n---\n\n')}\n`;
}
