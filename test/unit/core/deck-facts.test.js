// lib/core/deck-facts.mjs: the catalog, the lockfile, the answer states and the deck facts
// (engineering/decisions/2026-12-12-lente-deck-facts.md §2.1, §3; slice F1's proofs, §7).

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { CATALOG, CATALOG_HASH, CATALOG_VERSION, canonicalJson, deckFact, deckRaw, deckSetting, lookupIn, pinnedVersion } from '../../../lib/core/deck-facts.mjs';

const require = createRequire(import.meta.url);
const { DECK_SETTINGS } = require('../../../lib/core/deck-settings.js');
const { PLUGIN_REGISTERS } = require('../../../lib/plugins/registers.generated.js');
const { nextLock } = require('../../../tools/build-deck-facts-lock.js');
const { deckClassTokensFromFrontMatter } = require('../../../lib/core/deck-class-register.js');
const { createEngine } = require('../../../lib/engine');
const LOCK = require('../../../lib/core/deck-facts.lock.json');

describe('deck facts: the catalog and its lockfile (§3.3)', () => {
  it('the committed lock holds every catalog name, with its tier and type', () => {
    const r = nextLock(LOCK, { CATALOG, CATALOG_VERSION });
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.added, []);
    assert.deepEqual(r.lock, LOCK);
  });
  it('FAILING ARM: a catalog that drops a locked name is refused', () => {
    const r = nextLock(LOCK, { CATALOG: CATALOG.filter((c) => c.name !== 'deck.size'), CATALOG_VERSION });
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], /"deck\.size" is locked and the catalog no longer has it/);
  });
  it('FAILING ARM: a locked name that changes its type is refused; retired, it passes and keeps its lock row', () => {
    const retyped = CATALOG.map((c) => (c.name === 'deck.lang' ? { ...c, type: 'string' } : c));
    assert.match(nextLock(LOCK, { CATALOG: retyped, CATALOG_VERSION }).errors.join('\n'), /"deck\.lang" changed from deck\/record to deck\/string/);
    const retired = [...CATALOG.map((c) => (c.name === 'deck.lang' ? { ...c, type: 'string', retired: 2, use: 'deck.language' } : c)), { name: 'deck.language', tier: 'deck', type: 'record', since: 2, source: 'x' }];
    const r = nextLock(LOCK, { CATALOG: retired, CATALOG_VERSION: 2 });
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.lock.names['deck.lang'], { tier: 'deck', type: 'record', since: 1, retired: 2, use: 'deck.language' });
    assert.deepEqual(r.added, ['deck.language']);
  });
  it('FAILING ARM: a locked since never moves, a name retires only in a new version, and its use names a row (#4141 checker)', () => {
    const moved = CATALOG.map((c) => (c.name === 'deck.lang' ? { ...c, since: 2 } : c));
    assert.match(nextLock(LOCK, { CATALOG: moved, CATALOG_VERSION: 2 }).errors.join('\n'), /"deck\.lang" changed its since from 1 to 2/);
    const early = [...CATALOG.map((c) => (c.name === 'deck.lang' ? { ...c, retired: 1, use: 'deck.language' } : c)), { name: 'deck.language', tier: 'deck', type: 'record', since: 1, source: 'x' }];
    assert.match(nextLock(LOCK, { CATALOG: early, CATALOG_VERSION: 1 }).errors.join('\n'), /"deck\.lang" is retired at 1: retire a name in a new CATALOG_VERSION/);
    const dangling = CATALOG.map((c) => (c.name === 'deck.lang' ? { ...c, retired: 2, use: 'deck.nowhere' } : c));
    assert.match(nextLock(LOCK, { CATALOG: dangling, CATALOG_VERSION: 2 }).errors.join('\n'), /"deck\.lang" is retired with use "deck\.nowhere", which names no row/);
  });
  it('FAILING ARM: a new name must carry the current version, and the version never goes down', () => {
    const grown = [...CATALOG, { name: 'deck.pace', tier: 'deck', type: 'number', since: 1, source: 'x' }];
    assert.match(nextLock(LOCK, { CATALOG: grown, CATALOG_VERSION: 2 }).errors.join('\n'), /"deck\.pace" is new, so its since must be the current CATALOG_VERSION \(2\)/);
    assert.match(nextLock({ ...LOCK, version: 3 }, { CATALOG, CATALOG_VERSION }).errors.join('\n'), /went down, from 3 to 1/);
  });
  it('the content hash moves when any row moves, and only then', () => {
    assert.match(CATALOG_HASH, /^[0-9a-f]{64}$/);
    assert.notEqual(canonicalJson({ version: CATALOG_VERSION, rows: CATALOG }), canonicalJson({ version: CATALOG_VERSION, rows: CATALOG.map((c, i) => (i ? c : { ...c, source: 'other' })) }));
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }), canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 }));
  });
});

