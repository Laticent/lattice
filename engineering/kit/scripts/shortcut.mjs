#!/usr/bin/env node
// shortcut: print a status answer from a saved snapshot, the same way every time.
//
//   node shortcut.mjs <word> --snapshot snap.json
//
// Words: queue, progress, confidence. Any other word prints "not a shortcut" and the list.
// A snapshot field that is null or missing prints "not read", never "none".
//
// Snapshot shape (the session gathers it; only this script reads it):
//   { "as_of": "<ISO time>",
//     "prs":   [{ "number": 12, "title": "...", "head": "<sha>", "ready": true,
//                 "card": { "level": "high", "limited_by": "evidence", "sha": "<sha>" } }],
//     "decisions": [{ "pr": 12, "question": "..." }],
//     "lines": [{ "name": "...", "planned": 5, "merged": 2, "next": "..." }] }
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from './lib.mjs';

const LEVEL_ORDER = ['very high', 'high', 'medium', 'low'];
const notRead = (what) => `not read: ${what} missing from the snapshot`;
const sha7 = (s) => (s ? String(s).slice(0, 7) : '?');

const WORDS = {
  queue(snap) {
    if (!Array.isArray(snap.prs)) return [notRead('prs')];
    const ready = snap.prs.filter((p) => p.ready && p.card && p.card.sha === p.head);
    const out = ['WAITING ON YOU'];
    for (const level of LEVEL_ORDER) {
      const rows = ready.filter((p) => p.card.level === level);
      for (const p of rows) out.push(`  merge #${p.number} (${level.toUpperCase()}${level === 'very high' ? '' : `: ${p.card.limited_by}`}) ${p.title}`);
    }
    if (!ready.length) out.push('  no PR has a card on its current head');
    const stale = snap.prs.filter((p) => p.ready && p.card && p.card.sha !== p.head);
    for (const p of stale) out.push(`  #${p.number}: card is on ${sha7(p.card.sha)}, head is ${sha7(p.head)}: regrade before asking`);
    out.push('', 'DECISIONS');
    if (!Array.isArray(snap.decisions)) out.push(`  ${notRead('decisions')}`);
    else if (!snap.decisions.length) out.push('  none open');
    else for (const d of snap.decisions) out.push(`  #${d.pr}: ${d.question}`);
    return out;
  },
  progress(snap) {
    if (!Array.isArray(snap.lines)) return [notRead('lines')];
    if (!snap.lines.length) return ['no lines of work in the snapshot'];
    return snap.lines.map((l) => {
      const planned = Number(l.planned) || 0;
      const merged = Math.min(Number(l.merged) || 0, planned);
      const cells = planned ? Math.round((merged / planned) * 10) : 0;
      return `${'█'.repeat(cells)}${'░'.repeat(10 - cells)} ${merged}/${planned} ${l.name}${l.next ? ` · next: ${l.next}` : ''}`;
    });
  },
  confidence(snap) {
    if (!Array.isArray(snap.prs)) return [notRead('prs')];
    return snap.prs.map((p) => {
      if (!p.card) return `#${p.number}: no card`;
      const current = p.card.sha === p.head ? 'on head' : `STALE (card ${sha7(p.card.sha)}, head ${sha7(p.head)})`;
      return `#${p.number}: ${String(p.card.level).toUpperCase()}${p.card.level === 'very high' ? '' : `, limited by ${p.card.limited_by}`} · ${current}`;
    });
  },
};

/** Pure: the text a word prints for a snapshot. */
export function answer(word, snap) {
  const fn = WORDS[word];
  if (!fn) return `not a shortcut: "${word}". Shortcuts: ${Object.keys(WORDS).join(', ')}`;
  return [`${word} · as of ${snap.as_of ?? 'unknown'}`, ...fn(snap)].join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const word = args._[0];
  if (!word || !args.snapshot) throw new Error('usage: shortcut.mjs <word> --snapshot snap.json');
  console.log(answer(word, JSON.parse(fs.readFileSync(args.snapshot, 'utf8'))));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`shortcut: ${err.message}`);
    process.exit(2);
  }
}
