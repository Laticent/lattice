const test = require('node:test');
const assert = require('node:assert/strict');

// `link-text-address`: a link whose text reads as one address and whose target is another (lint-core.js rule 12i).

const { lintText, buildVocab } = require('../../../lib/authoring/lint');

const vocab = buildVocab();
const deck = (line) => `---\nmarp: true\n---\n\n# Links\n\n${line}\n`;
const hits = (line) => lintText(deck(line), { vocab }).filter((f) => f.rule === 'link-text-address');

test('a link whose text names one address and goes to another is reported', () => {
  for (const line of [
    '[https://example.com/account](https://example.net/account)',
    '[example.com](https://example.com.example.net/)',
    '[www.example.com](https://other.example/)',
    '[EXAMPLE.COM](https://example.org)',
    '[www.notes.md](https://example.org)',
    '[team@example.com](mailto:other@example.com)',
    '[team@example.com](https://example.com/contact)',
    '[+1 555 0100](tel:+15550199)',
    '[+1 555 0100](https://example.com/call)',
    '[bücher.example](https://xn--bcher-kva.example.net/)',
    '[example.com](#2)',
  ]) {
    const got = hits(line);
    assert.equal(got.length, 1, line);
    assert.equal(got[0].severity, 'warning');
    assert.equal(got[0].slide, 1);
    assert.equal(got[0].line, line);
  }
});

test('a link whose text names the place it goes is not reported', () => {
  for (const line of [
    '[https://example.com/account](https://example.com/account)',
    '[example.com](https://example.com/)',
    '[www.example.com](https://example.com/)',
    '[example.com/docs](https://www.example.com/docs)',
    '[EXAMPLE.COM](https://example.com)',
    '[team@example.com](mailto:team@example.com)',
    '[TEAM@example.com](mailto:team@example.com?subject=Hi)',
    '[+1 555 0100](tel:+15550100)',
    '[(555) 010-0100](tel:5550100100)',
    '[bücher.example](https://xn--bcher-kva.example/)',
    '<https://example.com>',
  ]) assert.deepEqual(hits(line), [], line);
});

test('link text that does not read as an address is never reported', () => {
  for (const line of [
    '[the docs](https://example.com)',
    '[Read more.](https://example.com)',
    '[version 1.2](https://example.com)',
    '[a file.txt](https://example.com)',
    '[report.pdf](https://example.com/r)',
    '[Node.js](https://example.org)',
    '[call us](tel:+15550100)',
    '[2024](https://example.com)',
    '[back to the start](#1)',
  ]) assert.deepEqual(hits(line), [], line);
});

test('a link the render refuses is plain text and is not reported', () => {
  for (const line of ['[example.com](http://example.net)', '[example.com](other.md)']) assert.deepEqual(hits(line), [], line);
});

test('a link inside a code span or fence is not a link', () => {
  assert.deepEqual(hits('`[example.com](https://example.net)`'), []);
  assert.deepEqual(hits('```\n[example.com](https://example.net)\n```'), []);
});

test('the rule reads link text as a reader takes it in', () => {
  for (const line of [
    '[https://bank\u200B.example](https://evil.example)',
    '[bank\u3002example](https://evil.example)',
    '[https://bank.example:443](https://evil.example)',
    '[support@bank.example](mailto:support@bank.example?bcc=x@evil.example)',
  ]) assert.equal(hits(line).length, 1, line);
  // A reference-style link, in a deck with no inline link at all.
  const ref = lintText('---\nmarp: true\n---\n\n# Links\n\n[https://bank.example][r]\n\n[r]: https://evil.example\n', { vocab }).filter((f) => f.rule === 'link-text-address');
  assert.equal(ref.length, 1);
});

test('a subdomain of the named site, a date and a code are not reported', () => {
  for (const line of ['[example.com](https://docs.example.com/a)', '[2024-01-01](https://example.com)', '[10.5.2026](https://example.com)', '[123-4567](https://example.com)']) assert.deepEqual(hits(line), [], line);
});

test('link-refused names a link the render draws as plain text', () => {
  const refused = (line) => lintText(deck(line), { vocab }).filter((f) => f.rule === 'link-refused');
  for (const line of ['[Our wiki](http://wiki.example)', '[the appendix](appendix.pdf)', '<http://example.com/auto>', '[text us](sms:+15550100)']) {
    const got = refused(line);
    assert.equal(got.length, 1, line);
    assert.equal(got[0].severity, 'warning');
  }
  for (const line of ['[web](https://example.com)', '[mail](mailto:a@example.com)', '[call](tel:+15550100)', '[back](#1)', '`[code](http://x)`']) assert.deepEqual(refused(line), [], line);
});