describe('deck facts: the answer states and pinning (§3 rules 4, 6)', () => {
  it('a name this catalog lacks answers unknown, with the version the reader has', () => {
    assert.deepEqual(deckFact('', 'deck.narrationVoice'), { unknown: true, catalog: CATALOG_VERSION });
  });
  it('an older reader on a newer catalog: a later name is unknown, a retired one says what to use', () => {
    const newer = new Map([
      ['deck.size', { name: 'deck.size', tier: 'deck', type: 'record', since: 1, source: 'x' }],
      ['deck.voice', { name: 'deck.voice', tier: 'deck', type: 'string', since: 4, source: 'x' }],
      ['deck.lang', { name: 'deck.lang', tier: 'deck', type: 'record', since: 1, retired: 3, use: 'deck.language', source: 'x' }],
    ]);
    assert.deepEqual(lookupIn(newer, 'deck.voice', 3), { unknown: true, catalog: 3 });
    assert.ok('def' in lookupIn(newer, 'deck.voice', 4));
    assert.deepEqual(lookupIn(newer, 'deck.lang', 3), { retired: true, use: 'deck.language' });
    assert.ok('def' in lookupIn(newer, 'deck.lang', 2), 'a reader pinned before the retirement still reads the old meaning');
  });
  it('a pinned version this catalog does not have is refused in plain words; the current one is honored', () => {
    assert.equal(pinnedVersion(CATALOG_VERSION), CATALOG_VERSION);
    assert.throws(() => deckFact('', 'deck.size', { version: CATALOG_VERSION + 1 }), /made for a newer Lattice/);
    assert.throws(() => deckFact('', 'deck.size', { version: 0 }), /a whole number from 1/);
    assert.throws(() => deckFact('', 'deck.size', { version: 1.5 }), /a whole number from 1/);
  });
});

describe('deck facts: setting(key) and raw (§2.1)', () => {
  it('every key the registries know answers through setting(), with no code naming it', () => {
    const keys = [...DECK_SETTINGS.map((r) => r.key), ...PLUGIN_REGISTERS.map((r) => r.key)];
    assert.ok(keys.length > 80);
    for (const key of keys) {
      assert.deepEqual(deckSetting('', key), { absent: true }, key);
      assert.deepEqual(deckSetting(`${key}: some value  # note`, key), { value: { declared: 'some value', raw: 'some value  # note' } }, key);
    }
  });
  it('FAILING ARM: a key no registry knows is unknown, not absent', () => {
    assert.deepEqual(deckSetting('narration-voice: ana', 'narration-voice'), { unknown: true, catalog: CATALOG_VERSION });
  });
  it('the last column-0 line of a key wins, as the engine reads it', () => {
    assert.deepEqual(deckSetting('palette: a\n  palette: nested\npalette: b', 'palette'), { value: { declared: 'b', raw: 'b' } });
  });
  it('raw keeps every top-level key as written, unknown ones too, and __proto__ is plain data', () => {
    const raw = deckRaw('narration-voice: ana\n__proto__: x\nconstructor: y\npalette: "cuoio"');
    assert.equal(Object.getPrototypeOf(raw), null);
    assert.deepEqual(Object.entries(raw), [['narration-voice', 'ana'], ['__proto__', 'x'], ['constructor', 'y'], ['palette', '"cuoio"']]);
    assert.equal(Object.isFrozen(raw), true);
  });
});

describe('deck facts: the named deck facts (§2.1)', () => {
  it('size: declared, and effective through the engine registry; an unknown size is unrecognized, never the default', () => {
    assert.deepEqual(deckFact('', 'deck.size'), { value: { declared: null, effective: { name: 'hd', width: 1280, height: 720, family: 'wide' } } });
    assert.deepEqual(deckFact('size: square', 'deck.size'), { value: { declared: 'square', effective: { name: 'square', width: 1080, height: 1080, family: 'square' } } });
    assert.deepEqual(deckFact('size: 8k-future', 'deck.size'), { unrecognized: true, raw: '8k-future' });
  });
  it('color mode, palette, theme and lang resolve through the engine readers, themes included', () => {
    assert.deepEqual(deckFact('color-mode: dark', 'deck.colorMode'), { value: { declared: 'dark', effective: 'dark' } });
    // `deck.palette` is the colors; `deck.theme` the whole look (vocabulary rename §6.3, the note under §3 rule 1).
    assert.deepEqual(deckFact('palette: indaco', 'deck.palette'), { value: { declared: 'indaco', effective: 'indaco' } });
    assert.deepEqual(deckFact('', 'deck.palette'), { value: { declared: null, effective: null } });
    assert.deepEqual(deckFact('theme: editorial', 'deck.palette'), { value: { declared: null, effective: 'cuoio' } });
    assert.deepEqual(deckFact('theme: Editorial', 'deck.theme'), { value: { declared: 'Editorial', effective: 'editorial' } });
    assert.deepEqual(deckFact('', 'deck.theme'), { value: { declared: null, effective: 'classic' } });
    assert.deepEqual(deckFact('palette: indaco', 'deck.theme'), { value: { declared: null, effective: 'classic' } });
    // A palette under `theme:` (the key's old meaning) or a typo is no theme: unrecognized, never the default.
    assert.deepEqual(deckFact('theme: indaco', 'deck.theme'), { unrecognized: true, raw: 'indaco' }); // rename-vocabulary: keep
    assert.deepEqual(deckFact('theme: editorail', 'deck.theme'), { unrecognized: true, raw: 'editorail' });
    assert.deepEqual(deckFact('lang: FR', 'deck.lang'), { value: { declared: 'FR', effective: 'fr' } });
    assert.deepEqual(deckFact('', 'deck.lang'), { value: { declared: null, effective: 'en' } });
  });
  it('lenses and plugins: absent when unwritten, read through Lente and the plugin reader when written', () => {
    assert.deepEqual(deckFact('', 'deck.lenses'), { absent: true });
    assert.deepEqual(deckFact('', 'deck.plugins'), { absent: true });
    assert.deepEqual(deckFact('plugins: [acme, foo, acme]', 'deck.plugins'), { value: ['acme', 'foo'] });
    assert.deepEqual(deckFact('lenses:\n  exec: { label: "Exec", base: none }\nlens-default: exec', 'deck.lenses'), { value: { declared: ['exec'], default: 'exec' } });
    // `full` is declared only when the deck writes it (the registry always holds it; #4141 checker).
    assert.deepEqual(deckFact('lenses:\n  full: { label: "Everything" }\n  exec: { label: "Exec", base: none }', 'deck.lenses').value.declared, ['exec', 'full']);
  });
  it('every answer is plain data that survives structured clone and canonical JSON', () => {
    for (const { name } of CATALOG) {
      const a = deckFact('size: 4K\npalette: cuoio\nplugins: [x]\nlenses:\n  e: { label: "E", base: none }', name);
      assert.deepEqual(structuredClone(a), a, name);
      assert.deepEqual(JSON.parse(canonicalJson(a)), a, name);
    }
  });
});

