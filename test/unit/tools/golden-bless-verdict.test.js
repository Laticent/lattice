/**
 * Unit: tools/lib/golden-bless-verdict.mjs — may tonight's bless merge itself?
 *
 * The owner's hybrid (2026-10-07): auto-merge only when all four rules hold. A false
 * "yes" lands an unseen visual change on main with no human, so each rule is pinned to
 * fail on its own, and anything the bless could not do or the gate could not check must
 * force a "no". The fixtures use what regression-gate really emits: a resized page is
 * `pixels: -1` and leaves `worstFraction` at 0 (the adversarial trio on #2570 found the
 * first version passed it, because its test fed a made-up 0.5).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

let m;
const load = async () => {
  m = await import('../../../tools/lib/golden-bless-verdict.mjs');
};

const row = (golden, over = {}) => ({ golden, status: 'DRIFT', pages: 10, worstFraction: 0.002, pageShapeChanged: false, ...over });
const Q = 'lib/layouts/statement/quote/quote.gallery.light.pdf';
const P = 'examples/pricing.pdf';
const SEEN = new Set([Q, P]);

describe('verdict — the four rules', () => {
  test('a small, seen, written change auto-merges', async () => {
    await load();
    const v = m.verdict([row(Q), row('x.pdf', { status: 'ok' })], SEEN, [Q]);
    assert.equal(v.autoMerge, true);
    assert.deepEqual(v.changed, [Q]);
  });
  test('rule 1: a page added, removed or resized says no', async () => {
    await load();
    const v = m.verdict([row(Q, { pageShapeChanged: true })], SEEN, [Q]);
    assert.equal(v.autoMerge, false);
    assert.equal(v.rules[0].ok, false);
  });
  test('rule 2: a page past the threshold says no', async () => {
    await load();
    const v = m.verdict([row(Q, { worstFraction: m.MAX_PAGE_FRACTION + 0.0001 })], SEEN, [Q]);
    assert.equal(v.autoMerge, false);
    assert.equal(v.rules[1].ok, false);
  });
  test('rule 3: more than MAX_GOLDENS changed says no', async () => {
    await load();
    const names = Array.from({ length: m.MAX_GOLDENS + 1 }, (_, i) => `g${i}.pdf`);
    const rows = names.map((g) => row(g));
    const v = m.verdict(rows, new Set(names), names);
    assert.equal(v.autoMerge, false);
    assert.equal(v.rules[2].ok, false);
    assert.equal(m.verdict(rows.slice(1), new Set(names), names.slice(1)).autoMerge, true);
  });
  test('rule 4: an unseen golden says no', async () => {
    await load();
    const v = m.verdict([row(Q), row('examples/other.pdf')], SEEN, [Q, 'examples/other.pdf']);
    assert.equal(v.autoMerge, false);
    assert.match(v.rules[3].detail, /examples\/other\.pdf/);
  });
  test('rule 4: with no earlier bless, nothing counts as seen', async () => {
    await load();
    const v = m.verdict([row(Q)], null, [Q]);
    assert.equal(v.autoMerge, false);
    assert.match(v.rules[3].detail, /no earlier bless/);
  });
  test('a golden the gate could not check says no', async () => {
    await load();
    for (const status of ['RENDER_ERROR', 'NO_GOLDEN']) {
      const v = m.verdict([row(Q), row(P, { status })], SEEN, [Q]);
      assert.equal(v.autoMerge, false, status);
      assert.equal(v.problems.length, 1);
    }
  });
  test('the commit is the truth: a drifted golden the bless did not write says no', async () => {
    await load();
    const v = m.verdict([row(Q), row(P)], SEEN, [Q]);
    assert.equal(v.autoMerge, false);
    assert.deepEqual(v.changed, [Q], 'the unwritten golden is not claimed as re-blessed');
    assert.match(v.problems[0], /did not write/);
  });
  test('a written golden the check never reported says no', async () => {
    await load();
    const v = m.verdict([row(Q)], SEEN, [Q, P]);
    assert.equal(v.autoMerge, false);
    assert.match(v.problems.join(), /did not report/);
  });
  test('nothing written: nothing to merge, even when the check saw drift', async () => {
    await load();
    assert.equal(m.verdict([row(Q, { status: 'ok' })], SEEN, []).autoMerge, false);
    assert.equal(m.verdict([row(Q)], SEEN, []).autoMerge, false);
  });
});

describe('goldenRows — regression-gate report → one row per golden', () => {
  test('a resized page is a page-shape change even though worstFraction reads 0', async () => {
    await load();
    // Exactly what regression-gate emits: worst = max(-1/total, …) = 0.
    const [r] = m.goldenRows([{ deck: 'examples/pricing.md', scope: 'deck', themes: { golden: {
      status: 'DRIFT', pages: 1, worstFraction: 0,
      drifted: [{ page: 1, pixels: -1, total: 518400, note: 'page resized 960x540→1280x720' }],
    } } }]);
    assert.equal(r.pageShapeChanged, true);
    assert.equal(m.verdict([r], new Set([P]), [P]).autoMerge, false);
  });
  test('an added page is a page-shape change; an unreadable compare is scored as fully moved', async () => {
    await load();
    const rows = m.goldenRows([{
      deck: 'lib/layouts/statement/quote/quote.gallery.md',
      themes: {
        light: { status: 'DRIFT', pages: 3, worstFraction: 0, drifted: [{ page: 4, pixels: -1, note: 'page only in new' }], golden: Q },
        dark: { status: 'DRIFT', pages: 3, worstFraction: 0, drifted: [{ page: 1, pixels: -1, total: 100, note: 'compare produced no readable pixel count' }] },
      },
    }]);
    assert.deepEqual(rows.map((r) => [r.golden, r.pageShapeChanged, r.worstFraction]), [
      [Q, true, 0],
      ['lib/layouts/statement/quote/quote.gallery.dark.pdf', false, 1],
    ]);
  });
  test('an unchecked golden keeps its status', async () => {
    await load();
    const [r] = m.goldenRows([{ deck: 'lib/a/a.gallery.md', themes: { dark: { status: 'NO_GOLDEN' } } }]);
    assert.deepEqual([r.golden, r.status], ['lib/a/a.gallery.dark.pdf', 'NO_GOLDEN']);
  });
});

describe('rule 4 evidence — what a person was shown', () => {
  const pr = (over) => ({ number: 1, title: 'chart(bar): x', authorIsBot: false, shown: [Q], ...over });
  test('a person\'s PR whose comment listed the golden counts', async () => {
    await load();
    assert.deepEqual([...m.seenFromPrs([pr()])], [Q]);
  });
  for (const [why, over] of [
    ['a bot-authored PR (Dependabot)', { authorIsBot: true }],
    ['the release PR', { title: 'release: v1.2.3' }],
    ['the backlog mirror', { title: 'chore(backlog): sync backlog.d to open issues' }],
    ['a bless PR', { title: 'chore(goldens): nightly bless of 0123456789ab' }],
    ['a revert', { title: 'Revert "chore(goldens): nightly bless of 0123456789ab (#9)"' }],
    ['a PR with no golden-diff comment', { shown: null }],
  ]) {
    test(`${why} shows nobody anything`, async () => {
      await load();
      assert.equal(m.seenFromPrs([pr(over)]).size, 0);
    });
  }
  test('parseShownGoldens reads the marker golden-diff writes, and only that', async () => {
    await load();
    assert.deepEqual(m.parseShownGoldens(`### x\n\n<!-- golden-diff-changed: ${P},${Q} -->\n<!-- golden-diff -->`), [P, Q]);
    assert.deepEqual(m.parseShownGoldens('<!-- golden-diff-changed:  -->'), []);
    assert.equal(m.parseShownGoldens('<!-- golden-diff -->'), null);
  });
});

describe('the window — where rule 4 starts counting', () => {
  const log = (...subjects) => subjects.map((subject, i) => ({ sha: `s${i}`, subject }));
  test('starts at the commit the last MERGED bless rendered from', async () => {
    await load();
    const sha = '0123456789abcdef0123';
    assert.equal(m.lastBlessRenderedFrom(log('feat: a (#5)', `chore(goldens): nightly bless of ${sha} (#4)`, 'x (#3)')), sha);
  });
  test('ignores a look-alike subject, an unmerged-form subject, and a revert', async () => {
    await load();
    assert.equal(m.lastBlessRenderedFrom(log(
      'chore(goldens): nightly bless-bot threshold tweak (#7)',
      'chore(goldens): nightly bless of 0123456789ab',
      'Revert "chore(goldens): nightly bless of 0123456789ab (#4)" (#6)',
      'chore(goldens): nightly bless (#3)',
    )), null);
  });
  test('prNumber reads the squash suffix', async () => {
    await load();
    assert.equal(m.prNumber('hooks(catch-up): warn (#2561)'), 2561);
    assert.equal(m.prNumber('Merge branch main'), null);
  });
});

test('the markdown names the verdict, every rule, and carries the sticky marker', async () => {
  await load();
  const md = m.verdictMarkdown(m.verdict([row(Q)], null, [Q]), { renderedFrom: '0123456789abcdef' });
  assert.match(md, /would auto-merge\? \*\*no\*\*/);
  assert.match(md, /Dry run/);
  assert.match(md, /from `0123456789ab`/);
  for (const n of [1, 2, 3, 4]) assert.match(md, new RegExp(`\\| ${n}\\. `));
  assert.ok(md.endsWith(m.VERDICT_MARKER));
});

