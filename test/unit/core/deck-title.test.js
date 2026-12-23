/**
 * lib/core/deck-title.mjs: a deck's title by the one rule (owner event eb0218b2): the front matter's `title:`, else
 * slide 1's title (any heading level, ATX or setext, else its record's `title`), as plain text; a heading's span is
 * its raw text, so Rename keeps the heading's level and style.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { deckTitle } from '../../../lib/core/deck-title.mjs';

const span = (src) => {
  const t = deckTitle(src);
  return t && 'start' in t ? src.slice(t.start, t.end) : null;
};

test('the front matter title wins, unquoted and unescaped; a blank or indented one does not count', () => {
  assert.deepEqual(deckTitle('---\ntitle: Board pack\n---\n\n# Cover'), { text: 'Board pack', from: 'front-matter' });
  assert.equal(deckTitle('---\ntitle: "The \\"final\\" \\\\ pack"\n---\n# x').text, 'The "final" \\ pack');
  assert.equal(deckTitle('---\ntitle: one\ntitle: two\n---\n# x').text, 'two', 'the last column-0 line wins');
  assert.equal(deckTitle('---\ntitle:   \n---\n# Cover').text, 'Cover');
  assert.equal(deckTitle('---\nheader: >\n  title: folded\n---\n# Cover').text, 'Cover');
});

test("else slide 1's title: any ATX level or setext, as plain text, with the raw text's span", () => {
  assert.deepEqual(deckTitle('#### Deep\n\nx'), { text: 'Deep', from: 'heading', raw: 'Deep', start: 5, end: 9, setext: null });
  const md = '# **Q4** [Board](u) pack ##\n\nx';
  assert.equal(deckTitle(md).text, 'Q4 Board pack');
  assert.equal(span(md), '**Q4** [Board](u) pack', 'the closing run stays outside the span');
  const setext = '---\npalette: a\n---\n\n<!-- @meta{layout=title} -->\n\nBig\nTitle\n===\n';
  assert.equal(deckTitle(setext).text, 'Big Title');
  assert.equal(span(setext), 'Big\nTitle');
  const crlf = '---\r\npalette: a\r\n---\r\n\r\n## CRLF title\r\n\r\nx';
  assert.equal(span(crlf), 'CRLF title');
});

test("only slide 1 counts: a heading on slide 2, in a fence or in a comment never names the deck", () => {
  assert.equal(deckTitle('```\n# code\n```\n\nno heading\n\n---\n\n# Slide two'), null);
  assert.equal(deckTitle('<!-- # note -->\n\nplain\n\n---\n\n# Two'), null);
  assert.equal(deckTitle('\n---\n\n# After a leading break\n').text, 'After a leading break');
});

test("else slide 1's record title, with the record comment's span", () => {
  const src = '---\r\na: 1\r\n---\r\n\r\n<!-- x -->\r\n  <!-- @meta{layout=title, title=Rec name} -->\r\n\r\nbody';
  assert.equal(deckTitle(src).text, 'Rec name');
  assert.equal(span(src), '<!-- @meta{layout=title, title=Rec name} -->');
});

test('reads as the engine reads: a lazy line, an HTML block or a byte-order mark never makes a title; YAML quoting and block scalars unquote', () => {
  assert.equal(deckTitle('> quote\nlazy\n===\n'), null);
  assert.equal(deckTitle('- item\nlazy\n===\n'), null);
  assert.equal(deckTitle('<div>\ntext\n===\n</div>\n'), null);
  assert.equal(deckTitle('Para\n2. x\n===\n').text, 'Para 2. x', 'an item that does not start at 1 cannot interrupt a paragraph');
  const bom = '\uFEFF---\ntitle: FM\n---\n\n# Cover';
  assert.equal(deckTitle(bom).text, 'FM');
  const bomHead = '\uFEFF# Cover\n';
  assert.equal(span(bomHead), 'Cover');
  assert.equal(deckTitle("---\ntitle: 'Q1 ''26'\n---\n# x").text, "Q1 '26");
  assert.equal(deckTitle('---\ntitle: >\n  folded\n  name\nother: 1\n---\n# x').text, 'folded name');
  const inline = 'Title <!-- keep -->\n===\n';
  assert.equal(span(inline), 'Title', 'an inline comment after a setext title stays outside its span');
});
