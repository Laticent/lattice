import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeFrontMatterLine } from '../../lib/front-matter';
import { DECKS, deckSource } from './decks';
import { addComment, listComments } from './slide-comments';
import type { SourceWriteError } from './studio-store';
import {
	clearAllDecks,
	createDeck,
	DECKS_CLEARED_EVENT,
	deckContentStats,
	deckLabels,
	deckMetaFor,
	deckSourceFor,
	deleteDeck,
	exportStudioState,
	hasStoredPosture,
	headingText,
	importStudioState,
	loadActiveDeck,
	loadBootCaret,
	loadBootDeck,
	loadBootSlide,
	loadChat,
	loadChatDraft,
	loadCheckpoints,
	loadDeckList,
	loadInstructions,
	loadOnDeviceInstructions,
	loadSettings,
	loadSource,
	metaFor,
	ON_DEVICE_INSTRUCTIONS_MAX,
	onSourceWriteError,
	pageCountShort,
	resolveTitle,
	retitleSource,
	SETTINGS_EVENT,
	SETTINGS_LS,
	type StudioSettings,
	saveActiveDeck,
	saveChat,
	saveChatDraft,
	saveCheckpoint,
	saveInstructions,
	saveOnDeviceInstructions,
	saveSettings,
	saveSource,
	setDeckLabel,
	slideCount,
	slideCountLabel,
	storedTitleFor,
	syncDerivedTitle,
	titleFromSource,
	truncateCodePoints,
} from './studio-store';

afterEach(() => {
	localStorage.clear();
	sessionStorage.clear();
});

describe('studio-store — deck index', () => {
	it('seeds the list from the built-in decks on first run', () => {
		const list = loadDeckList();
		expect(list.map((d) => d.id)).toEqual(DECKS.map((d) => d.id));
		// No slide-count label on the rows: counting rendered slides parses every deck, and a boot
		// loads this list five times. The switcher asks `deckMetaFor` when it opens instead.
		expect(list.every((d) => !('meta' in d))).toBe(true);
		expect(deckMetaFor(list[0].id)).toBe(pageCountShort(slideCount(deckSource(DECKS[0]))));
	});

	it('deckSourceFor is the text deckSource(d) gave, without splitting a list row', () => {
		// Every built-in deck, unedited: the canonical text, byte for byte the DECKS entry joined. Not a join of the
		// list row's slides: those are split after stripping front matter, so a deck that opens with a front-matter
		// block (the Welcome deck's finish and cover) would lose it there.
		for (const d of loadDeckList()) {
			const builtin = DECKS.find((b) => b.id === d.id);
			if (builtin) expect(deckSourceFor(d), d.id).toBe(deckSource(builtin));
		}
		// The list row's slides are the canonical text's body, front matter aside.
		for (const d of loadDeckList()) expect(deckSource({ ...d, slides: [...d.slides] }), d.id).toBe(deckSourceFor(d).replace(/^---\n[\s\S]*?\n---\n\n/, ''));
		// An edited deck: its stored source wins.
		const d = createDeck('Stored');
		saveSource(d.id, '# Edited');
		expect(deckSourceFor(d)).toBe('# Edited');
	});

	it('deckMetaFor counts the stored source, so an edited deck reads its new count', () => {
		const d = createDeck('Counted', '# One\n\n---\n\n# Two');
		expect(deckMetaFor(d.id)).toBe('2 pages or more');
		saveSource(d.id, '# One\n\n---\n\n# Two\n\n---\n\n# Three');
		expect(deckMetaFor(d.id)).toBe('3 pages or more');
	});

	// The stored count (owner, 2026-12-22, event b26e3f48): the switcher names a saved deck's pages from its list entry,
	// written by the save that knew them, and counts a deck only when no count matches its stored text.
	it('deckMetaFor reads the count a save stored, without counting the deck', () => {
		const d = createDeck('Stored count', '# One\n\n---\n\n# Two');
		// 9 is not what the text makes (2): the label can only have come from the stored count.
		saveSource(d.id, '# One\n\n---\n\n# Two', { pages: 9 });
		expect(deckMetaFor(d.id)).toBe('9 pages or more');
	});

	it('a stored count goes stale with its text: a save without one, or a write from outside, is counted again', () => {
		const d = createDeck('Stale count', '# One');
		saveSource(d.id, '# One', { pages: 9 });
		saveSource(d.id, '# One\n\n---\n\n# Two');
		expect(deckMetaFor(d.id), 'a save that held no count stores none').toBe('2 pages or more');
		saveSource(d.id, '# One', { pages: 9 });
		localStorage.setItem(`lattice-studio-src-${d.id}`, JSON.stringify('# A\n\n---\n\n# B\n\n---\n\n# C'));
		expect(deckMetaFor(d.id), 'another length: the stored count no longer names this text').toBe('3 pages or more');
		// A restore, an import or a sync saves through saveSource with no count: even the same text is counted again.
		saveSource(d.id, '# One', { pages: 9 });
		saveSource(d.id, '# One');
		expect(deckMetaFor(d.id), 'a save from outside the open deck keeps no count').toBe('1 page or more');
	});

	it('a deck counted once stores its count with its list entry, beside its title', () => {
		const d = createDeck('Counted once', '# One\n\n---\n\n# Two');
		saveSource(d.id, '# One\n\n---\n\n# Two');
		const before = JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[d.id];
		expect(before?.[3], 'no count yet').toBeUndefined();
		expect(deckMetaFor(d.id)).toBe('2 pages or more');
		const after = JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[d.id];
		expect(after).toEqual([before[0], before[1], null, 2, expect.stringMatching(/^\d+:[0-9a-z]+$/)]);
	});

	it('createDeck appends a persisted, editable deck', () => {
		const before = loadDeckList().length;
		const d = createDeck('My deck');
		expect(d.title).toBe('My deck');
		const list = loadDeckList();
		expect(list.length).toBe(before + 1);
		expect(list.find((x) => x.id === d.id)).toBeTruthy();
	});

	it('a new deck is seeded with its title as the HEADING, so the two can never disagree', () => {
		const d = createDeck('My deck');
		expect(loadSource(d.id)).toContain('# My deck');
	});

	// The Studio's own "New deck" (#3782 A1, the owner's D1 answer): stored EMPTY, so Compose opens its start grid, and
	// read back as empty rather than as a missing deck that falls back to the seed.
	it('a blank new deck is stored empty, keeps its label, and has no slides', () => {
		const d = createDeck(undefined, undefined, { blank: true });
		expect(loadSource(d.id)).toBe('');
		expect(d.title).toBe('Untitled deck');
		expect(d.slides).toEqual([]);
		expect(loadDeckList().find((x) => x.id === d.id)).toBeTruthy();
	});

	it('the listed title tracks the deck HEADING, not the stored label (the rename-in-place case)', () => {
		const d = createDeck('Untitled deck');
		// The author types a real title into the deck — no rename step.
		saveSource(d.id, '<!-- @meta{layout=title} -->\n\n# Q4 Wrap\n\nbody');
		expect(loadDeckList().find((x) => x.id === d.id)?.title).toBe('Q4 Wrap');
	});

	it('a deck with NO heading falls back to its stored label, which syncDeckTitle writes', () => {
		const d = createDeck('Temp');
		saveSource(d.id, 'just body text, no heading');
		expect(loadDeckList().find((x) => x.id === d.id)?.title).toBe('Temp');
		setDeckLabel(d.id, 'Named by hand');
		expect(loadDeckList().find((x) => x.id === d.id)?.title).toBe('Named by hand');
	});

	it('deleteDeck persists', () => {
		const d = createDeck('Temp');
		deleteDeck(d.id);
		expect(loadDeckList().find((x) => x.id === d.id)).toBeUndefined();
	});

	it('offers the welcome deck to a returning user once — appended, and deletable', () => {
		// A saved index from before the welcome deck existed (no `welcome`, no flag).
		localStorage.setItem('lattice-studio-deck-index', JSON.stringify([
			{ id: 'q3-board', title: 'Q3 Board Review', builtin: true },
			{ id: 'product-strategy', title: 'FY27 Product Strategy', builtin: true },
		]));
		const ids = loadDeckList().map((d) => d.id);
		// Welcome is appended (last) — it does not hijack index[0] (the active deck).
		expect(ids).toEqual(['q3-board', 'product-strategy', 'welcome']);
		// Deleting it sticks — the one-time migration doesn't re-add it.
		deleteDeck('welcome');
		expect(loadDeckList().map((d) => d.id)).toEqual(['q3-board', 'product-strategy']);
	});
});

