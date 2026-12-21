/**
 * Cabina approval core, part 2: whether a person's words approve a merge of one change, at its current
 * head. Lifted unchanged in behavior from the merge gate that first ran these rules; the rules and their
 * history are in that gate's entry header.
 *
 * The core makes no platform call. `createApprovalCore` takes:
 *   runtime      the agent-runtime adapter (the Claude Code adapter documents its interface):
 *                who typed what and when, and which questions the session asked
 *   repo         the one repository the person's words cover
 *   ownerLogins  the accounts a 🚦 card must be posted from
 *   afkNever     path patterns afk never merges, whatever the card says
 *   afkHours     how long an `afk` holds
 * The git host is passed per call (`pushedAt`, `newestCard`; the GitHub adapter), so a test
 * runs every rule against an in-memory double. Approval kinds: a numbered word, a group word, a picked
 * option, `afk`, and `revert`; each passes the same checks (an approval with a later stop is gone; a word
 * binds to the head the person saw, and afk to the head its 🚦 card names).
 */
import { cardField, newestCardOf } from './card-read.mjs';
import { answerStop, bareStop, groupApprovals, isAfkWord, isBackWord, MERGE_WORD, mergeTalk, namedPrs, opensWithStop, REVERT_WORD, revocations, sentencesOf, splitAnswer } from './words.mjs';

/**
 * How long a queued merge may still be waiting in the queue: the queue fails an entry whose checks have
 * not reported in 120 minutes, plus the wait to fill a group and to queue behind one. A bare stop within
 * it, after the arm and with no outright stop since, counts as a stop.
 */
export const ARMED_HOURS = 3;