test('the markdown links the run that holds the drift montages, when given one', async () => {
  await load();
  const v = m.verdict([row(Q)], null, [Q]);
  assert.match(m.verdictMarkdown(v, { runUrl: 'https://github.com/o/r/actions/runs/1' }), /\[this run\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/1\)/);
  assert.doesNotMatch(m.verdictMarkdown(v), /this run/);
});

describe('verdict — goldens rendered for the first time (step 3)', () => {
  const NEWG = 'examples/new-feature.pdf';
  test('a created golden is changed, not a problem, and has no before for rules 1 and 2', async () => {
    await load();
    const v = m.verdict([row(Q, { status: 'ok' })], new Set([NEWG]), [NEWG], { created: [NEWG] });
    assert.deepEqual(v.changed, [NEWG]);
    assert.deepEqual(v.created, [NEWG]);
    assert.deepEqual(v.problems, []);
    assert.equal(v.rules[0].ok, true);
    assert.equal(v.rules[1].ok, true);
    assert.equal(v.autoMerge, true);
  });
  test('a created gallery the check reported NO_GOLDEN is not a problem', async () => {
    await load();
    const G = 'lib/layouts/a/b/b.gallery.light.pdf';
    const v = m.verdict([row(G, { status: 'NO_GOLDEN' })], new Set([G]), [G], { created: [G] });
    assert.deepEqual(v.problems, []);
    assert.equal(v.autoMerge, true);
  });
  test('a created golden no merged PR showed is unseen (rule 4)', async () => {
    await load();
    const v = m.verdict([], new Set(), [NEWG], { created: [NEWG] });
    assert.equal(v.rules[3].ok, false);
    assert.equal(v.autoMerge, false);
  });
  test('NO_GOLDEN that was NOT created stays a problem', async () => {
    await load();
    const G = 'lib/layouts/a/b/b.gallery.dark.pdf';
    const v = m.verdict([row(G, { status: 'NO_GOLDEN' })], new Set([G]), [], { created: [] });
    assert.equal(v.problems.length, 1);
  });
  test('a "created" path that was not written is ignored', async () => {
    await load();
    const v = m.verdict([], new Set(), [], { created: [NEWG] });
    assert.deepEqual(v.created, []);
    assert.equal(v.autoMerge, false);
  });
});

