/**
 * The verdict ledger and the owner fallback (P3; #4211, owner's go 2026-12-14). Every AI verdict is
 * recorded with the owner's event id, its confidence, reason, model, rubric and cost, in
 * `.scratch/cabina/verdicts.jsonl` (gitignored: it quotes the owner). A sentence is judged once per
 * rubric: a second read replays the recorded verdict and calls no model. An ASK is put to the owner
 * once; the owner's answer is recorded here and labels that sentence in the golden set, so the set
 * learns from every answer. An item is one borderline sentence, keyed `<event>/<n>` (its place among
 * the message's borderline sentences). All functions PURE but the file helpers at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import { bareStop, revocations } from '../core/words.mjs';
import { AI_DIR, isBorderlineMessage, readJsonl } from './golden.mjs';
import { decide, RUBRIC_ID } from './verdict.mjs';

export const LEDGER_FILE = path.join(AI_DIR, 'verdicts.jsonl');

/**
 * The sentences the reader judges in one typed message: its borderline sentences, or, with `bare`, the
 * sentences of a bare stop the gate held outside a merge context (owner, 2026-12-18, event a062120f:
 * "A: merge context + reader"). Whether a bare stop was in a merge context needs the session record,
 * so only `heldBorderline`, which starts from the gate's own hold, passes `bare`.
 */
function readerSentences(text, bare) {
  if (isBorderlineMessage(text)) return revocations(text).borderline;
  return bare ? bareStop(text) : [];
}

/** Every reader sentence of one typed message as an item: [{ key, event, at, sentence, prs }]. */
function itemsOf(m, bare = false) {
  // The gate reads an answer through `answerStop`, which names no borderline sentence (#4211's known gap).
  if (!m || m.typed === false) return [];
  return readerSentences(m.text, bare).map((sentence, n) => ({ key: `${m.event}/${n}`, event: m.event, at: m.at, sentence, prs: [] }));
}

/** Every borderline sentence in the owner's typed messages (an audit; it names no PR). */
export const borderlineOf = (messages) => messages.flatMap(itemsOf);

/**
 * The borderline sentences that hold the PRs named, and the sentences of a bare stop the gate held
 * outside a merge context. `heldOn(rows, pr)` is the sentence the gate refuses #pr on, or ''. The gate names only a message's first borderline sentence, so the item list
 * takes EVERY borderline sentence of the newest typed message that says it: a PR reads as talk only
 * when all of them do (checker, 2026-12-14).
 */
export function heldBorderline(messages, rows, prs, heldOn) {
  const out = new Map();
  for (const pr of prs) {
    const sentence = heldOn(rows, pr);
    if (!sentence) continue;
    const m = messages.findLast((x) => x.typed !== false && readerSentences(x.text, true).includes(sentence));
    for (const item of itemsOf(m, true)) {
      if (!out.has(item.key)) out.set(item.key, item);
      out.get(item.key).prs.push(pr);
    }
  }
  return [...out.values()];
}

const sameItem = (a, b) => a.event === b.event && a.sentence === b.sentence;
/** The recorded verdict for an item under the current rubric, or undefined. */
export const verdictOf = (ledger, item) => ledger.findLast((e) => e.kind === 'verdict' && e.rubric === RUBRIC_ID && sameItem(e, item));
/** The owner's recorded answer for an item, or undefined. */
export const answerOf = (ledger, item) => ledger.findLast((e) => e.kind === 'answer' && e.key === item.key && e.sentence === item.sentence);
/** The row that records the owner was asked about an item, or undefined. */
export const askedRow = (ledger, key) => ledger.find((e) => e.kind === 'asked' && e.key === key);
/** Whether the owner was already asked about an item. */
export const askedOf = (ledger, item) => Boolean(askedRow(ledger, item.key));

/**
 * What the command center does for each item, given the ledger: { item, verdict, step }.
 *   - answered: the owner's answer stands (`answer`: stop or talk); the AI is not asked again.
 *   - judge: no verdict yet under this rubric; the caller judges it and records it.
 *   - stop / talk: the recorded verdict's action.
 *   - ask: put it to the owner, once; `waiting` once asked.
 */
export function plan(items, ledger) {
  return items.map((item) => {
    const a = answerOf(ledger, item);
    if (a) return { item, step: 'answered', answer: a.label };
    const v = verdictOf(ledger, item);
    // Asked once, never judged (no spend, or the cap): it waits on the owner and is not judged or asked again.
    if (!v) return { item, step: askedOf(ledger, item) ? 'waiting' : 'judge' };
    if (v.action === 'ask') return { item, verdict: v, step: askedOf(ledger, item) ? 'waiting' : 'ask' };
    return { item, verdict: v, step: v.action };
  });
}

/**
 * One reading per PR from its items' steps. Fail-safe: any stop makes it STOP; any sentence not yet
 * read as talk (ask, waiting, or never judged) makes it ASK; only when every one is talk is it TALK.
 */
export function prReading(steps, pr) {
  const mine = steps.filter((s) => s.item.prs.includes(pr));
  const read = (s) => (s.step === 'answered' ? s.answer : s.step);
  if (!mine.length) return 'none';
  if (mine.some((s) => read(s) === 'stop')) return 'STOP';
  if (mine.every((s) => read(s) === 'talk')) return 'TALK';
  return 'ASK';
}

/** A ledger row for a verdict. `now` is an ISO time. */
export const verdictRow = (item, v, now) => ({ kind: 'verdict', key: item.key, event: item.event, sentence: item.sentence, rubric: RUBRIC_ID, ...v, recordedAt: now });

/**
 * Replay: recompute each recorded verdict's action from its verdict and confidence under today's
 * thresholds. Returns the rows whose action would change; none means the log replays exactly.
 */
export function replay(ledger) {
  return ledger.filter((e) => e.kind === 'verdict').filter((e) => {
    const parsed = ['stop', 'talk', 'unsure'].includes(e.verdict) ? { verdict: e.verdict, confidence: e.confidence } : null;
    return decide(parsed) !== e.action;
  });
}

/** The owner's answer joins the golden set: the borderline row of that event with that sentence takes the label. */
export function labelGolden(golden, event, sentence, label) {
  return golden.map((r) => (r.event === event && r.sentence === sentence && r.rule === 'borderline' ? { ...r, label, by: 'owner' } : r));
}

/** The one question for an ASK, in plain words (the command center asks it with AskUserQuestion). */
export const askText = (item) => `You wrote "${item.sentence}". Did you mean it as a stop on merges?`;

export const readLedger = (file = LEDGER_FILE) => readJsonl(file);
/** Append, never rewrite: a crash or a second run cannot lose rows already written. */
export function appendLedger(rows, file = LEDGER_FILE) {
  if (!rows.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
}
