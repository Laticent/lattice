/**
 * THE `mirrored` LEDGER CLAIM, ATTESTED BY RENDERED OUTPUT.
 *
 * `lib/export/marp-fidelity.js` records, per markdown-it plugin, whether the
 * runtime reproduces it for the VS Code Marp preview. A `mirrored` row is a
 * promise that a reader of the preview sees what a reader of the engine's
 * render sees. Until this file, that promise was checked like this:
 *
 *     assert.ok(RUNTIME_SRC.includes(`${e.via}(`))
 *
 * — a claim that a function OF THAT NAME is called somewhere in the runtime
 * source. It renders nothing and compares nothing, so it CANNOT FAIL FOR THE
 * RIGHT REASON. It also read `lib/runtime/index.js`, the source, rather than
 * `dist/lattice-runtime.js`, the bundle a preview actually loads.
 *
 * WHAT IT LET THROUGH (#1858). `transformVerdictGridBadges` dropped the last
 * nested item of every card — `innerItems.slice(0, -1)` — on the assumption
 * that it is body prose. That is the card CONVENTION, not the card GRAMMAR,
 * and the engine never shared it: `verdictGridBadges` tests each item against
 * the marker regex. Every committed deck follows the convention, so the two
 * agreed everywhere anyone looked. Where an author ends a card on a marker
 * row, they did not: measured 4 badges from the engine against 2 from the
 * runtime, with `[-] Criterion B` left on the reader's slide as literal
 * markdown. The name-match was green throughout, and was always going to be:
 * the function existed and was called. It was just wrong.
 *
 * SO A CLAIM IS NOW A COMPARISON. Each `mirrored` row registers a PROBE: a
 * deck, the marp-core-shaped markup the same content arrives as before any
 * lattice transform has run, and a function pulling out the thing that row is
 * responsible for. The deck goes through `lib/engine`; the markup is booted
 * through the real `dist/lattice-runtime.js` in jsdom; the two projections
 * must be equal.
 *
 * WHY A PROJECTION AND NOT THE WHOLE DOCUMENT. The two trees differ in four
 * ways that are not fidelity defects — the runtime adds its own bookkeeping
 * attributes (`data-lattice-slide`, `data-lattice-overflow-marker`), jsdom
 * serializes a boolean attribute as `attr=""` where the engine emits `attr`,
 * the input's own whitespace survives into the runtime tree, and there is a
 * leading newline. Whole-document equality would have to normalize all four,
 * and each normalization is a place to accidentally erase a real difference.
 * A probe scoped to what the row CLAIMS is narrower and says what it checked.
 *
 * EVERY PROBE CARRIES AN ANTI-VACUITY FLOOR. Two empty arrays are equal. A
 * probe whose markup is subtly wrong, or whose selector stops matching,
 * degrades to comparing nothing against nothing and passes forever — the
 * exact failure this file exists to end. So each probe asserts the ENGINE
 * produced at least `min` of the thing before the two are compared.
 *
 * A ROW WITH NO PROBE IS A GAP, NOT A PASS. `AWAITING_PROBE` lists the rows
 * that have no comparison yet, each with the reason, and the test fails on a
 * stale entry — a row that has since gained a probe, or that no longer claims
 * `mirrored`. The list can only shrink; it holds only `componentSpectrum`
 * while no shipped component answers `spectrum`. That is the difference between this and the assertion it
 * replaces, which certified all ten rows and verified none.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const MarkdownIt = require('markdown-it');

const ROOT = path.join(__dirname, '..', '..', '..');
const { LEDGER } = require(path.join(ROOT, 'lib/export/marp-fidelity.js'));
const latticeEngine = require(path.join(ROOT, 'lib/engine'));

// The BUNDLE, not `lib/runtime/index.js`. A preview loads the bundle, and the
// bundle is what the ledger's promise is about; the source is one build step
// away from it. `dist/` is generated (`.gitignore`), built by `npm run build`
// and by `prepare` on install — the same undeclared prerequisite three
// `test/integration/parity/**` specs and `test/unit/parsing/source-parse.test.js`
// already rely on.
//
// KNOW WHAT THAT COSTS LOCALLY. Reading the bundle means this test measures
// whatever was last BUILT, not what is in `lib/runtime/**` right now, and
// nothing at either hook rebuilds it: `build:check` is
// `tools/build.js --check --exclude-uncommitted`, and the runtime bundle is
// marked `uncommitted: true` (tools/build.js:87), so it is skipped by
// construction. Measured: with the #1858 bug reintroduced in the source and a
// stale-but-fixed bundle on disk, this file passes 16/16. CI closes it — the
// `unit` job runs `npm run build` before `npm test` — so a regression cannot
// MERGE, but `npm test` on its own is not proof after a runtime edit. Run
// `npm run build` (or at least `node tools/build-runtime.js`) first.
const RUNTIME_BUNDLE = path.join(ROOT, 'dist', 'lattice-runtime.js');

/**
 * The runtime's input: the same slide body as plain markdown-it output, wrapped in
 * the section marp-core would put it in.
 *
 * DERIVED, NOT HAND-WRITTEN, and that is the point. An earlier cut of this file
 * hand-authored each `markup` string "as marp-core emits it" — a claim nothing in
 * this repo can check, since marp-core is not a dependency here. Two things went
 * wrong with that immediately: a glossary probe was authored with flat `<li>`s when
 * the layout needs nested ones, and the deep-nesting probe compared an engine tree
 * carrying markdown-it's inter-element newlines against a hand-written one with
 * none — a whitespace artifact reported as a fidelity failure.
 *
 * marp-core is built on markdown-it, so its list, table and inline output for this
 * content is markdown-it's. Deriving both sides from ONE body means a probe cannot
 * be made to pass by writing its input more conveniently than reality.
 */
