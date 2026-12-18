/**
 * Integration: WHICH Mermaid families actually honor `look: 'handDrawn'`.
 *
 * A four-family claim — flowchart, state, class, ER — was repeated through
 * `engineering/mermaid.md` §5.3e, two decision records and issue #1674 without anyone
 * measuring it. It is wrong: `mindmap` and `requirementDiagram` go through rough.js too,
 * so a sketch deck draws SIX families by hand. The mindmap error mattered most, because
 * the docs listed it explicitly among the families that "ignore `look` entirely" — an
 * author reading that would not have known their mind map already matched the finish.
 *
 * A table in prose cannot survive a Mermaid upgrade. This derives the answer from the
 * installed Mermaid instead: render every family TWICE, once with `look: 'handDrawn'` and
 * once without, and count rough nodes in each. The list is then a measurement with a date
 * on it rather than a claim.
 *
 * COUNT ROUGH NODES, DO NOT DIFF BYTES. Two families emit different output under
 * `handDrawn` while producing no rough geometry at all — `gitGraph` (a random commit hash)
 * and `architecture-beta` (a random Iconify element id). A byte comparison reports both as
 * hand-drawn, which is how a re-derivation of this table would go wrong in the obvious way.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..', '..');
// The HOST's locked page runs Mermaid's page role (lib/plugins/host-page-worker.js, mermaid.page.js); a job names both.
const WORKER = path.join(REPO, 'lib', 'plugins', 'host-page-worker.js');
const PAGE_JOB = { plugin: 'mermaid', module: path.join(REPO, 'lib', 'plugins', 'mermaid', 'mermaid.page.js') };
const { engineInitConfig } = require('../../../lib/plugins/mermaid/shared/init-directive');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome.js');
const CHROME = resolveChrome();

/** One minimal, VALID definition per family the engine's `MERMAID_KINDS` recognizes. */
const FAMILIES = {
  flowchart: 'flowchart LR\n  A["Alpha"] --> B["Beta"]',
  state: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy: start',
  class: 'classDiagram\n  class Order { +String id }\n  Order <|-- Rush',
  er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
  mindmap: 'mindmap\n  root((Core))\n    Alpha\n    Beta',
  requirement: 'requirementDiagram\n  requirement r1 {\n    id: 1\n    text: "Text here"\n'
    + '    risk: high\n    verifymethod: test\n  }\n  element e1 {\n    type: service\n  }\n'
    + '  e1 - satisfies -> r1',
  sequence: 'sequenceDiagram\n  A->>B: hello\n  B-->>A: hi',
  gantt: 'gantt\n  dateFormat YYYY-MM-DD\n  title T\n  section S\n  Task :a1, 2026-01-01, 20d',
  pie: 'pie showData\n  title T\n  "A" : 40\n  "B" : 60',
  journey: 'journey\n  title T\n  section S\n    Step: 4: User',
  timeline: 'timeline\n  title T\n  2024 : One\n  2025 : Two',
  quadrant: 'quadrantChart\n  title T\n  x-axis "L" --> "R"\n  y-axis "D" --> "U"\n  "P": [0.4, 0.6]',
  gitGraph: 'gitGraph\n  commit\n  branch dev\n  commit',
  sankey: 'sankey-beta\nA,B,10\nB,C,10',
  xychart: 'xychart-beta\n  title "T"\n  x-axis [a, b]\n  y-axis "y" 0 --> 10\n  line [3, 7]',
  c4: 'C4Context\n  title T\n  Person(a, "A", "d")\n  System(b, "B", "d")\n  Rel(a, b, "uses")',
  block: 'block-beta\n  columns 2\n  a["A"] b["B"]',
  packet: 'packet-beta\n  0-7: "Head"\n  8-15: "Body"',
  architecture: 'architecture-beta\n  group g(cloud)[Net]\n  service s1(server)[Api] in g\n'
    + '  service s2(database)[Db] in g\n  s1:R --> L:s2',
};

/** Measured 2026-08-18 against Mermaid 11.14. Update WITH a re-measurement, never by hand. */
// Mermaid 11.17 added C4 (re-measured 2026-11-06, engineering/mermaid.md §5.3e).
const HONORS_LOOK = ['flowchart', 'state', 'class', 'er', 'mindmap', 'requirement', 'c4', 'block'];

