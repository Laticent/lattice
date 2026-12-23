/**
 * Unit: the universal deck-setup module's pure front-matter helpers.
 *
 * The sheet's rows are React (DeckConfigPanel.test.tsx). Here we prove the
 * pure, fs-free parse/serialize pair the controls read + write through:
 * readFrontMatter (pre-fill the form) and writeFrontMatter (rewrite the deck
 * source for one field). No DOM, no storage — the module loads in Node.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const MOD = '../../../docs/src/playground/deck-config.js';

// A deck with no front matter — the Drawing Board's normal "clean" state.
const CLEAN = '<!-- _class: title silent -->\n\n# A new deck\n\nStart sketching.\n';

describe('readFrontMatter', () => {
  test('a deck with no block → all defaults, not configured', async () => {
    const { readFrontMatter } = await import(MOD);
    const fm = readFrontMatter(CLEAN);
    assert.equal(fm.size, 'hd');
    assert.equal(fm.pagination, true);
    assert.equal(fm.header, '');
    assert.equal(fm.footer, '');
    assert.equal(fm.class, '');
    assert.equal(fm.lang, '');
    assert.equal(fm.split, 'headings');
    assert.equal(fm.configured, false);
  });

  test('parses a real block, quoted values, and booleans', async () => {
    const { readFrontMatter } = await import(MOD);
    const src = '---\nmarp: true\nsize: 4K\npagination: true\nheader: "Lattice · Board"\n---\n\n# Deck\n';
    const fm = readFrontMatter(src);
    assert.equal(fm.size, '4K');
    assert.equal(fm.pagination, true);
    assert.equal(fm.header, 'Lattice · Board');
    assert.equal(fm.configured, true);
  });

  test('a block with only marp: true is not "configured"', async () => {
    const { readFrontMatter } = await import(MOD);
    const fm = readFrontMatter('---\nmarp: true\n---\n\n# Deck\n');
    assert.equal(fm.configured, false);
  });

  test('parses theme, and theme alone does not count as "configured"', async () => {
    const { readFrontMatter } = await import(MOD);
    const fm = readFrontMatter('---\nmarp: true\npalette: cuoio\n---\n\n# Deck\n');
    assert.equal(fm.palette, 'cuoio');
    assert.equal(fm.configured, false, 'theme is ubiquitous under full sync — not a bespoke-setup signal');
  });

  test('form is NOT a managed key — the panel neither reads nor writes it', async () => {
    // Form is the composition model, always on. It is not configurable, so the
    // Deck-settings panel offers no control and treats `form:` like any other key
    // it does not own. Asserted rather than merely deleted: a silently re-added
    // entry would otherwise resurrect a control we removed on purpose.
    const { readFrontMatter, writeFrontMatter } = await import(MOD);
    assert.equal(readFrontMatter('---\nmarp: true\nform: off\n---\n').form, undefined);
    // An author's leftover `form:` line is PRESERVED verbatim, not rewritten or dropped —
    // the same treatment the retired `math:` key gets.
    const src = writeFrontMatter('---\nmarp: true\nform: off\n---\n', 'class', 'dark');
    assert.ok(src.includes('form: off'), 'a leftover form: line must survive a panel write');
    // ...and it does not light the "this deck carries bespoke config" cue.
    assert.equal(readFrontMatter('---\nmarp: true\nform: off\n---\n').configured, false);
  });


  test('glossary toggle (#920): auto → true (boolean); off/absent → false; auto counts as configured', async () => {
    const { readFrontMatter } = await import(MOD);
    assert.equal(readFrontMatter('---\nmarp: true\nglossary: auto\n---\n').glossary, true);
    assert.equal(readFrontMatter('---\nmarp: true\nglossary: AUTO\n---\n').glossary, true); // case-insensitive
    assert.equal(readFrontMatter('---\nmarp: true\nglossary: off\n---\n').glossary, false);
    assert.equal(readFrontMatter(CLEAN).glossary, false);
    assert.equal(readFrontMatter('---\nmarp: true\nglossary: auto\n---\n').configured, true);
  });

  test('lift toggle: on/true/yes → true (boolean); off/absent → false; on counts as configured', async () => {
    const { readFrontMatter } = await import(MOD);
    assert.equal(readFrontMatter('---\nmarp: true\ncard-lift: on\n---\n')['card-lift'], true);
    assert.equal(readFrontMatter('---\nmarp: true\ncard-lift: true\n---\n')['card-lift'], true);
    assert.equal(readFrontMatter('---\nmarp: true\ncard-lift: ON\n---\n')['card-lift'], true); // case-insensitive
    assert.equal(readFrontMatter('---\nmarp: true\ncard-lift: off\n---\n')['card-lift'], false);
    assert.equal(readFrontMatter(CLEAN)['card-lift'], false);
    assert.equal(readFrontMatter('---\nmarp: true\ncard-lift: on\n---\n').configured, true);
  });

  test('validate: default ON; off/false/no → false and counts as configured', async () => {
    const { readFrontMatter } = await import(MOD);
    assert.equal(readFrontMatter(CLEAN).validate, true); // absent → on (the default)
    assert.equal(readFrontMatter('---\nmarp: true\nvalidate: on\n---\n').validate, true);
    assert.equal(readFrontMatter('---\nmarp: true\nvalidate: off\n---\n').validate, false);
    assert.equal(readFrontMatter('---\nmarp: true\nvalidate: false\n---\n').validate, false);
    assert.equal(readFrontMatter('---\nmarp: true\nvalidate: no\n---\n').validate, false);
    // On (the default) isn't bespoke setup; only an explicit opt-out is "configured".
    assert.equal(readFrontMatter('---\nmarp: true\nvalidate: on\n---\n').configured, false);
    assert.equal(readFrontMatter('---\nmarp: true\nvalidate: off\n---\n').configured, true);
  });
});

describe('writeFrontMatter', () => {
  test('adds a managed block to a clean deck, body preserved', async () => {
    const { writeFrontMatter } = await import(MOD);
    const out = writeFrontMatter(CLEAN, 'pagination', false);
    assert.equal(out, '---\nmarp: true\npagination: false\n---\n\n' + CLEAN);
    assert.ok(out.startsWith('---\nmarp: true\npagination: false\n---\n'));
    assert.ok(out.includes('<!-- _class: title silent -->'));
  });

  test('always leads the block with marp: true so an exported .md renders', async () => {
    const { writeFrontMatter } = await import(MOD);
    const out = writeFrontMatter(CLEAN, 'size', '4K');
    assert.ok(/^---\nmarp: true\nsize: 4K\n---\n/.test(out));
  });

  test('emits in canonical order regardless of write order', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(CLEAN, 'footer', 'Confidential');
    src = writeFrontMatter(src, 'pagination', false);
    src = writeFrontMatter(src, 'size', '4K');
    const block = src.slice(0, src.indexOf('\n---\n'));
    assert.equal(block, '---\nmarp: true\nsize: 4K\npagination: false\nfooter: Confidential');
  });



  test('glossary (#920): writes the canonical auto; a falsy value omits it; sits after split', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    // Boolean true (the switch) canonicalises to `auto`.
    assert.ok(writeFrontMatter(CLEAN, 'glossary', true).includes('glossary: auto\n'));
    // off / false is the default → no key.
    assert.equal(writeFrontMatter(CLEAN, 'glossary', false), CLEAN);
    // canonical slot: split, then glossary, then size.
    let src = writeFrontMatter(CLEAN, 'size', 'portrait');
    src = writeFrontMatter(src, 'glossary', true);
    const block = src.slice(0, src.indexOf('\n---\n'));
    assert.equal(block, '---\nmarp: true\nglossary: auto\nsize: portrait');
    // round-trips, and switching it off over an existing on clears it.
    assert.equal(readFrontMatter(writeFrontMatter(CLEAN, 'glossary', true)).glossary, true);
    assert.ok(!writeFrontMatter(writeFrontMatter(CLEAN, 'glossary', true), 'glossary', false).includes('glossary'));
  });

  test('lift: writes the canonical on; a falsy value omits it; sits after glossary, before size', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    // Boolean true (the switch) canonicalises to `on`.
    assert.ok(writeFrontMatter(CLEAN, 'card-lift', true).includes('card-lift: on\n'));
    assert.ok(writeFrontMatter(CLEAN, 'card-lift', 'yes').includes('card-lift: on\n'));
    // off / false is the default → no key.
    assert.equal(writeFrontMatter(CLEAN, 'card-lift', false), CLEAN);
    assert.equal(writeFrontMatter(CLEAN, 'card-lift', 'off'), CLEAN);
    // canonical slot: glossary, then lift, then size.
    let src = writeFrontMatter(CLEAN, 'size', 'portrait');
    src = writeFrontMatter(src, 'glossary', true);
    src = writeFrontMatter(src, 'card-lift', true);
    const block = src.slice(0, src.indexOf('\n---\n'));
    assert.equal(block, '---\nmarp: true\nglossary: auto\ncard-lift: on\nsize: portrait');
    // round-trips, and switching it off over an existing on clears it.
    assert.equal(readFrontMatter(writeFrontMatter(CLEAN, 'card-lift', true))['card-lift'], true);
    assert.ok(!writeFrontMatter(writeFrontMatter(CLEAN, 'card-lift', true), 'card-lift', false).includes('card-lift'));
  });

  test('validate: default ON is omitted; only an opt-out writes the canonical off', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    // On (the default) — boolean true (the switch) or a truthy string — omits the key.
    assert.equal(writeFrontMatter(CLEAN, 'validate', true), CLEAN);
    assert.equal(writeFrontMatter(CLEAN, 'validate', 'on'), CLEAN);
    // Opt out — boolean false or a falsey string — writes `validate: off`.
    assert.ok(writeFrontMatter(CLEAN, 'validate', false).includes('validate: off\n'));
    assert.ok(writeFrontMatter(CLEAN, 'validate', 'off').includes('validate: off\n'));
    // canonical slot: after class, and last in the block on a deck that sets nothing else.
    let src = writeFrontMatter(CLEAN, 'class', 'dark');
    src = writeFrontMatter(src, 'validate', false);
    const block = src.slice(0, src.indexOf('\n---\n'));
    assert.equal(block, '---\nmarp: true\nclass: dark\nvalidate: off');
    // round-trips, and switching it back on clears the key.
    assert.equal(readFrontMatter(writeFrontMatter(CLEAN, 'validate', false)).validate, false);
    assert.ok(!writeFrontMatter(writeFrontMatter(CLEAN, 'validate', false), 'validate', true).includes('validate'));
  });

  test('quotes a value containing a colon (would break a flat YAML read)', async () => {
    const { writeFrontMatter } = await import(MOD);
    const out = writeFrontMatter(CLEAN, 'header', 'Q3: Board Review');
    assert.ok(out.includes('header: "Q3: Board Review"'));
  });

  test('leaves a plain header bare (no needless quotes)', async () => {
    const { writeFrontMatter } = await import(MOD);
    const out = writeFrontMatter(CLEAN, 'header', 'Lattice · Board Review');
    assert.ok(out.includes('header: Lattice · Board Review\n'));
  });

  test('setting a field back to its default removes just that key', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(CLEAN, 'size', '4K');
    src = writeFrontMatter(src, 'pagination', false);
    src = writeFrontMatter(src, 'size', 'hd'); // back to default
    assert.ok(!src.includes('size:'));
    assert.ok(src.includes('pagination: false'));
  });

  test('clearing the last managed field drops the block entirely (back to clean)', async () => {
    const { writeFrontMatter } = await import(MOD);
    const withBlock = writeFrontMatter(CLEAN, 'pagination', false);
    const cleared = writeFrontMatter(withBlock, 'pagination', true);
    assert.equal(cleared, CLEAN);
  });

  test('math: the retired control is gone, but a deck that carries the key KEEPS it', async () => {
    // `math:` was a managed field with a Math-renderer row until 2026-08-18. Nothing in the
    // engine reads it — a grep for `mathjax` across lib/ and lattice.js returns only
    // the control that wrote it — so the row was retired (see
    // engineering/decisions/2026-08-18-settings-panel-coverage-and-ux.md §2.4).
    //
    // Retiring a CONTROL must never delete an author's LINE. The key is simply unmanaged now,
    // so it rides the `preserved` path verbatim through an unrelated write, exactly like any
    // other key this panel does not model.
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    const withMath = '---\nmarp: true\nmath: mathjax\n---\n\n# Deck\n';
    const out = writeFrontMatter(withMath, 'pagination', false);
    assert.ok(out.includes('math: mathjax'), 'a hand-written math: survives an unrelated write');
    assert.ok(out.includes('pagination: false'));
    // It no longer counts as CONFIGURATION, though — `configured` (the trigger's accent
    // cue) asks whether a deck carries settings this panel manages, and no control owns
    // this key any more. Preserved, not claimed.
    assert.equal(readFrontMatter(withMath).configured, false);
    assert.equal(readFrontMatter(writeFrontMatter(withMath, 'pagination', false)).configured, true);
  });

  test('finish: atrium is written; none + empty are the baseline and omitted', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    assert.ok(writeFrontMatter(CLEAN, 'finish', 'atrium').includes('finish: atrium'));
    assert.ok(writeFrontMatter(CLEAN, 'finish', 'gallery').includes('finish: gallery'));
    assert.equal(writeFrontMatter(CLEAN, 'finish', 'none'), CLEAN, 'none is the baseline → no key');
    assert.equal(writeFrontMatter(CLEAN, 'finish', ''), CLEAN);
    // round-trips, and selecting none over an existing finish layer clears it.
    const atrium = writeFrontMatter(CLEAN, 'finish', 'atrium');
    assert.equal(readFrontMatter(atrium).finish, 'atrium');
    assert.equal(writeFrontMatter(atrium, 'finish', 'none'), CLEAN);
  });

  test('drawing (rendering hand): sketch / sketch-headings are written; clean + empty omitted', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    assert.ok(writeFrontMatter(CLEAN, 'drawing', 'sketch').includes('drawing: sketch'));
    assert.ok(writeFrontMatter(CLEAN, 'drawing', 'sketch-headings').includes('drawing: sketch-headings'));
    assert.equal(writeFrontMatter(CLEAN, 'drawing', 'clean'), CLEAN, 'clean is the baseline → no key');
    assert.equal(writeFrontMatter(CLEAN, 'drawing', ''), CLEAN);
    const sketched = writeFrontMatter(CLEAN, 'drawing', 'sketch');
    assert.equal(readFrontMatter(sketched).drawing, 'sketch');
    assert.equal(writeFrontMatter(sketched, 'drawing', 'clean'), CLEAN);
  });

  test('color-mode: light/dark/system/inherited are written; theme-default (empty) omitted', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    for (const v of ['light', 'dark', 'system', 'inherited']) {
      assert.ok(writeFrontMatter(CLEAN, 'color-mode', v).includes(`color-mode: ${v}`), `color-mode: ${v} should be written`);
    }
    assert.equal(writeFrontMatter(CLEAN, 'color-mode', ''), CLEAN, 'theme default → no key');
    const sys = writeFrontMatter(CLEAN, 'color-mode', 'system');
    assert.equal(readFrontMatter(sys)['color-mode'], 'system');
    assert.equal(writeFrontMatter(sys, 'color-mode', ''), CLEAN, 'clearing to default drops the key');
    assert.equal(readFrontMatter(sys).configured, true, 'a color-mode: value marks the deck configured');
  });

  test('split: rule is written; headings (the default) is omitted/cleared', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    const r = writeFrontMatter(CLEAN, 'split', 'rule');
    assert.ok(r.includes('split: rule'));
    assert.equal(readFrontMatter(r).split, 'rule');
    assert.equal(readFrontMatter(r).configured, true);
    // headings is the default → no key (same render as omitting split).
    assert.equal(writeFrontMatter(CLEAN, 'split', 'headings'), CLEAN);
    assert.equal(writeFrontMatter(CLEAN, 'split', ''), CLEAN);
    // selecting headings over an existing rule clears it back to clean.
    assert.equal(writeFrontMatter(r, 'split', 'headings'), CLEAN);
  });

  test('finish is emitted right after theme, before size', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(CLEAN, 'size', '4K');
    src = writeFrontMatter(src, 'finish', 'atrium');
    const block = src.slice(0, src.indexOf('\n---', 4));
    assert.ok(block.indexOf('finish: atrium') < block.indexOf('size: 4K'), block);
  });

  test('a nested block (finish-override:) round-trips VERBATIM through an unrelated flat write', async () => {
    const { writeFrontMatter } = await import(MOD);
    // restraint is a baked finish layer now; the deck author tunes it (and any layer) under
    // `finish-override:`. Deck-setup never manages that block — but a flat edit here must
    // PRESERVE it verbatim, never flatten its two-level nesting into stray scalars.
    const src = '---\nmarp: true\nfinish: finish-recede\nfinish-override:\n  restraint:\n    strength: 0.4\n    clearance: off\n---\n\n# D\n';
    const out = writeFrontMatter(src, 'pagination', false);
    assert.match(out, /\nfinish-override:\n {2}restraint:\n {4}strength: 0\.4\n {4}clearance: off\n/);
    assert.match(out, /\npagination: false\n/);
    // no stray flattened scalars leaked out of the block
    assert.doesNotMatch(out, /^strength:/m);
    assert.doesNotMatch(out, /^restraint:/m);
  });

  test('a finish-override: block with a BLANK line between layers is not shredded on write', async () => {
    const { writeFrontMatter } = await import(MOD);
    // An author may space layers apart for readability; the scanner must not stop at the
    // blank and tear the later layer out to a top-level scalar (matches front-matter.ts).
    const src = '---\nmarp: true\nfinish: finish-recede\nfinish-override:\n  restraint:\n    strength: 0.4\n\n  texture:\n    intensity: 4\n---\n\n# D\n';
    const out = writeFrontMatter(src, 'pagination', false);
    assert.match(out, /\n {2}restraint:\n {4}strength: 0\.4\n/);
    assert.match(out, /\n {2}texture:\n {4}intensity: 4\n/); // the later layer survives
    assert.doesNotMatch(out, /^texture:/m); // NOT torn out to top level
    assert.doesNotMatch(out, /^intensity:/m);
  });

  test('a bespoke finish/mode counts as "configured"; the baselines do not', async () => {
    const { readFrontMatter } = await import(MOD);
    assert.equal(readFrontMatter('---\nmarp: true\nfinish: atrium\n---\n\n# Deck\n').configured, true);
    assert.equal(readFrontMatter('---\nmarp: true\ndrawing: sketch\n---\n\n# Deck\n').configured, true);
    assert.equal(readFrontMatter('---\nmarp: true\nfinish: none\n---\n\n# Deck\n').configured, false,
      'none is the finish baseline — not a bespoke-setup signal');
    assert.equal(readFrontMatter('---\nmarp: true\ndrawing: clean\n---\n\n# Deck\n').configured, false,
      'clean is the drawing baseline — not a bespoke-setup signal');
  });

  test('preserves unmanaged keys (style, backgroundColor) on write-back', async () => {
    const { writeFrontMatter } = await import(MOD);
    const src = '---\nmarp: true\nbackgroundColor: "#000"\nstyle: section{}\n---\n\n# Deck\n';
    const out = writeFrontMatter(src, 'pagination', false);
    assert.ok(out.includes('backgroundColor: "#000"'));
    assert.ok(out.includes('style: section{}'));
    assert.ok(out.includes('pagination: false'));
  });

  test('round-trips: write then read returns the same field value', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    const out = writeFrontMatter(CLEAN, 'footer', 'Q3: notes');
    assert.equal(readFrontMatter(out).footer, 'Q3: notes');
  });

  test('updates an existing key in place rather than duplicating it', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(CLEAN, 'header', 'First');
    src = writeFrontMatter(src, 'header', 'Second');
    assert.equal((src.match(/header:/g) || []).length, 1);
    assert.ok(src.includes('header: Second'));
  });

  test('theme writes right after marp, and updates in place (no duplicate)', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(CLEAN, 'palette', 'indaco');
    assert.ok(/^---\nmarp: true\npalette: indaco\n---\n/.test(src), 'theme leads the block after marp');
    src = writeFrontMatter(src, 'pagination', false);
    src = writeFrontMatter(src, 'palette', 'cuoio'); // switch palette
    assert.equal((src.match(/palette:/g) || []).length, 1, 'no duplicate palette key');
    assert.ok(src.includes('palette: cuoio'));
    assert.ok(src.includes('pagination: false'));
  });

  test('clearing theme ("") drops just the theme key', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(CLEAN, 'palette', 'indaco');
    src = writeFrontMatter(src, 'pagination', false);
    src = writeFrontMatter(src, 'palette', '');
    assert.ok(!src.includes('palette:'));
    assert.ok(src.includes('pagination: false'));
  });

  test('writeFrontMatter never scrubs an unknown theme from the author source', async () => {
    // Validity is enforced at PROPAGATION (the controller), not here — a typo
    // stays in the deck so the author can fix it; it just isn't applied live.
    const { writeFrontMatter } = await import(MOD);
    const src = writeFrontMatter(CLEAN, 'palette', 'totally-made-up');
    assert.ok(src.includes('palette: totally-made-up'));
  });
});

describe('THEME_OPTIONS (the theme picker rows)', () => {
  test('one row per engine theme, in its order, each naming the finish it sets', async () => {
    const { THEME_OPTIONS } = await import(MOD);
    const fmk = require('../../../lib/core/front-matter-key.js');
    assert.deepEqual(THEME_OPTIONS.map((p) => p.name), [...fmk.THEME_NAMES]);
    for (const p of THEME_OPTIONS) {
      assert.equal(p.label, fmk.DECK_THEMES[p.name].label);
      assert.equal(p.finish, fmk.themeEffective(p.name, 'finish') || 'none');
    }
    // Editorial sets a finish layer (the theme tests below lean on `ledger`), so its chip has one.
    assert.equal(THEME_OPTIONS.find((p) => p.name === 'editorial').finish, 'ledger');
  });
});

describe('a deck theme (theme:) sets the baseline for finish and lift', () => {
  const ED = '---\nmarp: true\npalette: indaco\ntheme: editorial\n---\n\n# Hi\n';
  const PLAIN = '---\nmarp: true\npalette: indaco\n---\n\n# Hi\n';

  test('the sheet shows the finish and lift the theme gives', async () => {
    const { readFrontMatter } = await import(MOD);
    assert.equal(readFrontMatter(ED).finish, 'ledger');
    assert.equal(readFrontMatter(ED)['card-lift'], true);
    // Control: without a theme the baselines are none / off, as before.
    assert.equal(readFrontMatter(PLAIN).finish, '');
    assert.equal(readFrontMatter(PLAIN)['card-lift'], false);
  });

  test('None and off under the theme are written as overrides; the theme value clears the key', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    const none = writeFrontMatter(ED, 'finish', 'none');
    assert.match(none, /\nfinish: none\n/);
    assert.equal(readFrontMatter(none).finish, 'none');
    assert.doesNotMatch(writeFrontMatter(none, 'finish', 'ledger'), /finish:/);
    assert.match(writeFrontMatter(ED, 'card-lift', false), /\ncard-lift: off\n/);
    // Control: without a theme, none / off are the omitted defaults, exactly as before.
    assert.doesNotMatch(writeFrontMatter(PLAIN, 'finish', 'none'), /finish:/);
    assert.doesNotMatch(writeFrontMatter(PLAIN, 'card-lift', false), /lift:/);
  });
});

describe('the look registers (theme:, headline-align:, heading-rule:, eyebrow:, slide-corners:, venue:)', () => {
  const PLAIN = '---\nmarp: true\npalette: indaco\n---\n\n# Hi\n';
  const ED = '---\nmarp: true\npalette: indaco\ntheme: editorial\n---\n\n# Hi\n';

  test('each row reads what the deck resolves to — its own value, else its theme’s', async () => {
    const { readFrontMatter } = await import(MOD);
    const p = readFrontMatter(PLAIN);
    // `venue` reads empty when unset: the default depends on the deck's shape (laptop on 16:9, phone on a social one).
    assert.deepEqual([p.theme, p['headline-align'], p['heading-rule'], p.eyebrow, p['slide-corners'], p.venue], ['', 'auto', 'auto', 'plain', 'square', '']);
    const e = readFrontMatter(ED);
    assert.deepEqual([e.theme, e['headline-align'], e['heading-rule'], e.eyebrow, e['slide-corners']], ['editorial', 'left', 'short', 'stroke', 'square']);
  });

  test('a value is written only when it differs from the theme; the default clears it', async () => {
    const { writeFrontMatter } = await import(MOD);
    assert.match(writeFrontMatter(PLAIN, 'headline-align', 'center'), /\nheadline-align: center\n/);
    assert.doesNotMatch(writeFrontMatter(PLAIN, 'headline-align', 'auto'), /headline-align:/);
    // Under editorial, `left` IS the theme's value — no key; `auto` is the override.
    assert.doesNotMatch(writeFrontMatter(ED, 'headline-align', 'left'), /headline-align:/);
    assert.match(writeFrontMatter(ED, 'headline-align', 'auto'), /\nheadline-align: auto\n/);
    assert.match(writeFrontMatter(PLAIN, 'slide-corners', 'rounded'), /\nslide-corners: rounded\n/);
    assert.match(writeFrontMatter(PLAIN, 'venue', 'hall'), /\nvenue: hall\n/);
    // Unset is the SHAPE's default (laptop on 16:9, phone on a social shape), so `laptop` is a choice
    // like any other and is written; only an empty value clears the key (fit-everywhere-model.md §18).
    assert.match(writeFrontMatter(PLAIN, 'venue', 'laptop'), /\nvenue: laptop\n/);
    assert.doesNotMatch(writeFrontMatter(PLAIN, 'venue', ''), /venue:/);
    assert.doesNotMatch(writeFrontMatter(ED, 'theme', 'classic'), /theme:/);
  });

  test('the keys land in a stable order after theme', async () => {
    const { writeFrontMatter } = await import(MOD);
    let src = writeFrontMatter(PLAIN, 'venue', 'hall');
    src = writeFrontMatter(src, 'heading-rule', 'none');
    src = writeFrontMatter(src, 'eyebrow', 'dot');
    assert.match(src, /palette: indaco\nheading-rule: none\neyebrow: dot\nvenue: hall\n/);
    // Minimal's own rule is `none`, so under it the line is redundant and goes; the rest stay.
    src = writeFrontMatter(src, 'theme', 'minimal');
    assert.match(src, /palette: indaco\ntheme: minimal\neyebrow: dot\nvenue: hall\n/);
    assert.equal((await import(MOD)).readFrontMatter(src)['heading-rule'], 'none');
  });
});

describe('switching theme keeps the author’s own look values', () => {
  test('an explicit headline that matched the OLD theme survives a switch to one that differs', async () => {
    const { writeFrontMatter, readFrontMatter } = await import(MOD);
    const src = '---\nmarp: true\ntheme: editorial\nheadline-align: left\n---\n\n# Hi\n';
    const out = writeFrontMatter(src, 'theme', 'brand');
    assert.match(out, /\ntheme: brand\n/);
    assert.match(out, /\nheadline-align: left\n/);
    assert.equal(readFrontMatter(out)['headline-align'], 'left');
  });
});

describe('the finish line reads as the engine reads it', () => {
  const { parseFinish } = require('../../../lib/core/resolve-finish.js');
  // Every shape the engine's split takes: a flow list, a trailing comment, quotes, a `%`, upper case.
  const VALUES = ['[atrium, 40]', 'halo 60 # quiet', '"nimbus clear"', 'atrium 40%,spot-tr', 'LEDGER Open'];
  test('the Finish row names what the engine names, and a write keeps the engine\'s strength and mask', async () => {
    // Failing arm: split on spaces and commas only (the hand split this replaced) and `[atrium,` is the name,
    // `# quiet` a word, and the flow list loses its strength.
    const { readFrontMatter, writeFrontMatter } = await import(MOD);
    for (const v of VALUES) {
      const engine = parseFinish(v.replace(/\s#.*$/, '').replace(/^"|"$/g, ''));
      const src = `---\nmarp: true\nfinish: ${v}\n---\n\n# D\n`;
      assert.equal(readFrontMatter(src).finish, engine.name, v);
      const out = writeFrontMatter(src, 'finish', 'gallery');
      const line = out.match(/^finish: (.*)$/m)?.[1] ?? '';
      assert.deepEqual(parseFinish(line.replace(/^"|"$/g, '')), { ...engine, name: 'gallery' }, `${v} → ${line}`);
    }
  });
});