const md = new MarkdownIt();
const marpShaped = (cls, body) => `<section class="${cls}">${md.render(body)}</section>`;

/** Render markdown through the owned engine and hand back a queryable document. */
function renderEngine(deck) {
  return new JSDOM(latticeEngine.createEngine().render(deck).html).window.document;
}

/**
 * Boot the real runtime bundle over marp-core-shaped markup and hand back the
 * document it transformed. The harness is the one three parity specs already
 * use (`test/integration/parity/runtime-overflow-marker.test.js`), for the
 * reason its docblock gives: the bootstrap is an esbuild IIFE with no exports
 * and no global, so nothing can `require` it — it has to be run.
 */
async function renderRuntime(markup, frontMatter, pluginData = []) {
  const dom = new JSDOM(`<!DOCTYPE html><html><head></head><body>${markup}</body></html>`, {
    url: 'https://example.test/deck.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  // The runtime derives the sibling `.md` from the document URL and fetches it for
  // the deck-level registers. Stubbing is not optional — an unstubbed fetch makes
  // the result depend on the network. A probe whose claim IS a deck-level register
  // supplies that front matter here; everything else refuses, so a transform that
  // quietly started depending on one would fail rather than reach out.
  dom.window.fetch = frontMatter
    ? () => Promise.resolve({ ok: true, text: () => Promise.resolve(frontMatter) })
    : () => Promise.reject(new Error('no network in this test'));
  // A browser surface gets a plugin's drawings from a data script that sets this global
  // (lib/core/plugin-data.js). A probe whose claim is about a DRAWN chip names the data it
  // needs; without it the runtime leaves the span as the `<code>` the author wrote.
  if (pluginData.length) {
    dom.window.__latticePluginData = Object.fromEntries(
      pluginData.map((n) => [n, require(path.join(ROOT, `lib/plugins/${n}/${n}.data.generated.js`))]),
    );
  }
  await bootRuntime(dom, { bundle: fs.readFileSync(RUNTIME_BUNDLE, 'utf8') });
  return dom.window.document;
}

const cls = (el) => el.className.split(/\s+/).filter(Boolean).sort().join(' ');

/**
 * A wrapped mark, PLUS the text of the element that hosts it.
 *
 * The host text is not decoration — without it the probe cannot see the harm
 * #1858 actually caused. A transform that builds the right badge and APPENDS it
 * instead of replacing the item's contents leaves `[ ] Criterion A` sitting on
 * the slide beside a correct-looking badge; reading only `.badge` returns an
 * identical array either way, and the comparison passes while a reader is
 * looking at raw markdown. Measured: `li.replaceChildren(…)` mutated to
 * `li.append(…)` is invisible to the badge alone and caught by the host.
 */
const marked = (sel) => (doc) =>
  [...doc.querySelectorAll(sel)].map((m) => {
    const host = m.closest('li,td') || m.parentElement;
    // Whitespace RUNS collapse to one space. The engine's HTML carries markdown-it's
    // newlines between an item's own content and a nested list; the same tree built
    // in jsdom does not. That is serialization, not fidelity — one of the four
    // documented divergences — and it is the only thing that separated an otherwise
    // identical five-badge comparison. Collapsing runs does NOT weaken the guard the
    // host text exists for: the append-mutant it catches differs by having whole
    // extra WORDS (`[ ] Criterion ACriterion A`), not by spacing, and it is still
    // caught with this normalization in place.
    const text = (n) => (n ? n.textContent : '').replace(/\s+/g, ' ').trim();
    return `${cls(m)}|${m.textContent.trim()}|host:${text(host)}`;
  });

/** The component tokens on a section — the answer a component-resolution row claims. */
const COMPONENT_NAMES = new Set(require(path.join(ROOT, 'lib/core/resolve-component')).COMPONENT_NAMES);
const { bootRuntime } = require('../../helpers/runtime-boot');

/**
 * One entry per `mirrored` ledger row that can be compared today.
 * `deck` is authored markdown; `markup` is the same content as marp-core emits
 * it, BEFORE any lattice transform; `probe` projects the claimed output out of
 * a rendered document; `min` is the anti-vacuity floor.
 */
/** Each lifted label with the class of the element left beside its label: `label|chip:lat-avatar`.
 *  A chip that landed inside the label reads `chip:` (nothing beside it), and so does a literal
 *  `<code>`, which is why a probe floor names the drawn class. */
function chipTailProbe(doc) {
  return [...doc.querySelectorAll('section ul > li')]
    .filter((li) => li.querySelector(':scope > .lat-label'))
    .map((li) => {
      const chip = [...li.children].find((c) => !c.classList.contains('lat-label') && c.tagName !== 'UL' && c.tagName !== 'OL');
      return `${li.querySelector(':scope > .lat-label').textContent.replace(/\s+/g, ' ').trim()}|chip:${chip ? (chip.className || chip.tagName.toLowerCase()) : ''}`;
    });
}

const PROBES = {
  verdictGridBadges: {
    min: 4,
    section: 'verdict-grid',
    // The last nested item of each card carries a marker and NO prose line follows
    // it. That is #1858's exact shape: legal markdown the card convention does not
    // cover, where `slice(0, -1)` silently ate the final badge.
    body: [
      '## Grid', '',
      '- **Option one.**', '  - [ ] Criterion A', '  - [-] Criterion B', '  - [!] Criterion C',
      '- **Option two.**', '  - [x] Criterion A', '  - [/] Criterion B', '  - [?] Criterion C',
    ].join('\n'),
    // The composed check (lib/plugins/checks/shared/compose.js): its classes carry the answer, and its
    // host item carries the label, so a dropped or doubled label still differs.
    probe: marked('li > .lat-pill > .lat-pill-lead > .lat-state'),
  },

  // A SECOND probe for the same row, on the shapes the first cannot reach. The first
  // uses one bullet list at depth 2 — the shape every committed deck uses, and
  // therefore the shape a divergence can hide behind forever. All three of these read
  // raw `[x]` to a reader through the runtime while the engine badged them, and none
  // of it was #1858's slice: the engine's rule is list-kind-agnostic and
  // depth-unbounded (`bullet_list_open` OR `ordered_list_open`, `listDepth >= 2`)
  // where the runtime read `ul` only, one level down, through `textContent`.
  'verdictGridBadges@shapes': {
    row: 'verdictGridBadges',
    min: 5,
    section: 'verdict-grid',
    body: [
      '## Grid', '',
      '1. **Numbered card.**',        // ordered OUTER list
      '   - [x] Bullet criterion',
      '- **Bullet card.**',
      '  1. [-] Numbered criterion',  // ordered INNER list
      '- **Deep card.**',
      '  - [x] Criterion with children',
      '    - [-] Sub criterion',      // THIRD nesting level
      '    - [/] Second sub',
    ].join('\n'),
    // The composed check (lib/plugins/checks/shared/compose.js): its classes carry the answer, and its
    // host item carries the label, so a dropped or doubled label still differs.
    probe: marked('li > .lat-pill > .lat-pill-lead > .lat-state'),
  },

  // pricing rides the same decoder but reads `[ ]` the UNIVERSAL way — a neutral
  // open ring (`todo state-todo`), not verdict-grid's "not met" ✕. The per-layout
  // choice is made separately on each side (the engine's class test, the runtime's
  // `classList`), so a probe that only ever showed verdict-grid could not see them
  // disagree about pricing.
  'verdictGridBadges@pricing': {
    row: 'verdictGridBadges',
    min: 4,
    section: 'pricing',
    body: [
      '## Plans', '',
      '- Starter `$0`', '  - [x] Included', '  - [ ] Unchecked', '  - [!] Missing', '  - For one team.',
      '- Growth `$49`', '  - [-] Limited', '  - [/] Not included', '  - [?] Ask sales', '  - For scaling.',
    ].join('\n'),
    probe: marked('li > .lat-state'),
  },

  obligationMatrixBadges: {
    min: 4,
    section: 'obligation-matrix',
    body: [
      '## Duties', '',
      '| Duty | Us | Them |', '|---|---|---|',
      '| Notify | [x] | [ ] |', '| Audit | [-] | [/] |', '| Report | [!] | [?] |',
    ].join('\n'),
    probe: marked('td .state'),
  },

  // Each table's narrow layout and its cells' column labels. THREE tables, three different
  // verdicts — cards, pairs and none — on a plain slide, because the reflow walker runs on
  // every slide, unlike the row-label one. A mirror that stamped every table the same way, or
  // labeled the cells of a table that does not reflow, reads differently from the engine here.
  // The probe reads the verdict, the role, and every cell's label, not the class alone.
  tableReflow: {
    min: 3,
    section: 'content',
    body: [
      '## Three tables, three layouts', '',
      '| Name | Role | Location |', '|---|---|---|',
      '| Ada Okafor | Engineering lead | Lagos |', '| Priya Raman | Design director | Bengaluru |', '',
      '| Spec | Value |', '|---|---|',
      '| Power | 180 W typical |', '| Size | 1U, 43 cm deep |', '',
      '| Metric | Q1 | Q2 | Q3 |', '|---|---|---|---|',
      '| Revenue | 40 | 44 | 51 |', '| Margin | 61% | 62% | 62% |',
    ].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('section table')].map((t) =>
      `${t.getAttribute('data-lat-reflow')}|${t.getAttribute('role') || ''}|` +
      [...t.querySelectorAll('td')].map((td) => `${td.getAttribute('data-lat-col') || '-'}/${td.getAttribute('data-lat-row') || '-'}`).join(',')),
  },

  // The other layouts: an option comparison (its value cells carry their ROW label too, the
  // stamp only the block layouts read), a ranked list and a schedule. Three verdicts on one
  // slide, where each path must agree on every cell's column and row label.
  'tableReflow@kinds': {
    row: 'tableReflow',
    min: 3,
    section: 'content',
    body: [
      '## Three tables, three layouts', '',
      '| Criterion | Plan A | Plan B | Plan C |', '|---|---|---|---|',
      '| Price per seat | $12 | $24 | $48 |', '| Single sign-on | No | Yes | Yes |', '| Support | Email | Chat | Phone |', '',
      '| Rank | Account | Industry | ARR |', '|---|---|---|---|',
      '| 1 | Northwind | Logistics | 1,240 |', '| 2 | Contoso | Retail | 980 |', '| 3 | Fabrikam | Manufacturing | 860 |', '',
      '| Date | Milestone | Owner |', '|---|---|---|',
      '| 12 Jan | Freeze the schema | Ada Okafor |', '| 2 Feb | Dual-write | Tomás Ruiz |',
    ].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('section table')].map((t) =>
      `${t.getAttribute('data-lat-reflow')}|${t.getAttribute('role') || ''}|` +
      [...t.querySelectorAll('td')].map((td) => `${td.getAttribute('data-lat-col') || '-'}/${td.getAttribute('data-lat-row') || '-'}`).join(',')),
  },

  // An independent list, which detection never names: only the author's `table-lists` does,
  // and the slide's class has to reach the walker on both paths.
  'tableReflow@lists': {
    row: 'tableReflow',
    min: 1,
    section: 'content table-lists',
    body: [
      '## One list per column', '',
      '| Strengths | Weaknesses | Risks |', '|---|---|---|',
      '| Strong API | Slow onboarding | Pricing pressure |', '| Loyal base | | Key-person risk |',
    ].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('section table')].map((t) =>
      `${t.getAttribute('data-lat-reflow')}|${t.getAttribute('role') || ''}|` +
      [...t.querySelectorAll('td')].map((td) => `${td.getAttribute('data-lat-col') || '-'}/${td.getAttribute('data-lat-row') || '-'}`).join(',')),
  },

  // The stamp that turns first-column row-label emphasis on. TWO tables, and only
  // ONE of them earns it: the second is a year column, which lib/core/table-row-label.js
  // refuses. A mirror that stamped every table it found would pass a one-table probe
  // and fails this one, which is the whole reason the deck carries a second table.
  tableRowLabels: {
    min: 1,
    section: 'table',
    body: [
      '## Two tables, one verdict each', '',
      '| Criterion | A | B |', '|---|---|---|',
      '| Speed | Fast | Slow |', '| Cost | Low | High |', '',
      '| Year | Revenue |', '|---|---|',
      '| 2024 | 4.2 |', '| 2025 | 5.1 |',
    ].join('\n'),
    probe: marked('table.lat-row-label'),
  },

  // A SECOND probe for the same row, on the shapes the first cannot reach — the
  // exact inputs a checker found the two paths disagreeing on. The first probe
  // is plain markdown tables with a named header, and both paths agreed on that
  // shape from the start, which is precisely why it certified nothing.
  //
  // What diverged: the token walker read `token.content` (raw markdown SOURCE)
  // while the mirror reads `textContent`, so a link cell was `[2024](…)` on one
  // side and `2024` on the other, an image cell was a non-empty string on one
  // side and `''` on the other, and an entity was `&mdash;` against `—`. Each
  // one flips the kernel's numeric / empty / placeholder arms. The `table-fill`
  // slide is the gate half: `\btable\b` matched inside `table-fill`, so the
  // engine walked a slide the mirror's `section.table` selector never selects.
  'tableRowLabels@shapes': {
    row: 'tableRowLabels',
    min: 1,
    section: 'table',
    body: [
      '## Shapes the plain probe cannot reach', '',
      '| Criterion | Note |', '|---|---|',
      '| Speed | fast |', '| Cost | low |', '',
      '| Year | Revenue |', '|---|---|',
      '| [2024](https://example.test) | 4.2 |', '| [2025](https://example.test) | 5.1 |', '',
      '| Logo | Vendor |', '|---|---|',
      '| ![acme](a.png) | Acme |', '| ![beta](b.png) | Beta |', '',
      '| Owner | Task |', '|---|---|',
      '| &mdash; | Triage |', '| &mdash; | Review |',
    ].join('\n'),
    probe: marked('table.lat-row-label'),
  },

  // THE GATE HALF, which the shapes probe only claimed to cover. `table-fill`
  // and `no-table-stripes` are geometry/zebra switches that say nothing about column
  // one; the token walker once matched them because `\btable\b` matches INSIDE
  // `table-fill`, so the engine stamped a slide the mirror's `section.table`
  // selector never selects. Reverting the gate to that regex turned NO test red
  // until this probe existed — the commit that fixed it claimed otherwise.
  //
  // `min: 0` and an EMPTY expectation is the point: both paths must stamp
  // nothing. The anti-vacuity floor other probes rely on cannot apply here, so
  // the guard is the deepEqual against the engine, which the mutation breaks by
  // producing a stamp on one side only.
  'tableRowLabels@gate': {
    row: 'tableRowLabels',
    min: 0,
    section: 'table-fill',
    body: [
      '## Switches say nothing about column one', '',
      '| Workstream | Owner | Q3 |', '|---|---|---|',
      '| Migration | Platform | Complete |', '| Attestation | Legal | In flight |',
    ].join('\n'),
    probe: marked('table.lat-row-label'),
  },

  checklistItemStates: {
    min: 4,
    section: 'checklist',
    body: [
      '## Ship list', '',
      '- [x] Contracts signed', '- [ ] Data migrated',
      '- [-] Runbook drafted', '- [/] Legal sign-off',
      '- [!] Load test', '- [?] Vendor SLA',
    ].join('\n'),
    // The marker becomes CLASSES ON THE <li> here rather than a wrapper span, so the
    // probe reads the class list and the stripped text together — a transform that
    // set the right classes but forgot to strip the marker passes a class-only probe.
    probe: (doc) =>
      [...doc.querySelectorAll('li.state')].map((li) => `${cls(li)}|${li.textContent.trim()}`),
  },

  matrixGridCells: {
    min: 6,
    section: 'matrix-grid',
    // The positional grammar this layout defines is `[x]` / `[-]` / `[ ]`
    // (matrix-grid.docs.md) — one `[x]` per row, a filled cell's trailing text is its
    // label. `[/]` is NOT part of it; a first draft used it, the engine emitted
    // nothing for those cells, and the anti-vacuity floor is what said so rather than
    // a green comparison of two short lists.
    body: [
      '## Levels', '',
      '| Level | Self | Team | Org |', '|---|---|---|---|',
      '| Advanced | [ ] | [-] | [x] Lead |',
      '| Beginner | [x] Junior | [-] | [ ] |',
    ].join('\n'),
    probe: marked('.cell'),
  },

  inlinePills: {
    min: 12,
    // Only the entries that exist BECAUSE the grammar fired. Without this the `code|`
    // literals hold the count up on their own and the floor certifies nothing.
    minMatch: /^(pill|mark)\|/,
    section: 'list-tabular',
    body: [
      '## Pills', '',
      // One row per shape, plus the modifier axes, plus the LITERALS. The literals are
      // half the probe: this grammar reads every single-backtick span in every deck, so
      // a drift that starts promoting `[x]` or `{ ok, scene }` is the failure that
      // matters, and it is invisible to a probe that only feeds it valid pills.
      '1. Shapes',
      '   - `{A}` `{B, tag}` `{C, chip}` `{D, tag-bordered}`',
      '2. More shapes',
      '   - `{E, circle}` `{F, chevron-right}` `{G, chevron-left}` `{H, diamond}`',
      '3. Axes',
      '   - `{I, c1, lg}` `{J, c12, sm}`',
      // The INLINE STATE vocabulary shares this pass, so it shares this probe: `[x]`
      // and `{LABEL}` are disjoint by opening character, and a drift that let one
      // swallow the other would show here as a path disagreement.
      '4. Marks',
      '   - `[x]` `[-]` `[!]` `[?]` `[ ]` `[/]`',
      '5. Literals',
      '   - `[~]` `[X]` `[data-mark]` `{ ok, scene }` `getUserId()` `{K, c13}` `{}`',
      // The escape, on both paths. A backslash survives into the DOM, which is why it
      // replaced the double-backtick form — that one was invisible to the runtime and
      // this arm is what proved it.
      '6. Escaped',
      '   - `\\{LIVE}` and `\\[x]` and `\\[a-z]` and `\\d+`',
    ].join('\n'),
    // Reads BOTH sides of the decision: what became a pill (with its resolved axes),
    // and what stayed a `<code>`. Comparing only the pills would pass a mirror that
    // promoted everything.
    probe: (doc) => [
      ...[...doc.querySelectorAll('span.lat-pill')].map(
        (el) => `pill|${el.getAttribute('data-shape')}|${el.getAttribute('data-c') || '-'}|${el.getAttribute('data-size') || '-'}|${el.textContent}`,
      ),
      // A mark carries its name on `aria-label`, never as text, so the probe reads the
      // label — a path that regressed to a visually-hidden word would show up here as a
      // difference in `textContent`, which is exactly what it should be.
      ...[...doc.querySelectorAll('span.lat-state')].map(
        (el) => `mark|${el.className}|${el.getAttribute('aria-label')}|text=${el.textContent}`,
      ),
      ...[...doc.querySelectorAll('code')].map((el) => `code|${el.textContent}`),
    ],
  },

  // A chart's row RECORD (`{4.2}`) is the chart's, not a pill: the engine leaves the span alone in
  // its pill pass and the runtime's `isOwnedElement` does the same (lib/core/chart-rows.js
  // `ownsRecordSpan`), and the chart family bridges it to the spans each kernel reads. The probe
  // reads what the chart DREW, so a path that made the record a pill (`{4.2}` is a valid pill)
  // draws no bar and fails here. A pill in a label still renders on both paths.
  inlinePillsChartRecord: {
    row: 'inlinePills',
    min: 3,
    // Only a mark that carries its number: a chart that lost the value still draws the row.
    minMatch: /\|\d/,
    section: 'bar',
    body: [
      '## Revenue', '',
      '- EMEA `{4.2}`', '- APAC `{1.8}`', '- AMER `{3.5}`',
    ].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('[data-mark]')]
      .map((el) => `${el.getAttribute('data-label')}|${el.getAttribute('data-value')}`),
  },

  inlinePillsGridRecord: {
    row: 'inlinePills',
    min: 4,
    minMatch: /^cell /,
    section: 'matrix-grid',
    body: [
      '## Levels', '',
      '| Level | Self | Team |', '|---|---|---|',
      '| Advanced | `{todo}` | `{partial}` |',
      '| Beginner | `{done}` | `{todo}` |',
    ].join('\n'),
    probe: marked('.cell'),
  },

  // Both sides of the decision (#2308): what is marked prose AND what is left alone. A probe
  // that only fed it prose would pass a mirror that marked every paragraph in the deck — the
  // exact regression that drops every real eyebrow and subtitle on the floor.
  proseCodeMark: {
    min: 4,
    minMatch: /^prose\|/,
    section: 'content',
    body: [
      '`Eyebrow that is only code`', '',
      '## Heading', '',
      '`A subtitle that is only code`', '',
      'The `background:` shorthand clears every longhand.', '',
      'Two `spans` and `prose` together.', '',
      'An *emphasis* beside `code` renders another element.', '',
      '- A tight item with `code` inside',
      '- `only code`',
      '- Parent with `code`',
      '  - `nested only`',
    ].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('section p, section li')].map(
      (el) => `${el.hasAttribute('data-prose') ? 'prose' : 'plain'}|${el.tagName.toLowerCase()}|${el.textContent.replace(/\s+/g, ' ').trim()}`,
    ),
  },

  slotLabelLift: {
    min: 3,
    section: 'premise',
    body: [
      '## Where we stand', '',
      '- Market. Buyers consolidated onto two vendors.',
      '- Product. Our retention leads the category.',
      '- Risk. One contract carries a third of revenue.',
    ].join('\n'),
    // Same host-text reasoning as `marked`: a lift that creates the label but
    // leaves the original `Market.` text beside it is invisible to the label alone.
    probe: (doc) =>
      [...doc.querySelectorAll('li > .lat-label')].map(
        (el) => `${el.textContent.trim()}|host:${el.parentElement.textContent.trim()}`,
      ),
  },

  // The actors shape: a trailing `{…}` pill stays a SIBLING of the label, so the
  // component's `li > .lat-pill` placement rule matches. The runtime builds the pill before
  // its label lift runs, so the lift has to know a pill span is a chip as well as a `<code>`;
  // when it did not, the pill landed INSIDE the label and rendered inline and unhued in a
  // real marp-cli export (found by driving that export, never by a test).
  'slotLabelLift@actors-pill': {
    row: 'slotLabelLift',
    min: 2,
    minMatch: /pill:\S/,
    section: 'actors',
    body: [
      '## Owners', '',
      '- Owns the scoring model `{Head of Product}`', '  - The one person who can change a weight.',
      '- Runs the weekly review `{Chief of Staff}`', '  - Convenes it and chairs it.',
    ].join('\n'),
    probe: (doc) =>
      [...doc.querySelectorAll('section > * > ul > li, section ul > li')]
        .filter((li) => li.querySelector(':scope > .lat-label'))
        .map((li) => {
          const pill = [...li.children].find((c) => c.classList?.contains('lat-pill'));
          return `${li.querySelector(':scope > .lat-label').textContent.replace(/\s+/g, ' ').trim()}|pill:${pill ? pill.textContent.trim() : ''}`;
        }),
  },

  // The same shape for the other trailing inline kinds. The engine lifts the label BEFORE the
  // inline kinds render, so a trailing avatar `!{…}`, icon `^{…}` or spark `~{…}` is a sibling of
  // the <strong> there. The runtime builds those elements first, and its chip-tail loop knew only
  // `<code>` and a pill, so each landed INSIDE the <strong> (the PR #2755 follow-up). Each kind gets
  // its own probe because the three draw from different data: a kind whose drawing is not on this
  // surface stays a literal `<code>`, which is a chip already, so the floor counts the drawn span.
  'slotLabelLift@actors-avatar': {
    row: 'slotLabelLift',
    min: 2,
    minMatch: /chip:lat-avatar/,
    pluginData: ['avatars'],
    section: 'actors',
    body: [
      '## Owners', '',
      '- Owns the scoring model `!{Ada Okafor}`', '  - The one person who can change a weight.',
      '- Runs the weekly review `!{Grace Hopper}`', '  - Convenes it and chairs it.',
    ].join('\n'),
    probe: (doc) => chipTailProbe(doc),
  },
  'slotLabelLift@actors-icon-spark': {
    row: 'slotLabelLift',
    min: 2,
    minMatch: /chip:lat-(icon|spark)/,
    pluginData: ['icons'],
    section: 'actors',
    body: [
      '## Owners', '',
      '- Owns the scoring model `^{database}`', '  - The one person who can change a weight.',
      '- Runs the weekly review `~{1 3 2 5}`', '  - Convenes it and chairs it.',
    ].join('\n'),
    probe: (doc) => chipTailProbe(doc),
  },

  'slotLabelLift@actors-state': {
    row: 'slotLabelLift',
    min: 2,
    minMatch: /chip:state/,
    section: 'actors',
    body: [
      '## Owners', '',
      '- Owns the scoring model `[x]`', '  - The one person who can change a weight.',
      '- Runs the weekly review `[!]`', '  - Convenes it and chairs it.',
    ].join('\n'),
    probe: (doc) => chipTailProbe(doc),
  },

  // The list contract: a `kpi` written with `-` and nested `1.` reads as the `ol` of tiles with
  // `ul` labels the layout styles, on the engine and after the runtime's mirror alike. The probe
  // reads every list's element and item count, so a mirror that skipped the slide (a Marp render
  // keeps `ul` > `ol`) or rewrote the wrong depth shows as a different sequence.
  listContract: {
    min: 4,
    section: 'kpi',
    body: [
      '## Retention held', '',
      '- 94%', '  1. Gross retention',
      '- 41', '  1. New logos',
      '- 3.1x', '  1. Pipeline coverage',
    ].join('\n'),
    probe: (doc) =>
      [...doc.querySelectorAll('section ul, section ol')].map(
        (l) => `${l.tagName.toLowerCase()}:${l.querySelectorAll(':scope > li').length}`,
      ),
  },

  glossaryListToTable: {
    min: 4,
    section: 'glossary',
    // NESTED bullets — outer li is the term, inner li its one-line definition
    // (glossary.docs.md, and HARD RULE #5). A flat `- ARR. Annual recurring revenue.`
    // is not a glossary entry: the engine leaves the row unsplit, and a first draft
    // compared two identical un-split lists and would have passed while proving
    // nothing about the transform.
    body: [
      '## Terms', '',
      '- ARR', '  - Annual recurring revenue.',
      '- CAC', '  - Cost to acquire a customer.',
      '- NRR', '  - Net revenue retention.',
    ].join('\n'),
    probe: (doc) =>
      [...doc.querySelectorAll('tr')].map((r) =>
        [...r.children].map((c) => c.textContent.trim()).join('|'),
      ),
  },

  glossaryRange: {
    min: 1,
    section: 'glossary',
    // The pill is DERIVED from the first and last term, not authored, so this is a
    // real test of the derivation. Terms go in alphabetical order because the
    // transform reads position, not sort order (glossary.docs.md).
    body: [
      '## Bands', '',
      '- Anchor', '  - A slide that orients the audience.',
      '- Cadence', '  - How much new information per slide.',
      '- Zone', '  - The region a deck is scoped to.',
    ].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('[data-glossary-range]')].map((p) => p.textContent.trim()),
  },

  deckClassPropagate: {
    min: 1,
    section: 'content',
    // A DECK-LEVEL register: `class:` in front matter lands on every section. The
    // runtime does not read it from the markup — it fetches the sibling `.md` — so
    // this probe supplies that fetch, which is the plumbing that made the row look
    // un-probeable. It is the only reason it sat in AWAITING_PROBE.
    body: '## Title\n\nBody.',
    deck: ['---', 'theme: indaco', 'class: dark', '---', '', '<!-- @meta{layout=content} -->', '', '## Title', '', 'Body.'].join('\n'),
    frontMatter: ['---', 'theme: indaco', 'class: dark', '---', '', '## Title', '', 'Body.', ''].join('\n'),
    // SORTED, and that is load-bearing. Measured, the engine emits `content dark
    // form` and the runtime `content form dark` — the same set applied in a different
    // order. Order is not what `mirrored` promises here; membership is.
    probe: (doc) => [...doc.querySelectorAll('section')].map((sec) => cls(sec)),
  },

  // THE SWITCH PRECEDENCE (lib/core/switches.mjs): a deck-wide `no-X` reaches every slide, a slide's
  // `with-X` beats it and `silent`, and `silent` turns off the bands it covers. The probe reads only
  // switch tokens, so the comparison is about the settle and not about the rest of the class list.
  switchSettle: {
    min: 3,
    section: 'content with-progress silent',
    body: '## Title\n\nBody.',
    deck: ['---', 'theme: indaco', 'class: no-progress no-pagination', '---', '', '<!-- @meta{layout=content, class=with-progress silent} -->', '', '## Title', '', 'Body.'].join('\n'),
    frontMatter: ['---', 'theme: indaco', 'class: no-progress no-pagination', '---', '', '## Title', '', 'Body.', ''].join('\n'),
    probe: (doc) => [...doc.querySelectorAll('section')].flatMap((sec) =>
      [...sec.classList].filter((c) => /^(no|with)-|^silent$/.test(c)).sort()),
  },

  // THE HEADING PERIOD in a Marp render (svg-wrapped slides, where the runtime applies it): a deck
  // `no-period` strips, one slide's `with-period` adds. Two rows, one deck, one probe each.
  stripHeadingPeriods: {
    min: 2,
    section: 'content',
    body: '## Stripped.',
    deck: ['---', 'theme: indaco', 'class: no-period', '---', '', '<!-- @meta{layout=content} -->', '', '## Stripped.', '', '### Sub *head.*', '',
      '---', '', '<!-- @meta{layout=content, class=with-period} -->', '', '## Added'].join('\n'),
    frontMatter: ['---', 'theme: indaco', 'class: no-period', '---', '', '## Stripped.', ''].join('\n'),
    markup: [
      `<svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject width="1280" height="720">${marpShaped('content', '## Stripped.\n\n### Sub *head.*')}</foreignObject></svg>`,
      `<svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject width="1280" height="720">${marpShaped('content with-period', '## Added')}</foreignObject></svg>`,
    ].join(''),
    probe: (doc) => [...doc.querySelectorAll('h2, h3')].map((h) => h.textContent.trim()),
    minMatch: /[^.]$/,
  },
  'addHeadingPeriods': {
    min: 1,
    section: 'content with-period',
    body: '## Added',
    deck: ['---', 'theme: indaco', 'class: no-period', '---', '', '<!-- @meta{layout=content, class=with-period} -->', '', '## Added', '', '## Asked?'].join('\n'),
    frontMatter: ['---', 'theme: indaco', 'class: no-period', '---', '', '## Added', ''].join('\n'),
    markup: `<svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject width="1280" height="720">${marpShaped('content with-period', '## Added\n\n## Asked?')}</foreignObject></svg>`,
    probe: (doc) => [...doc.querySelectorAll('h2')].map((h) => h.textContent.trim()),
    minMatch: /\.$/,
  },

  defaultComponent: {
    min: 1,
    section: '',
    // A slide naming no component at all. The default is resolved from the deck's
    // front matter, so this needs the same fetch as the row above.
    body: '## Title\n\nBody.',
    deck: ['---', 'theme: indaco', '---', '', '## Title', '', 'Body.'].join('\n'),
    frontMatter: ['---', 'theme: indaco', '---', '', '## Title', '', 'Body.', ''].join('\n'),
    probe: (doc) =>
      [...doc.querySelectorAll('section')].map((sec) =>
        [...sec.classList].filter((c) => COMPONENT_NAMES.has(c)).sort().join(' '),
      ),
  },

  'imagery prose → the .image-text panel': {
    min: 1,
    section: 'image',
    // A `topic` row rather than a `plugin` row. It was listed as needing a real
    // background image and the layout measurement after it — it does not:
    // `wrapImageTextToDom` is pure DOM, folding the slide's prose into a panel and
    // leaving an image-only slide alone. jsdom is enough.
    body: '![The site](./photo.jpg)\n\n## The site today\n\nTwo thirds of the floor is unused after the move.',
    // The runtime's input carries no picture: on the engine side the slide's photo is lifted
    // out of the prose flow before this transform sees it, and marp-core's own
    // advanced-background machinery takes it on the export side. What the row claims
    // is which PROSE nodes get folded, so the probe compares that structure.
    markup: '<section class="image"><h2>The site today</h2>' +
      '<p>Two thirds of the floor is unused after the move.</p></section>',
    probe: (doc) =>
      [...doc.querySelectorAll('.image-text')].map((p) =>
        [...p.children].map((c) => `${c.tagName}:${c.textContent.trim()}`).join('|'),
      ),
  },
};

