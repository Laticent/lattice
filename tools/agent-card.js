
/**
 * Agent cards — one validated source, one rendered layout.
 *
 * An agent that reports to the owner (the 🚦 pre-merge, 📋 standup, 🎯
 * continuation and ❓ decision cards, the 🛰️ fleet board, a desk's 📶
 * completion meter and the 🗺️ plan) writes a small YAML file instead of hand-wrapping text.
 * `validateCard` checks it against a JSON Schema plus the
 * consistency rules in `engineering/workflow/post-merge.md` §One layout for all four cards,
 * and `renderCard` prints the card: 38 columns, label line above value line,
 * CAPS on the critical value, fenced. The layout is correct by construction, so
 * nothing downstream has to lint it. The fleet board is the one exception to
 * "one fence": it prints several fenced cards, each with a link row under it,
 * because a link inside a fence cannot be clicked (workflow/fleet.md §🛰️ Fleet board).
 *
 * Lives in `tools/`, not `lib/`: `ajv` is a devDependency and `lib/` ships to every
 * consumer (HARD RULE-backed ownership gate). Pure and fs-free: the CLI
 * (`tools/card.js`) reads the YAML and calls this. Contract: `engineering/workflow.md`.
 */

const Ajv = require('ajv');
const { growthLines, KINDS } = require('./pr-growth');
const { bareGlyph, deskName, ledgerFromTags, parseTags } = require('./fleet-meta');
const { countErrors } = require('./count-check');
const { plainWordsErrors } = require('./plain-words');
const { planErrors, planExpects } = require('./lib/proof-plan');
const { browserErrors, browserSummary, browserTable } = require('./lib/browser-table');
// The 🚦 card's one format: layout primitives and heading from the approval core, shared with every reader.
const { CARD_REPLY, cardHeading, displayWidth, WIDTH, wrap } = require('./cabina/core/card-format.mjs');
const MAX_FIELD_LINES = 2;
const MAX_NESTED_LINES = 3;

// One non-empty line: a block scalar or a blank value would print mangled.
const str = { type: 'string', pattern: '^[^\\r\\n]*\\S[^\\r\\n]*$' };

// The fleet board's loudness scale, loudest first (workflow/fleet.md §🛰️ Fleet board).
const FLEET_LEVELS = [
  { name: 'needs-you', icon: '🔴' },
  { name: 'at-risk', icon: '🟠' },
  { name: 'moving', icon: '🟢' },
  { name: 'review', icon: '🔵' },
  { name: 'done', icon: '✅' },
];
const FLEET_LEVEL_NAMES = FLEET_LEVELS.map((l) => l.name);
const fleetIcon = (level) => FLEET_LEVELS.find((l) => l.name === level).icon;
const fleetRank = (level) => FLEET_LEVEL_NAMES.indexOf(level);
/**
 * A line of work is as loud as its loudest session, child sessions included,
 * so a 🔴 child is never hidden under a ✅ or 🟢 parent.
 */
/**
 * What the board copies from list_sessions and the PRs it already read, per session
 * (workflow/fleet.md §🛰️ Fleet board): no extra call. `status_detail` is the session's
 * automatic `post_turn_summary.status_detail`, `task_summary` its fallback; `tags` its
 * session tags (`pr:<N>` joins it to its PR; `card:`, `needs:owner`, `blocked:` grade
 * it); `head` the PR head the board read; `session_note` stands in for a session link
 * the board cannot make ("Kirk's session, not visible here").
 */
const FLEET_SESSION_FIELDS = {
  status_detail: str,
  task_summary: str,
  tags: { type: 'array', items: { type: 'string' } },
  head: { type: 'string', pattern: '^[0-9a-f]{7,40}$' },
  session_note: str,
};
const fleetLoudest = (x) => Math.min(fleetRank(x.level), ...(x.children || []).map((k) => fleetRank(k.level)));

/**
 * Completion-meter stages (workflow/fleet.md §Desks, "Completion meter"). Weights are
 * in hundredths so the sum stays an integer and the percent never drifts with
 * float error. The first two belong to an item with no PR; the rest are read
 * from the item's PR on GitHub. A closed PR counts 1 only when it is marked
 * `dropped` with a reason. `order` is the count line's order: most done first.
 */
const METER_STAGES = [
  { name: 'not-started', label: 'not started', weight: 0, pr: false, order: 7 },
  { name: 'working', label: 'working', weight: 25, pr: false, order: 5 },
  { name: 'pr-open', label: 'PR open', weight: 50, pr: true, order: 4 },
  { name: 'green', label: 'green', weight: 75, pr: true, order: 3 },
  { name: 'queued', label: 'queued', weight: 90, pr: true, order: 2 },
  { name: 'merged', label: 'merged', weight: 100, pr: true, order: 0 },
  { name: 'closed', label: 'closed', weight: 0, pr: true, order: 8 },
];
const meterStage = (name) => METER_STAGES.find((s) => s.name === name);
const day = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const ledgerId = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,11}$' };
const METER_SCHEMA = {
  type: 'object',
  required: ['today', 'items'],
  additionalProperties: false,
  properties: {
    today: day,
    previous: {
      type: 'object',
      required: ['date', 'percent', 'ids'],
      additionalProperties: false,
      properties: {
        date: day,
        percent: { type: 'integer', minimum: 0, maximum: 100 },
        ids: { type: 'array', items: ledgerId },
      },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'stage'],
        additionalProperties: false,
        properties: {
          id: ledgerId,
          title: str,
          pr: { type: 'integer', minimum: 1 },
          stage: { enum: METER_STAGES.map((s) => s.name) },
          merged: day,
          dropped: str,
          blocking: { type: 'boolean' },
        },
      },
    },
  },
};

/**
 * Where the owner looks (owner, 2026-12-06: "where do i see these. this ask is not useful without
 * session information"; then "A. A claude.ai page", for the renders): the session the work lives in,
 * and the PR comment that links the renders page. Printed as clickable links under the card's fence.
 */
const SEE = {
  type: 'object',
  required: ['session', 'renders'],
  additionalProperties: false,
  properties: {
    session: { type: 'string', pattern: '^https://claude\\.ai/code/session_\\w+$' },
    renders: { type: 'string', pattern: '^https://github\\.com/[\\w.-]+/[\\w.-]+/pull/\\d+#issuecomment-\\d+$' },
  },
};

/**
 * An ask that needs the owner to look at something: a sign-off; renders or screenshots; "look at",
 * "look over", "look right"; light and dark; approving or reviewing an export, a render, a PDF or a
 * deck; export bytes; a hold for another deck. The checker's sample asks (2026-12-06) are the tests.
 */
const LOOK = new RegExp(
  [
    String.raw`\bsign[- ]?off\b`,
    String.raw`\b(?:look|looks|looking)\s+(?:at|over|right)\b`,
    String.raw`\b(?:take|have)\s+a\s+look\b`,
    String.raw`\brenders\b`,
    String.raw`\bscreenshots?\b`,
    String.raw`\blight and dark\b`,
    String.raw`\b(?:approve|ok|okay|review|check)\s+the\s+(?:new\s+)?(?:export(?:ed)?|renders?|pdf|deck|screenshots?)\b`,
    String.raw`\bexport(?:ed)?\s+bytes\b`,
    String.raw`\bhold\b[^.?!]*\bfor\s+(?:the|a|another)\s+(?:\w+\s+)?deck\b`,
  ].join('|'),
  'i',
);

/**
 * The owner-facing ask texts of a 🚦 or ❓ card: what the owner is asked or picks, never the evidence
 * and never the agent's own next step (`raise_it`). PURE.
 */
function askTexts(card) {
  if (card.card === 'pre-merge') return [card.ask, card.ceiling?.takes].filter((t) => typeof t === 'string');
  if (card.card === 'decision') {
    // Runs before the schema check, so any shape may arrive: read only arrays and strings.
    const list = (v) => (Array.isArray(v) ? v : []);
    return [
      ...list(card.decisions).flatMap((x) => [x?.question, x?.why, ...list(x?.options).map((o) => o?.label)]),
      ...list(card.defaults).map((x) => x?.question),
      ...list(card.questions).map((x) => x?.question),
    ].filter((t) => typeof t === 'string');
  }
  return [];
}

/** A card that asks the owner to look must say where: `see.session` and `see.renders`. PURE. */
function lookErrors(card) {
  if (card.see || !['pre-merge', 'decision'].includes(card.card)) return [];
  const asks = askTexts(card).filter((t) => LOOK.test(t));
  if (!asks.length) return [];
  return [
    `see: this card asks the owner to look ("${asks[0].slice(0, 40)}"), so it needs see.session (the session's claude.ai/code link) and see.renders (the PR comment that links the renders page): workflow/communication.md §Merges, rule 2`,
  ];
}

/**
 * The owner's earlier calls on a question's subject (owner, 2026-12-18, event 2a27495f;
 * workflow/decision-card.md §Earlier calls): what the asker searched, and each call found with its date.
 * `reverses` marks a call the recommendation or default would undo.
 */
const EARLIER_CALLS = {
  type: 'object',
  required: ['searched', 'calls'],
  additionalProperties: false,
  properties: {
    searched: str,
    calls: {
      type: 'array',
      items: {
        type: 'object',
        required: ['date', 'said', 'where'],
        additionalProperties: false,
        properties: { date: str, said: str, where: str, reverses: { type: 'boolean' } },
      },
    },
  },
};

/** Each earlier call's date must be a real YYYY-MM-DD day. PURE: pushes into `errors`. */
function earlierCallDateErrors(ec, where, errors) {
  ec.calls.forEach((c, j) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || Number.isNaN(dayNumber(c.date))) {
      errors.push(`${where}.calls[${j}].date: "${c.date}" is not a YYYY-MM-DD date`);
    }
  });
}

