// Every 1.0 spec under spec/ speaks BCP 14: it carries the RFC 2119 + RFC 8174 boilerplate, only capitalized
// key words carry force (so no lowercase must/shall/should/may outside code), no sentence states a party's duty in
// plain present tense ("A reader refuses…"), its sections are numbered, and it has a Conformance section. The second
// describe block is the arm that bites: each check fails a spec built to break it.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SPEC_DIR = path.join(__dirname, '../../../spec');

// Not 1.0 specs: the folder's index, and LPM.md, the working draft LPM-1.0.md replaces (the owner ratified LPM 1.0, 2026-12-07).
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

// A sentence or clause that opens with a party and a present-tense verb ("A reader refuses", "a 1.0 reader never
// drops", "Every player schedules") states a rule, so it carries a key word; so does a passive refusal ("is refused").
// Only an opening is read: a party inside a clause ("the narration the renderer generates", "until a producer records")
// and a party that `is` or `has` something (a definition) are prose.
const PARTY = '(?:reader|writer|renderer|producer|validator|host|player|linter|fixer|tool|L2 tool|capture|consumer)';
const DUTY_WITHOUT_KEYWORD = new RegExp(
  `^(?:[Aa]n?|[Ee]very|[Ee]ach|[Tt]he) (?:[\\w.-]+ )?${PARTY} (?:never )?(?!is\\b|has\\b)[a-z]+s\\b|\\b(?:is|are) refused\\b`,
);
// A key word that a negation turns inside out: "MAY not" grants nothing, and "neither MUST" forbids nothing.
const INVERTED_KEYWORD = /\bMAY not\b|\bneither MUST\b/;
const KEYWORD = /\b(?:MUST|SHALL|SHOULD|MAY|REQUIRED|RECOMMENDED|OPTIONAL)\b/;

/** The prose's sentences, each with its 1-based line: a heading, table cell, list item or quote line starts afresh. */
function sentences(lines) {
  const out = [];
  let buf = null;
  const flush = () => {
    if (buf) for (const s of buf.text.split(/(?<=[.!?:;])\s+/)) out.push({ line: buf.line, text: s.replace(/^[*_\s]+/, '') });
    buf = null;
  };
  for (const [i, line] of lines.entries()) {
    if (!line.trim() || /^#/.test(line)) {
      flush();
      continue;
    }
    if (/^\s*\|/.test(line)) {
      flush();
      for (const cell of line.split('|')) out.push({ line: i + 1, text: cell.trim() });
      continue;
    }
    if (/^\s*(?:[-*>]|\d+\.)\s/.test(line)) flush();
    const text = line.trim().replace(/^(?:[-*>]|\d+\.)\s+/, '');
    if (buf) buf.text += ` ${text}`;
    else buf = { line: i + 1, text };
  }
  flush();
  return out;
}

/** Every way a spec's text falls short, as `line N: problem` strings; empty when it conforms. */
function bcp14Findings(text) {
  const out = [];
  const lines = proseLines(text);
  if (!text.replace(/\s+/g, ' ').includes(BOILERPLATE)) out.push('missing the BCP 14 boilerplate (RFC 2119 + RFC 8174)');

  lines.forEach((line, i) => {
    for (const m of line.matchAll(LOWERCASE_KEYWORD)) out.push(`line ${i + 1}: lowercase "${m[1]}": capitalize it or reword it`);
  });

  for (const s of sentences(lines)) {
    if (DUTY_WITHOUT_KEYWORD.test(s.text) && !KEYWORD.test(s.text)) out.push(`line ${s.line}: "${s.text.slice(0, 60)}" states a duty with no key word`);
    if (INVERTED_KEYWORD.test(s.text)) out.push(`line ${s.line}: "${s.text.slice(0, 60)}" negates a key word: use MUST NOT or SHOULD NOT`);
  }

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
    for (const f of ['EXTENDING-1.0.md', 'LATTICE-FILE-1.0.md', 'LFM-1.0.md', 'LTT-1.0.md', 'SEGNO-1.0.md', 'PALETTE-1.0.md', 'diagnostics.md'])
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
  for (const sentence of [
    'A reader refuses a fraction.',
    'Every player schedules each cue.',
    '- An L2 tool reports it.',
    '| A writer keeps it. |',
    'A 1.0 reader never refuses a deck.',
    'It is valid; a reader drops the rest.',
    'A dotted name is refused.',
  ]) {
    test(`a duty with no key word fails: "${sentence}"`, () => {
      assert.match(bcp14Findings(good.replace('Text.', sentence)).join('\n'), /states a duty with no key word/);
    });
  }
  for (const sentence of ['A reader MAY not refuse it.', 'Both files MUST only grow, and neither MUST be regenerated.']) {
    test(`a negated key word fails: "${sentence}"`, () => {
      assert.match(bcp14Findings(good.replace('Text.', sentence)).join('\n'), /negates a key word/);
    });
  }
  test('a duty with a key word, a definition and a party inside a clause pass', () => {
    const prose = 'A reader MUST refuse it. A reader is conformant when it reads. Text the renderer generates is text. What a reader checks.';
    assert.deepEqual(bcp14Findings(good.replace('Text.', prose)), []);
  });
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
