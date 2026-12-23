// The deck facts store (#4491): each deck's layouts, classes, panes and images beside its page count, under the same
// fingerprint; one write per burst; the index answers per layout, unknown for any deck without a current record.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { setBoundaryPluginsOff } from '../../../../lib/core/boundary-parser.mjs';
import { derivedFact, recordsFor } from '../../../../lib/core/deck-facts.mjs';
import {
	deckFacts,
	decksUsing,
	FACTS_FLUSH_MS,
	FACTS_INDEX_LS,
	FACTS_PREFIX,
	type FactsIndex,
	type FactsRecord,
	factsRecord,
	factsSaved,
	flushFacts,
	loadFacts,
	resetFactsForTests,
} from './deck-facts-store';
import { DECKS, deckSource } from './decks';
import { clearAllDecks, loadDeckList, saveSource, shelfInternals, storeDeckPages } from './studio-store';

const example = (name: string) => readFileSync(resolve(__dirname, `../../../../examples/${name}.md`), 'utf8');
const gallery = readFileSync(resolve(__dirname, '../../../../test/integration/baseline-decks/gallery.md'), 'utf8');

/** The record back in deck-facts' own words, per slide. */
function decode(r: FactsRecord) {
	const w = (xs?: number[]) => (xs ?? []).map((x) => r.n[x]);
	return r.s.map((row) => ({
		component: r.n[row[0]],
		variant: w(row[1]),
		modifiers: w(row[2]),
		unrecognized: w(row[3]),
		hidden: row[4] === 1,
		panes: (row[5] ?? []).map((p) => ({ component: r.n[p[0]], variant: w(p[1]), modifiers: w(p[2]), unrecognized: w(p[3]), classWords: w(p[4]) })),
	}));
}
type ClassesLike = { component: string; variant: string[]; modifiers: string[]; unrecognized: string[] };
type SlideFactsLike = ClassesLike & { hidden: boolean; panes: (ClassesLike & { classWords: string[] })[] };
/** Deck-facts' own answers for the same text, in the same shape. */
function expected(src: string) {
	const doc = buildDeckIndex(src).doc;
	const slides = (recordsFor(doc) as [string, SlideFactsLike][]).map(([, f]) => ({
		component: f.component,
		variant: f.variant,
		modifiers: f.modifiers,
		unrecognized: f.unrecognized,
		hidden: f.hidden,
		panes: f.panes.map((p) => ({ component: p.component, variant: p.variant, modifiers: p.modifiers, unrecognized: p.unrecognized, classWords: p.classWords })),
	}));
	const components = (derivedFact(doc, 'components') as { value: string[] }).value;
	const images = [...new Set((derivedFact(doc, 'media') as { value: { kind: string; src: string }[] }).value.filter((m) => m.kind === 'image' && m.src).map((m) => m.src))];
	return { slides, components, images };
}
const index = () => JSON.parse(localStorage.getItem(FACTS_INDEX_LS) ?? 'null') as FactsIndex | null;
const recordRaw = (id: string) => localStorage.getItem(FACTS_PREFIX + id);
/** Save `src` as the open deck does (the page count names this very text), then note it for the store. */
function save(id: string, src: string) {
	const ix = buildDeckIndex(src);
	expect(saveSource(id, src, { pages: 1 })).toBe(true);
	factsSaved(id, ix);
	return ix;
}
beforeAll(async () => {
	await loadFacts();
});
let ids: string[];
beforeEach(() => {
	vi.useFakeTimers();
	clearAllDecks();
	localStorage.clear();
	resetFactsForTests();
	ids = loadDeckList().map((d) => d.id);
});
afterEach(() => {
	resetFactsForTests();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe('factsRecord', () => {
	it("decodes to deck-facts' own answers: getting-started, a panes deck, a 100-slide deck", () => {
		const gs = deckSource(DECKS.find((d) => d.id === 'getting-started') as (typeof DECKS)[number]);
		const panes = example('pane-layouts');
		const parts = gallery.split(/\n---\n/);
		let k = 101;
		let stress = '';
		for (; recordsFor(buildDeckIndex(stress).doc).length < 100; k++) stress = parts.slice(0, k).join('\n---\n');
		for (const [name, src] of [['getting-started', gs], ['pane-layouts', panes], ['stress', stress]] as const) {
			const r = factsRecord(buildDeckIndex(src).doc);
			const want = expected(src);
			expect(decode(r), name).toEqual(want.slides);
			expect(r.c.map((x) => r.n[x]), name).toEqual(want.components);
			expect(r.i, name).toEqual(want.images);
			expect(new Set(r.n).size, `${name}: each name once`).toBe(r.n.length);
		}
		// The panes deck has panes to store, and the record holds their marker words.
		expect(decode(factsRecord(buildDeckIndex(panes).doc)).some((s) => s.panes.some((p) => p.classWords.length))).toBe(true);
		// The sizes the plan measured: a compact record well under plain JSON.
		expect(JSON.stringify(factsRecord(buildDeckIndex(gs).doc)).length).toBeLessThan(1000);
		expect(JSON.stringify(factsRecord(buildDeckIndex(stress).doc)).length).toBeLessThan(2200);
	});

	it('drops empty tails: a plain slide is one number, a hidden one carries its flag', () => {
		const r = factsRecord(buildDeckIndex('# One\n\n---\n\n<!-- @meta{hide} -->\n# Two').doc);
		expect(r.s[0]).toEqual([r.n.indexOf('content')]);
		expect(r.s[1][4]).toBe(1);
	});
});

describe('one write per burst', () => {
	it('notes each save and writes once, after the last one: the record, then the index', () => {
		const keys = trackWrites();
		save(ids[0], '# A\n\n---\n\n<!-- @meta{title} -->\n# B');
		vi.advanceTimersByTime(FACTS_FLUSH_MS - 1);
		save(ids[0], '# A typed on\n\n---\n\n<!-- @meta{title} -->\n# B');
		vi.advanceTimersByTime(FACTS_FLUSH_MS - 1);
		expect(factsKeys(keys)).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(factsKeys(keys)).toEqual([FACTS_PREFIX + ids[0], FACTS_INDEX_LS]);
		expect(deckFacts(ids[0])?.n).toContain('title');
	});

	it('a words-only burst writes the index alone; a structural one writes the record again', () => {
		save(ids[0], '# A\n\n---\n\n# B');
		vi.advanceTimersByTime(FACTS_FLUSH_MS);
		const keys = trackWrites();
		save(ids[0], '# A, more words\n\n---\n\n# B');
		vi.advanceTimersByTime(FACTS_FLUSH_MS);
		expect(factsKeys(keys), 'words only').toEqual([FACTS_INDEX_LS]);
		keys.length = 0;
		save(ids[0], '# A, more words\n\n---\n\n<!-- @meta{closing} -->\n# B');
		vi.advanceTimersByTime(FACTS_FLUSH_MS);
		expect(factsKeys(keys), 'a layout changed').toEqual([FACTS_PREFIX + ids[0], FACTS_INDEX_LS]);
		keys.length = 0;
		vi.advanceTimersByTime(FACTS_FLUSH_MS * 3);
		expect(factsKeys(keys), 'nothing pending, nothing written').toEqual([]);
	});

	it("another deck's save flushes the first at once; so does the page hiding", () => {
		const keys = trackWrites();
		save(ids[0], '# First deck');
		save(ids[1], '# Second deck');
		expect(factsKeys(keys)).toEqual([FACTS_PREFIX + ids[0], FACTS_INDEX_LS]);
		keys.length = 0;
		dispatchEvent(new Event('pagehide'));
		expect(factsKeys(keys)).toEqual([FACTS_PREFIX + ids[1], FACTS_INDEX_LS]);
		expect(deckFacts(ids[0])).not.toBeNull();
		expect(deckFacts(ids[1])).not.toBeNull();
	});
});

describe('fails safe', () => {
	it('a save whose list entry names other text writes nothing', () => {
		const keys = trackWrites();
		const ix = buildDeckIndex('# The editor text');
		saveSource(ids[0], '# A newer text', { pages: 1 });
		keys.length = 0;
		factsSaved(ids[0], ix);
		expect(flushFacts()).toBe(false);
		expect(factsKeys(keys)).toEqual([]);
		// And a save that stored no count (the editor was behind) leaves the deck unknown.
		saveSource(ids[1], '# No count');
		factsSaved(ids[1], buildDeckIndex('# No count'));
		expect(flushFacts()).toBe(false);
		expect(decksUsing('content').unknown).toEqual(expect.arrayContaining([ids[0], ids[1]]));
	});

	it('a record write that fails leaves the old fingerprint: the deck reads unknown, never a wrong answer', () => {
		save(ids[0], '# A');
		flushFacts();
		expect(decksUsing('closing').no).toContain(ids[0]);
		save(ids[0], '<!-- @meta{closing} -->\n# A');
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new DOMException('full', 'QuotaExceededError');
		});
		expect(flushFacts()).toBe(false);
		vi.restoreAllMocks();
		expect(deckFacts(ids[0])).toBeNull();
		expect(decksUsing('closing').unknown).toContain(ids[0]);
	});

	it('a refused write of the list entry leaves the deck unknown, never the older text\'s answer', () => {
		save(ids[0], '# A');
		flushFacts();
		expect(decksUsing('closing', { ids }).no).toContain(ids[0]);
		// The deck's text lands but the list entry's best-effort write is refused: the entry still names "# A".
		const real = Storage.prototype.setItem;
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
			if (k === 'lattice-studio-list-titles') throw new DOMException('full', 'QuotaExceededError');
			real.call(this, k, v);
		});
		save(ids[0], '<!-- @meta{closing} -->\n# A');
		vi.restoreAllMocks();
		flushFacts();
		expect(decksUsing('closing', { ids }).unknown).toContain(ids[0]);
		expect(deckFacts(ids[0])).toBeNull();
	});

	it('an index classified under another deck-facts catalog reads as empty: every deck unknown', () => {
		save(ids[0], '# A');
		flushFacts();
		const ix = index() as FactsIndex;
		localStorage.setItem(FACTS_INDEX_LS, JSON.stringify({ ...ix, h: 'older-catalog' }));
		expect(deckFacts(ids[0])).toBeNull();
		expect(decksUsing('content', { ids }).unknown).toContain(ids[0]);
		// The next save rebuilds it under this catalog.
		save(ids[0], '# A again');
		flushFacts();
		expect(deckFacts(ids[0])).not.toBeNull();
		expect(index()?.h).toBe(ix.h);
	});

	it('a tab that closes before the flush leaves the deck unknown', () => {
		save(ids[0], '# Never flushed');
		resetFactsForTests();
		expect(deckFacts(ids[0])).toBeNull();
		expect(decksUsing('content').unknown).toContain(ids[0]);
	});
});