describe('BLESS_DEADLINE_MS', () => {
  test('leaves twenty of the job\'s 180 minutes for what follows the first renders', async () => {
    await load();
    assert.equal(m.BLESS_DEADLINE_MS, 160 * 60 * 1000);
  });
});

describe('writtenProblems: what the promoting check wrote, against what it reported', () => {
  const row = (golden, status) => ({ golden, status, pages: 1, worstFraction: 0, pageShapeChanged: false, drifted: [] });
  test('a drifted golden the check wrote is clean', async () => {
    await load();
    assert.deepEqual(m.writtenProblems([row('a.pdf', 'DRIFT'), row('b.pdf', 'ok')], ['a.pdf']), { stray: [], unblessed: [], unchecked: [] });
  });
  test('a changed PDF no row reports as drifted is stray', async () => {
    await load();
    assert.deepEqual(m.writtenProblems([row('a.pdf', 'ok')], ['a.pdf', 'z.pdf']).stray, ['a.pdf', 'z.pdf']);
  });
  test('a drifted golden the check did not write is unblessed', async () => {
    await load();
    assert.deepEqual(m.writtenProblems([row('a.pdf', 'DRIFT')], []).unblessed, ['a.pdf']);
  });
  test('a golden the check could not judge is unchecked, so a night where every worker died is not quiet', async () => {
    await load();
    const rows = [row('a.pdf', 'RENDER_ERROR'), row('b.pdf', 'RENDER_ERROR'), row('n.pdf', 'NO_GOLDEN')];
    const p = m.writtenProblems(rows, []);
    assert.deepEqual(p.unchecked, ['a.pdf', 'b.pdf']);
    // NO_GOLDEN belongs to the first-render step, not to this check.
    assert.equal(p.unchecked.includes('n.pdf'), false);
  });
});