const SCHEMAS = {
  'pre-merge': {
    type: 'object',
    required: ['card', 'pr', 'pick', 'confidence', 'first_grade', 'code_review', 'raise_it', 'raised', 'change', 'proof', 'risk'],
    additionalProperties: false,
    properties: {
      card: { const: 'pre-merge' },
      pr: { type: 'integer', minimum: 1 },
      title: str,
      ask: str,
      see: SEE,
      pick: {
        type: 'object',
        required: ['verdict', 'why'],
        additionalProperties: false,
        properties: { verdict: { enum: ['merge', 'hold'] }, why: str },
      },
      confidence: {
        type: 'object',
        required: ['level', 'limited_by', 'graded_by'],
        additionalProperties: false,
        properties: { level: { enum: ['low', 'medium', 'high', 'very high'] }, limited_by: str, graded_by: str },
      },
      // The checker's first grade, before any raise round, and the code review that ran before it
      // (workflow/pre-merge-card.md §Proof plan first). /confidence reads both to show first-card levels.
      first_grade: { enum: ['low', 'medium', 'high', 'very high'] },
      code_review: str,
      // One row per claim in the PR body's proof plan: its proof, or the owner's steps for a claim
      // only a device, a person or the post-merge run can prove (tools/lib/proof-plan.js).
      plan: {
        type: 'array',
        items: {
          type: 'object',
          required: ['claim'],
          additionalProperties: false,
          properties: { claim: { type: 'integer', minimum: 1 }, proof: str, steps: str },
        },
      },
      // Filled by `npm run card` from the PR body, never typed by hand: the parsed proof plan.
      proof_plan: { type: ['object', 'null'] },
      // The browser table (workflow/pre-merge-card.md §Pre-merge card, "The browser table";
      // tools/lib/browser-table.js): one row per claim with a cell per browser, or one line,
      // "no browser surface: <why>", for a change no browser runs.
      browsers: {
        // One type list rather than oneOf, so a bad row prints its own error and not a "must be text" one.
        type: ['string', 'array'],
        pattern: '^[^\\r\\n]*\\S[^\\r\\n]*$',
        minItems: 1,
        items: {
          type: 'object',
          required: ['claim'],
          additionalProperties: false,
          properties: { claim: { type: 'integer', minimum: 1 }, chromium: str, firefox: str, webkit: str, iphone_simulator: str },
        },
      },
      raise_it: str,
      raised: str,
      // Below VERY HIGH: why the card cannot go higher, what it would take, and who could do it
      // (workflow/pre-merge-card.md §Pre-merge card, "The ceiling"). The merge question shows it.
      ceiling: {
        type: 'object',
        required: ['why', 'takes', 'who'],
        additionalProperties: false,
        properties: { why: str, takes: str, who: str },
      },
      change: {
        type: 'object',
        required: ['what', 'why'],
        additionalProperties: false,
        properties: { what: str, why: str, how: str },
      },
      proof: {
        type: 'object',
        required: ['ran'],
        additionalProperties: false,
        properties: { ran: str, read_by: str, not_run: str, gaps: str },
      },
      risk: {
        type: 'object',
        required: ['if_wrong', 'revert', 'left_behind'],
        additionalProperties: false,
        properties: { if_wrong: str, revert: str, left_behind: str },
      },
      // Filled by `npm run card` from git (tools/lib/fence.js), never typed by hand: the records and
      // measuring tools this branch edits. When it lists any, `fence_ask` must say what the owner approves.
      fence: {
        type: 'object',
        required: ['base', 'paths'],
        additionalProperties: false,
        properties: {
          base: { type: 'string' },
          paths: {
            type: 'array',
            items: { type: 'object', required: ['path', 'why'], additionalProperties: false, properties: { path: str, why: str } },
          },
        },
      },
      fence_ask: str,
      // Filled by `npm run card` from git (tools/work-kinds.js), never typed by hand: the kinds of work the
      // branch touches. /confidence reads the printed row to tag a miss with its kind.
      kinds: { type: 'array', items: { type: 'string' } },
      // Filled by `npm run card` from git (tools/pr-growth.js), never typed by hand.
      growth: {
        type: 'object',
        required: ['base', 'rows'],
        properties: {
          base: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              required: ['kind', 'added', 'removed', 'files'],
              additionalProperties: false,
              properties: {
                kind: { enum: KINDS },
                added: { type: 'integer', minimum: 0 },
                removed: { type: 'integer', minimum: 0 },
                files: { type: 'integer', minimum: 0 },
              },
            },
          },
        },
      },
    },
  },
  standup: {
    type: 'object',
    required: ['card', 'pr', 'sha', 'state', 'thread'],
    additionalProperties: false,
    properties: {
      card: { const: 'standup' },
      pr: { type: 'integer', minimum: 1 },
      sha: { type: 'string', pattern: '^[0-9a-f]{7,40}$' },
      state: str,
      thread: {
        type: 'object',
        required: ['swimlane', 'card', 'branch', 'completed', 'on_deck'],
        additionalProperties: false,
        properties: {
          swimlane: str,
          card: str,
          branch: str,
          completed: str,
          on_deck: str,
          notes: str,
        },
      },
    },
  },
  continuation: {
    type: 'object',
    required: ['card', 'swimlane', 'context', 'priorities'],
    additionalProperties: false,
    properties: {
      card: { const: 'continuation' },
      swimlane: str,
      ask: str,
      first: str,
      agents: { type: 'integer', minimum: 1, maximum: 8 },
      context: {
        type: 'object',
        // goal, waits_on and unblocks are the oracle's data (tools/oracle-core.mjs): every brief
        // carries them, "none" when there is none, and the living comment's BATON block repeats them.
        // goal and waits_on are required (owner, 2026-12-03): with them optional no session wrote them,
        // so the oracle's duplicate-goal and gate-opened checks had no input at all (#3727 replay).
        required: ['shipped', 'read_first', 'state', 'goal', 'waits_on'],
        additionalProperties: false,
        properties: { swimlane: str, shipped: str, read_first: str, state: str, decisions: str, goal: str, waits_on: str, unblocks: str },
      },
      priorities: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          required: ['title', 'why', 'where', 'done_when', 'evidence', 'verify'],
          additionalProperties: false,
          properties: {
            title: str,
            ref: str,
            why: str,
            where: str,
            done_when: str,
            evidence: str,
            verify: str,
          },
        },
      },
    },
  },
  decision: {
    type: 'object',
    required: ['card', 'subject'],
    additionalProperties: false,
    properties: {
      card: { const: 'decision' },
      subject: str,
      merge: str,
      see: SEE,
      decisions: {
        type: 'array',
        items: {
          type: 'object',
          required: ['question', 'why', 'earlier_calls', 'options', 'recommend', 'because', 'default'],
          additionalProperties: false,
          properties: {
            question: str,
            // The owner's earlier calls on this subject (owner, 2026-12-18, event 2a27495f).
            earlier_calls: EARLIER_CALLS,
            // The explainer (owner, 2026-12-13): what the owner needs to know first, for a complex idea or
            // a topic not discussed for 4 hours or more, and what any answer must respect.
            background: str,
            constraints: { type: 'array', minItems: 1, maxItems: 3, items: str },
            why: str,
            options: {
              type: 'array',
              minItems: 2,
              maxItems: 3,
              items: {
                type: 'object',
                required: ['label', 'gains', 'costs'],
                additionalProperties: false,
                properties: { label: str, gains: str, costs: str, next: str },
              },
            },
            // The recommended option, by its label: no letters for the owner to decode.
            recommend: str,
            because: str,
            default: str,
            ref: str,
          },
        },
      },
      defaults: {
        type: 'array',
        items: {
          type: 'object',
          required: ['question', 'earlier_calls', 'default'],
          additionalProperties: false,
          properties: { question: str, earlier_calls: EARLIER_CALLS, default: str, change: str },
        },
      },
      vetoes: { type: 'array', items: str },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          required: ['question', 'yes', 'no'],
          additionalProperties: false,
          properties: { question: str, yes: str, no: str },
        },
      },
    },
  },
  fleet: {
    type: 'object',
    required: ['card', 'as_of', 'items'],
    additionalProperties: false,
    properties: {
      card: { const: 'fleet' },
      as_of: str,
      // The day the board was built, for the meters drawn from desks' item: tags.
      today: day,
      // What the board read on GitHub for each PR a desk's item: tags name.
      prs: {
        type: 'object',
        additionalProperties: false,
        patternProperties: {
          '^[1-9][0-9]*$': {
            type: 'object',
            required: ['title', 'stage'],
            additionalProperties: false,
            properties: {
              title: str,
              stage: { enum: METER_STAGES.filter((s) => s.pr).map((s) => s.name) },
              merged: day,
            },
          },
        },
      },
      scope: str,
      spend: str,
      hindsight: str,
      insight: str,
      foresight: str,
      items: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          required: ['level'],
          additionalProperties: false,
          properties: {
            level: { enum: FLEET_LEVEL_NAMES },
            title: str,
            ...FLEET_SESSION_FIELDS,
            // A desk's item names its lane; the title comes from the registry (engineering/fleet/desks.json).
            desk: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
            pr: { type: 'integer', minimum: 1 },
            session: { type: 'string', pattern: '^session_[A-Za-z0-9]+$' },
            build: { type: 'string', pattern: '^https://\\S+$' },
            state: str,
            needs: str,
            why: str,
            meter: METER_SCHEMA,
            // The session's tags, as list_sessions gives them; its item: tags become the meter.
            previous: METER_SCHEMA.properties.previous,
            children: {
              type: 'array',
              items: {
                type: 'object',
                required: ['level', 'title'],
                additionalProperties: false,
                properties: {
                  level: { enum: FLEET_LEVEL_NAMES },
                  title: str,
                  ...FLEET_SESSION_FIELDS,
                  pr: { type: 'integer', minimum: 1 },
                  session: { type: 'string', pattern: '^session_[A-Za-z0-9]+$' },
                  build: { type: 'string', pattern: '^https://\\S+$' },
                  state: str,
                  needs: str,
                },
              },
            },
          },
        },
      },
      actions: { type: 'array', items: str },
    },
  },
  plan: {
    type: 'object',
    required: ['card', 'line', 'what', 'prior_work', 'earlier_calls', 'slices', 'budget'],
    additionalProperties: false,
    properties: {
      card: { const: 'plan' },
      // The plan gate is an ask too (workflow/decision-card.md §Earlier calls; owner, 2026-12-18).
      earlier_calls: EARLIER_CALLS,
      line: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*$' },
      ask: str,
      what: str,
      // What earlier work the line builds on or replaces (npm run oracle -- prior "<words>"); never empty.
      prior_work: str,
      goal: str,
      waits_on: str,
      unblocks: str,
      slices: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          required: ['id', 'title', 'session', 'pr'],
          dependentRequired: { state: ['number'] },
          additionalProperties: false,
          properties: {
            id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,11}$' },
            title: str,
            session: { type: 'string', pattern: '^[A-Z]$' },
            pr: { type: 'integer', minimum: 1 },
            // The GitHub PR, once it exists, and the state the card claims for it; npm run card
            // checks the claim against GitHub before the card is posted.
            number: { type: 'integer', minimum: 1 },
            state: { enum: ['open', 'merged', 'closed'] },
            after: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      budget: {
        type: 'object',
        required: ['sessions', 'agents'],
        additionalProperties: false,
        properties: {
          sessions: { type: 'integer', minimum: 1 },
          agents: { type: 'integer', minimum: 0 },
          // A named budget metric with an allowance per key: { "<metric>": { "<key>": N } }. The
          // metrics and their keys come from the project config (engineering/fleet/project.json).
          allowances: {
            type: 'object',
            additionalProperties: false,
            patternProperties: {
              '^[a-z][a-z0-9-]*$': {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                patternProperties: { '^[a-z][a-z0-9-]*$': { type: 'integer', minimum: 1 } },
              },
            },
          },
        },
      },
      risks: { type: 'array', items: str },
    },
  },
  meter: {
    type: 'object',
    required: ['card', 'title', 'meter'],
    additionalProperties: false,
    properties: {
      card: { const: 'meter' },
      title: str,
      meter: METER_SCHEMA,
    },
  },
};