describe('currency follows the list entry', () => {
	it('text from elsewhere reads unknown; the same text heard again stays current; a later count keeps it', () => {
		const src = '<!-- @meta{title} -->\n# Cover\n\n---\n\n# Body';
		save(ids[0], src);
		flushFacts();
		expect(decksUsing('title').yes).toContain(ids[0]);
		// A vault hydrate of identical text rebuilds the entry (`heardEntry`) with the same fingerprint.
		shelfInternals.recordListTitles({ [ids[0]]: shelfInternals.heardEntry(ids[0], JSON.stringify(src).length, src) });
		expect(decksUsing('title').yes, 'hydrate of the same text').toContain(ids[0]);
		// A count measured after the save keeps the fingerprint.
		storeDeckPages(ids[0], src, 4);
		expect(deckFacts(ids[0]), 'a later count').not.toBeNull();
		// Another tab saved other text: the entry no longer names the text the record describes.
		const other = '# Changed elsewhere';
		shelfInternals.recordListTitles({ [ids[0]]: shelfInternals.listEntry(JSON.stringify(other).length, other, 1) });
		expect(deckFacts(ids[0])).toBeNull();
		expect(decksUsing('title').unknown).toContain(ids[0]);
	});
});

describe('decksUsing', () => {
	it('yes, no and unknown from the index and the list mirror', () => {
		save(ids[0], '<!-- @meta{closing} -->\n# Thanks');
		flushFacts();
		save(ids[1], '# Plain');
		flushFacts();
		const r = decksUsing('closing', { ids });
		expect(r.yes).toEqual([ids[0]]);
		expect(r.no).toEqual([ids[1]]);
		// Every other deck in the list has no record yet: unknown, never no (the owner: no background fill, 2026-12-23).
		expect(r.unknown).toEqual(ids.slice(2));
		expect(ids.length).toBeGreaterThan(2);
	});

	it('a hidden slide does not count; an unknown class word makes "no" unknown', () => {
		save(ids[0], '# Shown\n\n---\n\n<!-- @meta{hide} -->\n<!-- @meta{closing} -->\n# Hidden');
		flushFacts();
		expect(decksUsing('closing').no).toContain(ids[0]);
		expect(decksUsing('closing', { classes: true }).no, 'nor its class words').toContain(ids[0]);
		save(ids[1], '<!-- @meta{class="nonesuch-word"} -->\n# What is this');
		flushFacts();
		expect(decksUsing('closing').unknown).toContain(ids[1]);
		expect(decksUsing('nonesuch-word', { classes: true }).yes).toContain(ids[1]);
	});

	it('a deck no longer listed leaves the index, its record removed, on the next flush', () => {
		save(ids[0], '# Going away');
		flushFacts();
		shelfInternals.recordListTitles({ [ids[0]]: undefined });
		save(ids[1], '# Staying');
		flushFacts();
		expect(index()?.d[ids[0]]).toBeUndefined();
		expect(recordRaw(ids[0])).toBeNull();
	});
});