// Rollout step 1 of engineering/decisions/2026-11-16-blessing-invariants-attribution.md: the bless is
// per golden. A golden that breaks the invariant, or that the check cannot vouch for, is HELD; every
// other written golden is BLESSED, however far its pixels moved, and one held golden never holds back
// the rest. A false "bless" re-records a page-count change unseen, so each hold reason is pinned.
describe('partition — per golden, never all-or-nothing', () => {
  test('a large pixel move alone is blessed; only the invariant and an untrusted check hold', async () => {
    await load();
    const rows = [
      row(Q, { worstFraction: 0.4 }), // moved a lot, page shape intact
      row(P, { pageShapeChanged: true }), // a page added, removed or resized
      row('examples/broken.pdf', { status: 'RENDER_ERROR' }),
    ];
    const part = m.partition(rows, [Q, P, 'examples/broken.pdf', 'examples/unreported.pdf']);
    assert.deepEqual(part.bless, [Q]);
    assert.deepEqual(part.held.map((h) => h.golden), [P, 'examples/broken.pdf', 'examples/unreported.pdf']);
    assert.match(part.held[0].why, /added, removed or resized/);
    assert.match(part.held[1].why, /RENDER_ERROR/);
    assert.match(part.held[2].why, /did not report it/);
  });

  test('a golden rendered for the first time is blessed, reported or not', async () => {
    await load();
    const N = 'examples/gift-card.pdf';
    const part = m.partition([row(N, { status: 'NO_GOLDEN' })], [N, 'examples/new2.pdf'], { created: [N, 'examples/new2.pdf'] });
    assert.deepEqual(part.bless, [N, 'examples/new2.pdf']);
    assert.deepEqual(part.held, []);
  });

  test('one held golden does not hold back the others', async () => {
    await load();
    const names = Array.from({ length: 40 }, (_, i) => `examples/d${i}.pdf`);
    const rows = names.map((g, i) => row(g, { pageShapeChanged: i === 0 }));
    const part = m.partition(rows, names);
    assert.equal(part.bless.length, 39);
    assert.equal(part.held.length, 1);
  });

  test('a page-count change is blessed when the caller says its slides explain it, or when the owner says bless_held', async () => {
    await load();
    const rows = [row(P, { pageShapeChanged: true }), row(Q, { pageShapeChanged: true })];
    const explained = m.partition(rows, [P, Q], { explained: [P] });
    assert.deepEqual(explained.bless, [P]);
    assert.deepEqual(explained.held.map((h) => h.golden), [Q]);
    const owner = m.partition(rows, [P, Q], { blessHeld: true });
    assert.deepEqual(owner.bless, [P, Q]);
    assert.deepEqual(owner.held, []);
    // bless_held answers the page-shape hold only: a check the bot cannot trust still holds.
    const broken = m.partition([row(P, { status: 'RENDER_ERROR' })], [P], { blessHeld: true });
    assert.deepEqual(broken.bless, []);
  });

  // Owner's call, 2026-11-16: the source explains a page-count change only when it gained or lost
  // exactly as many slides. "The source changed at all" let a typo fix excuse an engine regression.
  test('slidesExplainPages: only an equal, non-zero change in slides and pages is the author\'s', async () => {
    await load();
    const e = m.slidesExplainPages;
    assert.equal(e({ oldPages: 10, newPages: 12, oldSlides: 8, newSlides: 10 }), true, 'two slides added, two pages');
    assert.equal(e({ oldPages: 10, newPages: 9, oldSlides: 8, newSlides: 7 }), true, 'one slide removed, one page');
    assert.equal(e({ oldPages: 10, newPages: 11, oldSlides: 8, newSlides: 8 }), false, 'a typo fix does not explain a new page');
    assert.equal(e({ oldPages: 10, newPages: 12, oldSlides: 8, newSlides: 9 }), false, 'one slide does not explain two pages');
    assert.equal(e({ oldPages: 10, newPages: 10, oldSlides: 8, newSlides: 8 }), false, 'a resized page is never explained');
    assert.equal(e({ oldPages: 10, newPages: 11, oldSlides: undefined, newSlides: 9 }), false, 'an unreadable count holds');
    assert.equal(e({}), false);
  });

  // Read off the first local run of the bless (2026-11-16): a gallery that gained a slide showed
  // "0.00%" moved and 16 first renders filled the table at 0.00%, hiding both from the owner.
  test('the digest lists first renders apart and puts an added page first, saying whether slides explain it', async () => {
    await load();
    const A = 'examples/added-slide.pdf';
    const F = 'examples/brand-new.pdf';
    const rows = [row(Q, { worstFraction: 0.4 }), row(A, { pageShapeChanged: true, worstFraction: 0 })];
    const md = m.digestMarkdown({ bless: [Q, A, F], held: [] }, rows, { created: [F], explained: [A] });
    assert.match(md, /3 re-recorded, 0 held/);
    assert.match(md, /Moved most\*\* \(worst page of each, 2 of 2\)/);
    assert.ok(md.indexOf(A) < md.indexOf(Q), 'a page change leads, even at 0% pixels');
    assert.match(md, /matching its slides/);
    assert.match(md, /Rendered for the first time\*\* \(1\): `examples\/brand-new\.pdf`/);
    assert.doesNotMatch(md.split('Rendered for the first time')[0], /brand-new/, 'a first render is not in the moved table');
  });

  test('the digest names what was held and what moved most, and asks nothing', async () => {
    await load();
    const rows = [row(Q, { worstFraction: 0.4 }), row('examples/a.pdf', { worstFraction: 0.01 }), row(P, { pageShapeChanged: true })];
    const md = m.digestMarkdown(m.partition(rows, [Q, 'examples/a.pdf', P]), rows, { renderedFrom: 'abcdef1234567890' });
    assert.match(md, /2 re-recorded, 1 held/);
    assert.match(md, /merges itself/);
    // Worst first: the 40% golden is listed before the 1% one.
    assert.ok(md.indexOf(Q) < md.indexOf('examples/a.pdf'));
    assert.match(md, new RegExp(`${P.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\`: a page was added`));
    assert.doesNotMatch(md, /\?\s*$/m);
    assert.ok(md.includes(m.VERDICT_MARKER));
  });
});