/**
 * What Mermaid calls each fixture back, so the table cannot be answered by the WRONG
 * FAMILY. Every entry above is a string keyed by a name nothing verifies: paste a
 * flowchart definition under `mindmap:` and this file happily reports that mindmap honors
 * `look`. `aria-roledescription` is Mermaid's own answer to "what did I just draw", so it
 * is the one reading that cannot be faked by editing the fixture.
 */
const ROLE_DESCRIPTION = {
  flowchart: 'flowchart-v2', state: 'stateDiagram', class: 'classDiagram', er: 'er',
  mindmap: 'mindmap', requirement: 'requirement', sequence: 'sequence', gantt: 'gantt',
  pie: 'pie', journey: 'journey', timeline: 'timeline', quadrant: 'quadrantChart',
  gitGraph: 'gitGraph', sankey: 'sankey', xychart: 'xychart', c4: 'c4', block: 'block',
  packet: 'packet', architecture: 'architecture',
};

/** Mermaid's own name for the diagram it drew. */
function roleOf(svg) {
  return ((svg || '').match(/aria-roledescription="([^"]*)"/) || [])[1] || null;
}

function render(withLook, definitions = Object.values(FAMILIES), themeVars = { fontSize: '14px' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'look-'));
  try {
    const jobFile = path.join(dir, 'job.json');
    const outFile = path.join(dir, 'out.json');
    fs.writeFileSync(jobFile, JSON.stringify({ ...PAGE_JOB,
      pkgRoot: REPO, chromePath: CHROME, backgroundColor: 'transparent', outFile,
      diagrams: definitions.map((definition) => ({
        definition,
        config: engineInitConfig(themeVars, withLook ? { look: 'handDrawn' } : {}),
      })),
    }));
    try {
      execFileSync(process.execPath, [WORKER, jobFile], { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (_e) { /* per-diagram failures are data in the result file */ }
    return JSON.parse(fs.readFileSync(outFile, 'utf8')).results;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Rough nodes in the RENDERED body — past the `<style>`, whose rules mention the class too. */
function roughNodes(svg) {
  return ((svg || '').split('</style>').pop().match(/class="[^"]*rough-node/g) || []).length;
}

describe('which families honor look: handDrawn', { skip: skipWithoutChrome(CHROME) }, () => {
  test('every family still renders — a broken fixture would read as "ignores look"', () => {
    // The failure mode this guards: a definition that stops parsing on a Mermaid upgrade
    // produces no SVG, hence no rough nodes, hence a silent demotion out of the list.
    const classic = render(false);
    const failed = Object.keys(FAMILIES).filter((_n, i) => !classic[i].ok);
    assert.deepEqual(failed, [], 'these fixtures no longer parse, so their look answer is meaningless');
    // …and each one is the family it is filed under. See ROLE_DESCRIPTION.
    const misfiled = Object.keys(FAMILIES)
      .map((name, i) => [name, roleOf(classic[i].svg)])
      .filter(([name, role]) => role !== ROLE_DESCRIPTION[name])
      .map(([name, role]) => `${name} rendered as ${role}`);
    assert.deepEqual(misfiled, [],
      'a fixture is not the family it is keyed under, so this table is measuring the wrong '
      + 'diagram. Either the fixture was edited or Mermaid renamed a role.');
  });

  test('the honoring set is exactly what was measured', () => {
    const classic = render(false);
    const hand = render(true);
    const honors = Object.keys(FAMILIES).filter((_n, i) =>
      hand[i].ok && classic[i].ok && roughNodes(hand[i].svg) > roughNodes(classic[i].svg));

    assert.deepEqual(honors.sort(), [...HONORS_LOOK].sort(),
      'the set of families Mermaid draws through rough.js changed. That is not a bug — it is '
      + 'an upstream capability moving — but engineering/mermaid.md §5.3e publishes this list '
      + 'to authors, so re-measure, update HONORS_LOOK, and update the table there.');
  });

  test('mindmap and requirementDiagram are in it — the two the docs got wrong', () => {
    // Pinned by name, so a regression names itself instead of surfacing as a set diff.
    const hand = render(true);
    for (const family of ['mindmap', 'requirement']) {
      const i = Object.keys(FAMILIES).indexOf(family);
      assert.equal(roleOf(hand[i].svg), ROLE_DESCRIPTION[family],
        `the ${family} fixture did not render as a ${family}`);
      assert.ok(roughNodes(hand[i].svg) > 0,
        `${family} used to be documented as ignoring \`look\`, and does not — it must keep `
        + 'producing rough nodes, or a sketch deck loses hand shapes it currently has');
    }
  });
});

// Mermaid 11.17 moved C4 onto its node renderer, which writes box colors INLINE, so the palette
// reaches C4 only through `c4Colors` (init-directive.js) and the relationship labels need the CSS
// re-center in mermaid.styles.css. Both lean on Mermaid internals; this arm fails the day either
// moves (red-team and inversion review of #3051).
// `c4Colors` sends TOKENS (`var(--cat-N-pale)`), not the resolved hex, so a box keeps following the
// slide's scheme under the player's dark toggle (#4083, engineering/decisions/2026-12-12-a11y-dark-side.md).
// The hex in PALETTE only gates which keys go out; the box must carry the token.
describe('C4 keeps the deck palette and still needs the label re-center', { skip: skipWithoutChrome(CHROME) }, () => {
  const C4 = 'C4Context\n  Person(u, "User")\n  System(s, "Ledger")\n  Rel(u, s, "reads")';
  const PALETTE = { fontSize: '14px', fillType0: '#ABCDEF', fillType1: '#FEDCBA', primaryBorderColor: '#123456' };
  test('a C4 box carries the palette fill, not Mermaid\'s stock navy', () => {
    const [r] = render(false, [C4], PALETTE);
    assert.ok(r.ok, 'the C4 fixture renders');
    // `(?:(?!c4-)…)` stops a match at the next C4 element, so another box's fill cannot satisfy it.
    assert.match(r.svg, /c4-person"(?:(?!c4-)[\s\S])*?fill:var\(--cat-1-pale\)/, 'the person box takes fillType0\'s token');
    assert.match(r.svg, /c4-system"(?:(?!c4-)[\s\S])*?fill:var\(--cat-2-pale\)/, 'the system box takes fillType1\'s token');
    assert.doesNotMatch(r.svg, /#ABCDEF|#FEDCBA/i, 'no baked palette hex: a box frozen at one scheme breaks the dark toggle');
    assert.doesNotMatch(r.svg, /#08427B/i, 'no stock C4 navy survives');
  });
  test('Mermaid still places a relationship label past its line\'s midpoint (the CSS cancels that)', () => {
    const [r] = render(false, [C4], PALETTE);
    const m = r.svg.match(/<line x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)"[^>]*\/?>(?:<\/line>)?<text x="([\d.]+)"/);
    assert.ok(m, 'a relationship is a <line> followed by its label <text>');
    const mid = (Number(m[1]) + Number(m[2])) / 2;
    assert.ok(Number(m[3]) - mid > 5, `label x ${m[3]} vs midpoint ${mid}: if Mermaid now centers C4 labels itself, drop the translate in mermaid.styles.css`);
  });
  test('Mermaid puts a [technology] line its font size plus 5px below the label (the CSS lifts it by exactly that)', () => {
    const [r] = render(false, ['C4Context\n  Person(u, "User")\n  System(s, "Ledger")\n  Rel(u, s, "reads", "HTTPS")'], PALETTE);
    assert.ok(r.ok, 'the C4 fixture with a technology renders');
    const m = r.svg.match(/<line [^>]*\/?>(?:<\/line>)?<text [^>]*?y="([\d.]+)"[^>]*?font-size: ([\d.]+)px[^>]*>(?:<tspan[^>]*>)?reads(?:<\/tspan>)?<\/text><text [^>]*?y="([\d.]+)"[^>]*>(?:<tspan[^>]*>)?\[HTTPS\]/);
    assert.ok(m, 'a relationship is a <line>, its label <text>, then its [technology] <text>');
    const gap = Number(m[3]) - Number(m[1]);
    assert.ok(Math.abs(gap - (Number(m[2]) + 5)) < 0.5, `technology line ${gap}px below its label at font size ${m[2]}: the "1.85em - 5px" lift in mermaid.styles.css assumes font size + 5`);
  });
});