describe('the record follows the editor', () => {
	it('an incremental index gives the same record as a fresh parse', () => {
		const a = '# A\n\n---\n\n<!-- @meta{title} -->\n# B';
		const b = `${a}\n\n---\n\n<!-- @meta{split} -->\n# C`;
		expect(factsRecord(updateDeckIndex(buildDeckIndex(a), b).doc)).toEqual(factsRecord(buildDeckIndex(b).doc));
	});

	it('the record is of the editor\'s own Doc, split under the deck\'s plugin admission, not a parse of its own', () => {
		// With math off, a `---` inside `$$` splits the slide; with math on (the default) it does not.
		const src = '# One\n\n$$\nx\n\n---\n\ny\n$$\n\n---\n\n# Two';
		setBoundaryPluginsOff(['math']);
		let ix: ReturnType<typeof buildDeckIndex>;
		try {
			ix = buildDeckIndex(src);
		} finally {
			setBoundaryPluginsOff([]);
		}
		const mathOff = recordsFor(ix.doc).length;
		expect(mathOff).not.toBe(recordsFor(buildDeckIndex(src).doc).length);
		expect(saveSource(ids[0], src, { pages: 1 })).toBe(true);
		factsSaved(ids[0], ix);
		expect(flushFacts()).toBe(true);
		expect(deckFacts(ids[0])?.s.length).toBe(mathOff);
	});
});

