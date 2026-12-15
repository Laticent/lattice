/**
 * The borderline golden set: every stop sentence the owner really typed, with the label it should read
 * as (P1 of the AI layer for borderline stop words; #4211, owner's go 2026-12-14). The set is built
 * from session records on the machine that runs it and lives in `.scratch/cabina/golden.jsonl`, which
 * git ignores: the owner's own words are NEVER committed raw. Only the counts leave the machine.
 *
 * A row: { id, event, at, sentence, rule, label, by }.
 *   - `rule` is how the merge gate's rules read the sentence (`stopClass`): stop, talk or borderline.
 *   - `label` is what it means: the rule's reading for stop and talk (`by: 'rule'`); for a borderline
 *     sentence, null until the owner answers (`by: 'owner'`, P3). An owner's label is never overwritten.
 * The AI is graded on this set: it must agree with the rules on clear stops and talk, and with the
 * owner on the borderline rows the owner has answered.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeCode } from '../adapters/claude-code.mjs';
import { groupApprovals, hasClearStop, namedPrs, revocations, sentencesOf, stopClass } from '../core/words.mjs';

/** Where the local files live: the repo's gitignored `.scratch/cabina/`, or CABINA_AI_DIR (tests). */
export const AI_DIR = process.env.CABINA_AI_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.scratch', 'cabina');
export const GOLDEN_FILE = path.join(AI_DIR, 'golden.jsonl');

/** The owner's own words in one record, oldest first: typed messages and answers (`typed: false`), each with its event id. PURE. */
export function ownerMessages(rows) {
  const out = [];
  for (const e of claudeCode.ownerEvents(rows || [])) {
    if (e.kind === 'said') out.push({ event: e.uuid, at: e.at, text: e.text, typed: true });
    else for (const [, a] of e.answers) out.push({ event: e.uuid, at: e.at, text: String(a), typed: false });
  }
  return out.filter((m) => m.event && m.text.trim());
}

/** Whether the gate reads a message as borderline: the wide read (it approves nothing) names a borderline sentence. PURE. */
export const isBorderlineMessage = (text) => !namedPrs(text).size && !groupApprovals(text).length && Boolean(revocations(text).borderline);

/** The golden rows of one set of messages: each sentence with a clear stop word, read by the rules. PURE. */
export function goldenRows(messages) {
  const rows = [];
  for (const m of messages) {
    sentencesOf(m.text).forEach((s, i) => {
      const sentence = s.trim();
      if (!sentence || !hasClearStop(sentence)) return;
      const rule = stopClass(sentence);
      rows.push({ id: `${m.event}:${i}`, event: m.event, at: m.at, sentence, rule, label: rule === 'borderline' ? null : rule, by: rule === 'borderline' ? null : 'rule' });
    });
  }
  return rows;
}

/** New rows over old ones, by id: an owner's label on an old row survives a rebuild. PURE. */
export function mergeGolden(old, fresh) {
  const byId = new Map(old.map((r) => [r.id, r]));
  for (const r of fresh) {
    const was = byId.get(r.id);
    byId.set(r.id, was?.by === 'owner' ? { ...r, label: was.label, by: 'owner' } : r);
  }
  return [...byId.values()];
}

/** The counts that may leave the machine: messages, borderline messages and rate, sentences by rule and by label. PURE. */
export function census(messages, rows) {
  const tally = (key) => {
    const o = {};
    for (const r of rows) o[r[key] ?? 'unlabeled'] = (o[r[key] ?? 'unlabeled'] || 0) + 1;
    return o;
  };
  const borderline = messages.filter((m) => isBorderlineMessage(m.text)).length;
  return { messages: messages.length, borderline, rate: messages.length ? borderline / messages.length : 0, sentences: rows.length, byRule: tally('rule'), byLabel: tally('label') };
}

/** Every session record under ~/.claude/projects, subagent records excluded. */
export function recordFiles(home = os.homedir()) {
  const root = path.join(home, '.claude', 'projects');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).flatMap((d) => {
    const dir = path.join(root, d);
    return fs.statSync(dir).isDirectory() ? fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)) : [];
  });
}

/** One record's rows; a line that is not JSON is skipped, never fatal. */
export function readRecord(file) {
  const rows = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {}
  }
  return rows;
}

export const readJsonl = (file) => (fs.existsSync(file) ? readRecord(file) : []);
/** Write the whole file through a temporary one and a rename, so a crash leaves the old file or the new one. */
export function writeJsonl(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  fs.renameSync(tmp, file);
}

/** Build or refresh the local set from record files; returns the census. Messages are deduplicated by event id. */
export function buildGolden(files, out = GOLDEN_FILE) {
  const seen = new Map();
  for (const f of files) for (const m of ownerMessages(readRecord(f))) seen.set(`${m.event}\u0000${m.text}`, m);
  const messages = [...seen.values()];
  const rows = mergeGolden(readJsonl(out), goldenRows(messages));
  writeJsonl(out, rows);
  return census(messages, rows);
}
