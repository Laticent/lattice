// @vitest-environment node
import { createRequire } from 'node:module';
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { codeSpanRanges, type DeckRenameIO, decksUsingOutsideCode, renameAssetRefsOutsideCode, renameInDecks, usesAssetOutsideCode } from './asset-refs';

const R = (s: string) => renameAssetRefsOutsideCode(s, 'hero', 'cover');

// The root's work counter (test/helpers/work-count.js), CommonJS: the characters every search, regex, `charCodeAt` and
// copy covered, and the length of every array an Array search walked. COUNTED, not timed (HARD RULE #32).
const { charReads } = createRequire(import.meta.url)('../../../../test/helpers/work-count.js') as {
	charReads: <T>(fn: () => T) => { result: T; scanned: number; reads: number };
};
const work = (fn: () => unknown) => {
	const r = charReads(fn);
	return r.scanned + r.reads;
};

// THE ORACLE. The renderer decides what is a reference: markdown-it, configured as the engine configures it (lib/engine/index.js).
// For a deck, every image the renderer shows from `asset:hero` must come back from the rewrite pointing at `asset:cover`, and every
// OTHER `asset:hero` in the rendered text (a code sample, a pre block) must be exactly as it was. The shapes below put a rendered
// reference and a sample side by side, so a scanner that reads a block differently from the renderer fails here.
const md = new MarkdownIt('commonmark', { html: true }).enable(['table', 'strikethrough']);
/** Every reference the renderer RESOLVES: an image source, a link target, a CSS url() inside a tag. */
const imageSources = (s: string) => [...md.render(s).matchAll(/(?:\s(?:src|href)="|url\()(asset:[^")]*)/g)].map((m) => m[1]);
/** `asset:hero` inside CODE the reader sees (a code span, a fence, a pre/script/style block): the one place it must stay as written.
 *  A bare mention in a sentence is not code: it follows the rename. */
