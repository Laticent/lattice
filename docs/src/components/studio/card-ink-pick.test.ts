import { describe, expect, it } from 'vitest';
import { getClassTokens } from '../../lib/slide-directives';
import { applyBacking, applyLateRead, compositionOf, headingOf, photoAt, photoRefOf, slideHasInk, slideNeedsInk  } from './card-ink-pick';
import { photoMatches, sameSlide } from './card-ink-sampler';

describe('thin full-bleed card: when the backing slider should pick an ink', () => {
	const deck = (fm: string) => `---\ntitle: T\n${fm}---\n\n`;
	const slide = (cls: string) => `<!-- @meta{class=${cls}} -->\n\n## A photo.\n\nWords.\n\n![A lake](sample:photo-wide.svg)\n`;

	it('asks for an ink only for a thin card with none, from the slide or the deck', () => {
		expect(slideNeedsInk(slide('image full-bleed image-card-35'), deck(''))).toBe(true);
		expect(slideNeedsInk(slide('image full-bleed image-card-35 image-card-dark'), deck(''))).toBe(false);
		expect(slideNeedsInk(slide('image full-bleed image-card-65'), deck(''))).toBe(false);
		expect(slideNeedsInk(slide('image full-bleed'), deck('image-card: 35%\n'))).toBe(true);
		expect(slideNeedsInk(slide('image full-bleed'), deck('image-card: 35% dark\n'))).toBe(false);
		expect(slideHasInk(slide('image full-bleed image-card-light'))).toBe(true);
		expect(slideHasInk(slide('image full-bleed'))).toBe(false);
	});

	const DARK = [20, 30, 50];
	const PALE = [240, 235, 220];

	it('heading: the slide\'s own first heading, for the preview identity check', () => {
		expect(headingOf(slide('image full-bleed'))).toBe('A photo.');
		expect(headingOf('<!-- @meta{layout=image} -->\n\nno heading')).toBeNull();
	});

	it('a thin step writes the backing AND the ink the photo needs, in one edit', () => {
		const edit = applyBacking(slide('image full-bleed'), deck(''), '35%', DARK, null);
		expect(getClassTokens(edit.chunk)).toEqual(expect.arrayContaining(['image-card-35', 'image-card-light']));
		expect(edit.picked).toBe('light');
		const pale = applyBacking(slide('image full-bleed'), deck(''), '35%', PALE, null);
		expect(pale.picked).toBe('dark');
		expect(getClassTokens(pale.chunk)).toContain('image-card-dark');
	});

	it('writes no ink without the photo, for a thick step, or when an ink is already named', () => {
		expect(applyBacking(slide('image full-bleed'), deck(''), '35%', null, null).picked).toBeNull();
		expect(getClassTokens(applyBacking(slide('image full-bleed'), deck(''), '35%', null, null).chunk)).not.toContain('image-card-light');
		expect(applyBacking(slide('image full-bleed'), deck(''), '65%', DARK, null).picked).toBeNull();
		expect(applyBacking(slide('image full-bleed image-card-dark'), deck(''), '35%', DARK, null).picked).toBeNull();
		expect(applyBacking(slide('image full-bleed'), deck('image-card: light\n'), '35%', DARK, null).picked).toBeNull();
	});

	it('takes its own pick back out when the card is no longer thin, and only then', () => {
		const thin = applyBacking(slide('image full-bleed'), deck(''), '35%', DARK, null);
		const thick = applyBacking(thin.chunk, deck(''), '70%', DARK, 'light');
		expect(thick.removed).toBe(true);
		expect(getClassTokens(thick.chunk)).toContain('image-card-70');
		expect(getClassTokens(thick.chunk)).not.toContain('image-card-light');
		// Still thin at 50%: the ink stays.
		expect(applyBacking(thin.chunk, deck(''), '50%', DARK, 'light').removed).toBe(false);
		// An ink the author set is not the session's pick, so it survives going thick.
		const own = applyBacking(slide('image full-bleed image-card-35 image-card-dark'), deck(''), '70%', DARK, 'light');
		expect(own.removed).toBe(false);
		expect(getClassTokens(own.chunk)).toContain('image-card-dark');
		// And with no pick on record nothing is removed.
		expect(applyBacking(slide('image full-bleed image-card-35 image-card-light'), deck(''), '70%', DARK, null).removed).toBe(false);
	});

	it('a late read is judged against the slide as it is NOW', () => {
		expect(applyLateRead(slide('image full-bleed image-card-35'), deck(''), DARK).picked).toBe('light');
		expect(applyLateRead(slide('image full-bleed image-card-70'), deck(''), DARK).picked).toBeNull();
		const named = slide('image full-bleed image-card-35 image-card-dark');
		expect(applyLateRead(named, deck(''), DARK).chunk).toBe(named);
	});

	it('the preview identity check: the same slide passes, another slide does not', () => {
		expect(sameSlide('A photo.', 'A photo.')).toBe(true);
		expect(sameSlide('**A photo.**', 'A photo.')).toBe(true);
		expect(sameSlide('Slide 1: a plain full-bleed card.', 'Slide 2: a plain statement.')).toBe(false);
		expect(sameSlide(null, 'Anything')).toBe(true);
		expect(sameSlide('Anything', '')).toBe(true);
	});

	it('composition: read the way the engine reads it, so a statement never gets an ink', async () => {
		const engine = await import('../../../../lib/core/image-aspect.js');
		const lists = [
			['image', 'full-bleed'], ['image', 'statement'], ['image', 'statement', 'full-bleed'], ['image', 'full-bleed', 'statement'],
			['image', 'full'], ['image', 'contain'], ['image', 'full', 'statement'], ['image', 'clean', 'image-card-35'], ['image'], ['content'],
		];
		for (const tokens of lists) expect(compositionOf(tokens), tokens.join(' ')).toBe(engine.compositionFromClass(tokens.join(' ')));
		expect(slideNeedsInk(slide('image statement image-card-35'), deck(''))).toBe(false);
		expect(slideNeedsInk(slide('image clean image-card-35'), deck(''))).toBe(false);
		expect(slideNeedsInk(slide('image full image-card-35'), deck(''))).toBe(true);
		expect(slideNeedsInk(slide('image image-card-35'), deck(''))).toBe(true); // unnamed: the sampler decides
		const edit = applyBacking(slide('image statement'), deck(''), '35%', DARK, null);
		expect(edit.picked).toBeNull();
		expect(getClassTokens(edit.chunk)).not.toContain('image-card-light');
	});

	it('keeps re-picking its own ink as the card thins further, and leaves an author ink alone', () => {
		// On this photo white reads better at 55% and near-black at 5%: the better ink changes as it thins.
		const MID = [0, 120, 240];
		// (55% is the register's name `sheer`; the Studio writes the name for the four named levels.)
		const at55 = applyBacking(slide('image full-bleed'), deck(''), 'sheer', MID, null);
		expect(at55.picked).toBe('light');
		const at5 = applyBacking(at55.chunk, deck(''), '5%', MID, 'light');
		expect(at5.picked).toBe('dark');
		expect(getClassTokens(at5.chunk)).toContain('image-card-dark');
		expect(getClassTokens(at5.chunk)).not.toContain('image-card-light');
		// An ink the author set is not ours to change, however thin.
		const own = applyBacking(slide('image full-bleed image-card-sheer image-card-light'), deck(''), '5%', MID, null);
		expect(own.picked).toBeNull();
		expect(getClassTokens(own.chunk)).toContain('image-card-light');
	});

	it('photo reference: the slide\'s photo as written', () => {
		expect(photoRefOf(slide('image full-bleed'))).toBe('sample:photo-wide.svg');
		expect(photoRefOf('## No photo\n')).toBeNull();
	});

	it('the preview identity checks: a heading and a photo, either of which can say "another slide"', () => {
		// The photo.
		expect(photoMatches('sample:photo-wide.svg', 'http://localhost:4321/playground/v/abc/samples/photo-wide.svg')).toBe(true);
		expect(photoMatches('sample:photo-wide.svg', 'http://localhost:4321/playground/v/abc/samples/photo-pano.svg')).toBe(false);
		expect(photoMatches('sample:photo-wide.svg', 'http://x/samples/not-photo-wide.svg')).toBe(false);
		expect(photoMatches('https://cdn.test/a.jpg', 'https://cdn.test/a.jpg')).toBe(true);
		expect(photoMatches('https://cdn.test/a.jpg', 'https://cdn.test/b.jpg')).toBe(false);
		expect(photoMatches('asset:harbor.jpg', 'blob:http://x/1234')).toBe(true);
		expect(photoMatches(null, 'anything')).toBe(true);
		// The heading: other scripts, entities, and series headings that share a long start.
		expect(sameSlide('\u5199\u771f\u306e\u8aac\u660e', '\u524d\u306e\u30b9\u30e9\u30a4\u30c9')).toBe(false);
		expect(sameSlide('\u5199\u771f\u306e\u8aac\u660e', '\u5199\u771f\u306e\u8aac\u660e')).toBe(true);
		expect(sameSlide('R&amp;D grew', 'R&D grew')).toBe(true);
		expect(sameSlide('Revenue grew in Q3 across EMEA', 'Revenue grew in Q3 across APAC')).toBe(false);
	});

	it('reading the slide\'s photo reference: spaces, angle brackets, parentheses, titles, modifiers', () => {
		const on = (line: string) => `<!-- @meta{layout=image} -->\n\n## T\n\n${line}\n`;
		expect(photoRefOf(on('![A](<a b.jpg>)'))).toBe('a b.jpg');
		expect(photoRefOf(on('![A](img/(1).jpg)'))).toBe('img/(1).jpg');
		// A title ends the address, and an unclosed one reads as nothing. A bare space inside the address is not a picture to
		// CommonMark (only `<…>` may hold one), so the engine places nothing, and neither does the finder.
		expect(photoRefOf(on('![A](a.jpg "Title")'))).toBe('a.jpg');
		expect(photoRefOf(on('![A](img/(a b).jpg)'))).toBeNull();
		expect(photoRefOf(on('![A](img/(1.jpg'))).toBeNull();
		// A phone photo inline: megabytes of base64 read whole.
		const photo = `data:image/jpeg;base64,${'QUJD'.repeat(500_000)}`;
		expect(photoRefOf(on(`![A](${photo})`))).toBe(photo);
		expect(photoRefOf(on('![A](https://cdn.test/a.jpg?w=1600&q=80)'))).toBe('https://cdn.test/a.jpg?w=1600&q=80');
		expect(photoRefOf(on('![A](unterminated'))).toBeNull();
		// A Marp `![bg …]` is an ordinary picture to the engine since the break (2026-11-13), so it is no photo here.
		expect(photoRefOf(on('![bg left:40%](sample:photo-wide.svg)'))).toBeNull();
	});

	it('the photo check: relative paths with ../ pass on a / boundary, and a look-alike name does not', () => {
		expect(photoMatches('../img/a.jpg', 'https://site/img/a.jpg')).toBe(true);
		expect(photoMatches('./a.jpg', 'https://site/deck/a.jpg')).toBe(true);
		expect(photoMatches('a.jpg?v=2', 'https://site/deck/a.jpg')).toBe(true);
		expect(photoMatches('x.jpg', 'https://site/deck/photo-x.jpg')).toBe(false);
		expect(photoMatches('<a b.jpg>', 'https://site/anything.jpg')).toBe(true); // unparsed: do not guess
		expect(photoMatches('img/a b.jpg', 'https://site/img/a%20b.jpg')).toBe(true);
	});

	it('the heading check survives entities and links in the source heading', () => {
		expect(sameSlide('A &mdash; B and a long enough heading', 'A \u2014 B and a long enough heading')).toBe(true);
		expect(sameSlide('Caf&#233; society and a long heading', 'Caf\u00e9 society and a long heading')).toBe(true);
		expect(sameSlide('See [the docs](https://example.test/x) now please', 'See the docs now please')).toBe(true);
		expect(sameSlide('Revenue grew in Q3 across EMEA', 'Revenue grew in Q3 across APAC')).toBe(false);
	});

	it('the updater is a pure function of its chunk, so a re-run on a fresher source still removes the pick', () => {
		// settingsWrite runs the updater on the current source and again on a fresher one; both runs get the same `auto`.
		const thin = applyBacking(slide('image full-bleed'), deck(''), '35%', DARK, null);
		const prev = thin.chunk;
		const fresher = prev.replace('## A photo.', '## A photo, edited.');
		const first = applyBacking(prev, deck(''), '70%', DARK, 'light');
		const second = applyBacking(fresher, deck(''), '70%', DARK, 'light');
		expect(first.removed).toBe(true);
		expect(second.removed).toBe(true);
		expect(getClassTokens(second.chunk)).not.toContain('image-card-light');
	});
});