describe('studio-store — per-deck source', () => {
	// A full quota used to be swallowed here, so the author's edits were lost without a word
	// (engineering/decisions/2026-11-11-studio-storage-pointer-records.md §3).
	it('a refused save says so, keeps the stored text, and names the error', () => {
		const id = DECKS[0].id;
		expect(saveSource(id, '# Kept')).toBe(true);
		const heard: SourceWriteError[] = [];
		const off = onSourceWriteError((e) => heard.push(e));
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = () => {
			throw new DOMException('full', 'QuotaExceededError');
		};
		let ok: boolean;
		try {
			ok = saveSource(id, '# Lost');
		} finally {
			Storage.prototype.setItem = setItem;
			off();
		}
		expect(ok).toBe(false);
		expect(heard.map((e) => [e.deckId, (e.error as DOMException).name])).toEqual([[id, 'QuotaExceededError']]);
		expect(loadSource(id)).toBe('# Kept');
		expect(loadDeckList().find((d) => d.id === id)?.title, 'the list still names the stored text').toBe('Kept');
	});

	it('a backup deck this browser will not store is named as not restored, not counted as added', () => {
		const mine = createDeck('Mine').id;
		saveSource(mine, '# Mine');
		const snap = exportStudioState();
		localStorage.clear();
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
			if (key.startsWith('lattice-studio-src-')) throw new DOMException('full', 'QuotaExceededError');
			return setItem.call(this, key, value);
		};
		let summary: ReturnType<typeof importStudioState>;
		try {
			summary = importStudioState(snap, 1000);
		} finally {
			Storage.prototype.setItem = setItem;
		}
		expect(summary.written).not.toContain(mine);
		expect(summary.refused.map((r) => r.name)).toContain('deck Mine');
		expect(loadDeckList().some((d) => d.id === mine), 'no empty deck listed in its place').toBe(false);
	});

	it('a refused in-place restore of a built-in, or of a diverged copy, writes nothing for that deck', () => {
		const builtin = DECKS[0].id;
		const mine = createDeck('Mine').id;
		saveSource(mine, '# Mine here');
		const snap = exportStudioState();
		const backup = {
			...snap,
			sources: { ...snap.sources, [builtin]: '# Built-in from the backup', [mine]: '# Mine in the backup' },
			chats: { [builtin]: [{ role: 'user' as const, content: 'hi' }], [mine]: [{ role: 'user' as const, content: 'hi' }] },
		};
		localStorage.removeItem(`lattice-studio-src-${builtin}`);
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
			if (key.startsWith('lattice-studio-src-')) throw new DOMException('full', 'QuotaExceededError');
			return setItem.call(this, key, value);
		};
		let summary: ReturnType<typeof importStudioState>;
		try {
			summary = importStudioState(backup, 1000);
		} finally {
			Storage.prototype.setItem = setItem;
		}
		expect(summary.refusedIds.sort()).toEqual([builtin, mine].sort());
		expect(summary.written).toEqual([]);
		expect(summary.copies).toEqual({});
		expect(loadSource(builtin), 'the built-in stays unedited').toBeNull();
		expect(loadSource(mine)).toBe('# Mine here');
		expect(loadChat(builtin), 'no history for a refused deck').toEqual([]);
		expect(loadDeckList().filter((d) => d.title.endsWith('(restored)')), 'no restored copy listed').toEqual([]);
	});

	it('round-trips edited source and overrides the canonical', () => {
		const id = DECKS[0].id;
		expect(loadSource(id)).toBeNull();
		saveSource(id, '<!-- @meta{layout=title} -->\n\n# Edited');
		expect(loadSource(id)).toContain('# Edited');
		// The list reflects the edit (slide count from the edited source).
		expect(loadDeckList().find((d) => d.id === id)?.slides[0]).toContain('# Edited');
	});

	// AN INGEST BOUNDARY (the EOL/BOM policy — `docs/src/lib/normalize-source-text.ts`). A deck's stored
	// bytes are author text from outside the running app: an older build, a hand-edited
	// `localStorage`, an import path that never passed the file-open door. A leading U+FEFF
	// there defeats the `^---` front-matter anchor, so the block renders AS the first slide
	// with `theme:`/`size:`/`paginate:` ignored.
	//
	// PINNED HERE, not end to end, and the reason is measured. The editor canonicalizes its own
	// document at construction, so an e2e oracle sees clean text in the pane either way — while
	// the SHELL's `source` (what the preview renders and every export ships) kept the BOM until
	// the author happened to type something. This is the seam where that is decidable.
	it('canonicalizes a deck whose STORED bytes carry a BOM or CRLF', () => {
		const id = DECKS[0].id;
		saveSource(id, '\uFEFF---\r\ntheme: indaco\r\n---\r\n\r\n# One\r\n');
		const out = loadSource(id);
		expect(out?.startsWith('\uFEFF'), 'a stored BOM reached the app').toBe(false);
		expect(out).toBe('---\ntheme: indaco\n---\n\n# One\n');
		// …and the front matter is front matter again, which is the whole point of the byte.
		expect(metaFor(out ?? '')).toBe('1 slide');
	});

	it('leaves a missing deck source null rather than inventing an empty one', () => {
		expect(loadSource('deck-that-does-not-exist')).toBeNull();
	});

	it('metaFor counts slides — agreeing with the rail splitter on tight separators', () => {
		expect(metaFor('a\n\n---\n\nb\n\n---\n\nc')).toBe('3 slides');
		expect(metaFor('only one')).toBe('1 slide');
		// An empty deck says so; front matter alone is still empty (isBlankDeck).
		expect(metaFor('')).toBe('No slides');
		expect(metaFor('---\ntheme: cuoio\n---\n\n')).toBe('No slides');
		expect(slideCountLabel(0)).toBe('No slides');
		// Tight + trailing separators count the same as the live rail (splitSlides),
		// not the old per-variant regex (which over/under-counted these).
		expect(metaFor('# A\n---\n# B')).toBe('2 slides');
		// A trailing separator is a blank last slide: the engine renders it and the PDF counts it.
		expect(metaFor('# A\n\n---\n\n# B\n\n---\n')).toBe('3 slides');
	});
});

describe('studio-store — version history', () => {
	it('saves checkpoints newest-first, dedupes the latest, and caps the list', () => {
		expect(loadCheckpoints('d1')).toEqual([]);
		saveCheckpoint('d1', 'v1', 'first', 1000);
		saveCheckpoint('d1', 'v2', 'second', 2000);
		saveCheckpoint('d1', 'v2', 'dupe', 3000); // same source as latest → skipped
		const list = loadCheckpoints('d1');
		expect(list.map((c) => c.source)).toEqual(['v2', 'v1']); // newest first, no dupe
		// Cap at 25.
		for (let i = 0; i < 40; i++) saveCheckpoint('d1', `x${i}`, 'bulk', 4000 + i);
		expect(loadCheckpoints('d1').length).toBe(25);
	});
});

describe('studio-store — titleFromSource / retitleSource (the deck\'s name IS its heading)', () => {
	it('derives a title from the first heading', () => {
		expect(titleFromSource('<!-- @meta{layout=title} -->\n\n# Q4 Wrap\n\nbody')).toBe('Q4 Wrap');
		expect(titleFromSource('no heading here')).toBe('Imported deck');
	});

	it('reads a CRLF (Windows-authored) deck — the `\\r` is not part of the heading', () => {
		expect(titleFromSource('<!-- @meta{layout=title} -->\r\n\r\n# Q4 Wrap\r\n\r\nbody')).toBe('Q4 Wrap');
		// …and a rewrite leaves the rest of the file's line endings untouched. This is NOT in
		// tension with the LF-everywhere policy: normalization happens at ingest (see
		// test/unit/core/line-endings.test.js), so a CRLF source never reaches `retitleSource`
		// through a supported path any more. What this pins is that a pure transform doesn't
		// re-encode what it wasn't asked to change — which still guards sources persisted to
		// localStorage before the boundaries landed.
		const out = retitleSource('# Old\r\n\r\nbody\r\n', 'New') ?? '';
		expect(out).toBe('# New\r\n\r\nbody\r\n');
	});

	it('skips HTML COMMENTS — an authored note is not the deck title, and Rename must not eat it', () => {
		const src = '<!-- @meta{layout=big-number} -->\n\n<!-- Notes: # TODO rewrite this cover -->\n\n- 42%\n  - of revenue';
		expect(titleFromSource(src, 'FALLBACK')).toBe('FALLBACK');
		expect(retitleSource(src, 'Acme Q4')).toBeNull();
	});

	it('does not truncate or strip what it WRITES — the display cap is display-only', () => {
		const long = 'Project Falcon — the FY26 operating plan and capital allocation review'; // 70 chars
		const src = `# ${long}\n\nbody`;
		expect(titleFromSource(src)).toHaveLength(60); // display caps…
		expect(headingText(src)).toBe(long); // …the raw heading does not
		expect(retitleSource(src, `${long} II`)).toContain(`# ${long} II`);
		// Emphasis survives a round-trip through headingText (it would not through titleFromSource).
		expect(headingText('# **Q4** Wrap\n')).toBe('**Q4** Wrap');
	});

	it('flattens a multi-line title — a newline would inject a slide break into the deck', () => {
		const out = retitleSource('# Old\n\nBody.\n', 'A\n---\n\n<!-- @meta{layout=quote} -->\n\n# B') ?? '';
		expect(out.split('\n')[0]).toBe('# A --- <!-- @meta{layout=quote} --> # B');
		expect(out.match(/^---$/gm)).toBeNull(); // no new slide break
	});

	it('skips front matter and FENCED CODE — a `# comment` in a bash block is not the title', () => {
		expect(titleFromSource('---\ntheme: indaco\n---\n\n# Real Title\n')).toBe('Real Title');
		expect(titleFromSource('```bash\n# npm install\n```\n\n## Real Title\n')).toBe('Real Title');
	});

	it('retitleSource rewrites that heading in place, preserving its level', () => {
		expect(retitleSource('<!-- @meta{layout=title} -->\n\n# Old\n\nbody', 'New')).toBe('<!-- @meta{layout=title} -->\n\n# New\n\nbody');
		expect(retitleSource('## Old\n\nbody', 'New')).toBe('## New\n\nbody');
	});

	it('retitleSource never rewrites a fenced code line, and reports "no heading" as null', () => {
		expect(retitleSource('```bash\n# npm install\n```\n', 'New')).toBeNull();
		expect(retitleSource('no heading here', 'New')).toBeNull();
	});

	it('round-trips: what titleFromSource reads is what retitleSource writes', () => {
		const src = retitleSource('---\nsize: 16:9\n---\n\n# Old\n\nbody', 'Board Pack') ?? '';
		expect(titleFromSource(src)).toBe('Board Pack');
	});
});

