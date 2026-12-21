// The front-matter register family (lib/authoring/rules/front-matter/): the rows against lint-core and the vocab
// bridge, and the readings the fixtures cannot hold alone. The reference diff (`npm run squadra:reference-diff`) holds
// every finding to lint-core over the recorded corpus; these pin the seams it does not see.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { ROWS, rules } = require('../../../lib/authoring/rules/front-matter');
const { nearest } = require('../../../lib/authoring/rules/front-matter/register-value');
const { ORDERED, squadraVocab } = require('../../../lib/authoring/squadra/vocab');
const { lintDeck, fixDeck } = require('../../../lib/authoring/squadra');
const { buildVocab, lintText } = require('../../../lib/authoring/lint');

const vocab = buildVocab();
const deck = (fm) => `---\n${fm}\n---\n\n# A slide\n`;

describe('the front-matter register family', () => {
  test('every row reads a vocabulary list the bridge carries in its authored order', () => {
    const bridged = squadraVocab(vocab);
    for (const row of ROWS) {
      assert.ok(ORDERED.has(row.vocab), `${row.vocab} keeps its order`);
      assert.deepEqual(bridged[row.vocab], [...vocab[row.vocab]], row.vocab);
    }
    // `finish:` is its own rule (unknown-finish.js: a name, then a strength and a mask), reading two lists.
    for (const list of ['finishNames', 'finishAxisNames']) assert.deepEqual(bridged[list], [...vocab[list]], list);
    assert.deepEqual([...ORDERED].sort(), [...ROWS.map((r) => r.vocab), 'finishNames', 'finishAxisNames'].sort(), 'ORDERED lists exactly the rows\' lists and the finish rule\'s');
  });

  test('every rule id is `deck/` + its lint-core rule, and lint-core reports that rule on the same typo', () => {
    for (const row of ROWS) {
      const names = [...vocab[row.vocab]];
      // A `nearOnly` row reports only a near miss: a far word is another rule's, in both (`theme: zzqqxx` is the old
      // palette key), so it is probed with a near miss and the far word must stay silent.
      const typo = row.nearOnly ? `${names[0]}x` : 'zzqqxx';
      if (row.nearOnly) {
        const far = deck(`${row.key}: zzqqxx`);
        assert.ok(!lintText(far, vocab).some((f) => f.rule === row.name), `lint-core leaves a far word to another rule (${row.name})`);
        assert.equal(lintDeck(far, { vocab }).filter((f) => f.rule === `deck/${row.name}`).length, 0, `squadra leaves it too (${row.name})`);
      }
      const src = deck(`${row.key}: ${typo}`);
      assert.ok(lintText(src, vocab).some((f) => f.rule === row.name), `lint-core reports ${row.name}`);
      const found = lintDeck(src, { vocab }).filter((f) => f.rule === `deck/${row.name}`);
      assert.equal(found.length, 1, row.name);
      assert.equal(found[0].location.slide, 0);
      assert.equal(src.slice(found[0].span.from, found[0].span.to), typo);
      assert.match(found[0].hint, new RegExp(names[0]));
    }
    assert.equal(rules.length, ROWS.length + 1, 'the rows, and the finish rule');
  });

  test('the did-you-mean takes the first name at the best distance, so the order decides a tie', () => {
    assert.equal(nearest('of', ['on', 'solid', 'duo', 'mono', 'off']), 'on');
    assert.equal(nearest('of', ['off', 'on']), 'off');
    assert.equal(fixDeck(deck('card-lift: of'), { vocab }).text, deck('card-lift: on'), '`card-lift:` names `on` first');
  });

  test('the value span survives a BOM and CRLF line ends, and the fix lands on it', () => {
    const src = '﻿---\r\npace: briskk\r\n---\r\n\r\n# A slide\r\n';
    const [f] = lintDeck(src, { vocab }).filter((x) => x.rule === 'deck/unknown-pace');
    assert.equal(src.slice(f.span.from, f.span.to), 'briskk');
    assert.equal(fixDeck(src, { vocab }).text, src.replace('briskk', 'brisk'));
  });

  test('a bare register reads its value past a trailing comment, as the engine does (lint-core did not)', () => {
    const src = deck('drawing: sketchy  # note');
    assert.deepEqual(lintText(src, vocab).filter((f) => f.rule === 'unknown-drawing'), []);
    assert.deepEqual(lintDeck(src, { vocab }).map((f) => f.rule), ['deck/unknown-drawing']);
    assert.equal(fixDeck(src, { vocab }).text, deck('drawing: sketch  # note'));
    // `finish:` reads past it in both now: the two share one reading (rules/front-matter/finish-words.js).
    const fin = deck('finish: hallo  # note');
    assert.deepEqual(lintText(fin, vocab).filter((f) => f.rule === 'unknown-finish').map((f) => f.classToken), ['hallo']);
    assert.deepEqual(lintDeck(fin, { vocab }).map((f) => f.rule), ['deck/unknown-finish']);
    assert.equal(fixDeck(fin, { vocab }).text, deck('finish: halo  # note'));
    // Mismatched quotes: the engine reads no name and keeps the default; lint-core named the word, and so does the port.
    assert.deepEqual(lintDeck(deck(`drawing: "sketchy'`), { vocab }).map((f) => f.rule), ['deck/unknown-drawing']);
    // A value that is not a bare name still reads as none.
    assert.deepEqual(lintDeck(deck('drawing: two words'), { vocab }), []);
    // `finish:` takes three words, so each word it does not know is its own finding.
    assert.deepEqual(lintDeck(deck('finish: atrium 40 clear'), { vocab }), []);
    assert.deepEqual(lintDeck(deck('finish: atrium 40 clearr'), { vocab }).map((f) => f.rule), ['deck/unknown-finish']);
  });

  test('`key :` is the key, and an indented line stands in only for a loose register', () => {
    assert.deepEqual(lintDeck(deck('drawing : sketchy'), { vocab }).map((f) => f.rule), ['deck/unknown-drawing']);
    assert.deepEqual(lintDeck(deck('pptx:\n  color-mode: darrk'), { vocab }).map((f) => f.rule), []);
    assert.deepEqual(lintDeck(deck('pptx:\n  drawing: sketchy'), { vocab }).map((f) => f.rule), ['deck/unknown-drawing']);
  });

  test('a bundle deck\'s settings block is front matter, as the engine and lint-core read it', () => {
    const block = (top, inBlock) => `---\nmarp: true\n${top}\n---\n<script type="application/lattice-settings">\n${inBlock}\n</script>\n\n# A\n`;
    for (const src of [block('palette: indaco', 'finish: atriumm'), block('palette: indaco', 'finish: atriumm').replace(/\n/g, '\r\n')]) {
      const found = lintDeck(src, { vocab }).filter((f) => f.rule === 'deck/unknown-finish');
      assert.equal(found.length, 1);
      assert.equal(found[0].location.slide, 0);
      assert.equal(src.slice(found[0].span.from, found[0].span.to), 'atriumm');
      assert.equal(lintText(src, vocab).filter((f) => f.rule === 'unknown-finish').length, 1);
      assert.equal(fixDeck(src, { vocab }).text, src.replace('atriumm', 'atrium'));
    }
    // The block's key wins: the front matter's own line is commented out by the fold, so its typo is not read.
    assert.deepEqual(lintDeck(block('finish: atriumm', 'finish: halo'), { vocab }), []);
  });

  // The edge table: every row against lint-core over value shapes × layouts (2,070 inputs). The parity cases go through
  // lint-core, so the reference diff's recording picks them up and re-runs them on every diff. Two classes differ on
  // purpose and are held on the Squadra side only, so they never enter the corpus as differences to explain:
  //   - a key line inside a block scalar's body: lint-core read it; the engine never does, nor does the port;
  //   - a trailing comment: the port reads the value past it, as the engine does (§12's deliberate change).
  test('the edge table: the port agrees with lint-core on every shape but the two it fixes', () => {
    const values = (t, k) => ({ typo: t, known: k, upper: k.toUpperCase(), dq: `"${t}"`, sq: `'${t}'`, mixq: `"${t}'`, comment: `${t}  # c`, words: 'two words', empty: '', hash: '# c' });
    const layouts = {
      top: (kv) => `---\ntitle: Q\n${kv}\n---\n\n# A\n`,
      crlf: (kv) => `---\r\ntitle: Q\r\n${kv}\r\n---\r\n\r\n# A\r\n`,
      spaced: (kv) => `---\n${kv.replace(':', ' :')}\n---\n\n# A\n`,
      nested: (kv) => `---\npptx:\n  ${kv}\n---\n\n# A\n`,
      repeat: (kv, k) => `---\n${kv}\n${kv.split(':')[0]}: ${k}\n---\n\n# A\n`,
      repeatLast: (kv, k) => `---\n${kv.split(':')[0]}: ${k}\n${kv}\n---\n\n# A\n`,
      blockBody: (kv) => `---\nstyle: |\n  ${kv}\n---\n\n# A\n`,
      settings: (kv) => `---\nmarp: true\n---\n<script type="application/lattice-settings">\n${kv}\n</script>\n\n# A\n`,
      tabs: (kv) => `---\n${kv.replace(': ', ':\t')}\t\n---\n\n# A\n`,
    };
    const key = (f) => `${f.rule.replace(/^deck\//, '')}|${f.message}`;
    let compared = 0;
    for (const row of ROWS) {
      const k = [...vocab[row.vocab]].find((n) => n !== 'none');
      const t = k + k.at(-1);
      for (const [vn, v] of Object.entries(values(t, k))) {
        for (const [ln, layout] of Object.entries(layouts)) {
          const src = layout(`${row.key}: ${v}`.trimEnd(), k);
          const mine = lintDeck(src, { vocab }).filter((f) => f.rule === `deck/${row.name}`).map(key);
          if (ln === 'blockBody') {
            assert.deepEqual(mine, [], `${row.name} ${vn}/${ln}: a block scalar's body is never read`);
            continue;
          }
          if (vn === 'comment' && row.value === 'bare') {
            // `repeat` puts a known value on the last line, which wins.
            assert.equal(mine.length, ln === 'repeat' ? 0 : 1, `${row.name} ${vn}/${ln}: the value is read past its comment`);
            continue;
          }
          const theirs = lintText(src, vocab).filter((f) => f.rule === row.name).map(key);
          assert.deepEqual(mine.sort(), theirs.sort(), `${row.name} ${vn}/${ln}`);
          compared++;
        }
      }
    }
    // `finish:` is its own rule since it took a strength and a mask (2026-12-16-vocabulary-rename.md): the same
    // table, with axis words for its several-words shape, and the same two lists lint-core reads.
    const fin = { typo: 'atriumm', known: 'atrium', upper: 'ATRIUM', dq: '"atriumm"', sq: "'atriumm'", mixq: '"atriumm\'', comment: 'atriumm  # c', words: 'atrium 40 clear', axisTypo: 'atrium 40 clearr', doubled: 'atrium 40 60', empty: '', hash: '# c' };
    for (const [vn, v] of Object.entries(fin)) {
      for (const [ln, layout] of Object.entries(layouts)) {
        const src = layout(`finish: ${v}`.trimEnd(), 'atrium');
        const mine = lintDeck(src, { vocab }).filter((f) => f.rule === 'deck/unknown-finish').map(key);
        if (ln === 'blockBody') {
          assert.deepEqual(mine, [], `unknown-finish ${vn}/${ln}: a block scalar's body is never read`);
          continue;
        }
        const theirs = lintText(src, vocab).filter((f) => f.rule === 'unknown-finish').map(key);
        assert.deepEqual(mine.sort(), theirs.sort(), `unknown-finish ${vn}/${ln}`);
        compared++;
      }
    }
    // 1344 since the five spectrum rows left for the axis-register checker (2026-11-21-spectrum-keys.md); 1272 since
    // `cards:` retired for `align:` (whose words the axis-register family checks); 1296 since `finish:` left the rows.
    assert.ok(compared > 1250, `compared ${compared}`);
  });
});