describe('photoAt: the slide\'s photo however it is written (2026-11-10)', () => {
	it('finds a lone record and the shortcut on an image or bleed slide, and no longer an old `![bg]`', () => {
		expect(photoAt('<!-- @meta{layout=image} -->\n\n## T\n\n![bg right](a.jpg)\n')).toBeNull();
		expect(photoAt('<!-- @meta{layout=image} -->\n\n## T\n\n`@image{"b c.jpg", title="x"}`\n')).toMatchObject({ ref: 'b c.jpg' });
		expect(photoAt('<!-- @meta{layout=content} -->\n\n## T\n\n`@image{asset:harbor}`\n')).toMatchObject({ ref: 'asset:harbor' });
		expect(photoAt('<!-- @meta{layout=image, class=mirror} -->\n\n## T\n\n![A lake](sample:photo-wide.jpg "Dawn")\n')).toMatchObject({ ref: 'sample:photo-wide.jpg' });
		expect(photoAt('<!-- @meta{layout=content, class=bleed} -->\n\n## T\n\n![A lake](<a b.jpg>)\n')).toMatchObject({ ref: 'a b.jpg' });
	});

	it('a picture with words after it on the same line stays in the text, as the engine leaves it', () => {
		expect(photoAt('<!-- @meta{layout=image} -->\n\n## T\n\n![A lake](x.jpg) at dawn\n')).toBeNull();
	});

	it('a plain picture on a slide that does not place it is not the slide\'s photo', () => {
		expect(photoAt('<!-- @meta{layout=content} -->\n\n## T\n\n![A lake](sample:photo-wide.jpg)\n')).toBeNull();
	});

	it('two pictures, or a collage, have no single photo, as the engine places neither (inversion, F10)', () => {
		expect(photoAt('<!-- @meta{layout=image} -->\n\n## T\n\n![A](a.jpg)\n\n![B](b.jpg)\n')).toBeNull();
		expect(photoAt('<!-- @meta{layout=collage, class=bleed} -->\n\n## T\n\n![A](a.jpg)\n')).toBeNull();
	});

	it('its index is the start of the photo\'s line', () => {
		const chunk = '<!-- @meta{layout=image} -->\n\n## T\n\n![A lake](x.jpg)\n';
		expect(chunk.slice(photoAt(chunk)?.index)).toMatch(/^!\[A lake\]/);
	});
});