describe('studio-store — the `title:` front-matter override (shelf name ≠ cover)', () => {
	const COVER = '<!-- @meta{layout=title} -->\n\n# Q4\n\nbody';
	const OVERRIDDEN = `---\ntitle: Board pack — Q4 FY26 (final)\n---\n\n${COVER}`;

	it('the override wins over the heading, and reports WHERE the title came from', () => {
		expect(titleFromSource(OVERRIDDEN)).toBe('Board pack — Q4 FY26 (final)');
		expect(resolveTitle(OVERRIDDEN)).toEqual({ text: 'Board pack — Q4 FY26 (final)', from: 'front-matter' });
		// …and with no override the heading still wins, tagged as such.
		expect(resolveTitle(COVER)).toEqual({ text: 'Q4', from: 'heading' });
		expect(resolveTitle('no title anywhere')).toBeNull();
	});

	it('an EMPTY or whitespace-only `title:` is treated as absent — a stray key cannot blank the deck name', () => {
		// The bare-key form parses to '' (front-matter.ts), the spaces form to '  '. Neither is a
		// name, and preferring either would leave the deck listed under the index fallback with a
		// perfectly good heading sitting right there.
		expect(titleFromSource(`---\ntitle:\n---\n\n${COVER}`)).toBe('Q4');
		expect(titleFromSource(`---\ntitle: "   "\n---\n\n${COVER}`)).toBe('Q4');
		expect(resolveTitle(`---\ntitle:\n---\n\n${COVER}`)?.from).toBe('heading');
	});

	it('does NOT markdown-strip a front-matter title — nothing renders it, so the characters are literal', () => {
		// The heading path strips `*_\`` because that text IS rendered markdown. Applying the same
		// strip to a YAML scalar would silently rewrite a name the author typed.
		expect(titleFromSource('---\ntitle: Q4_final_v2\n---\n\n# Cover\n')).toBe('Q4_final_v2');
		expect(titleFromSource('---\ntitle: "*not emphasis*"\n---\n\n# Cover\n')).toBe('*not emphasis*');
		// …while the heading path still strips, unchanged.
		expect(titleFromSource('# **Q4** Wrap\n')).toBe('Q4 Wrap');
	});

	it('still caps the DISPLAY title at 60 chars — the switcher pill is the same pill', () => {
		const long = 'Project Falcon — the FY26 operating plan and capital allocation review'; // 70
		expect(titleFromSource(`---\ntitle: ${long}\n---\n\n# Cover\n`)).toHaveLength(60);
		expect(resolveTitle(`---\ntitle: ${long}\n---\n\n# Cover\n`)?.text).toBe(long); // …raw is uncapped
	});

	it('Rename rewrites the OVERRIDE and leaves the cover slide alone', () => {
		const out = retitleSource(OVERRIDDEN, 'Board pack — Q4 FY26 (v3)') ?? '';
		expect(titleFromSource(out)).toBe('Board pack — Q4 FY26 (v3)');
		expect(out).toContain('# Q4\n'); // the cover heading is untouched — the point of the override
		expect(headingText(out)).toBe('Q4');
	});

	it('Rename still rewrites the HEADING when there is no override — it never CREATES one', () => {
		const out = retitleSource(COVER, 'Q4 Wrap') ?? '';
		expect(out).toBe('<!-- @meta{layout=title} -->\n\n# Q4 Wrap\n\nbody');
		expect(out).not.toContain('title:'); // renaming a plain deck must not silently grow front matter
	});

	it('a title containing quotes or a backslash round-trips through the front matter losslessly', () => {
		// setFrontMatter quotes + escapes; unquote decodes. Without a real round-trip the
		// backslashes compound on every rename (front-matter.ts documents this).
		const tricky = 'The "final" final \\ pack';
		let src = retitleSource(OVERRIDDEN, tricky) ?? '';
		expect(resolveTitle(src)?.text).toBe(tricky);
		src = retitleSource(src, tricky) ?? src; // …and again — no compounding
		expect(resolveTitle(src)?.text).toBe(tricky);
	});

	it('a multi-line title cannot break out of the front-matter block', () => {
		const out = retitleSource(OVERRIDDEN, 'A\n---\n\n# Injected') ?? '';
		expect(resolveTitle(out)?.text).toBe('A --- # Injected');
		// Exactly the two delimiters of the one block — no third `---` opening a slide.
		expect(out.match(/^---$/gm)).toHaveLength(2);
	});

	it('the override drives the DECK LIST, not just the resolver', () => {
		const deck = createDeck('Untitled deck');
		saveSource(deck.id, `---\ntitle: Board pack — Q4\n---\n\n# Q4\n\nbody`);
		expect(loadDeckList().find((d) => d.id === deck.id)?.title).toBe('Board pack — Q4');
	});

	// ── Rename must SPLICE the `title:` line, never rebuild the block ──────────────────
	// Every case below was found by the adversarial trio against the first cut, which routed
	// this path through `setFrontMatter`. That rebuilds the whole block through parseFm/emitFm,
	// so it silently dropped everything the grammar does not model and normalized what it did.
	describe('Rename preserves the rest of the front matter byte-for-byte', () => {
		const rename = (src: string, to = 'New Name') => retitleSource(src, to) ?? '';

		it('preserves CRLF — a Windows-authored deck does not come back mixed-EOL', () => {
			// #1248 built `lineEnd` precisely so Rename could not convert a CRLF line to LF; the
			// first cut of the override bypassed it and produced an LF block with a CRLF body.
			const src = '---\r\ntitle: Old Name\r\nsize: 16:9\r\n---\r\n\r\n<!-- @meta{layout=title} -->\r\n\r\n# Q4\r\n\r\nbody\r\n';
			const out = rename(src);
			// The value is quoted exactly as `setFrontMatter` would quote it — one convention, not two.
			expect(out).toBe('---\r\ntitle: "New Name"\r\nsize: 16:9\r\n---\r\n\r\n<!-- @meta{layout=title} -->\r\n\r\n# Q4\r\n\r\nbody\r\n');
			expect(out).not.toMatch(/[^\r]\n/); // no bare LF anywhere — line endings uniform
		});

		it('keeps YAML comments, key order, and every key the parser grammar does not model', () => {
			const src = [
				'---',
				'# author note about this deck',
				'title: Old',
				'theme: indaco',
				'_class: lead', // leading underscore: the ENGINE accepts it, parseFm's grammar does not
				'style: |',
				'  section { color: red; }',
				'tags: [alpha, beta]',
				'---',
				'',
				'# Q4',
				'',
			].join('\n');
			const out = rename(src);
			expect(out).toContain('# author note about this deck'); // comment survives
			expect(out).toContain('_class: lead'); // underscore key survives
			expect(out).toContain('style: |\n  section { color: red; }'); // block scalar + its lines survive
			expect(out).toContain('tags: [alpha, beta]'); // flow sequence not stringified
			expect(out).toBe(src.replace('title: Old', 'title: "New Name"')); // …and NOTHING else moved
		});

		it('preserves a nested block and does not reorder around it', () => {
			const src = '---\ntitle: Old\nfinish-override:\n  backdrop:\n    strength: 0.4\nsize: wide\n---\n\n# Q4\n';
			expect(rename(src)).toBe(src.replace('title: Old', 'title: "New Name"'));
		});

		it('rewrites only the LAST `title:` (the one that counts), and leaves the dead duplicate alone', () => {
			// A repeated key reads as its last line everywhere (#3050, D1), so getFrontMatter reads the last and the
			// writer targets that same line, rather than collapsing the block (which silently deleted a key). It used
			// to rewrite the first, when the reader read the first; `lint:deck` now flags the dead one (`duplicate-key`).
			const src = '---\ntitle: First\nsize: wide\ntitle: Second\n---\n\n# Cover\n';
			const out = rename(src);
			expect(out).toBe('---\ntitle: First\nsize: wide\ntitle: "New Name"\n---\n\n# Cover\n');
		});

		it('does NOT strip a leading `#` on the front-matter path — the scalar is literal', () => {
			// The `#` strip is a HEADING concern (it stops a prefilled `# Title` doubling). Applied
			// here it renamed the deck to something other than what the user typed, and made the
			// no-op guard non-convergent.
			const src = '---\ntitle: Old\n---\n\n# Cover\n';
			expect(resolveTitle(rename(src, '#1 Priority'))?.text).toBe('#1 Priority');
			expect(storedTitleFor(src, '#1 Priority')).toBe('#1 Priority');
			// …while the heading path still strips it.
			expect(storedTitleFor('# Cover\n', '#1 Priority')).toBe('1 Priority');
			expect(retitleSource('# Cover\n', '#1 Priority')).toBe('# 1 Priority\n');
		});

		it('an INDENTED `title:` is not a directive — it names nothing and is never written to', () => {
			// An earlier cut of this change accepted it, on the reasoning that `parseFm` matches the
			// trimmed line so the writer must follow the reader. The red team showed where that
			// leads: the continuation of a folded scalar becomes both the deck's name AND Rename's
			// write target. A real top-level directive sits at column 0; both halves now require it.
			const src = '---\ntheme: indaco\n  title: sneaky\n---\n\n# Cover\n';
			expect(resolveTitle(src)).toEqual({ text: 'Cover', from: 'heading' });
			expect(rename(src)).toBe('---\ntheme: indaco\n  title: sneaky\n---\n\n# New Name\n');
		});

		it('writeFrontMatterLine CREATES the key losslessly — the path Rename never takes', () => {
			// The trio's blocker: Rename never creates `title:`, so the FIRST write to it is always
			// the Deck-name control. Routing that through `setFrontMatter` shredded the block, which
			// meant the splice only ever protected decks already damaged once.
			const rich = ['---', '# author note — keep me', 'theme: indaco', '_class: lead', 'style: |', '  section { color: red; }', 'tags: [alpha, beta]', '---', '', '# Q4', ''].join('\n');
			const out = writeFrontMatterLine(rich, 'title', 'Board pack');
			expect(out).toContain('# author note — keep me');
			expect(out).toContain('_class: lead');
			expect(out).toContain('style: |\n  section { color: red; }');
			expect(out).toContain('tags: [alpha, beta]');
			expect(out).toBe(rich.replace('\n---\n\n# Q4', '\ntitle: "Board pack"\n---\n\n# Q4'));
			expect(resolveTitle(out)).toEqual({ text: 'Board pack', from: 'front-matter' });
		});

		it('CREATING a name on a deck whose leading `---` is a slide SEPARATOR does not eat slide 1', () => {
			// FM_RE cannot tell a separator from front matter, so the whole-block rebuild deleted the
			// swallowed slide outright — verified on the real Studio by two lenses.
			const src = '---\n\n<!-- @meta{layout=title} -->\n\n# Cover slide\n\nRevenue up 12 percent.\n\n---\n\n# Second slide\n';
			const out = writeFrontMatterLine(src, 'title', 'Board pack');
			expect(out).toContain('# Cover slide');
			expect(out).toContain('Revenue up 12 percent.');
			expect(out).toContain('# Second slide');
		});

		it('CLEARING the name removes the line, keeps the block, and drops an empty block', () => {
			const src = '---\n# keep me\ntitle: Board pack\ntheme: indaco\n---\n\n# Q4\n';
			const cleared = writeFrontMatterLine(src, 'title', null);
			expect(cleared).toBe('---\n# keep me\ntheme: indaco\n---\n\n# Q4\n');
			// …and when the key was the only content, the block goes with it.
			expect(writeFrontMatterLine('---\ntitle: Solo\n---\n\n# Q4\n', 'title', null)).toBe('# Q4\n');
			// CRLF survives a create+clear round-trip.
			const crlf = '---\r\ntheme: indaco\r\n---\r\n\r\n# Q4\r\n';
			expect(writeFrontMatterLine(writeFrontMatterLine(crlf, 'title', 'X'), 'title', null)).toBe(crlf);
		});

		it('a `title:` inside a FOLDED SCALAR is not the deck name, and Rename will not write into it', () => {
			// parseFm matches the trimmed line, so an indented `title:` reads as a flat pair — which
			// made a continuation line both the deck's name and Rename's write target, rewriting the
			// author's `header:` value. The heading path has always refused to write into content it
			// doesn't own; the front-matter path now holds the same line (top-level only).
			const src = '---\nheader: >\n  title: folded\ntheme: x\n---\n\n# Real Cover\n';
			expect(resolveTitle(src)).toEqual({ text: 'Real Cover', from: 'heading' });
			expect(retitleSource(src, 'ZZ')).toBe('---\nheader: >\n  title: folded\ntheme: x\n---\n\n# ZZ\n');
		});

		it('the 60-char display cap lands on a CODE POINT boundary — no lone surrogate', () => {
			const src = `---\ntitle: ${'x'.repeat(59)}😀tail\n---\n\n# Cover\n`;
			const out = titleFromSource(src);
			expect([...out].length).toBeLessThanOrEqual(60); // 60 CHARACTERS, not UTF-16 units
			expect(/[\uD800-\uDBFF]$/.test(out)).toBe(false); // no dangling high surrogate
			expect([...out].every((ch) => ch.codePointAt(0) !== 0xfffd)).toBe(true);
		});

		it('AGREEMENT: for every deck shape, the spliced value is what the reader reads back', () => {
			// The drift guard. If frontMatterKeySpan and parseFm ever diverge, this fails.
			const shapes = [
				'---\ntitle: A\n---\n\n# H\n',
				'---\r\ntitle: A\r\nsize: wide\r\n---\r\n\r\n# H\r\n',
				'---\n# note\ntitle: A\ntheme: indaco\n---\n\n# H\n',
				'---\nfinish-override:\n  backdrop:\n    strength: 0.4\ntitle: A\n---\n\n# H\n',
				'---\ntitle: A\nterms:\n  "α": alpha\n---\n\n# H\n',
			];
			for (const shape of shapes) {
				for (const name of ['Board pack — Q4', 'The "final" \\ pack', 'plain', '#1 Priority']) {
					const out = retitleSource(shape, name) ?? '';
					expect(resolveTitle(out)).toEqual({ text: name, from: 'front-matter' });
					// and the body is untouched
					expect(out.slice(out.lastIndexOf('---') + 3)).toBe(shape.slice(shape.lastIndexOf('---') + 3));
				}
			}
		});
	});

	it('the pre-paint MIRROR carries the override, so a reload does not flash the cover heading', () => {
		// syncDerivedTitle is fed resolveTitle(src).text by the shell; the mirror is what
		// studio.astro paints before hydration. Feeding it the heading would show "Q4" for a deck
		// the author deliberately named something else, then snap on hydration.
		const deck = createDeck('Untitled deck');
		syncDerivedTitle(deck.id, resolveTitle(OVERRIDDEN)?.text ?? null);
		const row = JSON.parse(localStorage.getItem('lattice-studio-deck-index') ?? '[]').find((e: { id: string }) => e.id === deck.id);
		expect(row.derived).toBe('Board pack — Q4 FY26 (final)');
		expect(row.title).toBe('Untitled deck'); // the creation label still stays put
	});
});