// ── F2: slide and pane facts through the Doc's facts hook (§2.2) ───────────────

const fs = require('node:fs');
const path = require('node:path');
const { openDeck, slideSettings } = await import('../../../lib/core/lente-host.mjs');
const { scanMetaSource } = await import('../../../lib/core/meta-scan.mjs');
const { recordLensCarrier } = await import('../../../lib/core/lens-carrier.mjs');
const { slideFacts, carriedInto } = await import('../../../lib/core/deck-facts.mjs');
const { proseWordCount } = require('../../../lib/core/prose-words.js');
const ROOT = path.resolve(import.meta.dirname, '../../..');
const unitsOf = (src) => openDeck(src).facts().units.map((u) => u.facts);

describe('deck facts: resolved class, against the engine reader on every corpus deck', () => {
  it('each slide resolves the class the engine reads (scanMetaSource), with the deck class: as the engine stamps it', () => {
    let slides = 0;
    for (const dir of ['examples', 'test/integration/baseline-decks']) {
      for (const f of fs.readdirSync(path.join(ROOT, dir))) {
        if (!f.endsWith('.md')) continue;
        const src = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
        const doc = openDeck(src);
        const units = doc.facts().units;
        const sc = scanMetaSource(src).slides;
        const off = sc.length - units.length;
        assert.ok(off >= 0 && off <= 2, `${dir}/${f}: ${sc.length} engine chunks for ${units.length} slides`);
        // The deck's `class:` as the engine stamps it (lib/engine/slides.js reads it through this function).
        const deckWords = deckClassTokensFromFrontMatter(doc.frontMatter().text);
        units.forEach((u, i) => {
          slides++;
          const want = (sc[i + off].resolved.get('class')?.value ?? '').split(/\s+/).filter(Boolean);
          const expect = new Set([...want, ...deckWords]);
          const got = new Set([u.facts.component, ...u.facts.variant, ...u.facts.modifiers, ...u.facts.unrecognized]);
          if (!want.some((w) => w === u.facts.component)) got.delete('content'); // the default the engine appends
          assert.deepEqual([...got].sort(), [...expect].sort(), `${dir}/${f} slide ${i + 1}`);
          // The lens tag, read in the adapter's one settings pass, equals the lens carrier's own read.
          assert.deepEqual(u.facts.lens, recordLensCarrier.read(doc.unitText(i)).split(/\s+/).filter(Boolean).sort(), `${dir}/${f} slide ${i + 1} lens`);
        });
      }
    }
    assert.ok(slides > 3000, `${slides} slides checked`);
  });
});

describe('deck facts: the deck class: as the engine stamps it (#4141 checker)', () => {
  const sectionClass = (src) => /<section[^>]*\bclass="([^"]*)"/.exec(createEngine().render(src, 'indaco').html)[1].split(/\s+/);
  it('a layout name in the deck class: is no layout: the engine renders content, and so do the facts', () => {
    const src = '---\nclass: kpi\n---\n\n# Plain\n\nText.\n';
    assert.ok(!sectionClass(src).includes('kpi'), 'the engine stamps no kpi');
    const f = unitsOf(src)[0];
    assert.notEqual(f.component, 'kpi');
    assert.ok(![...f.variant, ...f.modifiers, ...f.unrecognized].includes('kpi'));
  });
  it('a color word in the deck class: is no modifier, whatever color-mode: says', () => {
    const src = '---\ncolor-mode: light\nclass: dark compact\n---\n\n# Plain\n\nText.\n';
    assert.ok(!sectionClass(src).includes('dark'), 'the engine stamps no dark');
    assert.ok(sectionClass(src).includes('compact'), 'failing arm: a plain word does reach the slide');
    const f = unitsOf(src)[0];
    assert.ok(!f.modifiers.includes('dark') && !f.unrecognized.includes('dark'));
    assert.ok([...f.modifiers, ...f.unrecognized].includes('compact'));
  });
});