describe('the deck\'s plugin admission reaches the classes too', () => {
	afterEach(() => {
		setBoundaryPluginsOff([]);
		delete (window as { LatticePlayground?: unknown }).LatticePlayground;
	});
	it('a class comment after `$$` counts under math off, as the editor and the engine read it', () => {
		// The Studio's deck-facts copy parses each slide's classes with its own boundary parser: the store hands it the
		// deck's admission (plugin-admission `deckPluginsOff`). Here the one copy is reset to the default between the
		// editor's split and the flush, as the build's copy would be.
		const src = '# One\n\n$$\nx\n\n<!-- @meta{title} -->\n\ny\n$$\n';
		(window as { LatticePlayground?: unknown }).LatticePlayground = { pluginAdmission: () => ['mermaid', 'anima', 'function-plot'] };
		setBoundaryPluginsOff(['math']);
		const ix = buildDeckIndex(src);
		setBoundaryPluginsOff([]);
		expect(saveSource(ids[0], src, { pages: 1 })).toBe(true);
		factsSaved(ids[0], ix);
		expect(flushFacts()).toBe(true);
		const r = deckFacts(ids[0]);
		expect(r && decode(r).map((x) => x.component)).toEqual(['title']);
		expect(decksUsing('title', { ids: [ids[0]] }).yes).toEqual([ids[0]]);
	});
});