const ajv = new Ajv({ allErrors: true, strict: false });
const validators = Object.fromEntries(
  Object.entries(SCHEMAS).map(([name, schema]) => [name, ajv.compile(schema)]),
);

/** East Asian wide and full-width characters take two columns, like emoji. */
/** Upper-case the first word: `merged, nothing needed` -> `MERGED, nothing needed`. */
function capFirstWord(text) {
  return String(text).replace(/^[A-Za-z]+/, (w) => w.toUpperCase());
}

// Template text left in: a bare <angle> token, "omit if none", a literal #N, or a value that is only TODO/TBD.
// `claude/<slug>` and `Map<String>` are real text, so an angle token must stand alone.
const PLACEHOLDER =
  /(^|\s)<[^<>\s][^<>]*>(?=[\s;,.)]|$)|\b(omit|leave out) if none\b|#N\b|^\s*(TODO|TBD)\s*$/i;

function collectStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) collectStrings(v, out);
  return out;
}

/** Schema errors, one readable line each, naming the field at fault. */
function schemaErrors(card) {
  if (!Object.hasOwn(SCHEMAS, card.card)) {
    return [`card: must be one of ${Object.keys(SCHEMAS).join(', ')}`];
  }
  const validate = validators[card.card];
  if (validate(card)) return [];
  return validate.errors.map((e) => {
    const at = e.instancePath || '(root)';
    if (e.keyword === 'additionalProperties') {
      return `${at} has an unknown field "${e.params.additionalProperty}"; check the spelling`;
    }
    if (e.keyword === 'enum') return `${at} must be one of: ${e.params.allowedValues.join(', ')}`;
    if (e.keyword === 'type' && e.params.type === 'string') {
      return `${at} must be text; put it in quotes so YAML keeps it as text`;
    }
    if (e.keyword === 'pattern' && e.params.pattern === str.pattern) {
      return `${at} must be one non-empty line (no line breaks, not blank)`;
    }
    if (e.keyword === 'pattern') return `${at} ${e.message}; put it in quotes`;
    return `${at} ${e.message}`;
  });
}

/** Accumulates lines and the problems found while laying them out. */
class Page {
  constructor() {
    this.lines = [];
    this.errors = [];
  }

  blank() {
    this.lines.push('');
  }

  raw(line, where) {
    if (displayWidth(line) > WIDTH) this.errors.push(`${where}: line is wider than ${WIDTH} columns`);
    this.lines.push(line);
  }

  section(name) {
    if (this.lines.length && this.lines[this.lines.length - 1] !== '') this.blank();
    this.lines.push(name);
  }

  /** A label line at `indent`, then the value wrapped one step in. */
  field(label, value, where, { indent = 2, maxLines = MAX_FIELD_LINES } = {}) {
    if (value === undefined || value === null || value === '') return;
    const pad = ' '.repeat(indent);
    const vpad = ' '.repeat(indent + 2);
    this.lines.push(pad + label);
    this.push(wrap(value, vpad, vpad), where, maxLines, label);
  }

  /** Wrapped lines from `wrap`, with the length and word-width checks. */
  push(lines, where, maxLines, label) {
    if (lines.length > maxLines) {
      // A field with no sibling to split into (the explainer's one background) is shortened instead.
      const fix =
        label === 'background'
          ? `shorten it to ${maxLines} lines`
          : label === 'earlier call'
            ? 'quote fewer of the owner\'s words, or cut the middle with "…"; never paraphrase a quote'
            : 'split it into two fields';
      this.errors.push(`${where}: "${label}" wraps to ${lines.length} lines (max ${maxLines}); ${fix}`);
    }
    this.lines.push(...lines);
  }
}

function header(page, text, reply, field) {
  if (displayWidth(text) > WIDTH) {
    page.errors.push(
      `${field}: the header line is ${displayWidth(text)} columns (max ${WIDTH}); shorten ${field}`,
    );
  }
  page.lines.push(text);
  if (reply) page.lines.push(reply);
}

/**
 * The `raised` row and the first grade agree, and a round is spent only on a gap a session can close
 * (workflow/pre-merge-card.md §Proof plan first): `raised` reads `none` or `N round(s)`, N at most 2;
 * with no round the first grade is the level; and below VERY HIGH, `none` stands only when the
 * ceiling is the owner's or a device's, a gap the plan named and no round can cross.
 */
function raisedErrors(d) {
  const errors = [];
  const m = /^\s*(?:(none)\b|(\d+)\s+rounds?\b)/i.exec(d.raised);
  if (!m) {
    errors.push('raised: start with "none" or "N rounds" (e.g. "1 round: HIGH to VERY HIGH (webkit-phone)"), so /confidence can count rounds');
    return errors;
  }
  const rounds = m[1] ? 0 : Number(m[2]);
  if (rounds > 2) errors.push(`raised: ${rounds} rounds; the raise loop stops at 2`);
  if (rounds === 0 && d.first_grade !== d.confidence.level) {
    errors.push(`first_grade: ${d.first_grade.toUpperCase()} differs from the level with no raise round; list the rounds in raised`);
  }
  // The same test the merge tools use (tools/merge-eligible.mjs): exactly `owner`, or a real device.
  const who = String(d.ceiling?.who || '').trim();
  const ownerCeiling = who === 'owner' || require('./merge-eligible.mjs').DEVICE.test(who);
  if (rounds === 0 && d.confidence.level !== 'very high') {
    if (!ownerCeiling) {
      errors.push('raised: below VERY HIGH with no round, the ceiling must be the owner\'s or a device\'s (ceiling.who: "owner" or "device: iPhone 15"); otherwise a session can raise it, so run the raise loop first');
    } else if (d.proof_plan && !planExpects(d.proof_plan, d.confidence.level)) {
      errors.push(`raised: the proof plan names no claim that stops at ${d.confidence.level.toUpperCase()} (a device, person or post-merge surface, or a ceiling this low); a gap the plan missed is a surprise, so run the raise loop or add the claim to the plan`);
    }
  }
  return errors;
}

/**
 * The proof-first checks (workflow/pre-merge-card.md §Proof plan first): the raise rounds, one code
 * review by a checker before the first grade, and every claim of the PR body's proof plan answered.
 */
function proofFirstErrors(d) {
  const errors = raisedErrors(d);
  if (!/^checker\b/i.test(String(d.code_review).trim())) {
    errors.push('code_review: name the checker that reviewed the code before the first grade; the maker cannot review its own change');
  }
  // npm run card reads the plan from the PR body (tools/lib/proof-plan.js); a card rendered without it
  // (a test, a preview) skips this check.
  if (Object.hasOwn(d, 'proof_plan')) errors.push(...planErrors(d.proof_plan, d.plan));
  return errors;
}

/** The owner's steps for the claims only they can prove, right after the bottom line. */
function planSteps(plan, page) {
  const steps = (plan || []).filter((r) => r.steps && !r.proof);
  if (!steps.length) return;
  page.section('YOUR STEPS — only you can prove these');
  for (const r of steps) page.field(`claim ${r.claim}`, r.steps, 'plan.steps', { maxLines: 6 });
}