describe('deck facts: a carried class reaches the slides after it (the trio repro)', () => {
  const DECK = '<!-- @meta{divider, carry} -->\n\n# Part one\n\n---\n\n# Two\n\n---\n\n# Three\n\n---\n\n<!-- @meta{kpi} -->\n\n## Four\n';
  it('slides 2 and 3 answer divider; a slide with its own class answers its own', () => {
    assert.deepEqual(unitsOf(DECK).map((u) => u.component), ['divider', 'divider', 'divider', 'kpi']);
  });
  it('FAILING ARM: read without what earlier slides pass in, slides 2 and 3 fall to content', () => {
    const doc = openDeck(DECK);
    const got = doc.units.map((_, i) => slideFacts(doc.unitText(i), { context: '', inputs: '' }).component);
    assert.deepEqual(got, ['divider', 'content', 'content', 'kpi']);
  });
  it('an edit that removes the carry moves the slides after it; a slide ahead of it keeps its cached facts', () => {
    const src = `# Opening\n\n---\n\n${DECK}`;
    const doc = openDeck(src);
    const before = doc.facts().units;
    const next = doc.type(src.replace('divider, carry', 'divider')).doc.facts().units;
    assert.deepEqual(next.map((u) => u.facts.component), ['content', 'divider', 'content', 'content', 'kpi']);
    assert.equal(next[0].facts, before[0].facts, 'the opening slide: same text, same inputs, the same cached record');
  });
  it('the running carry gives the same answer in any order of asking', () => {
    const doc = openDeck(DECK);
    const text = (j) => doc.unitText(j);
    const inOrder = doc.units.map((_, i) => carriedInto(i, text));
    const backwards = doc.units.map((_, i) => i).reverse().map((i) => carriedInto(i, text)).reverse();
    assert.deepEqual(inOrder, ['', 'divider', 'divider', 'divider']);
    assert.deepEqual(backwards, inOrder);
  });
});

describe('deck facts: own facts read the slide text through the engine and lint readers', () => {
  it('a fence in a comment is none, a fence in a list item is one; an image in code is none, a reference image is one (#4141 checker)', () => {
    const [f] = unitsOf('# A\n\n<!--\n```python\nx\n```\n-->\n\n- item\n\n    ```js\n    y\n    ```\n');
    assert.deepEqual(f.fences, ['js']);
    const [g] = unitsOf('# B\n\nSee `![x](y.png)`, ![logo][brand], ![chart][] and ![](z.png).\n\n[brand]: logo.svg\n');
    assert.deepEqual(g.media, [
      { kind: 'image', src: 'logo.svg', alt: 'logo' },
      { kind: 'image', src: '', alt: 'chart' },
      { kind: 'image', src: 'z.png', alt: '' },
    ]);
  });
  const SLIDE = '<!-- @meta{kpi, carry} -->\n\n## Revenue ![Logo](a.png)\n\n- up 12% {DONE}\n\n```js\nx()\n```\n\n~~~\nplain\n~~~\n\n<img src="b.svg" alt="Chart">\n\n@video clip.mp4\n\n<!-- @note{say this in the room} -->\n<!-- @say{and this} -->\n';
  const f = slideFacts(SLIDE, { context: '', inputs: '' });
  it('title, words (the linter counter), class words as written', () => {
    assert.equal(f.title, 'Revenue Logo');
    assert.equal(f.words, proseWordCount(SLIDE));
    assert.deepEqual(f.classWords, ['kpi']);
    assert.deepEqual(slideSettings(SLIDE).carry, ['kpi']);
  });
  it('media in source order, fences by language, notes with their words, records as written', () => {
    assert.deepEqual(f.media, [
      { kind: 'image', src: 'a.png', alt: 'Logo' },
      { kind: 'image', src: 'b.svg', alt: 'Chart' },
      { kind: 'video', src: 'clip.mp4', alt: '' },
    ]);
    assert.deepEqual(f.fences, ['js']);
    assert.deepEqual(f.notes, { note: 5, say: 2 });
    assert.deepEqual(f.records, ['<!-- @meta{kpi, carry} -->']);
  });
  it('plugins by their own detectors, never from a comment', () => {
    assert.ok(f.plugins.includes('pills'));
    assert.deepEqual(slideFacts('# A\n\n<!-- @meta{content} -->\n', { context: '', inputs: '' }).plugins, []);
  });
  it('a class word no catalog knows is unrecognized, never dropped (§3.1)', () => {
    const g = slideFacts('<!-- @meta{class="timeline-v2 dark"} -->\n\n# A\n', { context: '', inputs: '' });
    assert.equal(g.component, 'content');
    assert.deepEqual(g.unrecognized, ['timeline-v2']);
    assert.deepEqual(g.modifiers, ['dark']);
  });
  it('a variant is the layout\'s own; another layout\'s variant is a modifier', () => {
    const g = slideFacts('<!-- @meta{kpi, class="attention dark"} -->\n\n## A\n', { context: 'class: print', inputs: '' });
    assert.equal(g.component, 'kpi');
    assert.deepEqual(g.variant, ['attention']);
    assert.ok(g.modifiers.includes('dark'));
  });
  it('panes carry their own facts, with the marker\'s class', () => {
    const g = slideFacts('<!-- @meta{columns} -->\n\n## Two sides\n\n<!-- _pane: kpi -->\n\n### Left\n\n- 1\n\n<!-- _pane: list -->\n\n### Right\n\nwords here\n', { context: '', inputs: '' });
    assert.deepEqual(g.panes.map((p) => [p.component, p.title]), [['kpi', 'Left'], ['list', 'Right']]);
  });
  it('the deck facts come through the same Doc', () => {
    const d = openDeck('---\nsize: square\n---\n\n# A\n').facts().deck;
    assert.deepEqual(d['deck.size'], { value: { declared: 'square', effective: { name: 'square', width: 1080, height: 1080, family: 'square' } } });
  });
  it('every slide fact is plain data', () => {
    assert.deepEqual(structuredClone(f), f);
    assert.deepEqual(JSON.parse(canonicalJson(f)), JSON.parse(JSON.stringify(f)));
  });
});

// ── F3: derived folds per lens, with shown and written (§2.3) ─────────────────