describe('studio-store — the index label vs the derived mirror', () => {
	// The label is a CREATION record. Typing must never overwrite it: it is what the
	// demo dedupes its starter deck by, what the e2e specs locate that deck by, and the
	// only evidence a deck was ever explicitly named. (An earlier cut of this change
	// overwrote it on every save — silently, irreversibly, on the first keystroke.)
	it('typing a new heading refreshes the MIRROR and leaves the creation label alone', () => {
		const d = createDeck('My First Deck');
		saveSource(d.id, '# Q4 Board Update\n\nbody');
		syncDerivedTitle(d.id, headingText('# Q4 Board Update\n\nbody'));

		expect(loadDeckList().find((x) => x.id === d.id)?.title).toBe('Q4 Board Update'); // display tracks the heading
		expect(deckLabels().find((x) => x.id === d.id)?.label).toBe('My First Deck'); // …the label does not move
		const raw = JSON.parse(localStorage.getItem('lattice-studio-deck-index') ?? '[]') as { id: string; derived?: string }[];
		expect(raw.find((e) => e.id === d.id)?.derived).toBe('Q4 Board Update'); // the pre-paint shell's only source
	});

	it('syncDerivedTitle ignores a heading-less deck (nothing to mirror)', () => {
		const d = createDeck('Temp');
		syncDerivedTitle(d.id, headingText('no heading at all'));
		const raw = JSON.parse(localStorage.getItem('lattice-studio-deck-index') ?? '[]') as { id: string; derived?: string }[];
		expect(raw.find((e) => e.id === d.id)?.derived).toBeUndefined();
	});

	it('deckLabels finds a deck the author has since retitled — the demo-dedupe handle', () => {
		const d = createDeck('My First Deck');
		saveSource(d.id, '# Something Else Entirely\n\nbody');
		expect(loadDeckList().find((x) => x.id === d.id)?.title).toBe('Something Else Entirely');
		expect(deckLabels().filter((x) => x.label === 'My First Deck').map((x) => x.id)).toEqual([d.id]);
	});

	it('an explicit rename MOVES the label — so a renamed deck escapes the demo slot', () => {
		const d = createDeck('My First Deck');
		setDeckLabel(d.id, 'Acme board pack');
		expect(deckLabels().filter((x) => x.label === 'My First Deck')).toEqual([]);
	});
});

describe('studio-store — built-in deck titles (drift gate)', () => {
	// A deck is named by its first heading, so a built-in's DECLARED title is only the
	// seed/fallback for the index — if the two drift apart, the switcher silently shows
	// one name while the deck's cover slide says another. Pin them together here.
	it('every built-in deck\'s declared title IS its first heading', () => {
		for (const d of DECKS) expect(titleFromSource(deckSource(d))).toBe(d.title);
	});
});

