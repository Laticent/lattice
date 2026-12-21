/**
 * Cabina approval core, part 1: what a person's words say about a merge. PURE: text in, sets out; no
 * platform, no clock, no file. Lifted unchanged from the merge gate that first ran these rules; the rules
 * and their history are in that gate's entry header.
 *
 * Exports: namedPrs (the PRs a message approves), groupApprovals (`merge all`, `ship them`, by level),
 * revocations (what a message takes back), stopClass and hasClearStop (how a stop sentence reads), bareStop and
 * mergeTalk and opensWithStop (a stop that names nothing, talk about merging, a message that opens with a stop), answerStop (what an answer to a question takes back),
 * splitAnswer (an answer's picks and its typed rest), isAfkWord and
 * isBackWord with sentencesOf (the afk window's words), MERGE_WORD, REVERT_WORD and PR_NUMBERS.
 */

/**
 * `merge #N`, `merge N`, `merge PR #N`, `merge: #N`, `merge #N, #M and N`, and the typo `merger`. A
 * PR number has three or more digits and is not part of a date (`merge 2026-12-05` names nothing). A stray
 * "#" between numbers on the same line is a typo, not the end of the list (`merge #N #M # #K`;
 * owner, 2026-12-12); a line break ends it, so a heading on the next line names nothing (checker).
 */
const PR = String.raw`#?\d{3,}(?![\d-])`;
/** A PR in a list: a stray "#" may sit before one that has its own "#" (`# #K`), never before a bare count (`# 120`). */
const LIST_PR = String.raw`(?:(?:#+[^\S\n]+)+#\d{3,}(?![\d-])|${PR})`;
/** The verbs that approve: merge (and the typo `merger`), ship, land. */
const VERB = String.raw`\b(?:merg(?:er?)?|ship|land)\b`;
/** `revert #N`: the owner's word to undo a merged PR (owner, 2026-12-06, Workflow 1.0). */
export const REVERT_WORD = new RegExp(String.raw`\brevert(?:\s*:)?\s*(?:PRs?\s*)?(${LIST_PR}(?:(?:[^\S\n]*,[^\S\n]*|[^\S\n]+and[^\S\n]+|[^\S\n]*&[^\S\n]*|[^\S\n]+)${LIST_PR})*)`, 'gi');
export const MERGE_WORD = new RegExp(String.raw`${VERB}(?:\s*:)?\s*(?:PRs?\s*)?(${LIST_PR}(?:(?:[^\S\n]*,[^\S\n]*|[^\S\n]+and[^\S\n]+|[^\S\n]*&[^\S\n]*|[^\S\n]+)${LIST_PR})*)`, 'gi');
/**
 * Words that hold a `merge #N` when they come before it in the same sentence: a negation or a stop
 * ("don't", "not", "never", "stop", "hold", "cancel", "can't", "won't", "shouldn't", "wait") or a
 * condition ("if", "once", "after", "before", "until", "when", "unless").
 */