// The owner's decision of 2026-11-29: a page-shape hold is a decision the digest
// names every night, not a fault, so it no longer turns the night red. One held golden turned 8 nights
// red in a row (2026-11-20 to 11-27). Everything the check cannot vouch for still does.
describe('failedLines — what turns the night red', () => {
  test('each hold carries its kind', async () => {
    await load();
    const rows = [row(P, { pageShapeChanged: true }), row('examples/broken.pdf', { status: 'RENDER_ERROR' })];
    const part = m.partition(rows, [P, 'examples/broken.pdf', 'examples/unreported.pdf']);
    assert.deepEqual(part.held.map((h) => h.kind), ['shape', 'untrusted', 'untrusted']);
  });

  test('a page-shape hold alone leaves the night green (the 2026-11-27 night)', async () => {
    await load();
    const S = 'examples/spectrum-canvas-ownership.pdf';
    const part = m.partition([row(S, { pageShapeChanged: true })], [S]);
    assert.equal(part.held.length, 1);
    assert.deepEqual(m.failedLines([], part.held), []);
  });

  test('a golden the check cannot vouch for, and every render problem, still turn it red', async () => {
    await load();
    const rows = [row(P, { pageShapeChanged: true }), row('examples/broken.pdf', { status: 'RENDER_ERROR' })];
    const part = m.partition(rows, [P, 'examples/broken.pdf', 'examples/unreported.pdf']);
    const lines = m.failedLines(['rendering x for the first time failed: boom'], part.held);
    assert.deepEqual(lines, [
      'rendering x for the first time failed: boom',
      'held: examples/broken.pdf (the check reported RENDER_ERROR)',
      'held: examples/unreported.pdf (written, but the check did not report it)',
    ]);
    assert.equal(lines.some((l) => l.includes(P)), false);
  });

  test('a hold with no kind is treated as a fault, never quietly green', async () => {
    await load();
    assert.deepEqual(m.failedLines([], [{ golden: P, why: 'unknown' }]), [`held: ${P} (unknown)`]);
  });

  test('a page-shape hold gets one yellow annotation; a fault gets none (it is red instead)', async () => {
    await load();
    const rows = [row(P, { pageShapeChanged: true }), row('examples/broken.pdf', { status: 'RENDER_ERROR' })];
    const w = m.heldWarnings(m.partition(rows, [P, 'examples/broken.pdf']).held);
    assert.equal(w.length, 1);
    assert.ok(w[0].startsWith(`::warning file=${P},title=Golden held%3A page shape::${P}: a page was added`));
    // Workflow-command escaping: a newline or a percent sign must not end or corrupt the command.
    const [e] = m.heldWarnings([{ golden: 'a,b:c.pdf', why: '50%\nx', kind: 'shape' }]);
    assert.ok(e.startsWith('::warning file=a%2Cb%3Ac.pdf,'));
    assert.match(e, /50%25%0Ax/);
    assert.equal(e.includes('\n'), false);
  });

  test('the digest still names a page-shape hold, and says the night stays green', async () => {
    await load();
    const rows = [row(P, { pageShapeChanged: true })];
    const md = m.digestMarkdown(m.partition(rows, [P]), rows, {});
    assert.ok(md.includes(`\`${P}\``), 'the digest names the held golden');
    assert.match(md, /page-shape hold leaves the night green/);
  });
});