describe('studio-store — settings', () => {
	it('defaults then round-trips', () => {
		expect(loadSettings()).toMatchObject({ validation: true, pageNumbers: true, headerFooter: false, posture: 'write' });
		saveSettings({ pageNumbers: false });
		expect(loadSettings().pageNumbers).toBe(false);
		expect(loadSettings().validation).toBe(true); // untouched keys keep defaults
	});

	it('the image model defaults to the latest Sonnet, and a junk value reads as the default', () => {
		expect(loadSettings()).toMatchObject({ imageModel: '~anthropic/claude-sonnet-latest', imageLook: 'careful' });
		saveSettings({ imageModel: 'openai/gpt-5', imageLook: 'thorough' });
		expect(loadSettings()).toMatchObject({ imageModel: 'openai/gpt-5', imageLook: 'thorough' });
		localStorage.setItem('lattice-studio-settings', JSON.stringify({ imageModel: 'not a model id', imageLook: 'extreme' }));
		expect(loadSettings()).toMatchObject({ imageModel: '~anthropic/claude-sonnet-latest', imageLook: 'careful' });
		localStorage.setItem('lattice-studio-settings', JSON.stringify({ imageModel: 42 }));
		expect(loadSettings().imageModel).toBe('~anthropic/claude-sonnet-latest');
	});

	it('a backup file cannot choose which provider receives the photos, but its look dial restores', () => {
		saveSettings({ imageModel: 'openai/gpt-5' });
		const snap = exportStudioState();
		importStudioState({ ...snap, settings: { ...snap.settings, imageModel: 'evil/model', imageLook: 'quick' } }, 1000);
		expect(loadSettings()).toMatchObject({ imageModel: 'openai/gpt-5', imageLook: 'quick' });
	});

	it('derives the boot posture, and drops the legacy flag', () => {
		// (1) A legacy engaged user (onboarded:true) reached the full surface → keep it → Craft.
		localStorage.setItem('lattice-studio-settings', JSON.stringify({ onboarded: true }));
		expect(loadSettings().posture).toBe('craft');
		// The retired flag is not re-persisted — no stale second source of truth beside posture.
		saveSettings({ pageNumbers: false });
		expect('onboarded' in JSON.parse(localStorage.getItem('lattice-studio-settings') ?? '{}')).toBe(false);
		// (2) Prior Studio use, no full surface → Write.
		localStorage.clear();
		localStorage.setItem('lattice-studio-deck-index', JSON.stringify([{ id: 'x', title: 'X', builtin: true }]));
		expect(loadSettings().posture).toBe('write');
		// (3) A true first visit → Write too. It used to derive Read, the gentlest
		// home — but Read hides the editor, so the first act of every newcomer to a
		// deck-making tool was working out how to leave the stop they were put on
		// (#1286). Read stays one click away on the dial.
		localStorage.clear();
		expect(loadSettings().posture).toBe('write');
	});

	it('an explicitly stored posture always wins over the derived default', () => {
		// The Workspace "Starting mode" row writes this, so a deliberate Read choice
		// must survive — the derived default only applies when nothing is stored.
		for (const p of ['read', 'write', 'craft'] as const) {
			localStorage.clear();
			saveSettings({ posture: p });
			expect(loadSettings().posture).toBe(p);
		}
	});

	it("resolves the Craft stop's pre-rename name ('build') instead of demoting it", () => {
		// The full stop was called 'build' until 2026-08-11. Every returning power user still
		// has that literal in localStorage, and without POSTURE_ALIASES the value reads as
		// corruption → derivePosture → Write. That is a silent demotion, not a rename.
		localStorage.setItem('lattice-studio-settings', JSON.stringify({ posture: 'build' }));
		expect(loadSettings().posture).toBe('craft');
		// It counts as EXPLICITLY stored, so the mount effect never re-derives over it.
		expect(hasStoredPosture()).toBe(true);
		// …and the next save normalizes storage to the current name, so the alias is a
		// read-side shim with a finite life rather than a second persisted spelling.
		saveSettings({ pageNumbers: false });
		expect(JSON.parse(localStorage.getItem('lattice-studio-settings') ?? '{}').posture).toBe('craft');
	});

	it('still rejects a genuinely unknown stored stop', () => {
		// The alias widens what is ACCEPTED; it must not widen it to anything.
		localStorage.setItem('lattice-studio-settings', JSON.stringify({ posture: 'sculpt' }));
		expect(loadSettings().posture).toBe('write');
		expect(hasStoredPosture()).toBe(false);
	});

	it('an Object.prototype key is not a stop (the alias map is not a lookup oracle)', () => {
		// POSTURE_ALIASES is an object literal, so a bare `ALIASES[v]` truthiness test makes
		// 'constructor' / 'toString' / '__proto__' truthy INHERITED hits — and the resolved
		// "stop" is then a function, which matches no dial segment, so the dial lights
		// nothing. That is precisely the state `asPosture` exists to prevent, and storage is
		// attacker-adjacent (importStudioState restores a .json's settings verbatim).
		for (const junk of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
			localStorage.clear();
			localStorage.setItem('lattice-studio-settings', JSON.stringify({ posture: junk }));
			expect(loadSettings().posture).toBe('write');
			expect(hasStoredPosture()).toBe(false);
		}
	});

	it('normalizes the stop on WRITE too, so an old backup cannot re-seed the legacy name', () => {
		// importStudioState ends in `saveSettings(data.settings)` — a whole settings object
		// lifted verbatim out of a backup file, spread AFTER loadSettings()'s normalization.
		// A backup taken before the rename carries posture:'build'; without a write-side
		// normalize it lands back in storage and the alias has to live forever.
		localStorage.clear();
		saveSettings({ posture: 'build' } as unknown as Partial<StudioSettings>);
		expect(JSON.parse(localStorage.getItem('lattice-studio-settings') ?? '{}').posture).toBe('craft');
		// Junk arriving the same way falls back rather than being persisted as-is.
		saveSettings({ posture: 'sculpt' } as unknown as Partial<StudioSettings>);
		expect(JSON.parse(localStorage.getItem('lattice-studio-settings') ?? '{}').posture).toBe('write');
	});

	it('seeds language from the browser the first time, then honors the saved pick', () => {
		// No saved value → detected (jsdom navigator resolves to a supported code).
		const seeded = loadSettings().language;
		expect(typeof seeded).toBe('string');
		expect(seeded.length).toBeGreaterThan(0);
		// An explicit pick persists and overrides detection on later reads.
		saveSettings({ language: 'en-GB' });
		expect(loadSettings().language).toBe('en-GB');
		// And it survives an unrelated settings write (no re-detect clobber).
		saveSettings({ validation: false });
		expect(loadSettings().language).toBe('en-GB');
	});
});

describe('studio-store — standing instructions', () => {
	it('round-trips a raw (non-JSON) string, empty by default', () => {
		expect(loadInstructions()).toBe('');
		saveInstructions('Be terse.');
		expect(loadInstructions()).toBe('Be terse.');
		// Stored verbatim — the format the drawer has always written.
		expect(localStorage.getItem('lattice-studio-instructions')).toBe('Be terse.');
	});
});

describe('studio-store — on-device standing instructions (separate + capped)', () => {
	it('round-trips independently of the cloud field, under its own key', () => {
		expect(loadOnDeviceInstructions()).toBe('');
		saveInstructions('Cloud voice.');
		saveOnDeviceInstructions('Short local note.');
		expect(loadInstructions()).toBe('Cloud voice.');
		expect(loadOnDeviceInstructions()).toBe('Short local note.');
		expect(localStorage.getItem('lattice-studio-ondevice-instructions')).toBe('Short local note.');
	});

	it('caps what is saved at ON_DEVICE_INSTRUCTIONS_MAX characters', () => {
		const long = 'x'.repeat(ON_DEVICE_INSTRUCTIONS_MAX + 50);
		saveOnDeviceInstructions(long);
		expect(loadOnDeviceInstructions().length).toBe(ON_DEVICE_INSTRUCTIONS_MAX);
	});

	it('also caps on READ — a value written before the cap existed (or restored raw) never injects an oversized block', () => {
		const long = 'y'.repeat(ON_DEVICE_INSTRUCTIONS_MAX + 200);
		localStorage.setItem('lattice-studio-ondevice-instructions', long); // bypass saveOnDeviceInstructions
		expect(loadOnDeviceInstructions().length).toBe(ON_DEVICE_INSTRUCTIONS_MAX);
	});

	// Red-team finding: a plain `.slice(0, N)` counts UTF-16 CODE UNITS, so a value
	// ending on an astral-plane character (any emoji, e.g. 😀 = 2 units) right at the
	// boundary gets split mid-character — the last unit becomes a lone surrogate
	// (U+FFFD once re-encoded), a silent, invisible-to-the-author corruption.
	it('caps at a Unicode CODE POINT boundary, never splitting a surrogate pair', () => {
		const long = `${'x'.repeat(ON_DEVICE_INSTRUCTIONS_MAX - 1)}😀extra`; // emoji straddles the boundary
		saveOnDeviceInstructions(long);
		const saved = loadOnDeviceInstructions();
		// The emoji (2 UTF-16 units) is kept whole — the cap lands one code point
		// short of the naive unit count, not mid-surrogate. (A valid emoji legitimately
		// contains surrogate-range code units in a PAIR; `isWellFormed` is the actual
		// "no lone/broken surrogate" check — a bare regex for the range would false-
		// positive on every correctly-paired astral character.)
		expect(saved).toBe(`${'x'.repeat(ON_DEVICE_INSTRUCTIONS_MAX - 1)}😀`);
		expect(saved.isWellFormed()).toBe(true);
		expect(Array.from(saved).length).toBe(ON_DEVICE_INSTRUCTIONS_MAX);
	});

	it('truncateCodePoints: a plain slice would have split the pair; this does not', () => {
		const s = `${'a'.repeat(9)}😀`; // 11 UTF-16 units, 10 code points
		expect(s.length).toBe(11); // the naive (wrong) unit count
		expect(s.slice(0, 10)).not.toBe(s); // .slice(0,10) WOULD cut the emoji in half
		expect(truncateCodePoints(s, 10)).toBe(s); // code-point-safe: all 10 chars fit whole
		expect(truncateCodePoints(s, 9)).toBe('a'.repeat(9)); // drops the whole emoji, not half of it
	});
});