/** One line per claim the session proved, under PROOF. */
function planProofs(plan, page) {
  for (const r of (plan || []).filter((x) => x.proof)) page.field(`claim ${r.claim}`, r.proof, 'plan.proof', { maxLines: 3 });
}

/** How the level was reached: the raise rounds, the first grade, the code review, and the kinds of work from git. */
function gradeRows(d, page) {
  page.field('raised', d.raised, 'raised');
  page.field('first grade', d.first_grade.toUpperCase(), 'first_grade');
  page.field('code review', d.code_review, 'code_review');
  if (d.kinds?.length) page.field('kinds', d.kinds.join(', '), 'kinds', { maxLines: 6 }); // all 12 real kinds fit
}

/** The browser table's one line under PROOF, or its problems (tools/lib/browser-table.js). */
function browserRow(d, page, opts) {
  const problems = browserErrors(d.browsers, { kinds: d.kinds, plan: d.proof_plan || undefined, required: opts.browsersRequired !== false });
  page.errors.push(...problems);
  if (d.browsers !== undefined && !problems.length) page.field('browsers', browserSummary(d.browsers), 'browsers', { maxLines: 3 });
}

/**
 * What prints under a single card's fence, where links can be clicked: the `see:` links and the 🚦 card's
 * browser table.
 */
function belowFence(card) {
  const see = card.see ? `\nsee: [the session](${card.see.session}) · [the renders](${card.see.renders})` : '';
  const table = card.card === 'pre-merge' && Array.isArray(card.browsers) ? `\n\n${browserTable(card.browsers)}` : '';
  return see + table;
}

function renderPreMerge(d, page, opts = {}) {
  header(page, cardHeading(d.pr, d.title), CARD_REPLY, 'title');
  page.blank();
  page.section('BOTTOM LINE');
  page.field('ask', d.ask || `squash-merge #${d.pr}?`, 'ask');
  page.field('pick', `${d.pick.verdict.toUpperCase()}: ${d.pick.why}`, 'pick');
  page.field(
    'confidence',
    `${d.confidence.level.toUpperCase()} · limited by: ${d.confidence.limited_by}`,
    'confidence',
  );
  page.field('graded by', d.confidence.graded_by, 'confidence.graded_by');
  // The maker does not grade its own card (workflow/pre-merge-card.md §Pre-merge card, "Who grades").
  // The merge tools read only a checker's grade (afk's afkCardReason, tools/merge-eligible.mjs), so the
  // card refuses any other grader here rather than at merge time (seen on #4190 and #4192).
  if (!/^checker\b/i.test(String(d.confidence.graded_by).trim())) {
    page.errors.push('confidence.graded_by: the maker cannot grade its own card; start with "checker" and name the checker that did');
  }
  page.field('raise it', d.raise_it, 'raise_it');
  if (/^\s*(nothing|none|n\/a)\b/i.test(d.raise_it) && d.proof.not_run) {
    page.errors.push('raise_it: says nothing is left to raise but proof.not_run is not empty');
  }
  gradeRows(d, page);
  if (d.ceiling) {
    if (d.confidence.level === 'very high') page.errors.push('ceiling: a VERY HIGH card has no ceiling; remove it');
    page.field('ceiling why', d.ceiling.why, 'ceiling.why');
    page.field('ceiling takes', d.ceiling.takes, 'ceiling.takes');
    page.field('ceiling who', d.ceiling.who, 'ceiling.who');
  }
  page.errors.push(...proofFirstErrors(d));
  // The fence (engineering/decisions/2026-11-16-blessing-invariants-attribution.md §7): an edited record or
  // measuring tool is the owner's call, so the card refuses to ask for a merge without naming it.
  if (d.fence?.paths.length && !d.fence_ask) {
    page.errors.push(`fence_ask: this branch edits ${d.fence.paths.length} fenced path(s) (${d.fence.paths.map((h) => h.path).join(', ')}); say in one line what the owner approves`);
  }
  if (d.fence_ask && d.fence && !d.fence.paths.length) page.errors.push('fence_ask: this branch edits nothing fenced; remove it');

  planSteps(d.plan, page);
  page.section('CHANGE');
  page.field('what', d.change.what, 'change.what');
  page.field('why', d.change.why, 'change.why');
  page.field('how', d.change.how, 'change.how');
  page.section('PROOF');
  page.field('ran', d.proof.ran, 'proof.ran');
  page.field('read by', d.proof.read_by, 'proof.read_by');
  page.field('not run', d.proof.not_run, 'proof.not_run');
  page.field('gaps', d.proof.gaps, 'proof.gaps');
  browserRow(d, page, opts);
  planProofs(d.plan, page);
  page.section('RISK');
  page.field('if wrong', d.risk.if_wrong, 'risk.if_wrong');
  page.field('revert', d.risk.revert, 'risk.revert');
  page.field('left behind', d.risk.left_behind, 'risk.left_behind');
  if (d.fence?.paths.length) {
    page.section("FENCE — the owner's line");
    for (const h of d.fence.paths) page.field(h.why, h.path, 'fence');
    page.field('ask', d.fence_ask, 'fence_ask');
  }
  if (d.growth) {
    // The base as given: `main` and `origin/main` can differ by a stale local branch.
    page.section(`GROWTH — vs ${d.growth.base}, from git`);
    for (const line of growthLines(d.growth)) page.raw(line, 'growth');
  }
  // The merge tools match a card to the PR head by its 7-character sha, so a card naming none is refused.
  // A sha mixes digits and a-f, so a hex-only word ("defaced") or a plain number does not count.
  if (!/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/.test(page.lines.join('\n'))) {
    page.errors.push('the card names no head sha (7+ hex characters); say which head the checker graded, e.g. in proof.ran');
  }
}

function renderStandup(d, page) {
  header(page, `📋 Standup — merged #${d.pr} (${d.sha})`, null, 'pr/sha');
  page.blank();
  page.section('BOTTOM LINE');
  page.field('state', capFirstWord(d.state), 'state');
  page.section('THREAD');
  page.field('swimlane', d.thread.swimlane, 'thread.swimlane');
  page.field('card', d.thread.card, 'thread.card');
  page.field('branch', d.thread.branch, 'thread.branch');
  page.field('completed', d.thread.completed, 'thread.completed');
  page.field('on deck', d.thread.on_deck, 'thread.on_deck');
  page.field('notes', d.thread.notes, 'thread.notes');
}

function standingOrders(agents) {
  return [
    'I am away. Decide and proceed; a safe default beats a question.',
    'Gates are the floor. Look at visual work before handing it back.',
    'One branch per line of work, one PR, one commit per priority (#13, #17). Push only while you hold the baton: npm run baton -- take (#31). Docs and changelog ride in the same commit (#10, #6).',
    "Attach each item's evidence in the PR body. If a surface cannot be reached, write UNVERIFIED (#23).",
    `Up to ${agents} agents are pre-approved. More needs the owner's OK.`,
    'Run the gates before each push. Rebase only on a real conflict (#16).',
    'If an item is blocked, finish the rest and say why in the PR body. Never ship a break you made (#18).',
    'STOP at the merge gate: green, no conflict, cards posted. Do not merge (#7).',
  ];
}