/**
 * `mirrored` rows with no comparison yet, and why. FAILS ON A STALE ENTRY, so
 * the list can only shrink: an entry here that has gained a probe, or that no
 * longer reads `mirrored`, is an error.
 */
const AWAITING_PROBE = {
  // Both render paths call one pure function (lib/core/component-spectrum.js, unit-tested in
  // test/unit/core/component-spectrum.test.js), but the shipped catalog is empty: no component
  // opts out yet, so a render has nothing to compare. Add the probe with the first opt-out, and
  // drop this entry in the same change.
  componentSpectrum: 'no shipped component has a `spectrum` answer yet; the shared kernel is unit-tested',
  // Holds only `componentSpectrum` (above) and the mechanism stays. Every other `mirrored` row now renders through both
  // paths and compare. The three that were listed here were listed because a first
  // pass believed them un-probeable, and all three reasons were wrong: the two
  // deck-level registers just needed the front-matter fetch the harness now
  // supplies, and the imagery row needed no image and no measurement at all —
  // `wrapImageTextToDom` is pure DOM. Keeping an empty list is the point: a new
  // `mirrored` row with no probe must either get one or land here with a reason,
  // and a reason in a diff is a thing a reviewer can disagree with.
};

test('marp fidelity — a `mirrored` claim is attested by rendered output', async (t) => {
  const mirrored = LEDGER.filter((e) => e.coverage === 'mirrored');
  const key = (e) => e.plugin || e.topic;

  await t.test('the bundle under test exists', () => {
    assert.ok(
      fs.existsSync(RUNTIME_BUNDLE),
      `${RUNTIME_BUNDLE} is missing — run \`npm run build\` (it is generated, not committed)`,
    );
  });

  await t.test('every mirrored row either has a probe or is a declared gap', () => {
    // Anti-vacuity for the file as a whole: if the ledger were empty or the
    // coverage string were renamed, every per-probe test below would silently
    // stop running.
    assert.ok(mirrored.length >= 10, `expected >=10 mirrored rows, found ${mirrored.length}`);
    for (const e of mirrored) {
      const k = key(e);
      const probed = PROBES[k] || Object.values(PROBES).some((p) => p.row === k);
      assert.ok(
        probed || AWAITING_PROBE[k],
        `${k} claims to be mirrored with no probe and no declared reason — a claim nothing checks`,
      );
    }
  });

  await t.test('the awaiting-probe list is not stale', () => {
    for (const k of Object.keys(AWAITING_PROBE)) {
      const row = mirrored.find((e) => key(e) === k);
      assert.ok(row, `${k} is listed as awaiting a probe but no longer claims to be mirrored — drop it`);
      assert.ok(
        !PROBES[k] && !Object.values(PROBES).some((p) => p.row === k),
        `${k} now has a probe — remove it from AWAITING_PROBE`,
      );
    }
  });

  await t.test('every probe names a real mirrored row', () => {
    for (const k of Object.keys(PROBES)) {
      // A probe may carry a `row` when several probes cover one ledger row from
      // different angles — one shape per probe reads better than one probe with a
      // deck that tries to be every shape at once.
      const row = PROBES[k].row || k;
      assert.ok(
        mirrored.some((e) => key(e) === row),
        `there is a probe for ${row}, which is not a mirrored ledger row`,
      );
    }
  });

  for (const [k, spec] of Object.entries(PROBES)) {
    await t.test(`${k} — the engine and the runtime bundle render the same thing`, async () => {
      // ONE body, two renderings. `deck` and `markup` are derived unless a probe
      // overrides them — `deck` when the claim needs front matter, `markup` when the
      // runtime legitimately receives something different from what the author wrote.
      const deck = spec.deck || `<!-- @meta{class=${spec.section}} -->\n\n${spec.body}`;
      const markup = spec.markup || marpShaped(spec.section, spec.body);
      const engineOut = spec.probe(renderEngine(deck));
      // THE FLOOR MUST COUNT THE THING THE ROW IS ABOUT, not the probe's whole output.
      // `inlinePills` reads both what became a pill or a mark AND what stayed a `<code>`,
      // because a mirror that promoted everything would otherwise pass. But that makes the
      // literals part of the array, so a mutation turning the grammar OFF entirely left
      // 17/17 green: every pill fell back to a `<code>` and the count never dropped.
      // Measured — `escapedText`→null, `resolve()`→null, and both at once all passed.
      // `minMatch` narrows the floor to the entries that only exist when the row's
      // transform actually fired.
      const counted = spec.minMatch ? engineOut.filter((e) => spec.minMatch.test(e)) : engineOut;
      assert.ok(
        counted.length >= spec.min,
        `the engine produced ${counted.length} of the thing ${k} claims (floor ${spec.min}) — ` +
          'the deck or the probe selector is wrong, and without this the comparison below would ' +
          'be two empty arrays passing forever',
      );
      const runtimeOut = spec.probe(await renderRuntime(markup, spec.frontMatter, spec.pluginData));
      assert.deepEqual(
        runtimeOut,
        engineOut,
        `${k} is claimed as mirrored, but the runtime bundle renders something else. ` +
          'A reader of the VS Code Marp preview does not see what a reader of the engine render sees.',
      );
    });
  }
});