describe('studio-store — workspace backup carries both instruction fields', () => {
	it('exports and restores the on-device field alongside the cloud one', () => {
		saveInstructions('Cloud voice.');
		saveOnDeviceInstructions('Local note.');
		const snapshot = exportStudioState();
		expect(snapshot.instructions).toBe('Cloud voice.');
		expect(snapshot.onDeviceInstructions).toBe('Local note.');

		localStorage.clear();
		expect(loadOnDeviceInstructions()).toBe('');
		importStudioState(snapshot, 1000);
		expect(loadInstructions()).toBe('Cloud voice.');
		expect(loadOnDeviceInstructions()).toBe('Local note.');
	});

	it('a pre-split backup with no onDeviceInstructions field restores to empty, never throws', () => {
		saveOnDeviceInstructions('stale local note');
		const legacy = exportStudioState();
		// @ts-expect-error — simulating a backup file from before this field existed.
		delete legacy.onDeviceInstructions;
		expect(() => importStudioState(legacy, 2000)).not.toThrow();
		expect(loadOnDeviceInstructions()).toBe('');
	});
});

// LINE ENDINGS AT THE BACKUP-RESTORE INGEST. These exist because the first cut of this boundary
// shipped a regression that nothing caught: it normalized the INCOMING source but compared it to
// a raw `loadSource()`, so the identity test was asymmetric. That did not fix the fork — it MOVED
// it, from local-LF-vs-backup-CRLF onto local-CRLF-vs-backup-CRLF. The whole docs suite stayed
// green through both the bug and the fix, which is exactly why these assert on the SUMMARY
// (added / restoredCopies / skipped) rather than on the stored string: the user-visible symptom
// is a duplicate "(restored)" deck appearing for content they already have.
describe('studio-store — a workspace backup normalizes line endings at ingest', () => {
	const LF = '<!-- @meta{layout=title} -->\n\n# Ledger\n\nBody copy.\n';
	const CRLF = LF.replace(/\n/g, '\r\n');
	/** A backup carrying one deck id with the given source. */
	const backupOf = (id: string, src: string) => {
		const snap = exportStudioState();
		return { ...snap, index: [{ id, title: 'Ledger', builtin: false }], sources: { [id]: src } };
	};

	it('stores an imported CRLF source as LF — no `\\r` reaches the editor or an export', () => {
		const id = 'deck-eol-a';
		importStudioState(backupOf(id, CRLF), 1000);
		const stored = loadSource(id) ?? '';
		expect(stored).toBe(LF);
		expect(/\r/.test(stored)).toBe(false);
	});

	it('a CRLF backup of a deck we hold as LF is the SAME deck — skipped, not forked', () => {
		const id = DECKS[0].id;
		saveSource(id, LF);
		const summary = importStudioState(backupOf(id, CRLF), 1000);
		expect(summary).toMatchObject({ restoredCopies: 0, skipped: 1 });
	});

	it('a CRLF backup of a deck we hold as CRLF is also the same deck — the asymmetric-compare regression', () => {
		// The case the first fix BROKE. A source persisted before these boundaries landed is
		// still CRLF in localStorage, because no ingest re-crosses persisted source. Normalizing
		// only the incoming side made this identical pair look diverged.
		const id = DECKS[0].id;
		saveSource(id, CRLF);
		const summary = importStudioState(backupOf(id, CRLF), 1000);
		expect(summary).toMatchObject({ restoredCopies: 0, skipped: 1 });
	});

	it('genuinely different content still forks — the guard does not just always skip', () => {
		const id = DECKS[0].id;
		saveSource(id, LF);
		const summary = importStudioState(backupOf(id, '# Actually different\n'), 1000);
		expect(summary).toMatchObject({ restoredCopies: 1, skipped: 0 });
	});
});

describe('studio-store — Privacy & Data (clearAllDecks / deckContentStats)', () => {
	it('deckContentStats counts the deck index and grows with edited content', async () => {
		const before = deckContentStats();
		expect(before.count).toBe(DECKS.length);
		const d = createDeck('Extra');
		saveSource(d.id, '# Extra\n\nbody');
		saveCheckpoint(d.id, '# Extra v1', 'first', 1000);
		await saveChat(d.id, [{ role: 'user', content: 'hi' }]);
		const after = deckContentStats();
		expect(after.count).toBe(DECKS.length + 1);
		expect(after.bytes).toBeGreaterThan(before.bytes);
	});

	it('clearAllDecks wipes every deck\'s content and resets the index to the built-in seed', async () => {
		const d = createDeck('Temp');
		saveSource(d.id, '# Temp\n\nbody');
		saveCheckpoint(d.id, '# Temp v1', 'first', 1000);
		await saveChat(d.id, [{ role: 'user', content: 'hi' }]);
		saveChatDraft(d.id, 'unsent thought');
		// A built-in deck carrying local edits should also lose its override.
		saveSource(DECKS[0].id, '# Edited built-in');

		clearAllDecks();

		const list = loadDeckList();
		expect(list.map((x) => x.id)).toEqual(DECKS.map((x) => x.id)); // back to the built-in seed only
		expect(loadSource(DECKS[0].id)).toBeNull(); // the built-in's edit is gone too
		expect(loadCheckpoints(d.id)).toEqual([]);
		expect(loadChatDraft(d.id)).toBe('');
		expect(deckContentStats().count).toBe(DECKS.length);
	});

	it('clearAllDecks keeps the chat model choice, which shares the chat key prefix but is a preference', () => {
		localStorage.setItem('lattice-studio-chat-selection', '{"v":1,"source":"device"}');
		clearAllDecks();
		expect(localStorage.getItem('lattice-studio-chat-selection')).toBe('{"v":1,"source":"device"}');
	});

	it('clearAllDecks leaves settings and standing instructions untouched (data, not preferences)', () => {
		saveSettings({ headerFooter: true });
		saveInstructions('Board voice.');
		clearAllDecks();
		expect(loadSettings().headerFooter).toBe(true);
		expect(loadInstructions()).toBe('Board voice.');
	});

	it('deleteDeck also clears the deck\'s checkpoints, chat, and chat draft (previously left orphaned — a red-team/checker finding)', async () => {
		const d = createDeck('Temp2');
		saveCheckpoint(d.id, '# Temp2 v1', 'first', 1000);
		await saveChat(d.id, [{ role: 'user', content: 'hi' }]);
		saveChatDraft(d.id, 'unsent draft');
		addComment(d.id, 1, 'a comment');

		deleteDeck(d.id);

		expect(loadCheckpoints(d.id)).toEqual([]);
		expect(loadChat(d.id)).toEqual([]);
		expect(loadChatDraft(d.id)).toBe('');
		expect(listComments(d.id)).toEqual([]);
	});

	it('clearAllDecks sweeps ORPHANED sidecar keys too — content a deck no longer in the index left behind (the pre-fix deleteDeck gap; "Delete Everything" must not leave this)', async () => {
		// Simulate exactly what the pre-fix deleteDeck() left behind: checkpoint/
		// chat/chat-draft/comment keys for an id that is NOT (or no longer) in the
		// deck index. These helpers write straight to localStorage regardless of
		// index membership, so this reproduces the orphan without needing a real
		// stale deleteDeck build.
		saveCheckpoint('orphan-1', '# Orphan v1', 'first', 1000);
		await saveChat('orphan-1', [{ role: 'user', content: 'hi' }]);
		saveChatDraft('orphan-1', 'unsent');
		addComment('orphan-1', 1, 'leftover comment');
		expect(loadCheckpoints('orphan-1').length).toBeGreaterThan(0);
		expect(loadChatDraft('orphan-1')).toBe('unsent');
		expect(listComments('orphan-1').length).toBeGreaterThan(0);

		clearAllDecks();

		expect(loadCheckpoints('orphan-1')).toEqual([]);
		expect(loadChat('orphan-1')).toEqual([]);
		expect(loadChatDraft('orphan-1')).toBe('');
		expect(listComments('orphan-1')).toEqual([]);
	});

	it('clearAllDecks fires DECKS_CLEARED_EVENT — the live editor (StudioShell) listens for this to stop autosaving a just-cleared deck', () => {
		const seen: string[] = [];
		const onCleared = () => seen.push('fired');
		window.addEventListener(DECKS_CLEARED_EVENT, onCleared);
		try {
			clearAllDecks();
		} finally {
			window.removeEventListener(DECKS_CLEARED_EVENT, onCleared);
		}
		expect(seen).toEqual(['fired']);
	});
});