const HOLD_BEFORE = /\b(?:do\s*n[o']?t|don'?t|dont|not|no|never|stop|hold|cancel|wait|can'?t|cannot|won'?t|wouldn'?t|shouldn'?t|mustn'?t|if|once|after|before|until|when|unless)\b/i;
/** A condition after it in the same sentence: "merge #N once CI is green" waits for something. */
const HOLD_AFTER = /\b(?:if|once|after|before|until|when|unless)\b/i;
/**
 * A delay or a maybe in the same clause after it (owner, 2026-12-06, Workflow 1.0): "merge #N later",
 * "merge #N tomorrow", "merge #N maybe", "merge #N jk". Only up to the next comma or dash, so "merge #N,
 * it fixes the broken export" still approves. A stop later in the message is not a hedge: the 2026-12-05
 * rule keeps it a stop that takes back only what it names.
 */
const HEDGE_AFTER = /\b(?:later|tomorrow|tonight|next\s+(?:week|month|time)|eventually|someday|maybe|probably|perhaps|hmm+|jk|kidding)\b/i;
/** A maybe in the same clause before it: "maybe merge #N", "I'd merge #N", "the bot said merge #N". */
const HEDGE_BEFORE = /\b(?:maybe|probably|perhaps|could|would|might|i'?d|we'?d|said|says)\b/i;
/** The clause around the word: text after the last comma or dash before it, or up to the first one after it. */
const CLAUSE_BREAK = /[,;:\u2013\u2014]|\s-\s/;
const clauseBefore = (t) => t.split(CLAUSE_BREAK).at(-1);
const clauseAfter = (t) => t.split(CLAUSE_BREAK)[0];
/** `revert #N` stands alone: only lead words before it, and after it nothing, an explanation after a comma or dash, or please/now. */
const REVERT_LEAD = /^\s*(?:(?:ok(?:ay)?|yes|yep|please|pls|go\s+ahead(?:\s+and)?|now|then|so)[\s,]+)*$/i;
const REVERT_TAIL = /^\s*(?:(?:please|pls|now|asap|thanks)\b[\s!.]*)*(?:$|[,;:\u2013\u2014]|\s-\s|-\s)/i;
const CARVE_OUT = /\b(?:but\s+not|but|except|not|skip(?:ping)?)\s+(?:#?\d{3,}(?![\d-])[\s,]*(?:and\s+|&\s*)?)+/gi;
/** A sentence that opens like a question approves nothing, "?" or not ("why did you merge #N"). */
const QUESTION_START = /^\s*(?:why|did|do|does|should|shall|can|could|would|will|is|are|was|were|have|has|how|what|who)\b/i;
/** The end of a sentence: . ! ? followed by a space or the end, or a line break ("v2.1" and "x.md" are not ends). */
const SENTENCE_END = /[.!?](?=\s|$)|\n/g;

/** Text as typed: compatibility forms folded, invisible format marks removed, smart quotes made plain. */
const clean = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[‘’‛′ʼ]/g, "'")
    .replace(/[“”‟″]/g, '"');

/**
 * Text the owner quoted rather than said: a code block, a `backtick` span, a "double-quoted" span or a
 * `>` quote line. A pasted card that reads "reply `merge #N`" approves nothing.
 */
const unquoted = (t) =>
  t
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"\n]*"/g, ' ')
    .replace(/^\s*>.*$/gm, ' ');

/** The PRs one message approves (`word` picks the verb: merge, or revert). PURE. */
export function namedPrs(text, word = MERGE_WORD) {
  const t = unquoted(clean(text));
  const ends = [...t.matchAll(SENTENCE_END)].map((m) => m.index);
  const prs = new Set();
  for (const m of t.matchAll(new RegExp(word.source, word.flags))) {
    const start = Math.max(-1, ...ends.filter((e) => e < m.index)) + 1;
    const stop = ends.find((e) => e >= m.index + m[0].length) ?? t.length;
    const before = t.slice(start, m.index);
    const after = t.slice(m.index + m[0].length, stop).replace(CARVE_OUT, ' ');
    if (HOLD_BEFORE.test(before) || HOLD_AFTER.test(after) || QUESTION_START.test(before)) continue;
    if (HEDGE_BEFORE.test(clauseBefore(before)) || HEDGE_AFTER.test(clauseAfter(after)) || /\bthe\s*$/i.test(before)) continue;
    if (word === REVERT_WORD && !(REVERT_LEAD.test(before) && REVERT_TAIL.test(t.slice(m.index + m[0].length, stop)))) continue;
    if (t[stop] === '?') continue;
    for (const n of m[1].match(/\d+/g)) prs.add(Number(n));
  }
  return prs;
}

/**
 * The group approvals in one message: `merge all`, `ship them`, `merge everything`, `ship it` (the one PR
 * of the latest merge question), and a card-level filter (`merge all very high`, `ship the high ones`,
 * `merge only high`). Each is { one, levels, except }: `levels` is null (every level) or the card levels
 * it covers ("very high" is VERY HIGH only; "high" is HIGH and VERY HIGH; "only high" is HIGH only);
 * `except` lists PRs carved out ("ship all except #M"). The same holds as `namedPrs` apply. PURE.
 */
/**
 * A bare reply with no verb, as the whole message: `all`, `all of them`, `everything`, `yes all`,
 * `all very high`, `very high`, `all high`, `high`, `only high`. A verbless word counts only as the
 * whole message, since "all" and "high" are everyday words.
 */
const BARE = /^\s*(?:(?:yes|ok|okay|sure|go)[\s,!]+)?(?:(all|everything)(?:\s+of\s+them)?(?:\s+(very\s+high|high)(?:\s+(?:ones|prs|cards))?)?|(?:the\s+)?(very\s+high|high)(?:\s+(?:ones|prs|cards))?|(only\s+high|high\s+only))\s*[.!]*\s*$/i;
const LEVEL_WORD = String.raw`(very\s+high|high)`;
const GROUP_LEAD = String.raw`(?:(?:ok(?:ay)?|yes|yep|sure|great|good|please|go\s+ahead(?:\s+and)?|then|so|now|alright)[\s,!]*)*`;
/**
 * One sentence of a group approval: [lead] VERB OBJECT [only] [, except …] [please|now|thanks]. OBJECT is
 * `it`, or all/them/everything/these/those/'em/the lot [of them] [very high|high [ones]], or [the|all
 * [the]] very high|high [ones|prs|cards], or only [the] high [ones]. Groups: 1 it · 2 a level after
 * "all" · 3 a level alone · 4 only-high · 5 a trailing "only" · 6 the carve-out.
 */
const GROUP_SENTENCE = new RegExp(
  String.raw`^\s*${GROUP_LEAD}\b(?:merg(?:er?)?|ship|land)\s+(?:(it)|(?:them|all|everything|these|those|'?em|the\s+lot)(?:\s+of\s+them)?(?:\s+all)?(?:\s+(?:the\s+)?${LEVEL_WORD}(?:\s+(?:ones|prs|cards))?)?|(?:the\s+|all\s+(?:the\s+)?)?${LEVEL_WORD}(?:\s+(?:ones|prs|cards))?|only\s+(?:the\s+)?(high)(?:\s+(?:ones|prs|cards))?)(\s+only)?(?:\s*,?\s*(?:except|but(?:\s+not)?|excluding|apart\s+from|skip(?:ping)?|without|other\s+than|besides|not)\s+([^.!?]+?))?(?:\s*,?\s*(?:please|now|then|thanks|too))*\s*[.!]*\s*$`,
  'i',
);

export function groupApprovals(text) {
  const t = unquoted(clean(text));
  const out = [];
  const bare = BARE.exec(t);
  if (bare) {
    const lvl = (bare[2] || bare[3] || '').toLowerCase().replace(/\s+/, ' ');
    const levels = bare[4] ? ['HIGH'] : lvl === 'very high' ? ['VERY HIGH'] : lvl === 'high' ? ['HIGH', 'VERY HIGH'] : null;
    out.push({ one: false, levels, except: [], exceptLevels: [], bare: true });
    return out;
  }
  // Strict grammar, one sentence at a time (checker, 2026-12-05: "the merge risk is very high" and "we
  // ship them weekly" approved PRs). The verb opens the sentence (after "ok", "yes", "go ahead"…) and
  // only a fixed object may follow; anything else is ordinary speech and approves nothing.
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  for (let i = 0; i + 1 < ends.length; i++) {
    const g = GROUP_SENTENCE.exec(t.slice(ends[i] + 1, ends[i + 1]));
    if (!g || t[ends[i + 1]] === '?') continue;
    const [, it, lvlAfter, lvlAlone, onlyHigh, onlyTail, carve] = g;
    const lvl = String(lvlAfter || lvlAlone || '').toLowerCase().replace(/\s+/, ' ');
    const levels = onlyHigh || (lvl === 'high' && onlyTail) ? ['HIGH'] : lvl === 'very high' ? ['VERY HIGH'] : lvl === 'high' ? ['HIGH', 'VERY HIGH'] : null;
    const except = carve ? PR_NUMBERS(carve) : [];
    const exceptLevels = carve ? [...carve.matchAll(/\b(very\s+high|high|medium|low)\b/gi)].map((m) => m[1].toUpperCase().replace(/\s+/, ' ')) : [];
    // A carve-out that names neither a PR nor a level is not understood: approve nothing.
    if (carve && !except.length && !exceptLevels.length) continue;
    out.push({ one: Boolean(it), levels, except, exceptLevels, bare: false });
  }
  return out;
}

/** A word that stops a merge: "stop", "hold", "don't", "cancel", "wait", "pause", "halt", "abort", "freeze", "not", "never". */
const STOP_WORD = /\b(?:do\s*n[o']?t|don'?t|dont|stop|hold|cancel|wait|pause|halt|abort|freeze|never|not)\b/i;
/**
 * A message that opens with a stop: "stop", "not yet", "no wait", "hang on", "hold up", "cancel that",
 * "scratch that", "nvm", "stop, I need to look first". When the message approves nothing, it stops
 * every approval before it.
 */
const OPENS_WITH_STOP = /^\s*(?:(?:actually|ok|okay|please|wait|no)[\s,!.]+)?(?:stop|hold|wait|pause|halt|abort|freeze|cancel|no|nope|nah|not\s+yet|don'?t|do\s+not|hang\s+on|hold\s+(?:up|on|off|it|everything|all)|scratch\s+that|never\s*mind|nvm)\b/i;
/**
 * A "don't" is talk, not a stop, only when its next word is a talk verb and its sentence never talks
 * about merging (owner, 2026-12-20: the pick "Merge-gate \"don't\" bug"): "don't forget to update the
 * docs", "don't worry about it", "tests that don't need the toast". A sentence that says "yet",
 * "today", "until" or "close it" holds too ("don't bother, I'll close it"). Every other "don't" reads as
 * before, a stop: "don't", "don't merge", "don't push it through", "don't know yet", "don't like it",
 * "don't forget: no merging until the docs are in". The list is short on purpose; a verb missing from
 * it holds.
 */
const NEGATION = /^(?:do\s*n[o']?t|don'?t|dont)$/i;
const TALK_AFTER_DONT = /^\s+(?:forget|worry|bother|mind|care|understand|need|come|stress|panic|sweat|hesitate|mean|blame|apologi[sz]e|overthink|fret|settle|give\s+me)\b/i;
/**
 * A word that makes a sentence a hold whatever verb follows its "don't": "don't bother, I'll close it",
 * "don't need it yet". Not "now", "later" or a bare "close": "don't forget to close the issue" is talk.
 */
const HOLD_IN_SENTENCE = /\b(?:yet|today|tonight|until|till|anymore|close\s+(?:it|this|that|them|the\s+pr))\b/i;
/**
 * Talk about merging: a merge verb in any form, the queue, arming, a revert, `afk`, or a PR number. A stop
 * in a message that says any of these is about a merge by its own words ("stop the merge", "hold, #N
 * broke main"), so it is never a bare stop (owner, 2026-12-18, event a062120f).
 */
const MERGE_TALK = /\b(?:merg\w*|ship(?:s|ped|ping)?|land(?:s|ed|ing)?|queue[ds]?|arm(?:s|ed|ing)?|revert\w*|afk)\b|#?\d{3,}(?![\d-])/i;
/** Whether the stop word `word`, followed by `after`, is a "don't" about something else (talk). PURE. */
const talkDont = (word, after) => {
  if (!NEGATION.test(word) || !TALK_AFTER_DONT.test(after)) return false;
  const sentence = after.split(/[.!?\n]/)[0];
  return !MERGE_TALK.test(sentence) && !HOLD_IN_SENTENCE.test(sentence);
};
/** Where the first stop word (`re`) in `s` sits, a talk "don't" left out; -1 when there is none. PURE. */
function stopAt(re, s) {
  for (const m of s.matchAll(new RegExp(re.source, 'gi'))) if (!talkDont(m[0], s.slice(m.index + m[0].length))) return m.index;
  return -1;
}
/** An opening "don't" after a lead that is not itself a stop ("please don't…", "ok, don't…"). */
const OPENS_WITH_DONT = /^\s*(?:(?:actually|ok|okay|please)[\s,!.]+)?(do\s*n[o']?t|don'?t|dont)\b/i;
/** Whether a message opens with a stop: `OPENS_WITH_STOP`, less an opening talk "don't". PURE. */
function opensWith(t) {
  if (!OPENS_WITH_STOP.test(t)) return false;
  const d = OPENS_WITH_DONT.exec(t);
  return !d || !talkDont(d[1], t.slice(d[0].length));
}
/** "stop all merges", "hold everything", "don't merge anything": every approval, whatever PR it also names. */
const STOP_ALL = /\b(?:all|everything|anything|every\s+merge)\b/i;
/** "… except #N" / "… but #N": PRs a stop leaves approved. */
const KEEP = /\b(?:except|but|other\s+than|besides|apart\s+from)\b([^.!?\n]*)/i;
export const PR_NUMBERS = (s) => [...s.matchAll(/#?(\d{3,})(?![\d-])/g)].map((m) => Number(m[1]));

/**
 * What one message takes back (owner, 2026-12-05: "i want to be able to say don't merge or stop the
 * merge. there should be permutations too"): { all, group, prs, keep }. `all`: every approval given
 * before it ("stop", "not yet", "hold everything", "stop all merges except #N", "stop the merge");
 * `group`: the latest merge question's PRs ("don't merge them"; with no question it falls back to
 * all); `prs`: the PRs it names after the stop word ("don't merge #N", "hold #N", "cancel #N", "not #N");
 * `keep`: PRs an `all` leaves approved ("except #N"). Questions count: a stop errs toward holding. PURE.
 */
/** A group word: "them", "these", "those", "'em". */
const GROUP = /\b(?:them|these|those|'?em)\b/i;

export function revocations(text) {
  const t = unquoted(clean(text));
  const out = { all: false, group: false, prs: new Set(), keep: new Set() };
  // An opening stop whose first clause names no PR ("stop merging, #M broke main") stops everything;
  // "stop #N" names what it stops.
  const firstClause = t.split(/[,;:.!?\n]/)[0];
  if (opensWith(t) && !GROUP.test(firstClause) && !PR_NUMBERS(firstClause).length && !namedPrs(t).size && !groupApprovals(t).length) {
    out.all = true;
    const keep = KEEP.exec(t);
    if (keep) for (const n of PR_NUMBERS(keep[1])) out.keep.add(n);
  }
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  for (let i = 0; i + 1 < ends.length; i++) {
    const sentence = t.slice(ends[i] + 1, ends[i + 1]);
    const at = stopAt(STOP_WORD, sentence);
    if (at < 0) continue;
    // Only what follows the stop word: "merge #N, it does not touch the engine" stops nothing.
    const rest = sentence.slice(at);
    const keep = KEEP.exec(rest);
    const scope = keep ? rest.slice(0, keep.index) : rest;
    const nums = PR_NUMBERS(scope);
    const verb = new RegExp(VERB, 'i').test(scope) || /\b(?:merging|shipping|landing)\b/i.test(scope);
    if (GROUP.test(scope) && !nums.length) out.group = true;
    else if (STOP_ALL.test(scope) && (verb || nums.length || /\b(?:all|everything)\b/i.test(scope))) {
      out.all = true;
      if (keep) for (const n of PR_NUMBERS(keep[1])) out.keep.add(n);
    } else if (nums.length) for (const n of nums) out.prs.add(n);
    else if (verb) out.all = true;
  }
  // A message that approves nothing is read more widely (checker, 2026-12-05): any sentence with a clear
  // stop stops the PRs it names wherever they sit ("#M is not ready", "3811 - stop"), or everything
  // when it names none ("looks good. wait.", "thanks! not yet though", "I said stop", "let's hold off");
  // "skip / drop / leave / exclude #N" stops #N.
  if (!namedPrs(t).size && !groupApprovals(t).length) {
    for (let i = 0; i + 1 < ends.length; i++) {
      const sentence = t.slice(ends[i] + 1, ends[i + 1]);
      const strong = stopAt(CLEAR_STOP, sentence) >= 0;
      const nums = PR_NUMBERS(sentence);
      if (nums.length && (strong || /\b(?:skip|drop|leave|exclude|pull)\b/i.test(sentence))) {
        const keep = KEEP.exec(sentence);
        const kept = new Set(keep ? PR_NUMBERS(keep[1]) : []);
        if (STOP_ALL.test(keep ? sentence.slice(0, keep.index) : sentence)) {
          out.all = true;
          for (const n of kept) out.keep.add(n);
        } else for (const n of nums) if (!kept.has(n)) out.prs.add(n);
      } else if (strong) {
        wideStop(out, sentence);
      }
    }
  }
  readAsks(out, t, ends);
  return out;
}

/**
 * The asks in a message, after its stops are read: "I said no merges" (a plain stop of every merge), a
 * borderline stop (`stopClass`) and an unclear stop (`UNCLEAR_STOP`). Each holds only when nothing else
 * in the message stops, and neither cancels the other. Sets them on `out`, in place. PURE.
 */
function readAsks(out, t, ends) {
  // "I said no merges", "no more merging": a stop of every merge, whatever else the message says.
  for (let i = 0; i + 1 < ends.length; i++) if (NO_MERGES.test(t.slice(ends[i] + 1, ends[i + 1]))) out.all = true;
  // An unclear stop holds and is put to the owner at once, whatever else the message approves. When
  // something else in the message stops, that stop keeps its own reach and nothing is asked.
  const unclear = [];
  let unclearGroup = false;
  for (let i = 0; i + 1 < ends.length; i++) {
    const sentence = t.slice(ends[i] + 1, ends[i + 1]);
    if (!UNCLEAR_STOP.test(sentence)) continue;
    unclear.push(sentence.trim());
    if (GROUP.test(sentence)) unclearGroup = true;
  }
  // Neither kind of ask cancels the other: each one's residue check leaves both out.
  const borderline = out.borderline || [];
  if (out.borderline) keepBorderlineIfAlone(out, t, unclear);
  if (unclear.length && !stopsBeside(t, [...unclear, ...borderline])) {
    out.unclear = unclear;
    if (unclearGroup) out.group = true;
    else out.all = true;
  }
}

/**
 * An unclear stop: words that may stop a merge or may be talk, which the owner wants asked about at once
 * (owner, 2026-12-21, event 4808e17c: "we should use to the question tool to ask for immediate
 * clarification"). "I said no", "I said no to that" and "don't need it" ("#4405? don't need it", "don't need it, merge
 * 4410"). Someone else's no ("the linter said no") is talk. A message is unclear only when nothing else in it
 * stops; then the other stop keeps its own reach ("hold #N. I said no" holds #N only).
 * It holds like a stop and names its sentence in `unclear`, so the gate refuses with "ask the owner now"
 * and the command center asks the owner in a question, never the reader. PURE.
 */
const UNCLEAR_STOP = /\b(?:do\s*n[o']?t|don'?t|dont)\s+need\s+(?:it|this|that|them|these|those|'?em)(?:\s+(?:one|ones|anymore|now))?\s*(?:$|[,;:!?\n—–-])|\bi\s+said\s*:?\s+no(?:\s+to\s+(?:it|them|(?:this|that)(?:\s+one)?))?\s*(?:$|[,;:!?\n—–-])/i;
/** Whether `text` stops anything once its unclear `sentences` are taken out. PURE. */
function stopsBeside(text, sentences) {
  let rest = text;
  for (const u of sentences) rest = rest.replace(u, ' ');
  const r = revocations(rest);
  return r.all || r.group || r.prs.size > 0;
}
/** "I said no merges", "no more merging today": a plain stop of every merge. */
const NO_MERGES = /^\s*(?:(?:i\s+)?said\s*:?\s+)?no\s+(?:more\s+)?merg(?:es|ing)\b/i;

/**
 * How a clear stop in a sentence that names no PR reads: 'stop', 'talk' or 'borderline' (owner's pick A,
 * 2026-12-14, then "anything borderline gets put to me for clarification"). PURE and deterministic.
 *   - talk: every stop word in it is used as a NAME: after "called", "labeled" or "word"; before
 *     "button", "option", "label" or "key" ("the stop button"); or "say X or Y" ("say cancel or apply").
 *   - borderline: a stop word after "and/or/say" with "might/could/would/makes/or" after it ("save and
 *     cancel might make sense", "ok and stop would be good", "pr looks good and stop could be smart").
 *     Talk or a real stop, the words cannot tell: it holds like a stop, and the owner is asked.
 *   - stop: anything else. A sentence takes its strongest reading: one real stop makes it a stop.
 */
const STOP_NAMED_BEFORE = /\b(?:called|labeled|labelled|word)\s+$/i;
const STOP_NAMED_NOUN = /^\s+(?:buttons?|options?|labels?|keys?)\b/i;
const STOP_LISTED_BEFORE = /\b(?:and|or|say|says)\s+$/i;
const STOP_LISTED_AFTER = /^\s+(?:might|could|would|makes?|or)\b/i;
export function stopClass(sentence) {
  const re = new RegExp(CLEAR_STOP.source, 'gi');
  let worst = 'talk';
  for (const m of sentence.matchAll(re)) {
    const before = sentence.slice(0, m.index);
    const after = sentence.slice(m.index + m[0].length);
    if (talkDont(m[0], after)) continue;
    if (STOP_NAMED_BEFORE.test(before) || STOP_NAMED_NOUN.test(after)) continue;
    if (STOP_LISTED_BEFORE.test(before) && STOP_LISTED_AFTER.test(after)) {
      // "say cancel or apply" names two choices; every other listed shape may be a real stop, so ask.
      if (/\bsays?\s+$/i.test(before) && /^\s+or\b/i.test(after)) continue;
      worst = 'borderline';
      continue;
    }
    return 'stop';
  }
  return worst;
}

/**
 * The wide read's verdict on one clear-stop sentence that names no PR: talk holds nothing; a borderline
 * stop holds like a stop (fail safe) and is named in `out.borderline` so the owner is asked.
 */
function wideStop(out, sentence) {
  const how = stopClass(sentence);
  if (how === 'talk') return;
  if (how === 'borderline') out.borderline = [...(out.borderline || []), sentence.trim()];
  if (GROUP.test(sentence)) out.group = true;
  else out.all = true;
}

/** A message is borderline only when nothing else in it stops: with those sentences out, it holds nothing. */
function keepBorderlineIfAlone(out, text, unclear = []) {
  if (stopsBeside(text, [...out.borderline, ...unclear])) delete out.borderline;
}

/** Whether a message opens with a stop (`OPENS_WITH_STOP`: "stop!", "hold on", "wait, …"), quoted text left out. PURE. */
export const opensWithStop = (text) => opensWith(unquoted(clean(text)));
/** Whether a text talks about merging (MERGE_TALK), quoted text left out. PURE. */
export const mergeTalk = (text) => MERGE_TALK.test(unquoted(clean(text)));

/**
 * The sentences of a bare stop, or [] (owner, 2026-12-18, event a062120f-1c6d-4772-9296-4818dddedd8b:
 * "A: merge context + reader"). A bare stop is a typed message that stops every merge (`revocations`
 * reads `all`) while it names no PR, no group, no PR to keep and nothing about merging ("stop", "hold on,
 * fix the hold gate", "looks good. wait."). It counts as a stop only in a merge context, which the
 * approval core decides from the session record; outside one, these sentences go to the AI reader.
 * A borderline message is already the reader's, so it is never bare. PURE.
 */
export function bareStop(text) {
  const t = unquoted(clean(text));
  const r = revocations(text);
  if (!r.all || r.group || r.prs.size || r.keep.size || r.borderline || r.unclear || MERGE_TALK.test(t)) return [];
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  const sentences = [];
  for (let i = 0; i + 1 < ends.length; i++) {
    const s = t.slice(ends[i] + 1, ends[i + 1]).trim();
    if (s && (stopAt(CLEAR_STOP, s) >= 0 || opensWith(s) || stopAt(STOP_WORD, s) >= 0)) sentences.push(s);
  }
  return sentences.length ? sentences : [t.trim()];
}

/** A clear stop anywhere in a sentence (not a bare "not" or "no", which ordinary speech is full of). */
const CLEAR_STOP = /\b(?:stop|hold|wait|pause|halt|cancel|abort|freeze|not\s+(?:yet|ready|now)|hang\s+on|scratch\s+that|nvm|never\s*mind|don'?t|do\s+not)\b/i;
/** Whether a sentence holds a clear stop word at all (`stopClass` then says how it reads). PURE. */
export const hasClearStop = (sentence) => stopAt(CLEAR_STOP, String(sentence)) >= 0;

/**
 * What an answer to a question stops, as `revocations` shapes it: { all, group, prs, keep } (owner,
 * 2026-12-12, event 50f93592: "the goal is to stop only the prs i say hold. everything else have their own
 * answer ... the question too provides you all the answers i have"). Only a merge pick merges: any other
 * answer to a merge question (a merge verb and a `#N` in its text, header or options) holds that
 * question's PRs (event b1334f9d: "Yes, any non-merge answer holds"). On any question, an answer that says hold
 * (`ANSWER_HOLD` or a deferral, `ANSWER_LATER`, anywhere: "Hold for iPhone check", "Not now", "Yes, hold", "I want to check first, so not
 * yet"; or `ANSWER_NO`, "no" / "don't", when the question is about a merge) stops the PRs its question
 * names (`#N` in the question, its header or its option labels) and any it names itself, less any it
 * keeps ("hold, but merge #M"). It stops every PR when it says so ("hold everything") or when no PR is
 * in sight. Any other answer ("i don't understand", "No, drop it" to a question that is not about a
 * merge) stops only a PR it names next to a stop ("skip #N"). A group word ("don't merge them") also
 * reaches the latest merge question's PRs, as typed. `q` is the question object
 * ({ question, header, options }) or its text alone. PURE.
 */
const ANSWER_HOLD = /\b(?:stop|hold|wait|pause|halt|cancel|abort|freeze|not\s+(?:yet|ready|now|today)|hang\s+on|scratch\s+that|nvm|never\s*mind)\b/i;
/** A deferral is a hold too: "Need to see them first", "let me check first", "after I look". */
const ANSWER_LATER = /\b(?:need|want|have|got|going)\s+to\s+(?:see|check|look|review|test|try|read|verify)\b[^.!?\n]*\bfirst\b|\b(?:let\s+me|i'?ll|i\s+will|i'?d\s+like\s+to)\s+(?:see|check|look|review|test|try|read|verify)\b|\b(?:after|once|when)\s+i\s+(?:see|check|look|review|test|try|read|verify|am\s+back)\b/i;
const ANSWER_NO = /\b(?:no|nope|nah|do\s*n[o']?t|don'?t|dont)\b/i;
/** Words with a stop in them that hold nothing: "don't understand", "don't know", "no idea". */
const NOT_A_HOLD = /\b(?:do\s*n[o']?t|don'?t|dont)\s+(?:understand|know|see|get|follow|care|mind)\b|\bno\s+(?:idea|clue|problem|worries)\b/gi;
/** A hold of every PR: the stop's object is all of them ("hold everything", "stop all merges", "stop the queue"). */
const ANSWER_ALL = /\b(?:stop|hold|wait|pause|halt|cancel|freeze|abort)\s+(?:off\s+)?(?:(?:on|with|for)\s+)?(?:all|everything|anything|every\s+(?:merge|pr)|the\s+(?:whole\s+)?(?:queue|rest|others|lot|train)|merging|merges)\b|\b(?:stop|hold|wait|pause|halt|cancel|freeze|abort)\b[^.!?\n]*\b(?:them\s+all|all\s+of\s+them)\b|\b(?:don'?t|do\s+not)\s+merge\s+(?:anything|any)\b|\bno\s+more\s+(?:merges|merging)\b/i;
/** A question that asks for a merge, in any words: "Merge it?", "Good to go?", "Ready to land?", "OK to proceed?". */
const MERGE_ASK = new RegExp(String.raw`${VERB}|\b(?:go|ready|proceed|ok(?:ay)?\s+to|approve|green[- ]?light|release)\b`, 'i');
/**
 * An answer split into the options it picked and the text typed around them: { picks, rest }. A piece is
 * a pick when it is exactly one of the question's labels, or a label followed by ", " and typed text
 * ("merge #N phone layout, HIGH, hold #M"). PURE.
 */
export function splitAnswer(qo, answer) {
  const labels = (qo?.options || []).map((o) => String(o?.label ?? '').trim()).filter((l) => /^(?:merge|revert)\s+#\d/i.test(l));
  const picks = [];
  const rest = [];
  for (const piece of String(answer).split(/,\s+(?=(?:merge|revert)\b)/i)) {
    const p = piece.trim();
    const label = labels.find((l) => p === l || p.startsWith(`${l}, `));
    if (!label) rest.push(piece);
    else {
      picks.push(label);
      if (p !== label) rest.push(p.slice(label.length + 2));
    }
  }
  return { picks, rest };
}
/** A sentence that asks for a merge: it opens with the verb (after "ok to", "should I"…) and ends in "?". */
const MERGE_QUESTION = /(?:^|[.!?]\s+|\n)\s*(?:(?:so|ok(?:ay)?\s+to|should\s+(?:i|we)|can\s+(?:i|we)|shall\s+(?:i|we))\s+)?(?:merg(?:e|ing)|ship|land)\b[^.!?\n]*\?/i;
export function answerStop(q, answer) {
  // Only a merge pick merges, and a pick's label is a PR title, not the owner's words: hold words in it
  // ("fix the hold gate") hold nothing. Read only what is left once the pick pieces are taken out.
  const qo = typeof q === 'string' ? { question: q } : q || {};
  const split = splitAnswer(qo, answer);
  const a = unquoted(clean(split.rest.join(', ')));
  // Typed "merge #N" that approves (rule 1) is a merge answer too; with a condition or a hedge it is not.
  // A PR the answer approves is never held by it ("merge #N, hold #M" holds only #M).
  // Typed text beside a pick is the owner's own words: when it holds, defers, hedges or sets a condition
  // ("merge #N, after CI", "…, wait for the iPhone check", "…, jk"), the pick does
  // not count and the question's PRs are held (card grader, 2026-12-12).
  // A condition, a hedge or a deferral voids it whatever it names ("…, after #M"); a plain hold voids it
  // only when it names no other PR, since "merge #N, hold #M" holds #M and merges #N.
  const qualified = Boolean(a.trim()) && (HOLD_AFTER.test(a) || HEDGE_AFTER.test(a) || ANSWER_LATER.test(a) || (ANSWER_HOLD.test(a) && !PR_NUMBERS(a).length));
  const pickPrs = qualified ? [] : split.picks.map((l) => Number(/#(\d+)/.exec(l)[1]));
  const approved = new Set([...pickPrs, ...namedPrs(a), ...namedPrs(a, REVERT_WORD)]);
  const picked = approved.size > 0;
  const r = revocations(a);
  const none = { all: false, group: false, prs: new Set(), keep: new Set() };
  const said = unquoted(clean([qo.question, qo.header, ...(qo.options || []).map((o) => o?.label)].filter(Boolean).join('\n')));
  const plain = a.replace(NOT_A_HOLD, ' ');
  // Any other answer to a merge question holds its PRs (owner, 2026-12-12, event b1334f9d: "Yes, any
  // non-merge answer holds"); "None yet" holds too. A merge question offers a "merge #N" option or asks
  // for one ("Merge #K, the release setup?", "#N needs a check. Merge it?"); a side question that
  // only mentions a merge ("Dropping it after the merge breaks saving.") is not one.
  const offers = (qo.options || []).some((o) => /^\s*merge\s+#\d/i.test(String(o?.label || '')));
  const asks = MERGE_QUESTION.test(unquoted(clean(qo.question || '')));
  const mergeQuestion = (offers || asks) && /#\d{3,}(?![\d-])/.test(said);
  const holds = qualified || (mergeQuestion && !picked) || ANSWER_HOLD.test(plain) || ANSWER_LATER.test(plain) || (ANSWER_NO.test(plain) && MERGE_ASK.test(said));
  if (!holds) return { ...none, prs: new Set([...r.prs].filter((n) => !approved.has(n))) };
  const keep = KEEP.exec(a);
  const kept = new Set(keep ? PR_NUMBERS(keep[1]) : []);
  if (ANSWER_ALL.test(keep ? a.slice(0, keep.index) : a)) return { ...none, all: true, prs: r.prs, keep: new Set([...kept, ...approved]) };
  const prs = new Set([...r.prs, ...[...said.matchAll(/#(\d{3,})(?![\d-])/g)].map((m) => Number(m[1]))].filter((n) => !kept.has(n) && !approved.has(n)));
  // "don't merge them" keeps its 2026-12-05 reading: the latest merge question's PRs too (`approvals`).
  return prs.size || kept.size || approved.size || r.group ? { ...none, group: r.group, prs } : { ...none, all: true };
}


/** An afk sentence: "afk", "going afk", "i'm afk now". Typed as its own sentence, never picked. */
const AFK = /^\s*(?:(?:ok(?:ay)?|so|alright|i'?m|i\s+am|going|gonna)[\s,]+)*afk(?:\s+now)?\s*[.!…]*\s*$/i;
/** A sentence that ends afk: "back", "i'm back", "ok back". */
const BACK = /^\s*(?:(?:ok(?:ay)?|hi|hey|so)[\s,]+)*(?:i'?m\s+|im\s+|i\s+am\s+)?back\b/i;
export const isAfkWord = (sentence) => AFK.test(sentence);
export const isBackWord = (sentence) => BACK.test(sentence);
// A "?" stays in the sentence, so "afk?" reads as a question.
export const sentencesOf = (text) => unquoted(clean(text)).split(/[.!](?=\s|$)|\n|\.{2,}|…/);
