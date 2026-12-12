// The bridge (decision 2026-10-26-squadra-lint-library, design.md §15.4): lint-core's fixable findings
// go through Squadra's one fix driver, so "Fix all", the Playground and `lint:deck --fix` get the
// driver's checks before any rule has moved out of lint-core.
//
// Three parts, all temporary: each goes when the last rule has migrated (design §15.3).
//   · A deck language that knows only what the driver checks: the slides (counted the way
//     lint-core numbers them), the front matter, and the code fences (read by `fencedLines`, the
//     reader lint-core's rules use), which are inert. It is NOT
//     `lattice-deck` (M1b, on the Segno deck pipeline); it parses nothing else, so no rule can run
//     on it.
//   · A producer that turns lint-core's findings into Squadra findings with spans. A finding's span
//     is the line `applyFix` would edit, found by the same walk (`fixLineIndex`), so the span and
//     the fix can never name different lines.
//   · The `lattice-line` engine (lattice-line.js), which is `applyFix` itself.
//
// The registration refusals of design §8 do not apply to these findings: nothing registers them.
// They gain those refusals one rule at a time, as each rule migrates (design §15.4).
//
// Pure and fs-free like lint-core, because the Studio bundles it. Everything it reads from Lattice
// arrives as `deps` from lint-core: lint-core's own functions (lint-core loads this file), and the
// slide split and the fence reader. Requiring those here would make them modules shared between
// lint-core and this on-demand chunk, which a code-splitting bundler moves into a chunk of their
// own; that extra chunk cost the Studio's lint core 1.7 KB gzipped (`lintCoreGz`), measured.

const { fix, fixAsync, rulesetOf } = require('@laticent/squadra/driver');
const { latticeLineEngine } = require('./lattice-line');
const { fenceOpenerLines } = require('../../core/fence-opener');

const LANGUAGE = 'lattice-deck-bridge';
// Passes, not fixes: the driver applies every non-overlapping fix in one pass. But lint-core reports
// several rules once per slide per lint (the card rules flag the first offending item), so a slide
// with sixty such items needs sixty passes. The cap stays where the old loop had it, 500.
const MAX_PASSES = 500;

/** Every place the deck holds a line break, so an offset becomes a line index in O(log lines). */
function lineStarts(text) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}

/** The deck as the driver checks it. The tree holds the front matter and the fences, nothing else.
 *  `deps` supplies `splitTopLevel`, `fencedLines` and `deckFrontMatter` (the kernel's, passed in like the others so this
 *  lazily loaded entry reaches no kernel module of its own: a direct import changed the bundle's chunking and cost the
 *  engine about 1 KB gzipped of chunk overhead, measured on #4071). */
function deckLanguage(deps) {
  const { splitTopLevel, fencedLines, deckFrontMatter } = deps;
  return {
    id: LANGUAGE,
    version: '1',
    kinds: ['deck', 'front-matter', 'fence'],
    parse(source) {
      const text = source.text;
      const fm = deckFrontMatter(text);
      const header = fm ? { from: 0, to: fm.end } : null;
      // Runs of fenced lines, read by the same reader lint-core's rules use (`fencedLines`), so a line
      // a rule reads as live is never one the driver refuses as fenced. A fence that opens inside the
      // front matter is YAML text, not code.
      const fences = [];
      const lines = text.split('\n');
      const fenced = fencedLines(text);
      let pos = 0;
      let open = -1;
      // A fence's opening line is no code (its info string), so each inert span starts on the line after an opener,
      // and a fix that renames a fence (`latticeplot-fence`) can land. An opener right after another fence's closing
      // line ends that span and starts its own. Everything inside a fence stays inert.
      const openers = fenceOpenerLines(lines);
      const close = () => {
        if (open >= 0 && open <= pos - 1) fences.push({ kind: 'fence', from: open, to: pos - 1, kids: [] });
        open = -1;
      };
      for (let i = 0; i <= lines.length; i++) {
        const inRun = i < lines.length && fenced[i] && (!header || pos >= header.to);
        if (!inRun || openers.has(i)) close();
        if (inRun && open < 0) open = openers.has(i) ? pos + lines[i].length + 1 : pos;
        if (i < lines.length) pos += lines[i].length + 1;
      }
      const kids = header ? [{ kind: 'front-matter', from: header.from, to: header.to, kids: [] }, ...fences] : fences;
      return { tree: { kind: 'deck', from: 0, to: text.length, kids, header, fences }, errors: [] };
    },
    inert(tree) {
      return tree.fences.map((f) => ({ from: f.from, to: f.to }));
    },
    shape(tree, source) {
      // Slides counted as lint-core numbers them: the chunks after the front matter's two.
      const chunks = splitTopLevel(source.text).length;
      return { units: chunks - (tree.header ? 2 : 0), header: tree.header, inert: tree.fences.map((f) => source.text.slice(f.from, f.to)) };
    },
  };
}

/**
 * lint-core's findings as Squadra findings. Every finding is reported, fixable or not, so the
 * driver's resolution check sees a fix's finding come back. A fixable finding gets one
 * `lattice-line` fix, graded `safe`: "Fix all" applied every one of them before the bridge, and the
 * grade keeps that. A fix on a front-matter line may empty the block, and lint-core then drops the
 * block (`dropEmptiedFrontMatter`, PR #2947), so it declares that one shape change.
 */