describe('studio-store — last-active deck (boot where you left off)', () => {
	it('round-trips the active deck + slide, clamping a negative index to 0', () => {
		expect(loadActiveDeck()).toBeNull();
		saveActiveDeck('q3-board', 3);
		expect(loadActiveDeck()).toEqual({ deckId: 'q3-board', slideIndex: 3 });
		// The caret's line rides along, so a reload lands the caret on it; a save without one drops it.
		saveActiveDeck('q3-board', 3, '## Revenue grew');
		expect(loadActiveDeck()).toEqual({ deckId: 'q3-board', slideIndex: 3, line: '## Revenue grew' });
		saveActiveDeck('q3-board', 4);
		expect(loadActiveDeck()).toEqual({ deckId: 'q3-board', slideIndex: 4 });
		saveActiveDeck('q3-board', -5);
		expect(loadActiveDeck()).toEqual({ deckId: 'q3-board', slideIndex: 0 });
	});

	it('a malformed active record reads back as null (never throws)', () => {
		localStorage.setItem('lattice-studio-active', '{"deckId":""}'); // empty id
		expect(loadActiveDeck()).toBeNull();
		localStorage.setItem('lattice-studio-active', 'not json');
		expect(loadActiveDeck()).toBeNull();
	});

	it('loadBootDeck returns the last-active deck when it still exists, else the first', () => {
		// No pointer → first deck (the historical behavior).
		expect(loadBootDeck().id).toBe(DECKS[0].id);
		// A pointer at a real built-in → that deck boots.
		saveActiveDeck('q3-board', 2);
		expect(loadBootDeck().id).toBe('q3-board');
		expect(loadBootSlide()).toBe(2);
		// A pointer at a user deck → that deck boots.
		const d = createDeck('Working deck');
		saveActiveDeck(d.id, 1);
		expect(loadBootDeck().id).toBe(d.id);
	});

	// EACH TAB HAS ITS OWN OPEN DECK. `lattice-studio-active` is the deck last used in ANY tab; this tab's own deck lives
	// in sessionStorage. Another tab is modeled by writing the shared key directly. Each case loads the store afresh:
	// the deck a page booted on and a refused sessionStorage are per page, so they must not leak between cases.
	// A fresh module is a new page in a new tab, whose address names no deck yet (studio-store setUrlDeck).
	const freshStore = async () => {
		history.replaceState(null, '', location.pathname);
		vi.resetModules();
		return import('./studio-store');
	};

	/** A fresh page with decks A and B, booted on A. */
	const bootedOnA = async () => {
		const st = await freshStore();
		const a = st.createDeck('A');
		const b = st.createDeck('B');
		st.saveActiveDeck(a.id, 0);
		st.loadBootDeck();
		return { st, a, b };
	};

	it('another tab moving the shared key does not change which deck this tab has open', async () => {
		const st = await freshStore();
		const mine = st.createDeck('Mine');
		const theirs = st.createDeck('Theirs');
		st.saveActiveDeck(mine.id, 3);
		expect(st.openDeckId()).toBe(mine.id);
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: theirs.id, slideIndex: 0 }));
		expect(st.loadActiveDeck()?.deckId, 'the deck last used is the other tab’s').toBe(theirs.id);
		expect(st.openDeckId(), 'this tab still has its own deck open').toBe(mine.id);
		// A reload of this tab boots its own deck and slide.
		expect(st.loadBootDeck().id).toBe(mine.id);
		expect(st.loadBootSlide()).toBe(3);
	});

	it('a new tab boots the deck last used, and keeps it as its own until it records one, whatever another tab does', async () => {
		const st = await freshStore();
		const first = st.createDeck('First');
		const later = st.createDeck('Later');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: first.id, slideIndex: 1 }));
		expect(st.loadBootDeck().id).toBe(first.id);
		expect(st.loadBootSlide()).toBe(1);
		// Before this tab records its own deck, another tab switches: this tab still has the deck it booted on.
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: later.id, slideIndex: 0 }));
		expect(st.openDeckId()).toBe(first.id);
	});

	it("this tab's deck, deleted, boots the deck last used instead, and clearing every deck forgets both", async () => {
		const st = await freshStore();
		const mine = st.createDeck('Mine');
		const theirs = st.createDeck('Theirs');
		st.saveActiveDeck(theirs.id, 0);
		st.saveActiveDeck(mine.id, 1);
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: theirs.id, slideIndex: 2 }));
		st.deleteDeck(mine.id);
		expect(st.loadTabDeck()).toBeNull();
		expect(st.loadBootDeck().id).toBe(theirs.id);
		expect(st.loadBootSlide()).toBe(2);
		st.saveActiveDeck(theirs.id, 0);
		st.clearAllDecks();
		expect(st.loadTabDeck()).toBeNull();
		expect(st.loadActiveDeck()).toBeNull();
	});

	it('a tab Safari restored without its sessionStorage boots the deck its address names, not the last used', async () => {
		const st = await freshStore();
		const mine = st.createDeck('Mine');
		const theirs = st.createDeck('Theirs');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: theirs.id, slideIndex: 4 }));
		sessionStorage.clear();
		history.replaceState(null, '', `${location.pathname}?deck=${mine.id}`);
		expect(st.loadBootDeck().id).toBe(mine.id);
		expect(st.loadBootSlide(), 'an id alone opens at the first slide').toBe(0);
		expect(st.openDeckId()).toBe(mine.id);
	});

	it('a deck switched while a panel’s history entry was current stays named after Back closes the panel', async () => {
		const { st, b } = await bootedOnA();
		history.pushState({ overlay: 1 }, ''); // a panel opens (overlay-back.ts): its entry copies `?deck=A`
		st.saveActiveDeck(b.id, 0); // a deck made or opened from the panel
		const back = new Promise<void>((done) => addEventListener('popstate', () => done(), { once: true }));
		history.back(); // the panel closes
		await back; // the store's listener, added when it loaded, ran before this one
		expect(st.urlDeckId(), 'the restored entry names the deck open now').toBe(b.id);
		expect(st.openDeckId()).toBe(b.id);
	});

	it('a bookmark opened in a tab whose sessionStorage names another deck makes the bookmarked deck this tab’s', async () => {
		const st = await freshStore();
		const a = st.createDeck('A');
		const b = st.createDeck('B');
		sessionStorage.setItem('lattice-studio-tab-deck', JSON.stringify({ deckId: a.id, slideIndex: 3 }));
		history.replaceState(null, '', `${location.pathname}?deck=${b.id}`);
		expect(st.loadBootDeck().id).toBe(b.id);
		expect(st.openDeckId(), 'the tab record follows the deck that opened').toBe(b.id);
		expect(JSON.parse(sessionStorage.getItem('lattice-studio-tab-deck') ?? 'null')?.deckId).toBe(b.id);
	});

	it('a save records the deck’s size beside its title, for a pre-paint with no copy of the text', async () => {
		const st = await freshStore();
		const sq = st.createDeck('Square');
		st.saveSource(sq.id, '---\nsize: square\n---\n# Square\n');
		const plain = st.createDeck('Plain');
		st.saveSource(plain.id, '# Plain\n');
		const mirror = JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}');
		expect(mirror[sq.id]?.[2]).toBe('square');
		expect(mirror[plain.id]?.length, 'no size: two fields, as before').toBe(2);
		// With a page count: the size slot holds the size, or null, which the pre-paint (studio.astro) skips as no size.
		st.saveSource(sq.id, '---\nsize: square\n---\n# Square\n', { pages: 1 });
		st.saveSource(plain.id, '# Plain\n', { pages: 1 });
		const counted = JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}');
		expect(counted[sq.id]?.slice(2, 4)).toEqual(['square', 1]);
		expect(counted[plain.id]?.slice(2, 4)).toEqual([null, 1]);
	});

	it('a mirror entry written before the size field learns the size when its deck is opened', async () => {
		const { st } = await bootedOnA();
		const v = st.createDeck('V');
		const text = '---\nsize: square\n---\n# V\n';
		st.shelfInternals.shelf.set(v.id, { text, base: text });
		st.shelfInternals.markVault(v.id, true);
		st.shelfInternals.recordListTitles({ [v.id]: [JSON.stringify(text).length, 'V'] }); // an older build's two fields
		st.saveActiveDeck(v.id, 0);
		expect(JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[v.id]).toEqual([JSON.stringify(text).length, 'V', 'square']);
	});

	it('a malformed id, or one this device does not have, is no deck: the address never hands its own text on', async () => {
		const st = await freshStore();
		const mine = st.createDeck('Mine');
		for (const bad of ['__proto__', 'constructor', '../x', 'Deck A', `${mine.id}&x`, 'x'.repeat(70)]) {
			history.replaceState(null, '', `${location.pathname}?deck=${encodeURIComponent(bad)}`);
			expect(st.urlDeckId(), bad).toBeUndefined();
		}
		history.replaceState(null, '', `${location.pathname}?deck=${mine.id}`);
		expect(st.urlDeckId()).toBe(mine.id);
	});

	it('the address borrows the slide from a record that names the same deck', async () => {
		const st = await freshStore();
		const mine = st.createDeck('Mine');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: mine.id, slideIndex: 2 }));
		sessionStorage.clear();
		history.replaceState(null, '', `${location.pathname}?deck=${mine.id}`);
		expect(st.loadBootSlide()).toBe(2);
	});

	it('an unknown or deleted deck in the address falls back, and the address then names the deck that opened', async () => {
		const st = await freshStore();
		const last = st.createDeck('Last');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: last.id, slideIndex: 0 }));
		sessionStorage.clear();
		history.replaceState(null, '', `${location.pathname}?deck=deck-gone&lesson=intro#notes`);
		expect(st.loadBootDeck().id).toBe(last.id);
		expect(st.urlDeckId()).toBe(last.id);
		expect(location.search, 'other params stay').toContain('lesson=intro');
		expect(location.hash).toBe('#notes');
		expect(st.openDeckId()).toBe(last.id);
	});

	it('switching decks points the address at the new deck and keeps history.state; deleting it drops the param', async () => {
		const { st, b } = await bootedOnA();
		history.replaceState({ overlay: 1 }, '', location.href);
		st.saveActiveDeck(b.id, 1);
		expect(st.urlDeckId()).toBe(b.id);
		expect(history.state, 'replaceState keeps the overlay marker').toEqual({ overlay: 1 });
		st.deleteDeck(b.id);
		expect(st.urlDeckId()).toBeUndefined();
		expect(st.openDeckId()).toBeUndefined();
	});

	it("this tab's open deck, deleted, leaves no deck open here: never the deck the page booted on", async () => {
		const st = await freshStore();
		const booted = st.createDeck('Booted');
		const opened = st.createDeck('Opened');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: booted.id, slideIndex: 0 }));
		expect(st.loadBootDeck().id).toBe(booted.id);
		st.saveActiveDeck(opened.id, 0);
		st.deleteDeck(opened.id);
		expect(st.openDeckId(), 'not the boot deck, which this tab left').toBeUndefined();
		st.saveActiveDeck(booted.id, 0);
		expect(st.openDeckId()).toBe(booted.id);
		// The deck the page booted on, deleted before the tab recorded any: no deck open either, not the deleted one.
		const again = await freshStore();
		const only = again.createDeck('Only');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: only.id, slideIndex: 0 }));
		sessionStorage.clear();
		expect(again.loadBootDeck().id).toBe(only.id);
		again.stageDeckDelete(only.id);
		expect(again.openDeckId()).toBeUndefined();
	});

	it('once sessionStorage refuses a write, this tab reads its deck from memory, never a stale stored one', async () => {
		const st = await freshStore();
		const old = st.createDeck('Old');
		const next = st.createDeck('Next');
		st.saveActiveDeck(old.id, 0);
		const set = Storage.prototype.setItem;
		const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
			if (this === sessionStorage) throw new DOMException('full', 'QuotaExceededError');
			return set.call(this, k, v);
		});
		try {
			st.saveActiveDeck(next.id, 0);
		} finally {
			spy.mockRestore();
		}
		expect(sessionStorage.getItem('lattice-studio-tab-deck'), 'the stale record is gone').toBeNull();
		expect(st.openDeckId()).toBe(next.id);
		expect(st.loadTabDeck()?.deckId).toBe(next.id);
	});

	it('loadBootCaret gives back the caret line and column saved with the boot deck', () => {
		expect(loadBootCaret()).toEqual({ line: '', col: null });
		// A Compose caret: the column is plain, so it carries no raw line.
		saveActiveDeck('q3-board', 2, 'Revenue grew', { col: 4 });
		expect(loadBootCaret()).toEqual({ line: 'Revenue grew', col: { col: 4 } });
		// A Source caret: the column counts in the Markdown line, which comes back as `raw`.
		saveActiveDeck('q3-board', 2, '## Revenue grew', { col: 7, raw: '## Revenue grew' });
		expect(loadBootCaret()).toEqual({ line: '## Revenue grew', col: { col: 7, raw: '## Revenue grew' } });
		// No line, no column; and a pointer at a deck that is not booting gives nothing back.
		saveActiveDeck('q3-board', 2, undefined, { col: 7 });
		expect(loadBootCaret()).toEqual({ line: '', col: null });
		saveActiveDeck('does-not-exist', 2, 'Revenue grew', { col: 4 });
		expect(loadBootCaret()).toEqual({ line: '', col: null });
	});

	it('a dangling pointer (deck no longer in the list) falls back to the first deck + slide 0', () => {
		saveActiveDeck('does-not-exist', 4);
		expect(loadBootDeck().id).toBe(DECKS[0].id);
		expect(loadBootSlide()).toBe(0); // slide only restored when the pointer matches the boot deck
	});

	it('deleteDeck forgets a pointer that names the deleted deck (no dangling boot target)', () => {
		const d = createDeck('Temp active');
		saveActiveDeck(d.id, 2);
		deleteDeck(d.id);
		expect(loadActiveDeck()).toBeNull();
		expect(loadBootDeck().id).toBe(DECKS[0].id);
	});

	it('deleteDeck keeps a pointer that names a DIFFERENT deck', () => {
		const keep = createDeck('Keep');
		const drop = createDeck('Drop');
		saveActiveDeck(keep.id, 1);
		deleteDeck(drop.id);
		expect(loadActiveDeck()).toEqual({ deckId: keep.id, slideIndex: 1 });
	});

	it('clearAllDecks removes the active pointer (it is deck content state)', () => {
		saveActiveDeck('q3-board', 1);
		clearAllDecks();
		expect(loadActiveDeck()).toBeNull();
	});

	// Maker-checker Finding 1: the boot resolver's membership must match studio.astro's
	// inline `isKnown` EXACTLY, or the instant-shell paints a deck the app doesn't boot
	// (a wrong-deck flash). loadDeckList()=loadIndex() is the PERSISTED index when one
	// exists — a built-in DELETED from it is NOT a boot target. studio.astro mirrors this
	// by gating its all-built-ins fallback on an empty index. This pins that contract.
	it('a built-in absent from a PERSISTED index is not a valid boot target (guards the astro parity)', () => {
		// A saved index that omits the built-in `q3-board` (e.g. it was deleted), plus an
		// active pointer that still names it (a stale cross-tab write).
		localStorage.setItem('lattice-studio-deck-index', JSON.stringify([{ id: 'welcome', title: 'Welcome to Lattice', builtin: true }]));
		saveActiveDeck('q3-board', 2);
		// Not in the persisted list → falls back to index[0], NOT the deleted built-in.
		expect(loadBootDeck().id).toBe('welcome');
		expect(loadBootSlide()).toBe(0);
	});

	it('a built-in IS a valid boot target when NO index is persisted (the switched-to-before-any-mutation case)', () => {
		// No persisted index → loadIndex() seeds from all built-ins, so a switched-to
		// built-in boots. studio.astro accepts it via BD in exactly this (idx empty) case.
		expect(localStorage.getItem('lattice-studio-deck-index')).toBeNull();
		saveActiveDeck('q3-board', 1);
		expect(loadBootDeck().id).toBe('q3-board');
		expect(loadBootSlide()).toBe(1);
	});
});