const { derivedFact, usesLayout } = await import('../../../lib/core/deck-facts.mjs');
const LENS_DECK =
  '---\nlenses:\n  exec: { label: "Exec", base: none }\n---\n\n<!-- @meta{title, lens=exec} -->\n\n# Deck\n\n---\n\n<!-- @meta{divider} -->\n\n# Part A\n\n---\n\n## One\n\nfour words are here\n\n## One b\n\n---\n\n<!-- @meta{kpi, hide} -->\n\n## Hidden\n\nsecret words\n\n---\n\n<!-- @meta{closing, lens=exec} -->\n\n# Thanks\n';

describe('deck facts: derived folds (§2.3)', () => {
  const doc = openDeck(LENS_DECK);
  const get = (name, lens) => derivedFact(doc, name, lens ? { lens } : {}).value;
  it('shown and written differ exactly by the hidden slides', () => {
    assert.equal(get('slides.written') - get('slides.shown'), 1);
    assert.equal(get('pages.written') - get('pages.shown'), 1);
    assert.equal(get('words.written') - get('words.shown'), proseWordCount('<!-- @meta{kpi, hide} -->\n\n## Hidden\n\nsecret words'));
  });
  it('pages count heading splits as the engine does (Lente pages)', () => {
    assert.equal(get('slides.shown'), 4);
    assert.equal(get('pages.shown'), 5);
  });
  it('a lens folds only its members', () => {
    assert.equal(get('slides.shown', 'exec'), 2);
    assert.deepEqual(get('components', 'exec'), ['closing', 'title']);
    assert.deepEqual(get('sections', 'exec'), [{ title: null, slides: 1 }, { title: 'Part A', slides: 1 }]);
    assert.deepEqual(derivedFact(doc, 'slides.shown', { lens: 'nope' }), { absent: true });
  });
  it('components, has.* and uses read the shown slides', () => {
    assert.deepEqual(get('components'), ['closing', 'content', 'divider', 'title']);
    assert.equal(get('has.closing'), true);
    assert.equal(get('has.agenda'), false);
    assert.deepEqual(usesLayout(doc, 'closing'), { value: true });
    assert.deepEqual(usesLayout(doc, 'kpi'), { value: false }, 'the kpi slide is hidden');
  });
  it('uses() is unknown, never false, when a shown slide carries a word no catalog knows (§3.1)', () => {
    const odd = openDeck('<!-- @meta{class="timeline-v2"} -->\n\n# A\n');
    assert.deepEqual(usesLayout(odd, 'timeline'), { unknown: true, catalog: CATALOG_VERSION });
    assert.deepEqual(usesLayout(odd, 'content'), { value: true });
  });
  it('talk time is an estimate, from shown words at the rehearsal pace', () => {
    const a = derivedFact(openDeck(`# A\n\n${'word '.repeat(270)}\n`), 'talkMinutes');
    assert.deepEqual(a, { value: 2, estimate: true });
  });
  it('a fold is remembered per revision, and a new revision folds again', () => {
    assert.equal(derivedFact(doc, 'components'), derivedFact(doc, 'components'));
    const next = doc.type(LENS_DECK.replace('kpi, hide', 'kpi')).doc;
    assert.deepEqual(derivedFact(next, 'components').value, ['closing', 'content', 'divider', 'kpi', 'title']);
  });
  it('FAILING ARM: a deck fact name is not a derived fact', () => {
    assert.deepEqual(derivedFact(doc, 'deck.size'), { unknown: true, catalog: CATALOG_VERSION });
  });
});

// ── F4: the host API and watch(), with §4.1's semantics ───────────────────────

const { createDeckFacts, factsStats, recordsFor } = await import('../../../lib/core/deck-facts.mjs');