describe('a change of the host\'s plugin defaults', () => {
	afterEach(() => {
		setBoundaryPluginsOff([]);
		delete (window as { LatticePlayground?: unknown }).LatticePlayground;
	});
	it('with no edit reads the deck unknown, and its next save records it under the new admission', () => {
		const src = '# One\n\n$$\nx\n\n<!-- @meta{title} -->\n\ny\n$$\n';
		save(ids[0], src);
		expect(flushFacts()).toBe(true);
		const layouts = () => decode(deckFacts(ids[0]) as FactsRecord).map((x) => x.component);
		expect(layouts()).toEqual(['content']);
		// The host leaves math out (`setPluginDefaults`): no deck's text changed, but the comment after `$$` now counts.
		const noMath = ['mermaid', 'anima', 'function-plot'];
		(window as { LatticePlayground?: unknown }).LatticePlayground = { pluginAdmission: () => noMath, pluginDefaultsKey: () => noMath.join(',') };
		expect(deckFacts(ids[0])).toBeNull();
		expect(decksUsing('content', { ids: [ids[0]] }).unknown).toEqual([ids[0]]);
		setBoundaryPluginsOff(['math']);
		const ix = buildDeckIndex(src);
		setBoundaryPluginsOff([]);
		factsSaved(ids[0], ix);
		expect(flushFacts()).toBe(true);
		expect(layouts()).toEqual(['title']);
	});
});

describe('before deck-facts loads', () => {
	afterAll(() => vi.resetModules());
	it('a burst over two decks that outruns the load flushes both once it is in; a reader meanwhile answers unknown', async () => {
		vi.resetModules();
		const fresh = await import('./deck-facts-store');
		const outline = await import('@/lib/deck-outline');
		const shelf = await import('./studio-store');
		const [a, b] = shelf.loadDeckList().map((d) => d.id);
		for (const [id, text] of [[a, '# Early'], [b, '# Also early']]) {
			expect(shelf.saveSource(id, text, { pages: 1 })).toBe(true);
			fresh.factsSaved(id, outline.buildDeckIndex(text));
		}
		expect(fresh.decksUsing('content', { ids: [a, b] }).unknown).toEqual([a, b]);
		expect(fresh.flushFacts()).toBe(false);
		await fresh.loadFacts();
		await vi.waitFor(() => expect(fresh.decksUsing('content', { ids: [a, b] }).yes).toEqual([a, b]));
		fresh.resetFactsForTests();
	});
});

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────
function trackWrites(): string[] {
	const keys: string[] = [];
	const real = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
		keys.push(k);
		real.call(this, k, v);
	});
	return keys;
}
const factsKeys = (keys: string[]) => keys.filter((k) => k.startsWith(FACTS_PREFIX));
