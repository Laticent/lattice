// Every 1.0 spec under spec/ speaks BCP 14: it carries the RFC 2119 + RFC 8174 boilerplate, only capitalized
// key words carry force (so no lowercase must/shall/should/may outside code), its sections are numbered, and it
// has a Conformance section. The second describe block is the arm that bites: each check fails a spec built to break it.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SPEC_DIR = path.join(__dirname, '../../../spec');

// Not 1.0 specs: the folder's index, and LPM, which the owner ruled stays a draft outside 1.0 (2026-12-05).
const NOT_A_1_0_SPEC = new Set(['README.md', 'LPM.md']);

const BOILERPLATE =
  'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", ' +
  '"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14 ' +
  '[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and ' +
  'only when, they appear in all capitals, as shown here.';

// RFC 8174 lets "required", "recommended" and "optional" stand lowercase as plain adjectives ("a required field"),
// so only the four verbs are banned in lowercase: each has a plain-prose replacement (can, might, is to, does).
const LOWERCASE_KEYWORD = /\b(must|shall|should|may)\b/g;

/** The spec's prose, as lines: fenced blocks blanked (so line numbers hold), comments and code spans removed. */
function proseLines(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')).split('\n');
  let fence = null;
  return lines.map((line) => {
    const open = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !line.trim().slice(open[1].length).trim()) fence = null;
      return '';
    }
    if (open) {
      fence = open[1];
      return '';
    }
    return line.replace(/(`+)[\s\S]*?\1/g, '');
  });
}

/** Every way a spec's text falls short, as `line N: problem` strings; empty when it conforms. */
function bcp14Findings(text) {
  const out = [];
  const lines = proseLines(text);
  if (!text.replace(/\s+/g, ' ').includes(BOILERPLATE)) out.push('missing the BCP 14 boilerplate (RFC 2119 + RFC 8174)');

  lines.forEach((line, i) => {
    for (const m of line.matchAll(LOWERCASE_KEYWORD)) out.push(`line ${i + 1}: lowercase "${m[1]}": capitalize it or reword it`);
  });

  let top = 0;
  let sub = 0;
  let inAppendix = false;
  let conformance = false;
  for (const [i, line] of lines.entries()) {
    const h = line.match(/^(#{2,3}) (.*)$/);
    if (!h) continue;
    const [, hashes, title] = h;
    if (hashes === '##') {
      if (/^Appendix [A-Z]\b/.test(title)) {
        inAppendix = true;
        continue;
      }
      const n = title.match(/^(\d+)\. \S/);
      if (!n) {
        out.push(`line ${i + 1}: "## ${title}" is not numbered "## N. Title"`);
        continue;
      }
      if (inAppendix || Number(n[1]) !== top + 1) out.push(`line ${i + 1}: "## ${title}" breaks the order: §${top + 1} comes next`);
      top = Number(n[1]);
      sub = 0;
      if (/^\d+\. Conformance\b/.test(title)) conformance = true;
      continue;
    }
    if (inAppendix) continue;
    const n = title.match(/^(\d+)\.(\d+) \S/);
    if (!n) {
      out.push(`line ${i + 1}: "### ${title}" is not numbered "### N.M Title"`);
      continue;
    }
    if (Number(n[1]) !== top || Number(n[2]) !== sub + 1) out.push(`line ${i + 1}: "### ${title}" breaks the order: §${top}.${sub + 1} comes next`);
    sub = Number(n[2]);
  }
  if (!conformance) out.push('no "## N. Conformance" section saying who must do what');
  return out;
}

const specs = fs
  .readdirSync(SPEC_DIR)
  .filter((f) => f.endsWith('.md') && !NOT_A_1_0_SPEC.has(f))
  .sort();

describe('BCP 14: every 1.0 spec under spec/ conforms', () => {
  test('the 1.0 specs are all here', () => {
    for (const f of ['EXTENDING-1.0.md', 'LATTICE-FILE-1.0.md', 'LFM-1.0.md', 'LTT-1.0.md', 'SEGNO-1.0.md', 'THEME-1.0.md', 'diagnostics.md'])
      assert.ok(specs.includes(f), `${f} is checked`);
  });
  for (const f of specs) {
    test(f, () => assert.deepEqual(bcp14Findings(fs.readFileSync(path.join(SPEC_DIR, f), 'utf8')), []));
  }
});

describe('BCP 14: each check fails a spec built to break it (the arm that bites)', () => {
  const good = `# A spec\n\n${BOILERPLATE}\n\n## 1. Scope\n\nA reader MUST read it.\n\n### 1.1 Detail\n\nText.\n\n## 2. Conformance\n\nA reader MUST.\n`;

  test('the well-formed spec passes', () => assert.deepEqual(bcp14Findings(good), []));
  test('a missing boilerplate fails', () => {
    assert.match(bcp14Findings(good.replace(BOILERPLATE, 'The key words are used as in RFC 2119.')).join('\n'), /boilerplate/);
  });
  test('a boilerplate citing RFC 2119 alone fails', () => {
    assert.match(bcp14Findings(good.replace(/ \[RFC 8174\]\([^)]*\)/, '')).join('\n'), /boilerplate/);
  });
  for (const word of ['must', 'shall', 'should', 'may']) {
    test(`a lowercase "${word}" in prose fails`, () => {
      assert.match(bcp14Findings(good.replace('Text.', `A writer ${word} write it.`)).join('\n'), new RegExp(`line \\d+: lowercase "${word}"`));
    });
  }
  test('code, fenced blocks and comments are not prose', () => {
    const quoted = good.replace('Text.', 'Write `it must` here.\n\n```text\nyou may\n```\n\n<!-- it should -->');
    assert.deepEqual(bcp14Findings(quoted), []);
  });
  test('an unnumbered or out-of-order heading fails', () => {
    assert.match(bcp14Findings(good.replace('## 1. Scope', '## Scope')).join('\n'), /not numbered/);
    assert.match(bcp14Findings(good.replace('### 1.1 Detail', '### 1.2 Detail')).join('\n'), /breaks the order/);
    assert.match(bcp14Findings(good.replace('## 2. Conformance', '## 3. Conformance')).join('\n'), /breaks the order/);
  });
  test('a spec with no Conformance section fails', () => {
    assert.match(bcp14Findings(good.replace('2. Conformance', '2. Scope, again')).join('\n'), /Conformance/);
  });
});