describe('deck facts: the host API and its watchers (§4, §4.1)', () => {
  it('a watcher that throws stops neither the other watchers nor the revision it queued (#4141 checker)', () => {
    const facts = createDeckFacts(openDeck('# A\n'));
    let host = facts.doc;
    const step = (edit) => {
      const { doc, change } = host.type(edit(host.text));
      host = doc;
      return facts.advance(doc, change);
    };
    let threw = false;
    const heard = [];
    facts.watch(['slides.shown'], {}, () => {
      if (threw) return;
      threw = true;
      step((t) => `${t}\n---\n\n# C\n`);
      throw new Error('a bug in a listener');
    });
    facts.watch(['slides.shown'], {}, (moved) => heard.push(moved[0].after.value));
    assert.throws(() => step((t) => `${t}\n---\n\n# B\n`), /a bug in a listener/);
    // The deck is current at once: the revision the throwing watcher queued was delivered, not left for the next edit.
    assert.equal(facts.doc, host);
    assert.deepEqual(facts.get('slides.shown'), { value: 3 });
    assert.deepEqual(heard, [2, 3], 'the second watcher heard both revisions');
  });
  const SRC = '---\nsize: hd\nlenses:\n  exec: { label: "Exec", base: none }\n---\n\n<!-- @meta{lens=exec} -->\n\n# A\n\n---\n\n## B\n\nwords here\n';
  const step = (facts, edit) => {
    const { doc, change } = facts.doc.type(edit(facts.doc.text));
    return facts.advance(doc, change);
  };
  it('a watcher is called only when a watched answer moves, once per revision, with every name that moved', () => {
    const facts = createDeckFacts(openDeck(SRC));
    const calls = [];
    facts.watch(['slides.shown', 'words.shown', 'deck.size'], {}, (moved) => calls.push(moved.map((m) => m.name)));
    step(facts, (t) => `${t}\n---\n\n# C\n`); // a slide, no words
    step(facts, (t) => t.replace('words here', 'words here too')); // words only
    step(facts, (t) => t.replace('size: hd', 'size: square\nlang: fr')); // the deck size
    step(facts, (t) => t.replace('lang: fr', 'lang: de')); // nothing watched moves
    assert.deepEqual(calls, [['slides.shown'], ['words.shown'], ['deck.size']]);
  });
  it('the baseline is stored, not delivered; a move carries before and after', () => {
    const facts = createDeckFacts(openDeck(SRC));
    const calls = [];
    facts.watch(['slides.shown'], {}, (moved, revision) => calls.push({ moved, revision }));
    assert.equal(calls.length, 0);
    const r = step(facts, (t) => `${t}\n---\n\n# C\n`);
    assert.deepEqual(calls[0].moved, [{ name: 'slides.shown', before: { value: 2 }, after: { value: 3 } }]);
    assert.equal(calls[0].revision, r.change.revision);
    assert.deepEqual(r.moved, calls[0].moved);
  });
  it('a callback that edits the deck does not re-enter: its revision is delivered after, in order', () => {
    const facts = createDeckFacts(openDeck(SRC));
    const seen = [];
    let edited = false;
    facts.watch(['slides.shown'], {}, (moved) => {
      seen.push(moved[0].after.value);
      if (!edited) {
        edited = true;
        step(facts, (t) => `${t}\n---\n\n# D\n`);
        seen.push('returned');
      }
    });
    step(facts, (t) => `${t}\n---\n\n# C\n`);
    assert.deepEqual(seen, [3, 'returned', 4]);
  });
  it('a lens watcher folds its lens; a deleted lens moves to absent', () => {
    const facts = createDeckFacts(openDeck(SRC));
    const calls = [];
    facts.watch(['slides.shown'], { lens: 'exec' }, (moved) => calls.push(moved));
    step(facts, (t) => t.replace('words here', 'more words')); // not a member
    step(facts, (t) => t.replace('  exec: { label: "Exec", base: none }\n', ''));
    assert.deepEqual(calls, [[{ name: 'slides.shown', lens: 'exec', before: { value: 1 }, after: { absent: true } }]]);
  });
  it('an unsubscribed watcher hears nothing; no watcher, no work', () => {
    const facts = createDeckFacts(openDeck(SRC));
    const stop = facts.watch(['slides.shown'], {}, () => assert.fail('unsubscribed'));
    stop();
    const before = factsStats.records;
    step(facts, (t) => `${t}\n---\n\n# C\n`);
    assert.equal(factsStats.records, before, 'nothing was computed for a name no one watches');
  });
  it('a watched key recomputes only the slide it edited', () => {
    const facts = createDeckFacts(openDeck(SRC));
    facts.watch(['words.shown'], {}, () => {});
    const before = factsStats.records;
    step(facts, (t) => t.replace('words here', 'words here now'));
    assert.equal(factsStats.records - before, 1);
  });
  it('the fold records equal doc.facts() after every one of 300 random edits', () => {
    let seed = 7;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
    const pieces = ['<!-- @meta{divider, carry} -->\n\n# Part\n', '# Plain\n\nwords', '<!-- @meta{kpi} -->\n\n## K\n\n- 1', '<!-- @meta{closing} -->\n\n# End\n', '## H\n\n![a](b.png)\n\n## H2\n'];
    const facts = createDeckFacts(openDeck(`---\nclass: dark\n---\n\n${pieces.join('\n\n---\n\n')}\n`));
    facts.watch(['words.shown', 'components'], {}, () => {});
    for (let k = 0; k < 300; k++) {
      const t = facts.doc.text;
      const at = t.indexOf('---', 8) + 4 + rnd(Math.max(1, t.length - t.indexOf('---', 8) - 4));
      const op = rnd(4);
      const next = op === 0 ? `${t.slice(0, at)}\n\n---\n\n${pieces[rnd(pieces.length)]}\n${t.slice(at)}` : op === 1 ? `${t.slice(0, at)}${t.slice(Math.min(t.length, at + 1 + rnd(40)))}` : op === 2 ? `${t.slice(0, at)}x${t.slice(at)}` : t.replace('class: dark', rnd(2) ? 'class: dark' : 'class: print');
      const { doc, change } = facts.doc.type(next);
      facts.advance(doc, change);
      const want = doc.facts().units.map((u) => [u.id, u.facts]);
      const got = derivedFact(doc, 'slides.written').value;
      assert.equal(got, want.length, `edit ${k}: slide count`);
      assert.deepEqual(recordsFor(doc), want, `edit ${k}`);
    }
  });
  // The stepped folds (a typed key steps the last answer by the records that changed) against the whole folds a freshly
  // opened Doc computes, after each of 400 random edits: typing inside a slide, hiding and showing one, changing its
  // layout, and adding and removing slides (the edits that fold whole).
  const STEPPED = ['slides.written', 'slides.shown', 'words.written', 'words.shown', 'components', 'talkMinutes'];
  it('the stepped folds equal the whole folds after every one of 400 random edits', () => {
    let seed = 11;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
    const pieces = ['<!-- @meta{kpi} -->\n\n## K\n\n- one two', '# Plain\n\nsome words here', '<!-- @meta{closing, hide} -->\n\n# End\n', '## H\n\nleft\n\n## H2\n\nright'];
    const facts = createDeckFacts(openDeck(`---\nsize: hd\n---\n\n${pieces.join('\n\n---\n\n')}\n`));
    facts.watch(STEPPED, {}, () => {});
    const steps = factsStats.steps;
    for (let k = 0; k < 400; k++) {
      const t = facts.doc.text;
      const units = facts.doc.units;
      const u = units[rnd(units.length)];
      const body = t.slice(u.start, u.end);
      const op = rnd(7);
      let next;
      if (op <= 1) next = `${t.slice(0, u.end - 1)}${rnd(2) ? ' word' : 'x'}${t.slice(u.end - 1)}`; // type in a slide
      else if (op === 2) next = t.slice(0, u.start) + (body.includes('hide') ? body.replace(/, hide|hide, |\{hide\}/, (m) => (m === '{hide}' ? '{}' : '')) : body.includes('@meta{') ? body.replace('@meta{', '@meta{hide, ') : `<!-- @meta{hide} -->\n\n${body}`) + t.slice(u.end);
      else if (op === 3) next = t.slice(0, u.start) + (body.includes('kpi') ? body.replace('kpi', 'closing') : body.replace('closing', 'kpi')) + t.slice(u.end);
      else if (op === 4) next = `${t.slice(0, u.end)}\n\n---\n\n${pieces[rnd(pieces.length)]}\n${t.slice(u.end)}`; // a new slide
      else if (op === 5 && units.length > 2) next = t.slice(0, u.start) + t.slice(Math.min(t.length, u.end + 1)); // cut a slide's text
      else next = `${t.slice(0, u.end - 1)}  ${t.slice(u.end - 1)}`;
      const { doc, change } = facts.doc.type(next);
      facts.advance(doc, change);
      const whole = openDeck(doc.text);
      for (const name of STEPPED) assert.deepEqual(derivedFact(doc, name), derivedFact(whole, name), `edit ${k} (op ${op}): ${name}`);
    }
    // The steps ran (a fold that never stepped would fold whole and still pass the comparisons above).
    assert.ok(factsStats.steps - steps > 600, `${factsStats.steps - steps} folds stepped over 400 edits`);
  });
  it('a stepped fold that moved nothing hands back the same answer object, so a watcher skips it unserialized', () => {
    const facts = createDeckFacts(openDeck('---\nsize: hd\n---\n\n# A\n\none two\n\n---\n\n# B\n\nthree\n'));
    facts.watch(['components', 'deck.size', 'slides.shown'], {}, () => {});
    const before = ['components', 'deck.size', 'slides.shown'].map((n) => facts.get(n));
    const t = facts.doc.text;
    const { doc, change } = facts.doc.type(`${t.slice(0, -1)} four\n`);
    facts.advance(doc, change);
    assert.deepEqual(['components', 'deck.size', 'slides.shown'].map((n) => facts.get(n) === before.shift()), [true, true, true]);
  });
  it('the stepped folds hold on the edits that keep the slide count: a move, a hide, a component, the front matter, a lens', () => {
    const SRC2 = '---\nsize: hd\nlenses:\n  exec: { label: "Exec", base: none }\n---\n\n<!-- @meta{kpi, lens=exec} -->\n\n## K\n\none two\n\n---\n\n# Plain\n\nthree four five\n\n---\n\n<!-- @meta{closing} -->\n\n# End\n';
    const facts = createDeckFacts(openDeck(SRC2));
    facts.watch(STEPPED, {}, () => {});
    facts.watch(['slides.shown', 'components'], { lens: 'exec' }, () => {});
    const check = (label) => {
      const whole = openDeck(facts.doc.text);
      for (const name of STEPPED) assert.deepEqual(derivedFact(facts.doc, name), derivedFact(whole, name), `${label}: ${name}`);
      for (const name of ['slides.shown', 'components']) assert.deepEqual(derivedFact(facts.doc, name, { lens: 'exec' }), derivedFact(whole, name, { lens: 'exec' }), `${label}: ${name} (lens)`);
    };
    const swap = (t) => {
      const [front, ...slides] = t.split('\n\n---\n\n');
      return [front, slides[1], slides[0], ...slides.slice(2)].join('\n\n---\n\n');
    };
    step(facts, swap);
    check('two slides swapped, same count');
    step(facts, (t) => t.replace('# Plain', '<!-- @meta{hide} -->\n\n# Plain'));
    check('a slide hidden');
    step(facts, (t) => t.replace('closing', 'kpi'));
    check('a component changed');
    step(facts, (t) => t.replace('size: hd', 'size: square'));
    check('the front matter changed');
    step(facts, (t) => t.replace('# Plain', '<!-- @meta{lens=exec} -->\n\n# Plain'));
    check('a slide joined the lens');
  });
  it('a revision\'s records are read once: a second read is the same array, not a whole fold', () => {
    const facts = createDeckFacts(openDeck(SRC));
    facts.watch(['words.shown'], {}, () => {});
    step(facts, (t) => t.replace('words here', 'words here now'));
    const before = factsStats.records;
    const a = recordsFor(facts.doc);
    const b = recordsFor(facts.doc);
    assert.equal(factsStats.records, before, 'no slide was read again');
    assert.deepEqual(a, b);
  });
  it('a remembered answer is frozen all the way down: a reader cannot change what the next reader gets', () => {
    const facts = createDeckFacts(openDeck(SRC));
    for (const a of [facts.get('components'), facts.get('deck.size'), facts.get('words.shown')]) {
      assert.ok(Object.isFrozen(a));
      for (const v of Object.values(a)) if (v && typeof v === 'object') assert.ok(Object.isFrozen(v));
    }
    assert.throws(() => facts.get('components').value.push('x'), TypeError);
  });
  it('cssModules is never watched on the typing path', () => {
    assert.throws(() => createDeckFacts(openDeck(SRC)).watch(['cssModules'], {}, () => {}), /never watched on the typing path/);
  });
  it('get, setting and slide answer through the catalog, with the five states', () => {
    const facts = createDeckFacts(openDeck('<!-- @meta{class="timeline-v2"} -->\n\n# A\n'));
    assert.deepEqual(facts.get('slides.written'), { value: 1 });
    assert.deepEqual(facts.get('deck.narrationVoice'), { unknown: true, catalog: CATALOG_VERSION });
    assert.deepEqual(facts.get('uses', { component: 'content' }), { value: true });
    assert.deepEqual(facts.setting('palette'), { absent: true });
    const s = facts.slide(facts.doc.units[0].id);
    assert.deepEqual(s.component, { unrecognized: true, raw: 'timeline-v2' });
    assert.deepEqual(s.title, { value: 'A' });
    assert.equal(facts.slide('s99~nope'), null);
  });

  it('a layout a carry brings in is no unrecognized layout, though the deck class: holds a word nothing knows (#4141 checker)', () => {
    const src = '---\nclass: brand-x\n---\n\n<!-- @meta{divider, carry} -->\n# One\n\n---\n\n# Two\n';
    const facts = createDeckFacts(openDeck(src));
    const two = facts.slide(facts.doc.units[1].id);
    assert.deepEqual(two.component, { value: 'divider' });
    assert.deepEqual(two.unrecognized, { value: ['brand-x'] });
    // Failing arm: a slide whose words name no layout at all still reads the unknown word as unrecognized.
    const plain = createDeckFacts(openDeck('---\nclass: brand-x\n---\n\n# Only\n'));
    assert.equal(plain.slide(plain.doc.units[0].id).component.unrecognized, true);
  });
  it('style tokens come on request, never in the slide record (the costly scan, §4.1)', () => {
    const facts = createDeckFacts(openDeck('<!-- @meta{kpi, class=dark} -->\n\n## K\n\n- 1 $x$\n'));
    const id = facts.doc.units[0].id;
    assert.equal('tokens' in facts.doc.facts().units[0].facts, false);
    const t = facts.slide(id).tokens.value;
    assert.ok(t.c.includes('kpi') && t.c.includes('dark') && t.c.includes('katex'), t.c.join(' '));
    assert.deepEqual(t.panes, []);
  });
});