const sampleCount = (s: string) =>
	[...md.render(s).matchAll(/<(code|pre|script|style|textarea)\b[^>]*>([\s\S]*?)<\/\1>/gi)].reduce((n, m) => n + (m[2].match(/(?<![="(])asset:hero/g) ?? []).length, 0);

function agrees(source: string) {
	const out = R(source);
	const before = imageSources(source);
	expect(before.length, 'the shape must hold a rendered reference or the case proves nothing').toBeGreaterThan(0);
	expect(imageSources(out), `rendered references moved\n${JSON.stringify(source)}`).toEqual(before.map((s) => (s === 'asset:hero' ? 'asset:cover' : s)));
	expect(sampleCount(out), `samples untouched\n${JSON.stringify(source)}`).toBe(sampleCount(source));
	expect(usesAssetOutsideCode(source, 'hero'), 'the count agrees with the rewrite').toBe(out !== source);
}

const SHAPES: Record<string, string> = {
	'a plain image': '# T\n\n![](asset:hero)\n',
	'a background image': '<!-- @meta{layout=image} -->\n\n## T\n\n![bg](asset:hero)\n',
	'an image with a title': '![alt](asset:hero "A title")\n',
	'a reference-style image': '![alt][r]\n\n[r]: asset:hero\n',

	// unmatched backticks must not reach across a block boundary
	'a stray backtick in one paragraph, its partner two paragraphs later': 'Type a ` to start code.\n\n![](asset:hero)\n\nAnd another ` here.\n',
	'a stray backtick in each of several list items': '- Press ` to start\n- ![](asset:hero)\n- end ` here\n',
	'a heading ends an inline code span': '# Use ` key\n![](asset:hero) and ` more\n',
	'a quote ends an inline code span': '> a ` b\n\n![](asset:hero)\n\n> c ` d\n',
	'a rule ends an inline code span': 'x `\n***\n![](asset:hero) `\n',
	'a table row ends an inline code span': '| `a | b |\n|---|---|\n| ![](asset:hero) | x |\n| c | ` |\n',
	'a setext heading ends an inline code span': 'Title `x\n===\n![](asset:hero) `\n',
	'a code span across the lines of one quote paragraph': '> a ` b\n> ![](asset:hero) `\n\n![](asset:hero)\n',

	// code the renderer does not draw as a picture
	'a backtick fence with a sample': '![](asset:hero)\n\n```md\n![](asset:hero)\n```\n',
	'a tilde fence closed by a longer one': '![](asset:hero)\n\n~~~\n![](asset:hero)\n~~~~\n\n![](asset:hero)\n',
	'a fence that never closes': '![](asset:hero)\n\n```\n![](asset:hero)\n',
	'a fence in a list item': '- item\n\n  ```\n  ![](asset:hero)\n  ```\n\n![](asset:hero)\n',
	'a fence in a list item that ends with the item': '- item\n  ```\n  asset:hero\n\nNext para ![](asset:hero)\n',
	'a fence indented two spaces with an unindented line inside': '![](asset:hero)\n\n  ```\n  code\nasset:hero\n  ```\n',
	'a fence in a numbered item with a short line': '![](asset:hero)\n\n10. a\n\n    ```\n    asset:hero\n   asset:hero\n    ```\n',
	'an indented fence line after paragraph text is text': 'Some text\n    ```\n![](asset:hero)\n',
	'an indented code block': '![](asset:hero)\n\nPara\n\n    ![](asset:hero)\n',
	'a tab-indented code block': '![](asset:hero)\n\nPara\n\n\t![](asset:hero)\n',
	'an indented paragraph in a list is not code': '- item\n\n    ![](asset:hero)\n',
	'a heading right after a list ends the list': '![](asset:hero)\n\n- a\n# H\n\n    asset:hero\n',
	'a pre block with blank lines inside': '![](asset:hero)\n\n<pre>\nline\n\nasset:hero\n\n</pre>\n',
	'a script block': '![](asset:hero)\n\n<script>\nvar a = "asset:hero"\n</script>\n',
	'a style block': '![](asset:hero)\n\n<style>\n/* asset:hero */\n</style>\n',
	'a pre block that never closes': '![](asset:hero)\n\n<pre> never closed\nasset:hero\n',
	'an inline code tag still renders markdown': 'See <code>![](asset:hero)</code> here\n',
	'a pre tag in mid sentence still renders markdown': 'Text <pre>![](asset:hero)</pre> more\n',
	'a raw img tag is a reference': '<img src="asset:hero" alt="x">\n',
	'a raw img tag beside a pre sample': '<img src="asset:hero" alt="x">\n\n<pre>\nasset:hero\n</pre>\n',
	'inline code, double backticks and a reference': 'Write `asset:hero` or ``a `asset:hero` b`` then ![](asset:hero)\n',
	'an escaped backtick opens nothing': 'a \\` b ![](asset:hero) c ` d `asset:hero` e\n',
	'an unmatched backtick is text': 'a ` b ![](asset:hero)\n',
	'a bare mention in prose follows the rename': 'Write asset:hero to use it.\n\n![](asset:hero)\n',
	'a bare mention in a list item and a heading': '# About asset:hero\n\n- say asset:hero here\n- ![](asset:hero)\n',
	// references the engine draws that are not an image destination
	'a video record\'s poster word': '<!-- @meta{layout=video} -->\n\n`@video{"https://youtu.be/dQw4w9WgXcQ", poster="asset:hero"}`\n\n![](asset:hero)\n',
	'a per-slide background directive': '<!-- @meta{background-image="url(asset:hero)"} -->\n\n![](asset:hero)\n',
	'an inline img tag in a paragraph': 'Text <img src="asset:hero"> more\n',
	'a definition destination on the next line': '![r][r]\n\n[r]:\n  asset:hero\n',
	'a destination on the line after the bracket': '![](\nasset:hero)\n',
	'a link destination': '[download](asset:hero) and ![](asset:hero)\n',
	'a code sample in a table cell, a reference in the next': '| a | b |\n|---|---|\n| ![](asset:hero) | `asset:hero` |\n| `asset:hero` | ![](asset:hero) |\n',
	'a code sample in a table header': '| `asset:hero` | b |\n|---|---|\n| ![](asset:hero) | x |\n',
	'a link title and an escaped bracket': '[x](http://e.com "](asset:hero") x \\](asset:hero) ![](asset:hero)\n',
	'a css url in a tag': '<div style="background:url(asset:hero)"></div>\n\n![](asset:hero)\n',
};

describe('the rewrite agrees with the renderer on every deck shape', () => {
	for (const [name, source] of Object.entries(SHAPES)) {
		it(name, () => agrees(source));
	}

	it('the same holds with Windows line endings', () => {
		for (const [name, source] of Object.entries(SHAPES)) {
			const crlf = source.replace(/\n/g, '\r\n');
			const out = R(crlf);
			expect(imageSources(out), name).toEqual(imageSources(crlf).map((s) => (s === 'asset:hero' ? 'asset:cover' : s)));
			expect(sampleCount(out), name).toBe(sampleCount(crlf));
		}
	});
});

describe('what is not an image', () => {
	it('rewrites a front-matter value and leaves the body to the parser', () => {
		expect(R('---\nlogo: asset:hero\ntitle: x\n---\n\n![](asset:hero)\n')).toBe('---\nlogo: asset:cover\ntitle: x\n---\n\n![](asset:cover)\n');
	});

	it('is case-insensitive, like the grammar, and whole-name only', () => {
		expect(R('![](asset:Hero) ![](asset:hero-2) ![](asset:hero_b) ![](asset:heroes)')).toBe('![](asset:cover) ![](asset:hero-2) ![](asset:hero_b) ![](asset:heroes)');
	});

	it('does not touch a name that is not a valid reference', () => {
		expect(R('![](asset:hero.jpg)')).toBe('![](asset:hero.jpg)');
		expect(R('Sentence ends with ![](asset:hero).')).toBe('Sentence ends with ![](asset:cover).');
	});

	it('rewrites an img tag spread over several lines, which the engine resolves', () => {
		expect(R('<img\n  alt="x"\n  src="asset:hero"\n>\n')).toBe('<img\n  alt="x"\n  src="asset:cover"\n>\n');
	});

	it('returns a source with no asset reference unchanged', () => {
		const md2 = 'plain\n\n```\ncode\n```\n';
		expect(R(md2)).toBe(md2);
	});

	it('never loses a character', () => {
		const messy = '  ```\r\nx\r\n  ```\n![](asset:hero) \n| a |\n|---|\n| ![](asset:hero) |\n';
		expect(R(messy).replaceAll('cover', 'hero')).toBe(messy);
	});

	it('counts what renders, and the count is exactly the decks the rewrite would change', () => {
		const sources = ['![](asset:hero)', '`asset:hero` only in code', '```\nasset:hero\n```', 'no photos', '![](asset:hero-2)', '![](asset:HERO)'];
		expect(decksUsingOutsideCode('hero', sources)).toBe(2);
		for (const s of sources) expect(usesAssetOutsideCode(s, 'hero')).toBe(R(s) !== s);
	});
});

describe('inline code spans', () => {
	it('closes a run at the next run of exactly its length', () => {
		expect(codeSpanRanges('a `b` c')).toEqual([[2, 5]]);
		expect(codeSpanRanges('a ``b ` c`` d')).toEqual([[2, 11]]);
		expect(codeSpanRanges('a ``b` c')).toEqual([]);
		expect(codeSpanRanges('`a` and `b`')).toEqual([
			[0, 3],
			[8, 11],
		]);
	});

	it('treats an unmatched run as text and an escaped opener as text', () => {
		expect(codeSpanRanges('a ` b')).toEqual([]);
		expect(codeSpanRanges('a \\` b `c`')).toEqual([[7, 10]]);
		expect(codeSpanRanges('a \\\\` b `')).toEqual([[4, 9]]);
	});
});

describe('hostile and very large decks', () => {
	// The parse and the rewrite cover about 16 characters per character of this deck today, markdown-it's own scans
	// included (it charges a failed anchored regex the rest of the text, so the count runs high, never low).
	const PER_CHAR = 40;
	const table = (rows: number) => `${'| a | b |\n'.repeat(rows)}![](asset:hero)\n`;

	it('survives a block of a hundred and fifty thousand lines with no blank line, in linear work', () => {
		const deck = table(150_000);
		let out = '';
		const w = work(() => {
			out = R(deck);
		});
		expect(out.endsWith('![](asset:cover)\n')).toBe(true);
		expect(w, `${w} for ${deck.length} characters`).toBeLessThan(PER_CHAR * deck.length);
	});

	it('a real table of many rows, one group per row, in linear work', () => {
		// The case above is ONE paragraph (no `|---|` row, so markdown-it makes no table). Here the delimiter row makes
		// every row its own group, which is where a per-line search of the groups (the shape `byFirstLine` replaced)
		// would go n². N rows and 4N rows: linear work grows about 4x, that search about 16x. A ratio of two COUNTS.
		const rows = (n: number) => `| a | b |\n|---|---|\n${'| ![](asset:hero) | x |\n'.repeat(n)}`;
		const cost = (n: number) => {
			const deck = rows(n);
			let out = '';
			const w = work(() => {
				out = R(deck);
			});
			expect(out.split('asset:cover').length - 1).toBe(n);
			return w;
		};
		expect(cost(8_000) / cost(2_000)).toBeLessThan(6);
	});

	it('handles pathological backtick and fence patterns in work proportional to their size', () => {
		// Each shape at N and at 4N: linear work grows about 4x, a quadratic about 16x. The ratio of two COUNTS, not of two timings.
		// The ref-and-backtick line (`![](asset:hero) \``) was the quadratic one until the span lookup became a moving pointer.
		const shapes: [string, string][] = [['`a``b```c````d', 'nested runs'], ['- ```\n', 'list fences'], ['<pre', 'open pre'], ['![](asset:hero) `', 'refs between backticks'], ['\n\n    x', 'indented code'], ['`', 'one long run']];
		const cost = (unit: string, n: number) => {
			const c = unit.repeat(Math.floor(n / unit.length));
			return work(() => {
				R(c);
				decksUsingOutsideCode('hero', [c]);
			});
		};
		for (const [unit, name] of shapes) {
			const small = cost(unit, 20_000);
			const big = cost(unit, 80_000);
			expect(big / small, name).toBeLessThan(6);
		}
	});
});

// "Use new name in decks" saves a checkpoint for each deck and waits for it before the rewrite. The author keeps typing, and
// another tab can save the same deck, during that wait. The rewrite must land on the text as it is after the wait.
describe('renameInDecks: an edit made while the checkpoint saves is kept', () => {
	/** A shell with one open deck and a store of the rest. The first checkpoint waits until `during` has run, as a slow save would. */
	function studio(
		open: string,
		stored: Record<string, string>,
		during: (s: { type: (t: string) => void; otherTab: (id: string, text: string | null) => void; switchTo: (id: string) => void }) => void,
		limits: { checkpoint?: boolean; save?: boolean } = {},
	) {
		let shell = open;
		let openId = 'open';
		const store = new Map(Object.entries(stored));
		const saved: string[] = [];
		const io: DeckRenameIO = {
			decks: ['open', ...store.keys()],
			isOpen: (id) => id === openId,
			openText: () => shell,
			load: (id) => (id === openId ? null : (store.get(id) ?? null)),
			save: (id, text) => {
				if (limits.save === false) return false;
				store.set(id, text);
				return true;
			},
			checkpoint: async (_id, text) => {
				saved.push(text);
				await Promise.resolve();
				if (saved.length === 1)
					during({
						type: (t) => {
							shell += t;
						},
						otherTab: (id, text) => (text === null ? store.delete(id) : store.set(id, text)),
						// The shell saves the deck it leaves, then holds the one it opens.
						switchTo: (id) => {
							store.set(openId, shell);
							shell = store.get(id) ?? '';
							openId = id;
						},
					});
				return limits.checkpoint !== false;
			},
			replaceOpen: (edit) => {
				shell = edit(shell);
			},
		};
		return { io, shell: () => shell, store, saved, openId: () => openId };
	}

	it('keeps what the author typed in the open deck', async () => {
		const s = studio('![a](asset:hero)\n', {}, ({ type }) => type('typed during the save\n'));
		expect(await renameInDecks(s.io, 'hero', 'cover')).toEqual({ changed: 1, outOfRoom: false });
		expect(s.shell()).toBe('![a](asset:cover)\ntyped during the save\n');
	});

	it('keeps what another tab saved to a deck that is not open', async () => {
		const s = studio('# Open\n', { b: '![b](asset:hero)\n' }, ({ otherTab }) => otherTab('b', '![b](asset:hero)\nfrom tab B\n'));
		await renameInDecks(s.io, 'hero', 'cover');
		expect(s.store.get('b')).toBe('![b](asset:cover)\nfrom tab B\n');
	});

	it('renames a reference another tab added during the save, and keeps both edits on both decks', async () => {
		const s = studio('![a](asset:hero)\n', { b: '![b](asset:hero)\n' }, ({ type, otherTab }) => {
			type('more\n');
			otherTab('b', '![b](asset:hero)\n![c](asset:hero)\n');
		});
		expect(await renameInDecks(s.io, 'hero', 'cover')).toEqual({ changed: 2, outOfRoom: false });
		expect(s.shell()).toBe('![a](asset:cover)\nmore\n');
		expect(s.store.get('b')).toBe('![b](asset:cover)\n![c](asset:cover)\n');
	});

	it('does not bring back a deck another tab deleted during the save', async () => {
		const s = studio('# Open\n', { b: '![b](asset:hero)\n' }, ({ otherTab }) => otherTab('b', null));
		expect(await renameInDecks(s.io, 'hero', 'cover')).toEqual({ changed: 0, outOfRoom: false });
		expect(s.store.has('b')).toBe(false);
	});

	it('still checkpoints the text from before the rename', async () => {
		const s = studio('![a](asset:hero)\n', { b: '![b](asset:hero)\n' }, () => {});
		await renameInDecks(s.io, 'hero', 'cover');
		expect(s.saved).toEqual(['![a](asset:hero)\n', '![b](asset:hero)\n']);
		expect(s.shell()).toBe('![a](asset:cover)\n');
		expect(s.store.get('b')).toBe('![b](asset:cover)\n');
	});

	it('renames the right decks when the author switches decks during the save', async () => {
		const s = studio('![a](asset:hero)\n', { b: '![b](asset:hero)\n' }, ({ type, switchTo }) => {
			type('typed in A\n');
			switchTo('b');
		});
		expect(await renameInDecks(s.io, 'hero', 'cover')).toEqual({ changed: 2, outOfRoom: false });
		expect(s.openId()).toBe('b');
		// A, left during its own wait, is renamed in storage with what was typed; B is renamed in the shell, which now holds it.
		expect(s.store.get('open')).toBe('![a](asset:cover)\ntyped in A\n');
		expect(s.shell()).toBe('![b](asset:cover)\n');
	});

	it('stops and says so when the checkpoint cannot be made durable, rewriting nothing', async () => {
		const s = studio('![a](asset:hero)\n', { b: '![b](asset:hero)\n' }, () => {}, { checkpoint: false });
		expect(await renameInDecks(s.io, 'hero', 'cover')).toEqual({ changed: 0, outOfRoom: true });
		expect(s.shell()).toBe('![a](asset:hero)\n');
		expect(s.store.get('b')).toBe('![b](asset:hero)\n');
	});

	it('stops and says so when a stored deck will not save', async () => {
		const s = studio('![a](asset:hero)\n', { b: '![b](asset:hero)\n' }, () => {}, { save: false });
		expect(await renameInDecks(s.io, 'hero', 'cover')).toEqual({ changed: 1, outOfRoom: true });
	});
});
