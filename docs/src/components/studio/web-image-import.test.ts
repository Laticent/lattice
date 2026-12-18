// The pure halves of the web-picture import (web-image-import.ts): the deck rewrite, the copy's file name, and what the
// author is told. The fetch itself is the sealed frame's (docs/e2e/web-images.spec.ts drives it).
import { describe, expect, it } from 'vitest';
import { describeImport, fileNameFor, withImportedPictures } from './web-image-import';

describe('withImportedPictures', () => {
	it('points every reference at the Library copy, in either spelling of `&`', () => {
		const src = '![a](https://x.example/p.png?a=1&b=2)\n<img src="https://x.example/p.png?a=1&amp;b=2">\n![b](https://y.example/q.jpg)';
		const out = withImportedPictures(src, [{ url: 'https://x.example/p.png?a=1&b=2', name: 'p' }]);
		expect(out).toBe('![a](asset:p)\n<img src="asset:p">\n![b](https://y.example/q.jpg)');
	});
	it('rewrites a reference with a title, and one in a style url()', () => {
		const src = '![a](https://x.example/p.png "Team")\n<div style="background:url(\'https://x.example/p.png\')"></div>\n<div style="background:url(https://x.example/p.png)"></div>';
		expect(withImportedPictures(src, [{ url: 'https://x.example/p.png', name: 'p' }])).toBe('![a](asset:p "Team")\n<div style="background:url(\'asset:p\')"></div>\n<div style="background:url(asset:p)"></div>');
	});
	it('leaves a longer address, and prose that only mentions it, alone (the checker’s case)', () => {
		const src = '![a](https://x.example/p.png?v=2)\nSee https://x.example/p.png for the original, or `https://x.example/p.png`.';
		expect(withImportedPictures(src, [{ url: 'https://x.example/p.png', name: 'p' }])).toBe(src);
	});
	it('leaves a deck with nothing imported as it was', () => {
		expect(withImportedPictures('![b](https://y.example/q.jpg)', [])).toBe('![b](https://y.example/q.jpg)');
	});
});

describe('fileNameFor', () => {
	it('names the copy after the address, with the extension of what the frame encoded', () => {
		expect(fileNameFor('https://x.example/team/photo%20one.webp?v=2', 'image/png')).toBe('photo one.png');
		expect(fileNameFor('https://x.example/', 'image/jpeg')).toBe('web-picture.jpg');
		expect(fileNameFor('not a url', 'image/png')).toBe('web-picture.png');
	});
});

describe('describeImport', () => {
	it('titles the notice in one short sentence, and names the sites to download from in its detail', () => {
		const said = describeImport({
			imported: [{ url: 'https://a.example/1.png', name: 'one' }],
			failed: [
				{ url: 'https://b.example/2.png', origin: 'https://b.example', reason: 'refused' },
				{ url: 'https://c.example/v.mp4', origin: 'https://c.example', reason: 'not-a-picture' },
			],
		});
		expect(said.title).toBe('Imported 1 of 3 pictures.');
		expect(said.title.length).toBeLessThanOrEqual(60);
		expect(said.detail).toMatch(/1 from b\.example: that site doesn't share its pictures\. Download each one and drop it into the Library\./);
		expect(said.detail).toMatch(/1 from c\.example isn't a picture the Library can keep/);
	});
	it('says all, none, or nothing', () => {
		expect(describeImport({ imported: [{ url: 'u', name: 'n' }], failed: [] })).toEqual({ title: 'Imported 1 picture.', detail: '' });
		expect(describeImport({ imported: [], failed: [{ url: 'u', origin: 'https://b.example', reason: 'refused' }] }).title).toBe('No pictures imported.');
		expect(describeImport({ imported: [], failed: [] })).toEqual({ title: '', detail: '' });
	});
});