// ── F5: the CSS estimate, which fails closed (§5) ─────────────────────────────

const { cssModulesEstimate } = await import('../../../lib/core/deck-facts.mjs');
const { buildLatticeIndex } = require('../../../tools/style-needs-lattice.js');

describe('deck facts: cssModules, an estimate that folds what a per-slide scan misses (§5)', () => {
  const built = buildLatticeIndex({ verified: false });
  const ids = (doc, o = {}) => cssModulesEstimate(doc, { index: built.index, ...o }).value.map((k) => built.modules[k].id);
  it('is always an estimate, and needs the host\'s style index', () => {
    const a = cssModulesEstimate(openDeck('# A\n'), { index: built.index });
    assert.equal(a.estimate, true);
    assert.throws(() => cssModulesEstimate(openDeck('# A\n'), {}), /needs the style index/);
  });
  it('a pane\'s layout counts, though no slide names it', () => {
    const deck = '<!-- @meta{columns} -->\n\n## Two\n\n<!-- @meta{pane=kpi} -->\n\n### A\n\n1. 4%\n   - up\n\n<!-- @meta{pane=list} -->\n\n### B\n\nwords\n';
    assert.ok(ids(openDeck(deck)).includes('component:kpi'));
  });
  it('a lens member\'s carried class counts, though the carry sits outside the lens', () => {
    const deck = '---\nlenses:\n  e: { label: "E", base: none }\n---\n\n<!-- @meta{divider, carry} -->\n\n# Part\n\n---\n\n<!-- @meta{lens=e} -->\n\n# Inside\n';
    assert.ok(ids(openDeck(deck), { lens: 'e' }).includes('component:divider'));
  });
  it('the front matter\'s own tokens count: a finish the deck sets in front matter', () => {
    const plain = new Set(ids(openDeck('# A\n')));
    const finished = ids(openDeck('---\nfinish: atrium\n---\n\n# A\n'));
    assert.ok(finished.some((id) => /finish/.test(id) && !plain.has(id)), finished.filter((id) => /finish/.test(id)).join(' '));
  });
  it('a lens the deck lacks is absent', () => {
    assert.deepEqual(cssModulesEstimate(openDeck('# A\n'), { index: built.index, lens: 'nope' }), { absent: true });
  });
});

describe('the caches follow the boundary parser\'s plugin admission', () => {
  it('a class comment after `$$` reads as a class once math is off, though the same text was read with math on', async () => {
    const { recordsFor, derivedFact } = await import('../../../lib/core/deck-facts.mjs');
    const { setBoundaryPluginsOff } = await import('../../../lib/core/boundary-parser.mjs');
    const src = '# One\n\n$$\nx\n\n<!-- @meta{title} -->\n\ny\n$$\n';
    // The layout and the slide's own class words (a slide's own facts are cached on its text, panes and hide mark too).
    const layouts = () => recordsFor(openDeck(src)).map(([, f]) => [f.component, f.classWords]);
    try {
      assert.deepEqual(layouts(), [['content', []]]);
      setBoundaryPluginsOff(['math']);
      // The slide text is the same: a cache keyed on it alone would answer `content` again.
      assert.deepEqual(layouts(), [['title', ['title']]]);
      assert.deepEqual(derivedFact(openDeck(src), 'components').value, ['title']);
    } finally {
      setBoundaryPluginsOff([]);
    }
    assert.deepEqual(layouts(), [['content', []]]);
  });
});