function renderContinuation(d, page) {
  header(page, `🎯 Continuation — ${d.swimlane}`, 'paste into a new session', 'swimlane');
  page.blank();
  const first = d.priorities[0];
  page.section('BOTTOM LINE');
  page.field(
    'ask',
    d.ask || `work P1 to P${d.priorities.length} top-down, one PR, one commit each`,
    'ask',
  );
  page.field('first', d.first || `P1: ${first.title}`, 'first');
  page.section('CONTEXT');
  page.field('swimlane', d.context.swimlane || d.swimlane, 'context.swimlane');
  page.field('shipped', d.context.shipped, 'context.shipped');
  page.field('read first', d.context.read_first, 'context.read_first');
  page.field('state', d.context.state, 'context.state');
  page.field('decisions', d.context.decisions || 'none', 'context.decisions');
  page.field('goal', d.context.goal || 'none written', 'context.goal');
  page.field('waits on', d.context.waits_on || 'none', 'context.waits_on');
  page.field('unblocks', d.context.unblocks || 'none', 'context.unblocks');
  page.section('PRIORITIES — in this order');
  d.priorities.forEach((p, i) => {
    const id = `P${i + 1}`;
    const where = `priorities[${i}]`;
    page.push(wrap(`${id} · ${p.title}`, '  ', '       '), where, MAX_FIELD_LINES + 1, 'title');
    page.field('ref', p.ref, `${where}.ref`, { indent: 4 });
    page.field('why', p.why, `${where}.why`, { indent: 4 });
    page.field('where', p.where, `${where}.where`, { indent: 4 });
    page.field('done when', p.done_when, `${where}.done_when`, { indent: 4 });
    page.field('evidence', p.evidence, `${where}.evidence`, { indent: 4 });
    page.field('verify', p.verify, `${where}.verify`, { indent: 4 });
  });
  page.section('STANDING ORDERS');
  for (const order of standingOrders(d.agents || 8)) {
    page.push(wrap(`• ${order}`, '  ', '    '), 'standing orders', 6, order.slice(0, 20));
  }
  page.section('DELIVERABLE');
  page.push(
    wrap(
      'one green, conflict-free PR waiting for review, evidence under each item',
      '  ',
      '  ',
    ),
    'deliverable',
    3,
    'deliverable',
  );
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function renderDecision(d, page) {
  const decisions = d.decisions || [];
  const defaults = d.defaults || [];
  const vetoes = d.vetoes || [];
  const questions = d.questions || [];
  if (!(decisions.length + defaults.length + vetoes.length + questions.length)) {
    page.errors.push('decision card has no items: post nothing instead of an empty card');
    return;
  }
  // No item ids and no option letters: the owner answers each item in plain words, or
  // picks its labels in the question tool (workflow/decision-card.md §❓ Decision card).
  header(page, `❓ Decisions — ${d.subject}`, 'answer in your own words', 'subject');
  page.blank();
  page.section('BOTTOM LINE');
  const counts = [
    decisions.length && plural(decisions.length, 'decision', 'decisions'),
    defaults.length && plural(defaults.length, 'default', 'defaults'),
    vetoes.length && `${vetoes.length} to veto`,
    questions.length && plural(questions.length, 'question', 'questions'),
  ].filter(Boolean);
  page.field('waiting', counts.join(', '), 'waiting');
  page.field(
    'ask',
    decisions.length ? 'answer the first decision; the rest can wait' : 'nothing is blocked; answer when you can',
    'ask',
  );
  if (d.merge) page.field('merge', `${d.merge}, see the 🚦 card`, 'merge');
  const line = (text, where, label, first = '    ', rest = '      ', max = MAX_NESTED_LINES) =>
    page.push(wrap(text, first, rest), where, max, label);

  // The owner's earlier calls on the subject, quoted with their dates, and a plain line for each one the
  // recommendation would reverse (workflow/decision-card.md §Earlier calls). None found still says what
  // was searched, so a reader can tell a search that found nothing from no search at all.
  const earlierCalls = (ec, where) => {
    if (!ec.calls.length) {
      line(`your earlier calls: none found; I searched ${ec.searched}`, `${where}.searched`, 'earlier calls', '    ', '      ', MAX_NESTED_LINES + 1);
      return;
    }
    earlierCallDateErrors(ec, where, page.errors);
    ec.calls.forEach((c, j) => {
      line(`you said, ${c.date}: "${c.said}"`, `${where}.calls[${j}].said`, 'earlier call', '    ', '      ', MAX_NESTED_LINES + 1);
      line(`in ${c.where}`, `${where}.calls[${j}].where`, 'where', '      ', '      ', MAX_NESTED_LINES);
    });
    for (const c of ec.calls.filter((x) => x.reverses)) {
      line(`this reverses your call of ${c.date}`, `${where}.reverses`, 'reverses');
    }
  };

  if (decisions.length) page.section('NEED YOU — blocked until answered');
  decisions.forEach((dec, i) => {
    const where = `decisions[${i}]`;
    line(dec.question, where, 'question', '  ', '  ', MAX_FIELD_LINES + 1);
    if (dec.background) line(`background: ${dec.background}`, `${where}.background`, 'background', '    ', '      ', MAX_NESTED_LINES + 1);
    line(`why: ${dec.why}`, `${where}.why`, 'why');
    earlierCalls(dec.earlier_calls, `${where}.earlier_calls`);
    for (const [j, c] of (dec.constraints || []).entries()) line(`must: ${c}`, `${where}.constraints[${j}]`, 'constraint');
    const labels = dec.options.map((o) => o.label);
    if (new Set(labels).size !== labels.length) page.errors.push(`${where}.options: two options share a label`);
    if (!labels.includes(dec.recommend)) {
      page.errors.push(`${where}.recommend: "${dec.recommend}" is not an option label (${labels.join(' | ')})`);
    }
    dec.options.forEach((opt, j) => {
      const mark = opt.label === dec.recommend ? ' (recommended)' : '';
      const then = opt.next ? `; then ${opt.next}` : '';
      line(`- ${opt.label}${mark}: ${opt.gains}; but ${opt.costs}${then}`, `${where}.options[${j}]`, 'option', '    ', '      ', MAX_NESTED_LINES + 1);
    });
    line(`because: ${dec.because}`, `${where}.because`, 'because');
    line(`if you say nothing: ${dec.default}`, `${where}.default`, 'default');
    if (dec.ref) line(`ref: ${dec.ref}`, `${where}.ref`, 'ref', '    ', '      ', MAX_FIELD_LINES);
  });

  if (defaults.length) page.section('CAN WAIT — default picked');
  defaults.forEach((w, i) => {
    const where = `defaults[${i}]`;
    line(w.question, where, 'question', '  ', '  ', MAX_FIELD_LINES + 1);
    earlierCalls(w.earlier_calls, `${where}.earlier_calls`);
    line(`I did: ${w.default}${w.change ? `; say "${w.change}" to change it` : ''}`, `${where}.default`, 'default');
  });

  if (vetoes.length) page.section('TO VETO — say which to undo');
  for (const [i, v] of vetoes.entries()) line(`- ${v}`, `vetoes[${i}]`, 'veto', '  ', '    ', MAX_FIELD_LINES + 1);

  if (questions.length) page.section('QUESTIONS — only you know');
  questions.forEach((q, i) => {
    const where = `questions[${i}]`;
    line(q.question, where, 'question', '  ', '  ', MAX_FIELD_LINES + 1);
    line(`yes: ${q.yes}`, `${where}.yes`, 'yes');
    line(`no: ${q.no}`, `${where}.no`, 'no');
  });
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-11-23` -> a whole UTC day number, or NaN for a date that does not exist. */
function dayNumber(text) {
  const [y, m, d] = text.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return NaN;
  return ms / DAY_MS;
}

/** A day as its weekday when it is within six days of today, else `Mon Dec 7`. */
function dayName(n, today) {
  const date = new Date(n * DAY_MS);
  const wd = WEEKDAYS[date.getUTCDay()];
  return Math.abs(n - today) <= 6 ? wd : `${wd} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

/** The weight of one ledger item, in hundredths. */
const itemWeight = (x) => (x.stage === 'closed' && x.dropped ? 100 : meterStage(x.stage).weight);

/** Percent of `items` done, as an integer; a ledger that is neither empty nor finished never shows 0 or 100. */
function percentOf(items) {
  if (!items.length) return null;
  const sum = items.reduce((n, x) => n + itemWeight(x), 0);
  if (sum === 0) return 0;
  if (sum === items.length * 100) return 100;
  return Math.min(99, Math.max(1, Math.round(sum / items.length)));
}

/** Ten cells; full only at 100% and empty only at 0%, like the percent. */
function meterBar(percent) {
  if (percent === null) return '░'.repeat(10);
  let cells = Math.round(percent / 10);
  if (percent > 0 && percent < 100) cells = Math.min(9, Math.max(1, cells));
  return '▓'.repeat(cells) + '░'.repeat(10 - cells);
}

/**
 * The completion meter for one desk's ledger: a pure function of the ledger and
 * its `today`, so the same item states always give the same number. Returns the
 * problems found (`errors`) and everything the card prints. Contract:
 * engineering/workflow/fleet.md §Desks, "Completion meter".
 */
function computeMeter(m, where = 'meter') {
  const errors = [];
  const today = dayNumber(m.today);
  if (Number.isNaN(today)) errors.push(`${where}.today: "${m.today}" is not a real date`);
  const seen = new Set();
  m.items.forEach((x, i) => {
    const at = `${where}.items[${i}]`;
    const stage = meterStage(x.stage);
    if (seen.has(x.id)) errors.push(`${at}.id: "${x.id}" is used twice; ids must be unique`);
    seen.add(x.id);
    if (stage.pr && !x.pr) {
      errors.push(`${at}: stage "${x.stage}" belongs to a PR; add its pr number, or use not-started / working`);
    }
    if (!stage.pr && x.pr) {
      errors.push(`${at}: #${x.pr} exists, so its stage comes from GitHub (pr-open, green, queued, merged or closed), not "${x.stage}"`);
    }
    if (x.stage === 'merged' && !x.merged) errors.push(`${at}: a merged item needs its merged date (YYYY-MM-DD)`);
    if (x.stage !== 'merged' && x.merged) errors.push(`${at}: has a merged date but its stage is "${x.stage}"`);
    if (x.merged) {
      const n = dayNumber(x.merged);
      if (Number.isNaN(n)) errors.push(`${at}.merged: "${x.merged}" is not a real date`);
      else if (n > today) errors.push(`${at}.merged: ${x.merged} is after today (${m.today})`);
    }
    if (x.dropped && x.stage !== 'closed') {
      errors.push(`${at}: only a PR closed without merging can be dropped; its stage is "${x.stage}"`);
    }
    if (x.blocking && itemWeight(x) === 100) errors.push(`${at}: a finished item cannot be blocking`);
  });
  if (m.previous) {
    const prev = dayNumber(m.previous.date);
    if (Number.isNaN(prev)) errors.push(`${where}.previous.date: "${m.previous.date}" is not a real date`);
    else if (prev > today) errors.push(`${where}.previous.date: ${m.previous.date} is after today (${m.today})`);
  }
  if (errors.length) return { errors };

  const items = m.items;
  const percent = percentOf(items);
  // Most done first: merged, dropped, queued, green, PR open, working, not started, closed.
  const groups = [
    ...METER_STAGES.filter((s) => s.name !== 'closed').map((s) => [s.order, s.label, (x) => x.stage === s.name]),
    [1, 'dropped', (x) => x.stage === 'closed' && x.dropped],
    [8, 'closed', (x) => x.stage === 'closed' && !x.dropped],
  ];
  const counts = groups
    .sort((a, b) => a[0] - b[0])
    .map(([, label, match]) => [label, items.filter(match).length])
    .filter(([, n]) => n)
    .map(([label, n]) => `${n} ${label}`);

  // Scope: what changed since the previous report.
  let scope = [];
  if (m.previous) {
    const before = new Set(m.previous.ids);
    const added = items.filter((x) => !before.has(x.id)).length;
    const removed = m.previous.ids.filter((id) => !seen.has(id)).length;
    const prev = dayNumber(m.previous.date);
    const when = prev === today ? 'today' : prev === today - 1 ? 'since yesterday' : `since ${dayName(prev, today)}`;
    const grew = added ? `+${added} new ${when}` : null;
    const parts = [grew, removed ? `${removed} removed` : null];
    const was = m.previous.percent;
    if (percent !== null && percent < was) {
      // Scope growth alone explains the drop when the items the last report knew still score as well.
      const old = percentOf(items.filter((x) => before.has(x.id)));
      const byGrowth = grew && old !== null && old >= was;
      if (byGrowth) parts[0] = `down from ${was}%: ${grew}`;
      else parts.unshift(`down from ${was}%: an item went back a stage or left`);
    }
    scope = parts.filter(Boolean);
  }

  // Finish estimate: merges per day over the last two days of merge history.
  const remaining = items.filter((x) => itemWeight(x) < 100).length;
  const mergedDays = items.filter((x) => x.stage === 'merged').map((x) => dayNumber(x.merged));
  let estimate;
  if (!items.length) estimate = 'no estimate: the ledger is empty';
  else if (!remaining) estimate = 'all done';
  else if (!mergedDays.length) estimate = 'no estimate: no merges yet';
  else {
    const start = Math.max(today - 1, Math.min(...mergedDays));
    const days = today - start + 1;
    const merges = mergedDays.filter((n) => n >= start).length;
    if (!merges) estimate = 'no estimate: no merges in 2 days';
    else {
      const rate = merges / days;
      const finish = today + Math.ceil((remaining * days) / merges);
      const shown = Number.isInteger(rate) ? String(rate) : rate.toFixed(1);
      estimate = `~${shown} ${rate === 1 ? 'merge' : 'merges'}/day → done ${dayName(finish, today)}`;
    }
  }

  // An item titled by its id alone (a tag ledger's item with no PR) prints once.
  const blocking = items.filter((x) => x.blocking).map((x) => (x.title === x.id ? x.id : `${x.id} ${x.title}`));
  return {
    errors,
    percent,
    bar: `${meterBar(percent)} ${percent === null ? 'no items' : `${percent}%`}`,
    // The count line as parts: `9 items: 5 merged`, `1 queued`, … so a count never splits.
    summary: [`${items.length} ${items.length === 1 ? 'item' : 'items'}${counts.length ? `: ${counts[0]}` : ''}`, ...counts.slice(1)],
    scope,
    estimate,
    blocking: blocking.length ? blocking : null,
  };
}

/**
 * Pack ` · `-separated parts into lines, breaking only between parts, so a
 * count like `2 PR open` never splits. A line that breaks ends in ` ·`. A part
 * too wide for a line of its own falls back to the word wrap.
 */
function wrapParts(parts, firstIndent, restIndent) {
  const lines = [];
  let line = firstIndent;
  let empty = true;
  for (const [i, part] of parts.entries()) {
    const candidate = empty ? line + part : `${line} · ${part}`;
    // Leave room for the ` ·` a break after this part would add, unless it is the last.
    const room = i === parts.length - 1 ? WIDTH : WIDTH - 2;
    if (displayWidth(candidate) <= room) {
      line = candidate;
      empty = false;
      continue;
    }
    // A word-wrapped part can end a full line; then the break goes without its dot.
    if (!empty) lines.push(displayWidth(`${line} ·`) <= WIDTH ? `${line} ·` : line);
    const words = wrap(part, empty ? line : restIndent, restIndent);
    line = words.pop();
    lines.push(...words);
    empty = false;
  }
  lines.push(line);
  return lines;
}

/** The meter's body lines under its header, each wrapped to the card width. */
function meterBody(page, r, where, indent = '   ') {
  const more = `${indent}  `;
  // No line cap: these lines are computed from the ledger, not prose an author can
  // shorten, so a cap would refuse a valid ledger (a desk with every stage in use
  // needs four count lines). The wrap still holds every line to WIDTH columns.
  page.push(wrapParts(r.summary, indent, more), `${where}.items`, Infinity, 'items');
  page.push(wrapParts([...r.scope, r.estimate], indent, more), where, Infinity, 'scope');
  if (r.blocking) page.push(wrapParts(r.blocking, `${indent}blocking: `, more), `${where}.blocking`, Infinity, 'blocking');
}

/** 📶 A desk's own meter report: the meter, then the ledger it was computed from. */
function renderMeter(d, page) {
  const r = computeMeter(d.meter);
  if (r.errors.length) {
    page.errors.push(...r.errors);
    return;
  }
  header(page, `${d.title}  ${r.bar}`, null, 'title');
  meterBody(page, r, 'meter');
  page.section('LEDGER');
  for (const x of d.meter.items) {
    const stage = x.stage === 'closed' && x.dropped ? `dropped: ${x.dropped}` : meterStage(x.stage).label;
    page.push(
      wrapParts([x.id, `${stage}${x.pr ? ` #${x.pr}` : ''}`, ...(x.title === x.id ? [] : [x.title])], '  ', '    '),
      `meter.items[${x.id}]`,
      MAX_NESTED_LINES,
      'item',
    );
  }
}

/**
 * A session's PR reference, built here so a board line is never missing a link:
 * `[#N](pr) ([title](session))`; with no visible session, the PR link and the item's
 * `session_note` (or a plain default); with no PR, the session link alone.
 */
function fleetRef(x, repo) {
  const session = x.session ? `[${linkText(x.title)}](https://claude.ai/code/${x.session})` : null;
  if (!x.pr) return session || '';
  return `[#${x.pr}](${repo}/pull/${x.pr}) (${session || x.session_note || 'session not visible here'})`;
}

/** The clickable link row printed under a fleet card, outside its fence. `repo` comes from the project config. */
function fleetLinks(x, repo) {
  return [fleetRef(x, repo), x.build ? `[Build](${x.build})` : ''].filter(Boolean).join(' | ');
}

/** A session's 🚦 level from its `card:` tag, and whether the PR head moved since. */
const fleetCard = (x) => (x.card ? `${x.card.level.replace('-', ' ').toUpperCase()} @${x.card.sha}${x.card.stale ? ` · stale, head now ${x.head.slice(0, 7)}` : ''}` : null);

const fleetName = (x) => `${fleetIcon(x.level)} ${x.title}${x.pr ? ` — #${x.pr}` : ''}`;

/**
 * 🛰️ Fleet board: one overview card, then one card per live line of work,
 * loudest first, each followed by its link row. `done` items fold into the
 * overview. Returns the blocks; the caller joins them.
 */
function renderFleet(d, page, opts = {}) {
  // A done parent with a live child stays live: the child still needs a card.
  const DONE = fleetRank('done');
  const live = d.items.filter((x) => fleetLoudest(x) !== DONE);
  const done = d.items.filter((x) => fleetLoudest(x) === DONE);
  const all = d.items.flatMap((x) => [x, ...(x.children || [])]);
  const counts = FLEET_LEVELS.map((l) => [l.icon, all.filter((x) => x.level === l.name).length])
    .filter(([, n]) => n)
    .map(([icon, n]) => `${icon} ${n}`)
    .join(' · ');
  const actions = d.actions || [];

  // Actions are plain instructions the owner picks by their words; no ids to decode.
  header(page, `🛰️ Fleet — ${d.as_of}`, actions.length ? 'pick the actions to run, in words' : null, 'as_of');
  page.blank();
  page.section('BOTTOM LINE');
  page.field('board', counts, 'items');
  const loud = all.filter((x) => x.level === 'needs-you').length;
  page.field('needs you', loud ? `${loud} — the 🔴 cards below` : 'NOTHING — no 🔴 card', 'items');
  page.field('scope', d.scope, 'scope');
  page.field('spend', d.spend, 'spend');
  if (d.hindsight || done.length) page.section('HINDSIGHT — since last board');
  // Every finished session, a child of a live line of work included, so the list
  // matches the ✅ count. A done parent that still has a live child keeps its card instead.
  const finished = all.filter((x) => x.level === 'done' && !live.includes(x));
  page.field('done', finished.map((x) => `${x.title}${x.pr ? ` #${x.pr}` : ''} ${x.state}`).join('; '), 'items[done]');
  page.field('notes', d.hindsight, 'hindsight');
  if (d.insight) page.section('INSIGHT — patterns');
  page.field('pattern', d.insight, 'insight');
  if (d.foresight) page.section('FORESIGHT — next');
  page.field('next', d.foresight, 'foresight');
  if (actions.length) page.section('ACTIONS — nothing runs until you pick');
  for (const [i, a] of actions.entries()) page.push(wrap(`- ${a}`, '  ', '    '), `actions[${i}]`, MAX_FIELD_LINES + 1, 'action');
  const seen = new Set();
  for (const [i, a] of actions.entries()) {
    // The owner picks an action by its words, so two actions must never read alike.
    if (seen.has(a.toLowerCase())) page.errors.push(`actions[${i}]: "${a}" is listed twice`);
    seen.add(a.toLowerCase());
    if (/^\s*(go\s+)?A\d+\b/i.test(a)) page.errors.push(`actions[${i}]: write the action in plain words, not as an id`);
  }

  // Stable sort, loudest first, so a 🔴 never sits below a 🟢.
  const sorted = live
    .map((x, i) => ({ x, i }))
    .sort((a, b) => fleetLoudest(a.x) - fleetLoudest(b.x) || a.i - b.i)
    .map(({ x }) => x);
  page.blocks = [{ lines: page.lines }];
  for (const x of sorted) {
    const where = `items[${d.items.indexOf(x)}]`;
    if (x.level === 'needs-you' && !x.needs) {
      page.errors.push(`${where}: a needs-you card must say what it needs in "needs"`);
    }
    page.lines = [];
    // The header wears the loudest session's icon, so scanning headers for 🔴 finds every 🔴.
    header(page, `${FLEET_LEVELS[fleetLoudest(x)].icon}${fleetName(x).slice(fleetIcon(x.level).length)}`, null, `${where}.title`);
    page.blank();
    page.section('BOTTOM LINE');
    page.field('state', x.state || x.now, `${where}.state`);
    if (x.state) page.field('now', x.now, `${where}.now`);
    page.field('🚦 card', fleetCard(x), `${where}.card`);
    page.field('needs you', x.needs, `${where}.needs`);
    page.field('why', x.why, `${where}.why`);
    if (x.meter) {
      const r = computeMeter(x.meter, `${where}.meter`);
      page.errors.push(...r.errors);
      if (!r.errors.length) {
        page.section('METER');
        page.raw(`  ${r.bar}`, `${where}.meter`);
        meterBody(page, r, `${where}.meter`, '  ');
      }
    }
    const kids = x.children || [];
    if (kids.length) page.section('LINE OF WORK');
    kids.forEach((k, j) => {
      const at = `${where}.children[${j}]`;
      const name = `  ${fleetName(k)}`;
      if (displayWidth(name) > WIDTH) page.errors.push(`${at}.title: line is wider than ${WIDTH} columns`);
      page.lines.push(name);
      page.push(wrap(k.state || k.now, '    ', '    '), `${at}.state`, MAX_FIELD_LINES, 'state');
      if (k.card) page.push(wrap(`🚦 ${fleetCard(k)}`, '    ', '    '), `${at}.card`, MAX_FIELD_LINES, 'card');
      if (k.needs) page.push(wrap(`needs you: ${k.needs}`, '    ', '    '), `${at}.needs`, MAX_FIELD_LINES, 'needs');
      if (k.level === 'needs-you' && !k.needs) {
        page.errors.push(`${at}: a needs-you session must say what it needs in "needs"`);
      }
    });
    const links = [fleetLinks(x, opts.repo), ...kids.map((k) => fleetLinks(k, opts.repo))]
      .filter(Boolean)
      .join('  \n');
    page.blocks.push({ lines: page.lines, links });
  }
  page.lines = page.blocks.flatMap((b) => b.lines);
}

/**
 * A table cell: one line, with `\` escaped first and then `|`, so neither a bare
 * `|` nor a `\|` already in the value can split the row.
 */
const cell = (text) => String(text).replace(/[\\|]/g, '\\$&');
/** Link text: as a cell, plus `[` and `]`, which would end the link early. One pass, so nothing is escaped twice. */
const linkText = (text) => String(text).replace(/[\\|[\]]/g, '\\$&');

/**
 * The fleet board as one markdown table: a row per session, loudest first,
 * child sessions right under their parent, done rows last. Same YAML and the
 * same validation as the cards, so the two views cannot disagree. Markdown,
 * not fenced, so every link can be clicked.
 */
function renderFleetTable(card, opts = {}) {
  const cards = renderCard(card, opts);
  if (!cards.ok) return cards;
  if (card.card !== 'fleet') {
    return { ok: false, errors: ['--table works only on a fleet card'], lines: [], text: '' };
  }
  // renderCard already checked every desk lane and tag ledger, so this cannot add an error.
  card = withSessionTags(withTagMeters(withDeskTitles(card, opts.desks, []), []), []);
  const order = card.items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => fleetLoudest(a.x) - fleetLoudest(b.x) || a.i - b.i);
  const lines = [
    `🛰️ **Fleet** · ${cell(card.as_of)}`,
    '',
    '| | Session | PR | CI | State |',
    '|:-:|---|---|---|---|',
  ];
  const meters = new Map();
  for (const x of card.items) if (x.meter) meters.set(x, computeMeter(x.meter));
  const row = (x, child) => {
    const name = cell(x.title);
    const m = meters.get(x);
    const meter = m ? `\`${m.bar}\` ${cell(m.summary.join(' · '))} · ` : '';
    const named = x.session ? `[${linkText(x.title)}](https://claude.ai/code/${x.session})` : x.pr ? `${name} (${cell(x.session_note || 'session not visible here')})` : name;
    const state = [x.state || x.now, x.state && x.now, fleetCard(x) && `🚦 ${fleetCard(x)}`].filter(Boolean).map(cell).join(' · ');
    lines.push(
      `| ${fleetIcon(x.level)} | ${child ? '· ' : ''}${named} | ${x.pr ? `[#${x.pr}](${opts.repo}/pull/${x.pr})` : ''} | ${x.build ? `[run](${x.build})` : ''} | ${meter}${state}${x.needs ? ` — **needs:** ${cell(x.needs)}` : ''} |`,
    );
  };
  for (const { x } of order) {
    row(x, false);
    for (const k of x.children || []) row(k, true);
  }
  return { ok: true, errors: [], lines, text: lines.join('\n') };
}

/**
 * A fleet item that names a `desk` takes its name from the registry: `🚢 Release desk`,
 * then ` · <title>` when it has one. So a desk reads the same on every board, and a
 * lane the registry lacks is refused. Every item still needs a title or a desk. PURE:
 * returns a copy.
 */
function withDeskTitles(card, desks, errors) {
  const items = card.items.map((x, i) => {
    const at = `items[${i}]`;
    if (!x.desk) {
      if (!x.title) errors.push(`${at}: needs a title, or a desk lane`);
      return x;
    }
    if (!desks) {
      errors.push(`${at}.desk: no desk registry was passed in (npm run card reads engineering/fleet/desks.json)`);
      return x;
    }
    const d = desks.find((k) => k.lane === x.desk);
    if (!d) {
      errors.push(`${at}.desk: "${x.desk}" is not a lane in engineering/fleet/desks.json (${desks.map((k) => k.lane).join(', ')})`);
      return x;
    }
    const name = deskName(d);
    // With or without the variation selector: 🛡 and 🛡️ are one glyph to the reader.
    if (x.title && bareGlyph(x.title).startsWith(bareGlyph(d.emoji))) errors.push(`${at}.title: drop the leading ${d.emoji}; the desk lane adds it`);
    return { ...x, title: x.title ? `${name} · ${x.title}` : name };
  });
  return { ...card, items };
}

/**
 * Grade each session from what list_sessions already gave (workflow/fleet.md §🛰️ Fleet
 * board, "Tags"), children included: `pr:<N>` supplies the PR when the item has none;
 * `needs:owner` raises it to 🔴, `blocked:<slug>` to 🟠; `card:<level>@<sha7>` is its
 * 🚦 level, stale (and 🟠) when `head` moved. `now` is `status_detail`, else
 * `task_summary`. A tag only ever makes a session louder. Bad tags are `npm run
 * fleet:tags`' to report, not the board's. PURE: returns a copy.
 */
function withSessionTags(card, errors) {
  const grade = (x, at) => {
    const t = parseTags(x.tags || []);
    const y = { ...x, now: x.status_detail || x.task_summary };
    const louder = (level) => {
      if (fleetRank(level) < fleetRank(y.level)) y.level = level;
    };
    if (!y.pr && t.prs.length) y.pr = t.prs[0];
    if (t.card) {
      y.card = { level: t.card.level, sha: t.card.sha, stale: Boolean(y.head) && !y.head.startsWith(t.card.sha) };
      if (y.card.stale) {
        louder('at-risk');
        y.why ??= `the 🚦 card graded ${t.card.sha}; the PR head moved`;
      }
    }
    if (t.blocked) {
      louder('at-risk');
      y.why ??= `blocked: ${t.blocked}`;
    }
    if (t.needsOwner) {
      louder('needs-you');
      y.needs ??= 'the owner (needs:owner is set)';
    }
    if (!y.state && !y.now) errors.push(`${at}: needs a state, or the session's status_detail or task_summary`);
    return y;
  };
  const items = card.items.map((x, i) => {
    const y = grade(x, `items[${i}]`);
    if (y.children) y.children = y.children.map((k, j) => grade(k, `items[${i}].children[${j}]`));
    return y;
  });
  return { ...card, items };
}

/**
 * A desk keeps its ledger as `item:` tags on its session (workflow/fleet.md §Desks,
 * "Completion meter"). A fleet item that carries those tags gets its meter from them,
 * each PR item's title and stage from the card's `prs:` (what the board read on
 * GitHub), and `today` from the card. PURE: returns a copy.
 */
function withTagMeters(card, errors) {
  const items = card.items.map((x, i) => {
    const at = `items[${i}]`;
    const hasItems = (x.tags || []).some((t) => t.startsWith('item:'));
    if (x.previous && !hasItems) errors.push(`${at}.previous: belongs to a meter drawn from item: tags`);
    if (!hasItems) return x;
    if (x.meter) {
      errors.push(`${at}: has both a meter and item: tags; the tags are the ledger, drop the meter`);
      return x;
    }
    if (!card.today) {
      errors.push(`${at}.tags: a meter drawn from item: tags needs the card's today (YYYY-MM-DD)`);
      return x;
    }
    const r = ledgerFromTags(x.tags, card.prs || {});
    for (const e of r.errors) errors.push(`${at}.tags: ${e}`);
    const meter = { today: card.today, items: r.items, ...(x.previous ? { previous: x.previous } : {}) };
    return { ...x, meter };
  });
  return { ...card, items };
}


// ── 🗺️ The plan card (workflow/fleet.md §🗺️ Plan gate) ─────────────────────────────────

// The owner's numbers, 2026-11-29: at most 2 sessions at once on a line of work.
const PLAN_MAX_PARALLEL = 2;

/**
 * The wave of each slice: 1 for a slice that waits on nothing, else one more than the
 * latest slice it waits on. Slices in one wave can run at once. PURE.
 */
function planWaves(slices, errors) {
  const wave = new Map();
  slices.forEach((s, i) => {
    const at = `slices[${i}]`;
    if (wave.has(s.id)) errors.push(`${at}.id: "${s.id}" is used twice`);
    let w = 1;
    for (const dep of s.after || []) {
      if (!wave.has(dep)) errors.push(`${at}.after: "${dep}" is not an earlier slice; list slices in order`);
      else w = Math.max(w, wave.get(dep) + 1);
    }
    wave.set(s.id, w);
  });
  return wave;
}

/** The plan card's earlier calls (workflow/decision-card.md §Earlier calls), as BOTTOM LINE fields. */
function planEarlierCalls(ec, page) {
  earlierCallDateErrors(ec, 'earlier_calls', page.errors);
  const wide = { maxLines: MAX_NESTED_LINES + 1 };
  if (!ec.calls.length) page.field('your earlier calls', `none found; I searched ${ec.searched}`, 'earlier_calls.searched', wide);
  for (const [j, c] of ec.calls.entries()) page.field(`you said, ${c.date}`, `"${c.said}" in ${c.where}`, `earlier_calls.calls[${j}]`, wide);
  for (const c of ec.calls.filter((x) => x.reverses)) page.field('reverses', `your call of ${c.date}`, 'earlier_calls.reverses');
}

function renderPlan(d, page, opts = {}) {
  const errors = page.errors;
  const wave = planWaves(d.slices, errors);
  const sessions = [...new Set(d.slices.map((s) => s.session))];
  const prs = [...new Set(d.slices.map((s) => s.pr))];
  // A session runs its own slices one after another, so what runs at once is the
  // distinct sessions within one wave.
  let parallel = 0;
  for (const w of new Set(wave.values())) {
    const n = new Set(d.slices.filter((s) => wave.get(s.id) === w).map((s) => s.session)).size;
    parallel = Math.max(parallel, n);
  }
  if (parallel > PLAN_MAX_PARALLEL) {
    errors.push(`slices: ${parallel} sessions run at once in one wave; at most ${PLAN_MAX_PARALLEL} (§🗺️ Plan gate). Add an "after" or merge two sessions`);
  }
  if (sessions.length > d.budget.sessions) {
    errors.push(`budget.sessions: the slices use ${sessions.length} sessions (${sessions.join(', ')}) but the budget is ${d.budget.sessions}`);
  }
  // Each allowance names a metric the project config knows, and keys that metric allows.
  const spends = [];
  for (const [metric, keys] of Object.entries(d.budget.allowances || {})) {
    const known = opts.allowances?.[metric];
    if (!opts.allowances) {
      errors.push('budget.allowances: no project config was passed in (npm run card reads engineering/fleet/project.json)');
      break;
    }
    if (!known) {
      errors.push(`budget.allowances: "${metric}" is not a metric in engineering/fleet/project.json (${Object.keys(opts.allowances).join(', ')})`);
      continue;
    }
    for (const [key, n] of Object.entries(keys)) {
      if (!known.keys.includes(key)) errors.push(`budget.allowances.${metric}: "${key}" is not one of its keys (${known.keys.join(', ')})`);
      spends.push(`${key} +${n} ${known.unit}`);
    }
  }

  header(page, `🗺️ Plan — ${d.line}`, 'reply: approve | change', 'line');
  page.blank();
  page.section('BOTTOM LINE');
  page.field('ask', d.ask || 'approve this plan?', 'ask');
  page.field('what', d.what, 'what');
  // The prior-work check (npm run oracle -- prior "<words>"): a plan names what it builds on, never "none".
  if (/^\s*(none|n\/a|nothing|-)\s*\.?$/i.test(d.prior_work)) {
    errors.push('prior_work: name the earlier work this line builds on or replaces; run npm run oracle -- prior "<words>" to find it');
  }
  page.field('prior work', d.prior_work, 'prior_work');
  planEarlierCalls(d.earlier_calls, page);
  for (const [key, label] of [['goal', 'goal'], ['waits_on', 'waits on'], ['unblocks', 'unblocks']]) {
    if (d[key]) page.field(label, d[key], key);
  }
  // Broken only between parts, so `2 at once` never splits.
  const shape = [plural(d.slices.length, 'slice', 'slices'), plural(sessions.length, 'session', 'sessions'), plural(prs.length, 'PR', 'PRs'), `${parallel} at once`];
  page.lines.push('  shape');
  page.push(wrapParts(shape, '    ', '    '), 'slices', MAX_FIELD_LINES, 'shape');
  const spend = [plural(d.budget.sessions, 'session', 'sessions'), plural(d.budget.agents, 'agent', 'agents'), ...spends];
  page.lines.push('  budget');
  page.push(wrapParts(spend, '    ', '    '), 'budget', MAX_FIELD_LINES, 'budget');
  // A slice that claims a PR's state must match GitHub (opts.prStates, read by npm run card); a state
  // that could not be read refuses the card, so a stale row never reaches the owner (the S4 row on #3581).
  d.slices.forEach((s, i) => {
    if (!s.state) return;
    const real = opts.prStates?.[s.number];
    if (!real || typeof real !== 'string') {
      const why = real?.error ? ` (${real.error})` : '';
      errors.push(`slices[${i}]: could not read #${s.number} from GitHub${why}, so its state "${s.state}" is unchecked; the card is refused until it can be read`);
    }
    else if (real !== s.state) errors.push(`slices[${i}]: says #${s.number} is ${s.state}, but GitHub says ${real}; update the row`);
  });
  page.section('SLICES — in order');
  d.slices.forEach((s, i) => {
    const where = `slices[${i}]`;
    page.push(wrap(`${s.id} · ${s.title}`, '  ', '    '), `${where}.title`, MAX_FIELD_LINES, 'title');
    const deps = s.after?.length ? ` · after ${s.after.join(', ')}` : '';
    const real = s.number ? ` · #${s.number}${s.state ? ` ${s.state}` : ''}` : '';
    page.push(wrap(`session ${s.session} · PR ${s.pr}${real}${deps}`, '    ', '    '), where, MAX_FIELD_LINES, 'slice');
  });
  if (d.risks?.length) page.section('RISKS');
  for (const [i, r] of (d.risks || []).entries()) page.push(wrap(`- ${r}`, '  ', '    '), `risks[${i}]`, MAX_FIELD_LINES, 'risk');
}

/** The cards the owner decides from, held to the plain-words list. */
const PLAIN_WORDS_CARDS = new Set(['pre-merge', 'decision']);

const RENDERERS = {
  'pre-merge': renderPreMerge,
  standup: renderStandup,
  continuation: renderContinuation,
  decision: renderDecision,
  fleet: renderFleet,
  meter: renderMeter,
  plan: renderPlan,
};

/**
 * Validate and render one card.
 * @param {object} card the parsed YAML
 * @param {{desks?: object[], repo?: string, allowances?: object}} [opts] the project's
 *   values, from tools/fleet-meta.js (`loadDesks()`, `loadProject()`): `desks`, the desk
 *   registry, for a fleet item that names a `desk`; `repo`, where a PR link points;
 *   `allowances`, the budget metrics a 🗺️ plan may name, each `{ unit, keys }`; `plainWords`,
 *   the list the 🚦 and ❓ cards are held to (engineering/fleet/plain-words.json). Passed in
 *   so this module stays fs-free and holds no project constant.
 * @returns {{ok: boolean, errors: string[], lines: string[], text: string}}
 *   `text` is the fenced card, ready to post; it is empty when `ok` is false.
 */
function renderCard(card, opts = {}) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) {
    return { ok: false, errors: ['the card must be a YAML mapping'], lines: [], text: '' };
  }
  const errors = schemaErrors(card);
  // The proof plan is the PR body's, read by npm run card and never printed: the text checks below are
  // for what the card says (tools/lib/proof-plan.js checks the plan itself).
  const { proof_plan: _plan, ...printed } = card;
  for (const s of collectStrings(printed)) {
    if (PLACEHOLDER.test(s)) errors.push(`unfilled template text: "${s.slice(0, 40)}"`);
  }
  // A total and its parts must agree (tools/count-check.js; the #3572 card wrote 143 + 45 as 162).
  errors.push(...countErrors(collectStrings(printed)));
  errors.push(...lookErrors(card));
  if (!errors.length && card.card === 'fleet') {
    card = withSessionTags(withTagMeters(withDeskTitles(card, opts.desks, errors), errors), errors);
    const linked = card.items.some((x) => x.pr || (x.children || []).some((k) => k.pr));
    if (linked && !opts.repo) errors.push('a PR link needs the project repo (npm run card reads engineering/fleet/project.json)');
  }
  // Plain words (tools/plain-words.js): the two cards the owner decides from refuse shorthand.
  if (!errors.length && PLAIN_WORDS_CARDS.has(card.card)) {
    if (!opts.plainWords) errors.push('no plain-words list was passed in (npm run card reads engineering/fleet/plain-words.json)');
    else errors.push(...plainWordsErrors(card, opts.plainWords));
  }
  if (errors.length) return { ok: false, errors, lines: [], text: '' };
  const page = new Page();
  RENDERERS[card.card](card, page, opts);
  if (page.errors.length) return { ok: false, errors: page.errors, lines: [], text: '' };
  const fence = (lines) => `\`\`\`\n${lines.join('\n')}\n\`\`\``;
  // A fleet board is several fenced cards, each with its links OUTSIDE the
  // fence, because a link inside a fence cannot be clicked.
  const text = page.blocks
    ? page.blocks.map((b) => fence(b.lines) + (b.links ? `\n${b.links}` : '')).join('\n\n')
    : fence(page.lines) + belowFence(card);
  return { ok: true, errors: [], lines: page.lines, text };
}

module.exports = { renderCard, renderFleetTable, computeMeter, meterBar, schemaErrors, displayWidth, WIDTH, SCHEMAS, METER_STAGES, lookErrors };