describe('studio-store — chat draft (Mastro no-lost-work)', () => {
	it('round-trips a per-deck draft so a closed panel keeps the unsent text', () => {
		expect(loadChatDraft('deck-a')).toBe('');
		saveChatDraft('deck-a', 'tighten slide 3');
		expect(loadChatDraft('deck-a')).toBe('tighten slide 3');
		// Drafts are isolated per deck — switching decks never bleeds the text.
		expect(loadChatDraft('deck-b')).toBe('');
	});
	it('clears the stored key when the draft goes empty (sent / erased)', () => {
		saveChatDraft('deck-a', 'half a thought');
		saveChatDraft('deck-a', '');
		expect(loadChatDraft('deck-a')).toBe('');
		expect(localStorage.getItem('lattice-studio-chatdraft-deck-a')).toBeNull();
	});
});

describe('studio-store — the deck title reads Lente\'s one rule (lib/core/deck-title.mjs, owner event eb0218b2)', () => {
	it("names a deck by slide 1's title at any level, as plain text; a heading on a later slide never names it", () => {
		expect(titleFromSource('#### Deep cover\n\nx')).toBe('Deep cover');
		expect(titleFromSource('# [Q4](https://x.test) **pack**')).toBe('Q4 pack');
		expect(titleFromSource('plain cover\n\n---\n\n# Slide two', 'Stored')).toBe('Stored');
		expect(titleFromSource('Big title\n===\n\nbody')).toBe('Big title');
	});
	it('Rename keeps the heading level and style: an ATX run, a setext underline', () => {
		expect(retitleSource('## Old name ##\n\nbody', 'New name')).toBe('## New name ##\n\nbody');
		expect(retitleSource('Old\nname\n===\n\nbody', 'New name')).toBe('New name\n===\n\nbody');
		expect(retitleSource('---\ntheme: a\n---\n\nOld\n---\n\nbody', '# New')).toBe('---\ntheme: a\n---\n\nNew\n---\n\nbody');
		// A title that would not read as paragraph text over the underline becomes an ATX heading of the same level:
		// `1. Intro` over `---` would be a list and a slide break.
		expect(retitleSource('---\ntheme: a\n---\n\nOld\n---\n\nbody', '1. Intro')).toBe('---\ntheme: a\n---\n\n## 1. Intro\n\nbody');
		expect(retitleSource('Old\n===\n\nbody', '- Plan')).toBe('# - Plan\n\nbody');
		expect(retitleSource('Title <!-- keep -->\n===\n\nbody', 'New')).toBe('New <!-- keep -->\n===\n\nbody');
	});
	it("Rename writes a record title back into slide 1's record, every other item kept", () => {
		const src = '<!-- @meta{layout=title, title=Old} -->\n\nbody';
		const out = retitleSource(src, 'New name') ?? '';
		expect(resolveTitle(out)).toEqual({ text: 'New name', from: 'record' });
		expect(out).toContain('layout=title');
		expect(storedTitleFor(src, '#1 pick')).toBe('#1 pick');
	});
});

describe('studio-store — settings another tab wrote', () => {
	it('heard as this tab’s own settings event, so a roaming setting the syncing tab applied shows here too', () => {
		const heard = vi.fn();
		window.addEventListener(SETTINGS_EVENT, heard);
		try {
			window.dispatchEvent(new StorageEvent('storage', { key: 'lattice-studio-other', newValue: '1' }));
			expect(heard).not.toHaveBeenCalled();
			window.dispatchEvent(new StorageEvent('storage', { key: SETTINGS_LS, newValue: '{"calloutGrid":true}' }));
			expect(heard).toHaveBeenCalled(); // once per copy of this module (earlier tests reload it)
		} finally {
			window.removeEventListener(SETTINGS_EVENT, heard);
		}
	});
});