// The owner's call (2026-12-24): a change in what a golden SAYS (its metadata, fonts or text) is
// drift, so the Feybon rename reaches the 191 goldens that print no name and the ones that print it
// under the pixel floor. Pages are unchanged, so such a golden must never trip a hold and block the
// bot's auto-merge; and the holds that guard the invariant must still fire beside it.
describe('content drift — re-recorded, never held', () => {
  const content = (over = {}) => ({ deck: 'examples/pricing.md', scope: 'deck', themes: { golden: {
    status: 'DRIFT', pages: 7, worstFraction: 0, drifted: [], golden: P,
    contentDrift: ['Creator: "Before" → "Feybon"', 'Producer: "Before pdf-compose (pdf-lib)" → "Feybon pdf-compose (pdf-lib)"'], ...over,
  } } });

  test('goldenRows carries the content drift, with no page shape change', async () => {
    await load();
    const [r] = m.goldenRows([content()]);
    assert.equal(r.status, 'DRIFT');
    assert.equal(r.pageShapeChanged, false);
    assert.equal(r.contentDrift.length, 2);
    assert.deepEqual(m.goldenRows([{ deck: 'examples/x.md', scope: 'deck', themes: { golden: { status: 'ok', pages: 1 } } }])[0].contentDrift, []);
  });

  test('a metadata-only drift is blessed, and the PR still merges itself', async () => {
    await load();
    const rows = m.goldenRows([content()]);
    const part = m.partition(rows, [P]);
    assert.deepEqual(part, { bless: [P], held: [] });
    assert.deepEqual(m.failedLines([], part.held), []);
  });

  test('a text-only drift is blessed too', async () => {
    await load();
    const rows = m.goldenRows([content({ contentDrift: ['text: page 3'] })]);
    assert.deepEqual(m.partition(rows, [P]).held, []);
  });

  test('beside it, a page-shape hold and a could-not-vouch hold still fire', async () => {
    await load();
    const rows = [
      ...m.goldenRows([content()]),
      row(Q, { pageShapeChanged: true }),
      { golden: 'examples/broken.pdf', status: 'CONTENT_ERROR', pages: 3, worstFraction: 0, pageShapeChanged: false, drifted: [], contentDrift: [] },
    ];
    const part = m.partition(rows, [P, Q, 'examples/broken.pdf']);
    assert.deepEqual(part.bless, [P]);
    assert.deepEqual(part.held.map((h) => [h.golden, h.kind]), [[Q, 'shape'], ['examples/broken.pdf', 'untrusted']]);
    assert.deepEqual(m.failedLines([], part.held), ['held: examples/broken.pdf (the check reported CONTENT_ERROR)']);
    assert.deepEqual(m.writtenProblems(rows, [P]).unchecked, ['examples/broken.pdf']);
  });

  test('the digest says what changed when no pixel did, even under a dozen pixel drifts', async () => {
    await load();
    const pixel = Array.from({ length: 14 }, (_, i) => row(`examples/p${i}.pdf`, { drifted: [[1, 900]], contentDrift: [] }));
    const rows = [...m.goldenRows([content()]), ...pixel];
    const md = m.digestMarkdown(m.partition(rows, rows.map((r) => r.golden)), rows, {});
    assert.match(md, /\*\*Changed content only\*\* \(no page moved; 1 of 1\):\n\n- `examples\/pricing\.pdf`: Creator: "Before" → "Feybon"; Producer: /);
    assert.doesNotMatch(md, /\| `examples\/pricing\.pdf` \| 0\.00%/, 'not also a 0% row under "Moved most"');
  });

  test('a page moved under the floor is not "moved": a content change lists the golden once', async () => {
    // Measured on the data-viz showcase with a renamed Creator: its worst page moved 0.11%, under the
    // chart floor of 1%, so no page drifted and only the Creator changed. It was listed twice.
    await load();
    const showcase = row('examples/data-viz-gallery.light.pdf', { worstFraction: 0.0011, drifted: [], contentDrift: ['Producer: "Skia/PDF m140" → "Skia/PDF m141"'] });
    const moved = row('examples/q.pdf', { worstFraction: 0.004, drifted: [[2, 900]], contentDrift: ['Producer: "Skia/PDF m140" → "Skia/PDF m141"'] });
    const shape = row('examples/s.pdf', { worstFraction: 0, drifted: [], pageShapeChanged: true, contentDrift: ['text: page 4'] });
    const rows = [showcase, moved, shape];
    const md = m.digestMarkdown({ bless: rows.map((r) => r.golden), held: [] }, rows, {});
    assert.doesNotMatch(md, /\| `examples\/data-viz-gallery\.light\.pdf` \|/, 'listed under "Moved most"');
    assert.match(md, /\*\*Changed content only\*\* \(no page moved; 1 of 1\):\n\n- `examples\/data-viz-gallery\.light\.pdf`: Producer/);
    assert.match(md, /\| `examples\/q\.pdf` \| 0\.40% \|/, 'a page past the floor still leads under "Moved most"');
    assert.match(md, /\| `examples\/s\.pdf` \| 0\.00%; pages added, removed or resized \|/, 'a page-shape change stays under "Moved most"');
  });
});