export function createApprovalCore({ runtime, repo: REPO, ownerLogins, afkNever, afkHours }) {
  /**
   * Every merge question the session asked (the merge-question tool builds them: "Which PRs should merge?",
   * one option per PR reading "merge #N …", its card level in the description), oldest first, as
   * { at, prs: [{ pr, level }] }. Only questions the person really saw and answered (`answeredAsks`). PURE.
   */
  function mergeQuestions(rows) {
    const out = [];
    for (const ask of runtime.answeredAsks(rows)) {
      const prs = [];
      for (const q of ask.questions) {
        if (!/^\s*Which PRs should merge\?/i.test(String(q?.question || ''))) continue;
        for (const o of q.options || []) {
          const n = /^\s*merge\s+#(\d+)\b(?!\s+and\b)/i.exec(String(o?.label || ''));
          if (!n) continue;
          const level = /\bcard\s+(VERY HIGH|HIGH|MEDIUM|LOW)\b/i.exec(String(o.description || ''))?.[1] || /,\s*(VERY HIGH|HIGH|MEDIUM|LOW)\s*$/i.exec(String(o.label))?.[1] || '';
          prs.push({ pr: Number(n[1]), level: level.toUpperCase() });
        }
      }
      if (prs.length) out.push({ at: ask.at, prs });
    }
    return out;
  }

  /** Every text the owner gave in the session, with when: typed turns, queued messages, picked answers. PURE. */
  function ownerTexts(rows) {
    const out = [];
    for (const e of runtime.ownerEvents(rows)) {
      const { at, uuid } = e;
      if (e.kind === 'said') {
        out.push({ text: e.text, at, msgAt: at, typed: true, uuid });
        continue;
      }
      for (const [question, a] of e.answers) {
        // A pick that includes "None yet" merges nothing; only options that START with "merge #N" count
        // (the merge-question tool builds them so), never "Raise #N first, then merge #N".
        const noneYet = /\bNone yet\b/i.test(String(a));
        // A free-text answer is the owner's own words: it can stop a merge, never approve one, and it
        // answers its own question (`answerStop`; owner, 2026-12-12: "Hold for iPhone check" on a question
        // about #N had stopped the "merge #M" picked in the same round).
        const qobj = e.questions?.find((x) => x?.question === question);
        const stop = answerStop(qobj || question, a);
        out.push({ text: String(a), at: Number.NaN, msgAt: at, stopOnly: true, uuid, stop });
        if (noneYet) continue;
        // Merge picks split exactly as before; revert picks are their own entry, so a revert piece never
        // carries a merge word (card grader F2, 2026-12-06).
        const split = splitAnswer(qobj, a);
        const merges = split.rest.join(', ').split(/,\s+(?=merge\b)/i).filter((p) => /^\s*merge\s+#\d/i.test(p));
        const reverts = String(a).split(/,\s+(?=revert\b)/i).filter((p) => /^\s*revert\s+#\d/i.test(p));
        // A piece that is one of the question's labels (`splitAnswer`) is a pick: it approves the PR its label leads
        // with, and the title after it is no hedge ("later builds"). Typed text that reads "merge #N" is read
        // as typed, so "merge #N once CI is green" approves nothing (checker, 2026-12-12).
        const picks = split.picks.filter((l) => /^merge\b/i.test(l));
        const typedMerges = merges;
        if (picks.length) out.push({ text: picks.join('\n'), at: e.askedAt, msgAt: at, kind: 'merge', uuid, picks: new Set(picks.map((p) => Number(/#(\d+)/.exec(p)[1]))) });
        if (typedMerges.length) out.push({ text: typedMerges.join('\n'), at: e.askedAt, msgAt: at, kind: 'merge', uuid });
        if (reverts.length) out.push({ text: reverts.join('\n'), at: e.askedAt, msgAt: at, kind: 'revert', uuid });
      }
    }
    readBareStops(rows, out);
    return out;
  }

  /**
   * A typed stop that names no PR (`bareStop`) counts only in a merge context (owner, 2026-12-18, event
   * a062120f-1c6d-4772-9296-4818dddedd8b: "A: merge context + reader"). Outside one it goes to the AI
   * reader for borderline stop words: it holds like a borderline stop and names its sentences (`stop.borderline`), so the gate and
   * arm-batch refuse with "ask the owner" and the command center runs `borderline.mjs read`. The gate never
   * calls the model. Sets `stop` on each such typed text in `texts`, in place. PURE.
   */
  function readBareStops(rows, texts) {
    let seen = null;
    let afk = null;
    // When the owner last stopped every merge outright: an arm before it is no longer live.
    let cleared = Number.NEGATIVE_INFINITY;
    texts.forEach((o, i) => {
      if (o.typed) {
        const bare = bareStop(o.text);
        if (bare.length) {
          // The session's merge work and PR talk, read once per record and only when a bare stop needs it.
          seen ??= typeof runtime.activityTimes === 'function' ? runtime.activityTimes(rows) : null;
          const afkOn = afk !== null && !(o.msgAt - afk >= afkHours * 3_600_000);
          const armed = Boolean(seen?.arm) && armedLive(seen.arm, cleared, o.msgAt);
          if (!armed && !inMergeContext(texts, i, seen, afkOn)) o.stop = { ...revocations(o.text), borderline: bare };
        }
        for (const x of sentencesOf(o.text)) {
          if (isAfkWord(x)) afk = o.msgAt;
          else if (isBackWord(x)) afk = null;
        }
      }
      // A stop of every merge that holds outright (not one held for the reader) clears every arm before it.
      const r = o.stop || (o.typed ? revocations(o.text) : null);
      if (r?.all && !r.borderline && !r.unclear && !(o.msgAt <= cleared)) cleared = o.msgAt;
    });
  }

  /**
   * Whether the session queued a merge (`activityTimes(rows).arm`) that may still be in the queue when
   * the owner speaks at `at`: within ARMED_HOURS before it and after the owner's last outright stop of
   * every merge. The gate holds only new arms, so a bare stop then is a stop, and the command center
   * dequeues (owner, 2026-12-18, raising the card for this rule: "A: make it code"). An arm with no time counts. PURE.
   */
  function armedLive(arms, cleared, at) {
    return arms.some((t) => Number.isNaN(t) || (t > cleared && t <= at && at - t < ARMED_HOURS * 3_600_000));
  }

  /**
   * Whether the typed bare stop `texts[i]` was said in a merge context: what came just before it, since
   * the owner's previous words (typed, queued or an answer; none: the start of the record). The shape
   * measured on 59 real typed owner messages (0 false stops). A merge the session queued that may still
   * be waiting (`armedLive`, checked by the caller) makes it so too. Any one of these makes it so:
   *   - `afk` holds (said, no `back` since, within afkHours): the session merges on its own;
   *   - since the owner's previous words, the session asked a merge question or did merge work
   *     (`runtime.activityTimes(rows).merge`: a question offering or asking "merge #N", arm-batch,
   *     revert.mjs, stop-merges.mjs, `gh pr merge`, a merge tool);
   *   - the owner's previous words approve a merge (`merge #N`, `ship them`, a "merge #N" pick);
   *   - the message OPENS with a stop ("stop!", "hold on", "wait, …") and the owner's previous words or
   *     the session's turn since talk about merging or name a PR (`mergeTalk`, `activityTimes(rows).pr`).
   * A stop word further in ("fix the hold gate", a complaint with "don't" in it) needs one of the first
   * three. A time that does not parse, or a runtime that cannot say, reads as a merge context (fail closed). PURE.
   */
  function inMergeContext(texts, i, seen, afkOn) {
    const at = texts[i].msgAt;
    const from = i > 0 ? texts[i - 1].msgAt : Number.NEGATIVE_INFINITY;
    if (Number.isNaN(at) || Number.isNaN(from) || !seen) return true;
    // A row with no time counts in any window (fail closed).
    const within = (times) => times.some((t) => !(t <= from || t > at));
    if (afkOn || within(seen.merge)) return true;
    // The owner's previous words: every text of that one event (an answer gives a stop text and its picks).
    const last = [];
    for (let k = i - 1; k >= 0 && texts[k].msgAt === from; k--) last.push(texts[k]);
    if (last.some((o) => o.picks || namedPrs(o.text).size || (o.typed && groupApprovals(o.text).length))) return true;
    if (!opensWithStop(texts[i].text)) return false;
    return last.some((o) => mergeTalk(o.text)) || within(seen.pr);
  }

  /**
   * When the owner last approved `pr` (ms; NaN when the row has no time), or null when they never did. A
   * numbered word binds to when it was said; a group word (`ship them`, `merge all very high`) covers the
   * PRs of the latest merge question asked before it, bound to when that question was asked, so to the
   * heads it showed. PURE.
   */
  function approvedAt(rows, pr, kind = 'merge') {
    const times = approvals(rows, pr, kind).map((a) => a.at);
    if (!times.length) return null;
    return times.reduce((latest, at) => (Number.isNaN(latest) || at > latest ? at : latest), Number.NaN);
  }

  /**
   * Every approval of `pr` (a `merge`, or with kind 'revert' a `revert`) the owner gave and has not taken
   * back since, as [{ uuid, at }]: `uuid` is the event the words came in (a typed turn, a queued message, or
   * the answer to a question), `at` what the head is checked against (see approvedAt). PURE.
   */
  /** Whether a stop `r` reaches #pr, given the merge question asked before it (or none). PURE. */
  function stopHits(r, pr, question) {
    const inGroup = r.group && (question ? question.prs.some((x) => x.pr === pr) : true);
    return (r.all && !r.keep.has(pr)) || inGroup || r.prs.has(pr);
  }

  function approvals(rows, pr, kind = 'merge') {
    const questions = mergeQuestions(rows);
    const texts = ownerTexts(rows);
    const latestQuestion = (at) => questions.filter((x) => !(x.at > at)).at(-1);
    // The owner's latest stop that reaches this PR (ms), or -Infinity. A stop with no time stops everything.
    let stopped = Number.NEGATIVE_INFINITY;
    for (const o of texts) {
      if (!o.typed && !o.stopOnly) continue;
      if (!stopHits(o.stop || revocations(o.text), pr, latestQuestion(o.msgAt))) continue;
      if (Number.isNaN(o.msgAt)) stopped = Number.POSITIVE_INFINITY;
      else if (o.msgAt > stopped) stopped = o.msgAt;
    }
    const out = [];
    for (const o of texts) {
      if (o.stopOnly) continue;
      if (o.kind && o.kind !== kind) continue;
      if (stopped > Number.NEGATIVE_INFINITY && !(o.msgAt > stopped)) continue;
      if ((o.picks || namedPrs(o.text, kind === 'revert' ? REVERT_WORD : MERGE_WORD)).has(pr)) out.push({ uuid: o.uuid, at: o.at });
      if (!o.typed || kind === 'revert') continue;
      for (const g of groupApprovals(o.text)) {
        const q = latestQuestion(o.at);
        if (!q) continue;
        // A bare "all" / "high" answers the merge question only when nothing was asked since it.
        if (g.bare && runtime.askedBetween(rows, q.at, o.at)) continue;
        const covered = q.prs.filter((x) => (!g.levels || g.levels.includes(x.level)) && !g.except.includes(x.pr) && !g.exceptLevels.includes(x.level));
        if (g.one && covered.length !== 1) continue;
        if (covered.some((x) => x.pr === pr)) out.push({ uuid: o.uuid, at: q.at });
      }
    }
    return out;
  }

  /**
   * THE decision before a tool arms #pr (owner, 2026-12-06, event 50bf219e): '' when it may, else why not.
   * `words` are the event ids the command center names (`--word`, from `list_events` on its own session).
   *   - kind 'merge': one of `words` is a live `merge` approval of #pr (`approvals`) and #pr's head was pushed
   *     no later than it; or one of `words` is the owner's `afk` while afk holds (`afkSince`) and #pr passes
   *     afk's card and path rules (`afkRefusal`).
   *   - kind 'revert': one of `words` is a live `revert #pr`; the revert PR the tool opens is new, so no
   *     head check applies to #pr.
   * `pushedAt(repo, pr)` and `newestCard(repo, pr)` read the git host and throw when it cannot say. PURE given them.
   */
  function armDecision({ rows, repo = REPO, pr, words, kind = 'merge', pushedAt, newestCard = () => null, now = Date.now() }) {
    if (repo !== REPO) return `the owner's words cover ${REPO} only, not ${repo}`;
    if (!rows) return "this session's record could not be read, so the owner's word cannot be checked";
    const live = approvals(rows, pr, kind);
    const afkNow = kind === 'merge' ? afkEvent(rows, now) : null;
    // Every refusal names the events that would work now, so the command center never guesses an id.
    const found = [...new Set(live.map((a) => a.uuid).filter(Boolean))];
    const hint = [found.length && `the owner's events that ${kind} #${pr} now: ${found.join(', ')}`, afkNow && `the afk that holds now: ${afkNow}`]
      .filter(Boolean)
      .join('; ');
    const withHint = (why) => (hint ? `${why}; ${hint}` : why);
    if (!words?.length) return withHint(`name the owner's word: --word <event id>`);
    const known = runtime.eventIds(rows);
    const missing = words.filter((w) => !known.has(w));
    if (missing.length) return withHint(`${missing.join(', ')} is not in this session's record; pass the event id of the owner's "${kind} #${pr}" from this session`);
    const hits = live.filter((a) => words.includes(a.uuid));
    let why;
    if (hits.length) {
      if (kind === 'revert') return '';
      if (hits.every((a) => Number.isNaN(a.at))) why = `the owner's word for #${pr} has no time in this session's record, so its head cannot be checked; ask again`;
      else {
        let pushed;
        try {
          pushed = pushedAt(repo, pr);
        } catch (err) {
          return `GitHub could not say when #${pr}'s head was pushed (${err.message}), so it is not armed; try again`;
        }
        if (hits.some((a) => pushed <= a.at)) return '';
        why = `#${pr}'s head was pushed after the owner's word; ask once more about the new head`;
      }
    } else {
      why = notApproved(rows, pr, words, kind, withHint);
    }
    // A word on an old head does not block afk on a regraded new one (the regraded-head rule).
    if (afkNow && words.includes(afkNow)) {
      const afk = afkRefusal(repo, pr, rows, newestCard);
      return afk ? `afk does not cover ${afk}` : '';
    }
    return why;
  }

  /**
   * The owner's events that would arm #pr now, for arm-batch's plan: { merge: [uuid…], afk: uuid|null }.
   * The command center copies one into `--word`. PURE given `now`.
   */
  function wordsFor(rows, pr, now = Date.now()) {
    if (!rows) return { merge: [], afk: null };
    return { merge: [...new Set(approvals(rows, pr).map((a) => a.uuid).filter(Boolean))], afk: afkEvent(rows, now) };
  }

  /**
   * The sentence of the owner's latest stop on #pr when that stop was borderline (words.mjs `stopClass`),
   * or ''. A borderline stop holds like any stop; this names it so the owner is asked, not guessed at.
   */
  function borderlineHold(rows, pr) {
    return lastStop(rows, pr)?.borderline?.[0] || '';
  }

  /** The owner's latest stop that reaches #pr (`revocations`' shape), or null. PURE. */
  function lastStop(rows, pr) {
    const questions = mergeQuestions(rows);
    let last = null;
    for (const o of ownerTexts(rows)) {
      if (!o.typed && !o.stopOnly) continue;
      const r = o.stop || revocations(o.text);
      if (stopHits(r, pr, questions.filter((x) => !(x.at > o.msgAt)).at(-1))) last = r;
    }
    return last;
  }

  /**
   * Why #pr is held for the owner to clarify, or '': an unclear stop ("I said no", "don't need it") is
   * asked at once in a question (owner, 2026-12-21, event 4808e17c); a borderline one goes to the reader.
   */
  function heldFor(rows, pr) {
    const last = lastStop(rows, pr);
    if (last?.unclear?.[0]) return `held: unclear stop, ask the owner now: "${last.unclear[0]}"`;
    if (last?.borderline?.[0]) return `held: borderline stop word, ask the owner: "${last.borderline[0]}"`;
    return '';
  }

  /** Why the owner's named words do not approve #pr: a borderline hold names its sentence. */
  function notApproved(rows, pr, words, kind, withHint) {
    // A stop the owner has since overridden with a new word is no hold to ask about: name the live word.
    // A revert is held for an unclear stop too (asked at once); the borderline reader reads merges only.
    const found = !approvals(rows, pr, kind).length ? heldFor(rows, pr) : '';
    const held = kind === 'merge' || found.startsWith('held: unclear') ? found : '';
    if (held) return withHint(held);
    return withHint(`the owner's word ${words.join(', ')} does not ${kind === 'revert' ? 'revert' : 'approve'} #${pr}, or a later stop took it back`);
  }

  /** Why the owner's own word does not cover #pr at its current head, or ''. */
  function wordRefusal(rows, repo, pr, pushedAt) {
    const at = approvedAt(rows, pr);
    if (at === null) {
      const held = heldFor(rows, pr);
      if (held) return held;
      return `the owner has not said "merge #${pr}" in this session, or stopped it since`;
    }
    if (Number.isNaN(at)) return `the owner's "merge #${pr}" has no time in the transcript, so its head cannot be checked; ask again`;
    let pushed;
    try {
      pushed = pushedAt(repo, pr);
    } catch (err) {
      return `GitHub could not say when #${pr}'s head was pushed (${err.message}), so the gate refuses; try again`;
    }
    // NaN (a time GitHub gave that does not parse) refuses too.
    if (!(pushed <= at)) return `#${pr}'s head was pushed after the owner said "merge #${pr}"; ask once more about the new head`;
    return '';
  }

  /** The first changed path afk never merges, or ''. `files` is [{ filename, previous_filename }]. PURE. */
  function afkPathReason(files) {
    for (const f of files || []) {
      for (const path of [f.filename, f.previous_filename].filter(Boolean)) {
        if (afkNever.some((re) => re.test(path))) return path;
      }
    }
    return '';
  }

  /**
   * When the owner's `afk` started (ms), or null when it is not on now. Typed words only (no relays, no
   * picks): sentences are read in order, so "afk ... back" ends it, and any stop that covers everything in
   * the same message wins. It lapses `afkHours` after it was said. PURE given `now`.
   */
  function afkEvent(rows, now) {
    return afkState(rows, now)?.uuid ?? null;
  }

  /** When the owner's `afk` started (ms), or null when it is not on now (see afkEvent). PURE given `now`. */
  function afkSince(rows, now) {
    return afkState(rows, now)?.since ?? null;
  }

  /**
   * The afk that holds now, as { since, uuid }, or null. `uuid` is the event of the row whose own sentence
   * said afk, so two rows with the same timestamp never swap (red team and checker, 2026-12-07). PURE.
   */
  function afkState(rows, now) {
    let state = null;
    for (const o of ownerTexts(rows)) {
      if (!o.typed && !o.stopOnly) continue;
      if (o.typed) {
        for (const x of sentencesOf(o.text)) {
          if (isAfkWord(x)) state = { since: o.msgAt, uuid: o.uuid };
          else if (isBackWord(x)) state = null;
        }
      }
      if ((o.stop || revocations(o.text)).all) state = null;
    }
    if (state === null || Number.isNaN(state.since) || !(now - state.since < afkHours * 3_600_000)) return null;
    return state;
  }

  /**
   * Why afk's card rule does not cover #pr, or ''. The same card rules as the merge-eligibility tool's
   * `reasons` (the gate runs alone, so it cannot import them; a workflow test holds the two to the same answers): the newest comment headed `🚦 Pre-merge — #N`, posted by the
   * owner's account and never edited, reading VERY HIGH, picking MERGE, graded by a checker, and naming the
   * PR's current head. `facts` is { bot, head, comments: [{ body, author, createdAt, updatedAt }] }. PURE.
   */
  function afkCardReason(facts, pr) {
    if (facts.bot) return `#${pr} is a bot's PR, which waits for the owner's word`;
    if (facts.author !== undefined && !ownerLogins.includes(facts.author)) return `#${pr} was opened by ${facts.author}, not the owner's account`;
    const card = newestCardOf(facts.comments, pr);
    if (!card) return `#${pr} has no 🚦 card`;
    if (!ownerLogins.includes(card.author)) return `#${pr}'s newest card was not posted by the owner's account`;
    if (card.updatedAt !== card.createdAt) return `#${pr}'s newest card was edited after it was posted`;
    if (!/^VERY HIGH\b/.test(cardField(card.body, 'confidence'))) return `#${pr}'s newest card is not VERY HIGH`;
    if (!/^MERGE\b/.test(cardField(card.body, 'pick'))) return `#${pr}'s newest card does not pick MERGE`;
    if (!/^checker\b/i.test(cardField(card.body, 'graded by'))) return `#${pr}'s newest card was not graded by a checker`;
    const short = String(facts.head || '').slice(0, 7);
    if (!/^[0-9a-f]{7}$/.test(short) || !card.body.includes(short)) return `#${pr}'s newest card does not name its head ${short}`;
    if (facts.files !== undefined) {
      if (facts.filesIncomplete) return `#${pr} changes more files than GitHub lists, so afk cannot check them`;
      const kept = afkPathReason(facts.files);
      if (kept) return `#${pr} changes ${kept}, which waits for the owner (export, CI and hooks, the merge tools, the rule docs or security)`;
    }
    return '';
  }

  /**
   * Why afk does not cover #pr, or ''. A stop that names the PR, or a group stop while it was in the latest
   * merge question, holds until a new `merge #N`. `newestCard(repo, pr)` returns afkCardReason's facts and
   * throws when the git host cannot say.
   */
  function afkRefusal(repo, pr, rows, newestCard) {
    const questions = mergeQuestions(rows);
    let stopped = false;
    for (const o of ownerTexts(rows)) {
      if (!o.typed && !o.stopOnly) continue;
      const r = o.stop || revocations(o.text);
      const q = questions.filter((x) => !(x.at > o.msgAt)).at(-1);
      // "hold them" with no merge question asked yet stops everything, as `approvals` reads it (red team, 2026-12-07).
      if (r.prs.has(pr) || (r.group && (q ? q.prs.some((x) => x.pr === pr) : true))) stopped = true;
      else if (!o.stopOnly && namedPrs(o.text).has(pr)) stopped = false;
    }
    if (stopped) return `#${pr} was stopped by the owner (afk waits for "merge #${pr}")`;
    let facts;
    try {
      facts = newestCard(repo, pr);
    } catch (err) {
      return `#${pr}: GitHub could not say what its card or head is (${err.message})`;
    }
    return afkCardReason(facts || { comments: [] }, pr);
  }

  return { mergeQuestions, ownerTexts, approvedAt, approvals, armDecision, wordsFor, wordRefusal, borderlineHold, afkPathReason, afkEvent, afkSince, afkCardReason, afkRefusal };
}