function legacyProducer(deps, vocab, { holdMigration = true } = {}) {
  return {
    id: 'lint-core',
    produce(source) {
      const text = source.text;
      const findings = deps.lintTextWith(text, vocab);
      if (!findings.length) return [];
      const lines = text.split('\n');
      const starts = lineStarts(text);
      const seps = deps.separatorLines(lines);
      const fm = deps.fmChunks(text);
      const fenced = deps.fencedLines(text);
      const header = deps.deckFrontMatter(text);
      const out = [];
      // The meta migration (`rewrite: 'migrate-meta'`) rewrites every old comment in the deck, so it runs LAST: while any
      // other fix is left, its findings are reported with no fix, and a line fix meant for an old comment (a retired
      // `<!-- paginate: … -->` deleted, a typo'd class) lands on the line it was written for before the comment moves
      // into a record. Measured on test/unit/authoring/logo-lint.test.js: run first, it turned a deletable
      // `paginate` comment into a record field no fix removes.
      // Only a LINE fix the driver can place holds it (a finding on a live line; another whole-deck rewrite does not
      // count). A line fix the driver still refuses would hold it forever, so `fixDeck` runs once more without the hold
      // when old comments are left (the checker on the meta slice: a refused notes migration starved it silently).
      const located = findings.map((f) => (f.line == null ? -1 : deps.fixLineIndex(lines, seps, fm, f, fenced)));
      const lineFixLeft = holdMigration && findings.some((f, k) => f.autofixable && !f.rewrite && located[k] >= 0);
      findings.forEach((f, k) => {
        const i = located[k];
        let span = { from: 0, to: 0 };
        if (i >= 0) {
          const from = starts[i];
          const body = lines[i].endsWith('\r') ? lines[i].length - 1 : lines[i].length;
          span = { from, to: from + body };
        }
        const fixable = f.autofixable && i >= 0 && !(lineFixLeft && f.rewrite === 'migrate-meta');
        const inHeader = !!header && i >= 0 && starts[i] < header.end;
        out.push({
          rule: f.rule,
          legacy: f.rule,
          severity: f.severity === 'error' || f.severity === 'warning' || f.severity === 'info' ? f.severity : 'suggestion',
          span,
          message: f.message,
          ...(f.fix ? { hint: f.fix } : {}),
          fixes: fixable ? [{ engine: 'lattice-line', safety: 'safe', description: f.didYouMean ? `Use '${f.didYouMean}'.` : 'Apply the fix.', payload: f }] : [],
          ...(inHeader ? { changes: ['front-matter'] } : {}),
          data: { slide: f.slide },
        });
      });
      return out;
    },
  };
}

/**
 * Fix every machine-fixable finding in `text` through the driver. Returns `{ text, applied,
 * skipped, passes }` (a Promise of it when `pause` is given); `applied` and `skipped` carry the legacy rule ids and the slide each
 * finding was on.
 */
function fixDeck(text, deps, pause) {
  const rules = rulesetOf({ name: 'deck', languages: [deckLanguage(deps)], engines: [latticeLineEngine(deps)] });
  const optsFor = (holdMigration) => ({ producers: [legacyProducer(deps, deps.vocab, { holdMigration })], maxPasses: MAX_PASSES });
  const sourceOf = (t) => ({ path: 'deck.md', text: t, language: LANGUAGE });
  // The meta migration waits for the line fixes (`legacyProducer`). When a run ends with an old comment still there
  // (a line fix the driver kept refusing held it), one more run offers it with nothing held, and the two reports join.
  const migrationLeft = (t) => deps.lintTextWith(t, deps.vocab).some((f) => f.rewrite === 'migrate-meta');
  // A fix the first run refused and the second refused again is named once (the second run's word); the second run's
  // passes continue the first's count.
  const key = (s) => `${s.rule} ${s.data?.slide} ${s.reason}`;
  const join = (a, b) => {
    const again = new Set(b.skipped.map(key));
    return {
      text: b.text,
      applied: [...a.applied, ...b.applied.map((x) => ({ ...x, pass: x.pass + a.passes }))],
      skipped: [...a.skipped.filter((s) => s.rule !== 'legacy-directive-comment' && !again.has(key(s))), ...b.skipped],
      passes: a.passes + b.passes,
    };
  };
  // With `pause`, the same passes give the page back between them (Squadra `fixAsync`) and the result
  // comes as a Promise: the Studio's Fix all, which runs from a click. `true` waits one macrotask.
  if (pause) {
    const wait = typeof pause === 'function' ? pause : undefined;
    return fixAsync(rules, sourceOf(text), optsFor(true), wait).then((a) => (migrationLeft(a.text)
      ? fixAsync(rules, sourceOf(a.text), optsFor(false), wait).then((b) => reportOf(join(a, b)))
      : reportOf(a)));
  }
  const a = fix(rules, sourceOf(text), optsFor(true));
  return reportOf(migrationLeft(a.text) ? join(a, fix(rules, sourceOf(a.text), optsFor(false))) : a);
}

function reportOf(res) {
  // Each finding carries lint-core's own slide number in its `data`, read on the text of the pass
  // that found it, so a fix in a later pass names the right slide after earlier fixes moved lines.
  const slideOf = (x) => (typeof x.data?.slide === 'number' ? x.data.slide : 0);
  return {
    text: res.text,
    applied: res.applied.map((a) => ({ rule: a.rule, slide: slideOf(a), pass: a.pass })),
    skipped: res.skipped.map((s) => ({ rule: s.rule, slide: slideOf(s), reason: s.reason, ...(s.detail ? { detail: s.detail } : {}) })),
    passes: res.passes,
  };
}

module.exports = { fixDeck, deckLanguage, legacyProducer, LANGUAGE };
