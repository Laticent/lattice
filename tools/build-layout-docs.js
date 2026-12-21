#!/usr/bin/env node
/**
 * Generate per-component documentation + gallery decks from manifests.
 *
 * For each component in lib/layouts/<name>/manifest.json, emits two
 * sibling files in the same folder:
 *
 *   <name>.docs.md      — prose reference: when/why, slots, variants,
 *                         anti-patterns, related components.
 *   <name>.gallery.md   — Marp deck: title + default-appearance +
 *                         one slide per variant + anti-patterns +
 *                         closing. Rendered to <name>.gallery.pdf by
 *                         the standard build path.
 *
 * The manifest is the single source of truth. The generator is
 * idempotent and deterministic: re-running with no manifest change
 * produces byte-identical output.
 *
 * A manifest qualifies as "enriched" for the docs/gallery pipeline
 * when it carries at least one of: sample, whenToUse, antiPatterns,
 * related, variantDocs. Components without any enriched fields are
 * skipped (so the script can run cleanly during the Phase 2 migration
 * before every component is migrated).
 *
 * Usage:
 *   node tools/build-layout-docs.js                    # build all
 *   node tools/build-layout-docs.js --only cards-grid  # one component
 *   node tools/build-layout-docs.js --check            # CI gate
 *   node tools/build-layout-docs.js --list             # list enriched
 *
 * Exit codes:
 *   0  success
 *   1  invalid manifest, missing required prose, or (--check) stale output
 *   2  --only target not found
 */

const { describeMatch: describeRaw } = require('../lib/authoring/slot-contract-pack');
// The page says what an author writes. On a component with a list contract (`lists`) either list
// marker works (the engine renders it as the contract says, lib/core/list-contract.js), so a list
// slot reads "a list" rather than naming the element the engine rewrites it to — the same relaxing
// tools/build-stage-catalog.js does before it packs the `slot-contract` lint table.
let docsManifest = null;
const relaxList = (mt) => (docsManifest?.lists && mt?.kind === 'list' && mt.marker && mt.marker !== 'any' ? { ...mt, marker: 'any' } : mt);
const describeMatch = (match) => describeRaw(Array.isArray(match) ? match.map(relaxList) : relaxList(match));
const fs = require('node:fs');
const path = require('node:path');
const { layoutDir: libLayoutDir, layoutLead, loadAll, manifestBucket } = require('../lib/layouts');
const { MARKER_CLASS } = require('../lib/core/checks-registry');
const { metaComment } = require('../lib/core/meta-comment.mjs');
const { readMetaField, writeMeta } = require('../lib/core/meta-edit.mjs');
const { axisNoun } = require('../lib/authoring/lint-core');
const { resolveAnatomy } = require('./anatomy-catalog');
const MODIFIER_EFFECTS = require('../lib/core/modifier-effects.generated.json');

const ROOT = path.join(__dirname, '..');
const LAYOUTS_DIR = path.join(ROOT, 'lib', 'layouts');

// component name → bucket, for resolving cross-bucket related-component
// links. Components are bucket-nested (lib/layouts/<bucket>/<name>/), so a
// related link from one component to another in a different bucket must route
// up to lib/layouts/ and back down. Memoized; the portal's rewriteLinks
// collapses these back to in-page anchors.
let _nameToBucket = null;
function bucketOf(name) {
  if (!_nameToBucket) {
    _nameToBucket = new Map(loadAll().map((m) => [m.name, manifestBucket(m)]));
  }
  return _nameToBucket.get(name);
}

// Anatomy ASCII blocks are resolved from the canonical catalog
// (tools/ascii-preview.py) via the shared loader in tools/anatomy-catalog.js,
// so the .docs.md reference, the aggregate layouts.md, and the docs-site
// component pages all render the same block from one source.

/**
 * True when the manifest has any of the prose fields the generator
 * needs. Lets the script tolerate not-yet-migrated components without
 * failing the bulk run.
 */
function isEnriched(m) {
  return Boolean(
    m.sample ||
      (Array.isArray(m.whenToUse) && m.whenToUse.length) ||
      (Array.isArray(m.antiPatterns) && m.antiPatterns.length) ||
      (Array.isArray(m.related) && m.related.length) ||
      (m.variantDocs && Object.keys(m.variantDocs).length)
  );
}

/**
 * Title-case for the purpose/frame/content triplet in the title slide.
 */
function tc(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * Markdown-escape a string for use inside a table cell. Newlines and
 * pipe characters break table rendering.
 */
// Matches any line-ending sequence — CRLF, bare CR, or bare LF. CommonMark
// treats a bare \r as a line ending same as \n (spec §2.3), so a collapse
// that only matches `\n+` leaves `\r\r## Heading` able to inject a real
// heading; both tableCell() and bulletLine() must fold all three forms.
const LINE_ENDINGS = /(?:\r\n|\r|\n)+/g;

function tableCell(s) {
  // Escape only the backslash run immediately before each pipe — and only
  // enough to make that run ODD-length, so its last backslash pairs with
  // the pipe as a `\|` escape. A blanket "escape every backslash" pass
  // (the first fix here) closes the same gap but also doubles backslashes
  // nowhere near a pipe — e.g. a slot description's own `` \` `` markdown-
  // escape illustration — changing content this function has no business
  // touching. Scoping to backslash-runs-before-a-pipe fixes the actual
  // vulnerability (a pre-existing EVEN-length run, including zero, leaves
  // the pipe unescaped and able to split the generated table row — CodeQL:
  // incomplete string escaping) with the minimal edit: nothing when the
  // run is already odd (the pipe is already safely escaped), one appended
  // backslash when it's even.
  return String(s)
    .replace(/(\\*)\|/g, (_match, backslashes) => (backslashes.length % 2 === 0 ? `${backslashes}\\|` : `${backslashes}|`))
    .replace(LINE_ENDINGS, ' ');
}

/**
 * Collapse newlines in a string destined for a single markdown bullet line
 * (Agent contract prose: commonMistakes/variantDecisionRule/dataShapeGuidance).
 * Without this, a manifest string containing `\n\n## Heading` would inject a
 * real heading into the middle of the generated doc — flattening to a single
 * line keeps every entry exactly one bullet, regardless of manifest content.
 */
function bulletLine(s) {
  return String(s).replace(new RegExp(`\\s*${LINE_ENDINGS.source}\\s*`, 'g'), ' ').trim();
}

/**
 * Build <name>.docs.md content from a manifest.
 *
 * Sections, in order:
 *   1. Heading + one-line description
 *   2. Purpose/Frame/Content line + tags (a single inline line each,
 *      not a table)
 *   3. Lead paragraph (the untitled first whenToUse entry) — kept as plain top-matter, same as
 *      before this contract split, so it never dangles unheaded under the
 *      LAST subsection of the block that follows.
 *   4. Agent contract: capacity/density budgets, slots (from slots{}),
 *      variant decision rule (from variantDecisionRule[]), common mistakes
 *      (from commonMistakes[]), data shape guidance (from
 *      dataShapeGuidance[]) — the machine-actionable block, front-loaded so
 *      an agent authoring a slide of this component doesn't have to wade
 *      through narrative prose to find it. Whole section omitted when the
 *      manifest carries none of its inputs.
 *   5. When to use (from the titled whenToUse[] entries)
 *   6. When NOT to use (from antiPatterns[])
 *   7. Authoring skeleton (from skeleton)
 *   8. Anatomy (from anatomy, if present)
 *   9. Variants (from variantDocs{}, layout-specific only)
 *   10. Universal modifiers pointer (always)
 *   11. Related components (from related[])
 *   12. Demo pointer (always)
 */
// ── renderDocs sections ──────────────────────────────────────────────────
// One emitter per numbered section of the doc (see the contract above);
// each appends its lines (with the trailing blank) or nothing when the
// manifest lacks that block. renderDocs() runs them in the documented order.

function emitDocsHeader(m, lines) {
  lines.push(`# ${m.name}`);
  lines.push('');
  lines.push(`> ${m.description}`);
  lines.push('');
  lines.push(`**Purpose** ${m.purpose} · **Frame** ${m.frame} · **Content** ${m.content}`);
  lines.push('');
  // Visualizations only (bucket chart/diagram). `content` says what the AUTHOR
  // writes; this says what the ENGINE draws with — whether the whole picture
  // animates, whether every part can carry a mark-detail popover, and what an SVG
  // export actually captures. Gated both ways: checkRenderNature (build:check)
  // requires the pair, check-render-nature.js proves it against the real export.
  if (m.render) {
    lines.push(`**Drawn with** \`${m.render}\` — ${m.renderNote}`);
    lines.push('');
  }
  if (Array.isArray(m.tags) && m.tags.length) {
    lines.push(`**Tags** ${m.tags.map((t) => `\`${t}\``).join(' · ')}`);
    lines.push('');
  }
}

/**
 * The machine-actionable contract: budgets, slots, and (where declared)
 * the three agent-contract fields (variantDecisionRule, commonMistakes,
 * dataShapeGuidance — manifest.schema.json). Almost every component
 * declares `slots`, so this section appears for nearly all of them —
 * it only emits nothing on the rare manifest with none of capacity,
 * density, slots, or the three new fields. For the 54 components not
 * yet backfilled with the new fields, the section still appears (with
 * just budgets/slots); their docs.md changes only in WHERE that content
 * sits, not what it says — the three-subsection difference is limited
 * to the pilot components that declare the new fields.
 */
/**
 * The capacity block to DOCUMENT, for a component that declares one.
 *
 * Four components carry their budget only as per-family numbers under
 * `adapt.capacity.<family>` and no flat `capacity` block, so the docs generator —
 * which only ever read the flat block — printed no capacity for them at all. For
 * `kpi` and `list` that is a real gap: `lib/authoring/lint.js` lifts the same
 * per-family numbers into the vocab and `lint-core` warns against them, so an
 * author was held to a budget the doc never stated. That is the gap #1277 named
 * for kpi ("the variant has no stated allowance").
 *
 * THE AXIS IS THE GATE, and it is not a formality. `matrix-2x2` and
 * `split-compare` also declare per-family numbers, but they carry `axisRetired`
 * instead of `axis` — each with a paragraph of rationale for having no countable
 * item axis (a 2×2 read is destroyed by splitting between quadrants; a
 * split-compare's meaning lives in the cross-column read). With no axis,
 * `lint-core`'s `countPrimaryCollection` returns 0 and the capacity rule breaks
 * out before it can find anything — so those budgets are NOT enforced, and
 * publishing them would state a promise nothing keeps. Requiring `axis` documents
 * exactly the set the linter actually holds an author to, and no more.
 *
 * `wide` is the family to print: 16:9 is the box a deck is authored in, and it is
 * the one family where nothing paginates past the budget (lint-core's
 * capacity-overflow arm) — so it is both the default and the strictest promise.
 */
function capacityBlock(m) {
  if (m.capacity) return { c: m.capacity, family: null };
  const fam = m.adapt?.capacity;
  if (!fam?.wide || !fam.axis) return null;
  return { c: { axis: fam.axis, ...fam.wide }, family: 'wide' };
}

/**
 * A manifest note, cleaned for a sentence the caller finishes with its own period.
 *
 * WHY BOTH SHAPES. The capacity branch used to drop `capacity.note` entirely while the
 * density branch printed its own, and all 23 components that declare a capacity block
 * author a note — so the shape of every limit reached `dist/docs/layouts.json` and never
 * the `.docs.md` a human (and HARD RULE #6) actually opens. The bare numbers are frequently
 * the smaller half of the truth: `team-profile` reads "~6 items (over 12 overflows)" flat
 * while its real ceiling is per composition, and an author who trusted the flat number would
 * put twelve people on a `bio` slide and lose six (#2116).
 *
 * Density keeps the DASH: its line has one clause, so " — a metric label, not a sentence"
 * attaches cleanly and no committed doc moves. Capacity has already spent its dash on the
 * escalation clause, and appending a second one chained three dashes in a single sentence
 * ("— past that, list-criteria / split across slides — past three reasons the panel reads as
 * a memo, not a recommendation — move the evidence…"), so its note becomes a SENTENCE.
 *
 * A trailing period is stripped because the caller supplies one; several notes are written
 * as whole sentences, having had no reader that needed them otherwise. The first letter is
 * raised only when it is a plain lowercase letter, which leaves a note opening on a code
 * span (`` `bench` holds twelve ``) or an already-capitalized word alone. All 23 were read
 * in the rendered output; none needed an edit to the manifest.
 */
function trailingNote(note) {
  const t = cleanNote(note);
  return t ? ` — ${terminated(t)}` : '.';
}

function noteSentence(note) {
  const t = cleanNote(note);
  if (!t) return '.';
  return `. ${terminated(/^\p{Ll}/u.test(t) ? t[0].toUpperCase() + t.slice(1) : t)}`;
}

/**
 * `bulletLine` is the collapse both other Agent-contract prose fields already use, and it is
 * load-bearing here for the same reason: a manifest string carrying a blank line and a `##`
 * would otherwise inject a real heading into the middle of the generated doc. The capacity
 * and density notes were the only Agent-contract strings reaching the page without it.
 */
function cleanNote(note) {
  return bulletLine(String(note ?? ''));
}

/**
 * A terminator, unless the text supplies its own.
 *
 * The first cut stripped a trailing period and let the caller append one, which was wrong at
 * both edges: it ate the period of an abbreviation ("…split, etc." → "…split, etc") and it
 * doubled up after a question or an ellipsis ("Is a fourth really a KPI?."). Asking instead
 * whether the text already ends a sentence handles every case, and leaves all 53 notes that
 * ship today byte-identical — not one of them ends in a terminator.
 */
function terminated(t) {
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}

/**
 * The component's budget per `venue:` (typography.md §7), from its manifest's `venueCapacity` —
 * the same numbers lint-core reads through venue-capacity.generated.js, so the doc and
 * `lint:deck` cannot disagree. A manifest that says `none` prints its reason, so an absent
 * budget is stated rather than implied. Formatting lives in tools/lib/venue-capacity.js,
 * shared with the pick list.
 */
function projectionScaleLine(m, axis) {
  const { venueDocsLine } = require('./lib/venue-capacity.js');
  return venueDocsLine(m, axisNoun(m.venueCapacity?.axis || axis || 'item', 2));
}

/**
 * The Agent contract's budget lines and slot facts, as Markdown strings: one source for the
 * `.docs.md` block below and the component page's static HTML
 * (docs/src/pages/layouts/[bucket]/[name].astro). A search-backed agent reads only that
 * HTML (robots.txt keeps the Markdown copies out of search), so a fact only this file
 * printed never reached it (#3522, E2-S06). `null` when the manifest has none of them.
 */
function agentContractFacts(m) {
  const capacity = capacityBlock(m);
  const budgets = [];
  if (capacity) {
    const { c, family } = capacity;
    const sweet = c.sweet != null ? c.sweet : c.soft;
    const esc = Array.isArray(c.escalateTo) && c.escalateTo.length ? ` — past that, ${c.escalateTo.join(' / ')}` : '';
    const at = family ? ` at a ${family} @size` : '';
    // When `soft` and `hard` are equal the crowd band `(soft, hard]` is EMPTY — the
    // component never warns "crowded", it goes straight from fine to over. Printing
    // "crowds past 4, overflows past 4" describes a band nobody can occupy and reads
    // as if 4 were comfortable; say the one thing that is true instead. Eight
    // components ship this configuration today, so this is a shared correction, not
    // a kpi special case.
    const band = c.soft === c.hard ? `over ${c.hard} overflows` : `crowds past ${c.soft}, overflows past ${c.hard}`;
    budgets.push(`**Capacity** ~${sweet} ${axisNoun(c.axis, sweet)}${at} (${band})${esc}${noteSentence(c.note)}`);
  }
  if (m.density) {
    const d = m.density;
    const axis = d.axis || capacity?.c.axis || 'item';
    budgets.push(`**Density** aim ~${d.soft} words per ${axisNoun(axis, 1)}; past ~${d.hard} it reads as a wall of text${trailingNote(d.note)}`);
  }
  const scaleLine = projectionScaleLine(m, capacity?.c.axis);
  if (scaleLine) budgets.push(scaleLine);

  const slots = m.slots && Object.keys(m.slots).length ? m.slots : null;
  const slotWrite = {};
  const slotShapes = [];
  const variantKinds = [];
  if (slots) {
    docsManifest = m;
    // `Write` is the slot's `match` in an author's words, from the same reader `lint:deck`'s
    // `slot-contract` rule runs, so the page lists exactly what lint checks.
    for (const [slotName, slot] of Object.entries(slots)) {
      slotWrite[slotName] = slot.match ? describeMatch(slot.match) : `\`${slot.selector}\``;
    }
    for (const [variant, over] of Object.entries(m.variantSlots || {})) {
      for (const [slotName, slot] of Object.entries(over)) {
        const what = slot === null
          ? 'is not used'
          : [slot.match ? `is written as ${describeMatch(slot.match)}` : null, slot.required === false ? 'is optional' : slot.required ? 'is required' : null].filter(Boolean).join(' and ');
        slotShapes.push(`\`${variant}\`: \`${slotName}\` ${what}.`);
      }
    }
    for (const [variant, k] of Object.entries(m.variantKinds || {})) {
      variantKinds.push(k.kind === 'source'
        ? `\`${variant}\` is not a class: ${k.means}`
        : `\`${variant}\` acts only with ${k.requires.map((r) => `\`${r}\``).join(' or ')}.`);
    }
  }
  if (!budgets.length && !slots) return null;
  return { budgets, slotWrite, slotShapes, variantKinds };
}

function emitAgentContract(m, lines) {
  const facts = agentContractFacts(m);
  const hasVariantRule = Array.isArray(m.variantDecisionRule) && m.variantDecisionRule.length > 0;
  const hasMistakes = Array.isArray(m.commonMistakes) && m.commonMistakes.length > 0;
  const hasDataShape = Array.isArray(m.dataShapeGuidance) && m.dataShapeGuidance.length > 0;
  if (!facts && !hasVariantRule && !hasMistakes && !hasDataShape) return;

  lines.push('## Agent contract');
  lines.push('');

  for (const line of facts?.budgets || []) {
    lines.push(line);
    lines.push('');
  }

  if (m.slots && Object.keys(m.slots).length) {
    lines.push('### Slots');
    lines.push('');
    lines.push('| Slot | Write | Required | Description |');
    lines.push('|---|---|---|---|');
    for (const [slotName, slot] of Object.entries(m.slots)) {
      const req = slot.required ? 'yes' : 'no';
      const write = slot.match ? tableCell(facts.slotWrite[slotName]) : facts.slotWrite[slotName];
      lines.push(`| \`${slotName}\` | ${write} | ${req} | ${tableCell(slot.description)} |`);
    }
    lines.push('');
    if (facts.slotShapes.length) {
      lines.push('Under a variant, a slot changes shape:');
      lines.push('');
      for (const l of facts.slotShapes) lines.push(`- ${l}`);
      lines.push('');
    }
    for (const l of facts.variantKinds) lines.push(`- ${l}`);
    if (facts.variantKinds.length) lines.push('');
  }

  if (hasVariantRule) {
    lines.push('### Variant decision rule');
    lines.push('');
    for (const entry of m.variantDecisionRule) {
      // "default" is the no-modifier sentinel, not a class token — render it
      // distinctly from a real variant (backtick-wrapped) so an agent can't
      // mistake it for a literal class modifier to copy.
      const label = entry.variant === 'default' ? 'default (no modifier)' : `\`${entry.variant}\``;
      lines.push(`- **${label}.** ${bulletLine(entry.useWhen)}`);
    }
    lines.push('');
  }

  if (hasMistakes) {
    lines.push('### Common mistakes');
    lines.push('');
    for (const entry of m.commonMistakes) {
      lines.push(`- **${bulletLine(entry.mistake)}** ${bulletLine(entry.fix)}`);
    }
    lines.push('');
  }

  if (hasDataShape) {
    lines.push('### Data shape');
    lines.push('');
    for (const rule of m.dataShapeGuidance) {
      lines.push(`- ${bulletLine(rule)}`);
    }
    lines.push('');
  }
}

function emitDocsLead(m, lines) {
  const lead = layoutLead(m);
  if (lead) {
    lines.push(lead);
    lines.push('');
  }
}

function emitDocsGuidance(m, lines) {
  const whenToUse = (Array.isArray(m.whenToUse) ? m.whenToUse : []).filter((item) => item.title !== undefined);
  if (whenToUse.length) {
    lines.push('## When to use');
    lines.push('');
    for (const item of whenToUse) {
      lines.push(`- **${item.title}.** ${item.body}`);
    }
    lines.push('');
  }
  if (Array.isArray(m.antiPatterns) && m.antiPatterns.length) {
    lines.push('## When NOT to use');
    lines.push('');
    for (const item of m.antiPatterns) {
      lines.push(`- **${item.title}.** ${item.body}`);
    }
    lines.push('');
  }
}

function emitDocsAuthoring(m, lines) {
  lines.push('## Authoring');
  lines.push('');
  lines.push('```markdown');
  lines.push(m.skeleton.replace(/\n$/, ''));
  lines.push('```');
  lines.push('');
  if (m.anatomyBlock) {
    lines.push('## Anatomy');
    lines.push('');
    lines.push('```text');
    lines.push(resolveAnatomy(m.anatomyBlock));
    lines.push('```');
    lines.push('');
  }
}

function emitDocsVariants(m, lines) {
  const variantDocs = m.variantDocs || {};
  const variantKeys = Array.isArray(m.variants) ? m.variants.filter((v) => variantDocs[v]) : [];
  if (variantKeys.length) {
    lines.push('## Variants (component-specific)');
    lines.push('');
    for (const v of variantKeys) {
      const vd = variantDocs[v];
      const heading = vd.label ? `\`${v}\` — ${vd.label}` : `\`${v}\``;
      lines.push(`### ${heading}`);
      lines.push('');
      lines.push(vd.summary);
      lines.push('');
      lines.push('```markdown');
      lines.push(vd.sample.replace(/\n$/, ''));
      lines.push('```');
      lines.push('');
    }
  }
  if (m.media) {
    // The `media` field is ALSO what the parse-time pass reads (lib/core/media-hosts.generated.js), so this section and the
    // code cannot drift (engineering/decisions/2026-10-16-media-plugins.md §4.7, decision 19).
    const md = m.media;
    const kinds = (md.kinds || ['image', 'video']).map((k) => `\`@${k}{…}\``).join(' and ');
    const PLACES = {
      flow: 'sits in the layout\'s flow and sizes itself',
      panel: 'becomes the layout\'s picture panel',
      tiles: 'becomes one of the tiles the layout packs',
      background: 'becomes the slide\'s background',
    };
    lines.push('## Media inside');
    lines.push('');
    lines.push(`${md.describe} A ${kinds} record ${PLACES[md.places]}.`);
    lines.push('');
    lines.push('| Setting | Here |');
    lines.push('|---|---|');
    const ign = new Set(md.ignores || []);
    const kept = (word, said) => (ign.has(word) ? 'decided by the layout; the record\'s word is ignored' : said);
    lines.push(`| size (\`sm\` \`md\` \`lg\`) | ${kept('size', 'the record\'s word, inside the box the layout gives it')} |`);
    lines.push(`| frame | ${kept('frame', 'the record\'s word')} |`);
    lines.push(`| finish | ${kept('finish', 'the record\'s word')} |`);
    lines.push(`| tone | ${kept('tone', 'the record\'s word')} |`);
    const showSaid = md.show
      ? (md.places === 'flow' ? `\`show=${md.show}\` unless the record says otherwise` : `\`show=${md.show}\`, whatever the record says`)
      : 'the record\'s word, else the plugin\'s default';
    lines.push(`| \`show=\` (the words on the slide) | ${ign.has('show') ? 'decided by the layout' : showSaid} |`);
    lines.push('');
    lines.push('The words themselves (the address, `title`, `description`) are always the author\'s: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.');
    lines.push('');
    // A picture placed as a panel or a background reads callouts (lib/core/picture-callouts.js finds the panel, so this
    // section follows the same field).
    if (md.places === 'panel' || md.places === 'background') {
      lines.push('### Callouts on the picture');
      lines.push('');
      lines.push('A `@callout{…}` line on the slide points into the picture. Each callout names its target in the house notation: a cell of an 8×8 grid (`for=C3`, columns `A`–`H` left to right, rows `1`–`8` top to bottom), a span of cells (`for=C3-E4`), one of nine named points (`for=top-left` … `for=bottom-right`, or `TL` … `BR`), or percentages of the width and height (`x=62, y=38`; a range draws a region, `x=48-99, y=28-74`). The crop keeps every target in view unless the slide sets `focus=`.');
      lines.push('');
      lines.push('```markdown');
      lines.push('`@callout{[{Present, x=83, y=3}, {"The live preview", x=49-99, y=29-73, detail="Every keystroke redraws the slide."}]}`');
      lines.push('```');
      lines.push('');
      lines.push('The labels sit beside the picture, each joined to its mark by a leader, where there is margin (`leader`); on a full-bleed picture, each label sits on the picture near its mark (`chip`); past five callouts, each mark carries a number and the labels form a key (`pin`). `style=leader`, `style=chip` or `style=pin` on the record chooses. `spotlight` on a callout dims the rest of the picture and leaves that callout\'s target lit; mark several and each is lit; `dim=slide` on the record dims the whole slide instead; `snap` fits a span\'s ring to its subject. Quote a label that holds a comma. Demo: `examples/image-callouts.md`. Design: `engineering/decisions/2026-12-09-image-callouts.md`.');
      lines.push('');
      lines.push('#### Parts of a callout');
      lines.push('');
      lines.push('One name for each part, used the same way here, in lint, in the demo deck and in the code (`examples/callout-marks.md` draws them on a slide):');
      lines.push('');
      lines.push('| Part | What it is |');
      lines.push('|---|---|');
      lines.push('| **callout** | one annotation: one entry of `@callout{…}` |');
      lines.push('| **target** | the spot on the picture it is about: a point or an area |');
      lines.push('| **mark** | the shape drawn on the target: `box`, `ring`, `brackets`, `underline` or `dot` |');
      lines.push('| **label** | the callout\'s words |');
      lines.push('| **number** | the numbered circle beside a label, or on the picture in the pin style |');
      lines.push('| **leader** | the line from the mark to its label |');
      lines.push('| **key** | the numbered list of labels beside the picture, in the pin style |');
      lines.push('| **plate** | the backing behind a label |');
      lines.push('| **edge** | the thin outline of the opposite lightness under every stroke, so it reads on any picture |');
      lines.push('');
      lines.push('Five more words go on one callout, or on the record as the default for every callout that names none; `dim=` goes on the record only, since a picture has one dim:');
      lines.push('');
      lines.push('| Word | Values | Default |');
      lines.push('|---|---|---|');
      lines.push('| `mark=` | `box` a rounded frame just inside the region · `ring` a circle, or the ellipse inside a span, with no center dot · `brackets` four viewfinder corners · `underline` one stroke under the region · `dot` a small solid dot on the target | `box` on a span, `ring` on a point |');
      lines.push('| `opacity=` | a whole percent, `10` to `100`: fades the mark and its leader, never the label | `100` |');
      lines.push('| `color=` | `accent` (also `primary`), the theme\'s primary, or a categorical color, `cat-1` to `cat-12`: the mark, its leader and its number | `accent` |');
      lines.push('| `weight=` | `fine`, `regular` or `bold`: every stroke of the mark, its edge and its leader at 0.7, 1 or 1.4 times the regular width, which is set against the slide, so a larger slide size draws the same weight | `regular` |');
      lines.push('| `dim=` | `picture` a spotlight dims the photo alone, so the slide\'s words keep their strength · `slide` it dims the whole slide. On the record only | `picture` |');
      lines.push('| `label=` | `plate` the label on a pill-shaped backing, its number inside and centered · `plain` the words alone, with an edge of the slide\'s background so they stay legible · `tag` the words on a pill in the callout\'s color, its number reversed out. For lane labels and the key; a chip keeps its plate, since it sits on the picture | `plain` |');
      lines.push('');
      lines.push('Every mark but `dot` leaves its target in view: a small control stays readable inside its ring, frame or corners. A leader leaves the mark\'s outline, never from the side away from its label, never across the target, and runs into the label\'s number. Leaders that would cross, run along each other, or run through another mark or a label are routed around them, in square turns beside the picture; a slide where that cannot be done takes the pin style. Each stroke sits on an edge of its color\'s own ink, so a colored mark still reads on a busy photo. Lint names a word outside these sets. Demo: `examples/callout-marks.md`.');
      lines.push('');
      lines.push('```markdown');
      lines.push('`@callout{[{Present, x=80-86, y=1-5, mark=brackets}, {"The live preview", x=49-99, y=29-73, color=cat-2}], opacity=80}`');
      lines.push('```');
      lines.push('');
    }
  }
  lines.push('## Universal modifiers');
  lines.push('');
  // What the universal modifiers DO here comes from the measured record (tools/check-modifier-effects.js), not a
  // blanket "accepts all": a poster that rebuilds its slide has no heading or eyebrow for a heading modifier to act on.
  const inert = MODIFIER_EFFECTS.components[m.name]?.inert || [];
  const catalog = `[the base modifier reference](${linkFrom(m, BASE_REFERENCE)})`;
  lines.push(`Universal modifiers (\`dark\`, \`compact\`, \`accent\`, state markers, treatments) compose onto this component's class. Every one, by group, is in ${catalog}, generated from \`lib/base/base.manifest.json\`.`);
  if (inert.length) {
    lines.push('');
    lines.push(`On this layout, modifiers that style the ${inert.map((s) => `**${s}**`).join(', ').replace(/, ([^,]*)$/, ' and $1')} have no effect: measured by \`npm run check:modifier-effects\` (\`lib/core/modifier-effects.generated.json\`).`);
  }
  lines.push('');
}

/**
 * A relative link from component `m`'s own docs.md to `target` (absolute), wherever the component lives.
 * Between two bucket components it keeps the canonical `../../<bucket>/<name>/<name>.docs.md` shape every
 * shipped doc carries (a plain relative path would shorten a same-bucket link to `../<name>/…`); a plugin
 * kind on either end gets the real relative path.
 */
function linkFrom(m, target) {
  const from = libLayoutDir(m, LAYOUTS_DIR);
  const inBuckets = (p) => path.relative(LAYOUTS_DIR, p).split(path.sep).length >= 2 && !path.relative(LAYOUTS_DIR, p).startsWith('..');
  if (inBuckets(from) && inBuckets(target) && path.relative(LAYOUTS_DIR, target).split(path.sep).length === 3) {
    return `../../${path.relative(LAYOUTS_DIR, target).split(path.sep).join('/')}`;
  }
  return path.relative(from, target).split(path.sep).join('/');
}

function emitDocsPointers(m, lines) {
  if (Array.isArray(m.related) && m.related.length) {
    lines.push('## Related components');
    lines.push('');
    for (const r of m.related) {
      const b = bucketOf(r.name);
      const href = b ? linkFrom(m, path.join(libLayoutDir(r.name, LAYOUTS_DIR, b), `${r.name}.docs.md`)) : `../${r.name}/${r.name}.docs.md`;
      lines.push(`- [\`${r.name}\`](${href}) — ${r.when}`);
    }
    lines.push('');
  }
  lines.push('## Demo deck');
  lines.push('');
  lines.push(`See [${m.name}.gallery.light.pdf](./${m.name}.gallery.light.pdf) for rendered examples of every variant.`);
  lines.push('');
}

function renderDocs(m) {
  const lines = [];
  emitDocsHeader(m, lines);
  emitDocsLead(m, lines);
  emitAgentContract(m, lines);
  emitDocsGuidance(m, lines);
  emitDocsAuthoring(m, lines);
  emitDocsVariants(m, lines);
  emitDocsPointers(m, lines);
  return lines.join('\n');
}

/**
 * Build <name>.gallery.md content from a manifest. The deck is a Marp
 * source file rendered to PDF by lattice.
 *
 * Slide order:
 *   1. Title (dark bookend, no chrome)
 *   2. Default appearance (component's own layout with sample content)
 *   3..N+2. One slide per variant (component's layout + variant modifier)
 *   N+3. Anti-patterns (cards-stack meta-layout, one slide or more by antiPatternPages; omitted if none)
 *   N+4. Closing — related components (closing index, omitted if no related)
 *
 * The anti-patterns slide uses `cards-stack` and the see-also
 * slide uses `closing index` as meta-layouts for documenting the component.
 * When the component being documented IS one of those, the dogfooding is
 * intentional.
 *
 * Page count derivable as expectedGallerySlideCount(m).
 */
/**
 * Universal modifiers we showcase per component in the gallery. Each gets
 * one composition slide that re-uses the component's sample with the
 * modifier appended to the slide's class. Components opt out via
 * manifest.excludes (semi-universals) or by being unsuitable for the
 * modifier (e.g. layouts that already declare `dark` in their default
 * chrome — title, divider, closing — get no extra dark composition).
 *
 * The set is bounded: dark / compact / accent. mirror is layout-specific
 * (only some layouts have asymmetric halves to flip).
 */
const COMPOSITION_MODIFIERS = ['dark', 'compact', 'accent'];

/**
 * Layouts whose default chrome already includes dark (so a `dark`
 * composition slide would be visually identical and add noise).
 */
const DARK_BY_DEFAULT = new Set(['title', 'divider', 'closing', 'topic']);

/**
 * Compute the list of composition modifiers that apply to a component.
 * Returns the subset of COMPOSITION_MODIFIERS that:
 *   - the manifest doesn't list in `excludes`,
 *   - aren't already in `variants[]` (the variant slide demos it),
 *   - aren't already default-on for the layout (dark on bookends).
 */
function compositionModifiersFor(m) {
  const excludes = new Set(Array.isArray(m.excludes) ? m.excludes : []);
  const variants = new Set(Array.isArray(m.variants) ? m.variants : []);
  return COMPOSITION_MODIFIERS.filter((mod) => {
    if (excludes.has(mod)) return false;
    if (variants.has(mod)) return false;
    if (mod === 'dark' && DARK_BY_DEFAULT.has(m.name)) return false;
    return true;
  });
}

/**
 * Build a composition slide: take the sample (or another representative
 * slide content) and append the modifier to its class (the slide's leading `@meta` record).
 * Returns null if the manifest has no sample to compose from.
 */
function renderCompositionSlide(m, modifier) {
  if (!m.sample) return null;
  // Append the modifier to the slide's class, in its leading record (lib/core/meta-edit.mjs keeps the typed `layout=`).
  const composed = LEAD_SETTINGS.test(m.sample)
    ? writeMeta(m.sample, { class: `${readMetaField(m.sample, 'class').value.trim()} ${modifier}` })
    : m.sample;
  return injectFooter(composed, `Composition: ${modifier} · ${m.name} ${modifier}`);
}

/**
 * Normalize the stress-test content to { summary, sample } regardless of
 * which manifest spelling carries it. `stressDoc` ({ summary, sample }) is
 * the target shape; the legacy `stressSample` string is accepted during
 * the voice migration and reads as a summary-less stressDoc. Returns null
 * when the manifest declares neither.
 */
function stressDocOf(m) {
  if (m.stressDoc && typeof m.stressDoc === 'object') return m.stressDoc;
  if (m.stressSample) return { summary: '', sample: m.stressSample };
  return null;
}

/**
 * The gallery deck as an ordered plan: one entry per slide, each with a
 * stable `kind` key (title / default / variant:<v> / stress /
 * composition:<mod> / anti-patterns / see-also), the caption that narrates
 * it, and the slide markdown. Every consumer of the deck — the PDF
 * renderer (renderGallery), the page-count contract
 * (expectedGallerySlideCount), and the docs-site Explore surface — reads
 * THIS plan, so the walk order cannot fork between them.
 *
 * Caption footers (the `— <caption>` suffix on variant/stress footers)
 * are gated on `manifest.specimenVoice`: an unmigrated manifest renders
 * today's short footers byte-for-byte, so each deck's rendered output
 * changes exactly once, inside the migration PR whose visual review
 * covers it.
 */
function galleryPlan(m) {
  const specimen = m.specimenVoice === true;
  const slides = [];
  const variantKeys = Array.isArray(m.variants) && m.variantDocs
    ? m.variants.filter((v) => m.variantDocs[v])
    : [];

  slides.push({
    kind: 'title',
    caption: m.description || '',
    md: `${metaComment({ class: 'title silent' })}

# ${m.name}

\`${tc(m.purpose)} · ${tc(m.frame)} · ${tc(m.content)}\`

${m.description}`,
  });

  if (m.sample) {
    slides.push({
      kind: 'default',
      caption: m.description || '',
      md: injectFooter(m.sample, `Default · ${m.name}`),
    });
  }

  for (const v of variantKeys) {
    const vd = m.variantDocs[v];
    const label = vd.label || v;
    const base = `${label} · ${m.name} ${v}`;
    const footer = specimen && vd.summary ? `${base} — ${vd.summary}` : base;
    slides.push({
      kind: `variant:${v}`,
      caption: vd.summary || '',
      md: injectFooter(vd.sample, footer),
    });
  }

  // Optional stress-test slide — an edge-case input (volume, range,
  // length) that exercises the engine past the tidy default sample.
  const stress = stressDocOf(m);
  if (stress) {
    const base = `Stress test · ${m.name}`;
    const footer = specimen && stress.summary ? `${base} — ${stress.summary}` : base;
    let md = injectFooter(stress.sample, footer);
    // Specimen stress slides sit in the crowd band by contract; the marker
    // tells lint-core to hold the capacity-crowd suggestion (overflow still
    // fires). Gated on specimenVoice so unmigrated decks stay byte-identical.
    if (specimen) {
      md = md.replace(LEAD_SETTINGS, '$&\n<!-- @meta{stress-slide} -->');
    }
    slides.push({
      kind: 'stress',
      caption: stress.summary || '',
      md,
    });
  }

  // Composition slides — one per universal modifier the component accepts.
  for (const mod of compositionModifiersFor(m)) {
    const slide = renderCompositionSlide(m, mod);
    if (slide) {
      slides.push({
        kind: `composition:${mod}`,
        caption: `Composition: ${mod} · ${m.name} ${mod}`,
        md: slide,
      });
    }
  }

  if (Array.isArray(m.antiPatterns) && m.antiPatterns.length) {
    const pages = antiPatternPages(m.antiPatterns);
    pages.forEach((page, i) => {
      slides.push({
        kind: i ? `anti-patterns:${i + 1}` : 'anti-patterns',
        caption: `When NOT to reach for ${m.name}.`,
        md: renderAntiPatternsSlide(m, page, i, pages.length),
      });
    });
  }

  if (Array.isArray(m.related) && m.related.length) {
    slides.push({
      kind: 'see-also',
      caption: 'Related components.',
      md: renderClosingSlide(m),
    });
  }

  return slides;
}

function renderGallery(m) {
  const frontMatter = `---
marp: true
palette: indaco
pagination: true
header: "Lattice · ${m.name}"
---`;

  const slides = galleryPlan(m).map((s) => s.md);
  return `${frontMatter}\n\n${slides.join('\n\n---\n\n')}\n`;
}

/** A slide that opens with its settings: a record (`<!-- @meta{layout=…} -->`), or a sample still written as the old
 *  `<!-- _class: … -->` comment until the corpus sweep (record note §15.3, slice 4) converts it. */
const LEAD_RECORD = /^<!--[ \t]*@meta\{[^\n]*\}[ \t]*-->/;
const LEAD_SETTINGS = /^<!--[ \t]*(?:@meta\{[^\n]*\}|_class:[^\n>]*?)[ \t]*-->/;

/**
 * Set the slide's footer as a record field. A slide that opens with a record gets it in that record
 * (`<!-- @meta{cards-grid, footer="…"} -->`); one that still opens with an old class comment gets a record of its
 * own on the next line, so the sample's own text is left as its manifest writes it and the engine meets the class, then the
 * footer, as before. Idempotent — if the slide already declares its own footer, leave it alone; a slide that opens with
 * neither is left as written. Every footer the generator writes is a record (the one spelling Lattice writes, §15).
 */
function injectFooter(slide, footer) {
  if (!LEAD_SETTINGS.test(slide) || readMetaField(slide, 'footer').present) return slide;
  if (LEAD_RECORD.test(slide)) return writeMeta(slide, { footer });
  return slide.replace(LEAD_SETTINGS, (lead) => `${lead}\n${metaComment({ footer })}`);
}

/**
 * The anti-patterns, packed into COLUMNS: `cards-grid` (three across, two across, or one) with
 * `claim-hero`, never a vertical stack. Body type is never touched: the slide holds the words
 * because the layout fits them. A card's word cap is about two thirds of the point where that
 * layout clips at design size (title + body):
 *
 *   three across  ≤ 60 words per card (clips near 94)
 *   two across    ≤ 100             (clips past 144)
 *   one           ≤ 200             (clips past 264)
 *
 * WHY NOT `cards-stack`. A stack is calibrated for ~16 words per item and the manifests'
 * anti-patterns run a median 29 (p90 41): three of them filled the frame to 716 of 720 px, so a
 * little more text or a different font clipped them. Columns spend the stage's width, which the
 * stack left to two-line paragraphs (sweep: engineering/decisions/2026-10-26-playground-anti-pattern-slide.md).
 *
 * PACKING. When every card fits three across, pages are balanced (4 → 2+2, 5 → 3+2) rather
 * than greedy (4 → 3+1, a lone card on its own slide). A longer card pulls its page down to
 * two across or one, and the other cards pack greedily around it.
 */
const ANTI_PATTERN_WORD_CAPS = [200, 100, 60]; // index = columns - 1
function antiPatternWords(p) {
  return `${p.title} ${p.body}`.split(/\s+/).filter(Boolean).length;
}
function antiPatternColumns(maxWords) {
  for (let cols = 3; cols >= 1; cols--) if (maxWords <= ANTI_PATTERN_WORD_CAPS[cols - 1]) return cols;
  return 1; // over the one-column cap: sits alone, and the audit names it
}
function antiPatternPages(antiPatterns) {
  const n = antiPatterns.length;
  if (antiPatterns.every((p) => antiPatternWords(p) <= ANTI_PATTERN_WORD_CAPS[2])) {
    const count = Math.ceil(n / 3);
    const pages = [];
    let at = 0;
    for (let i = 0; i < count; i++) {
      const size = Math.ceil((n - at) / (count - i));
      pages.push(antiPatterns.slice(at, at + size));
      at += size;
    }
    return pages;
  }
  const pages = [[]];
  let max = 0;
  for (const p of antiPatterns) {
    const w = antiPatternWords(p);
    const page = pages[pages.length - 1];
    if (page.length && page.length + 1 > antiPatternColumns(Math.max(max, w))) {
      pages.push([]);
      max = 0;
    }
    pages[pages.length - 1].push(p);
    max = Math.max(max, w);
  }
  return pages;
}

function renderAntiPatternsSlide(m, page = m.antiPatterns, index = 0, count = 1) {
  // `cards-grid` (three across, two across or one — see antiPatternPages). Each anti-pattern is
  // a title + body card, authored with the HARD RULE #5 nested contract (`- Title` /
  // `  - body`) so the body renders as prose and inline code in it stays inline code.
  //
  // Titles are stripped of backticks: cards-grid promotes a `code` span at the end of a title
  // line to a pill, which would scatter a title that carries inline vocab. Bodies keep their
  // backticks — nested-list code is never pilled. No shipping manifest has a code-bearing
  // title today; this keeps a future one safe.
  const items = page.map(
    (p) => `- ${p.title.replace(/`/g, '')}\n  - ${escapeDeckMarkers(p.body)}`
  );
  const part = count > 1 ? ` · ${index + 1} of ${count}` : '';
  const cols = Math.min(page.length, antiPatternColumns(Math.max(...page.map(antiPatternWords))));
  // `claim-hero` drops the masthead and footer bands, so the cards get that height: three across
  // clips near 94 words a card with it and near 58 without. The slide's heading still names the
  // component, so the footer it hides carried nothing the reader needs.
  const klass = `${cols === 3 ? 'cards-grid three' : 'cards-grid'} claim-hero`;
  return `${metaComment({ class: klass, footer: `Anti-patterns · ${m.name}${part}` })}

## When NOT to reach for ${m.name}.

${items.join('\n')}`;
}

/**
 * A manifest's prose is written for a HUMAN — `` `[x]` `` in an anti-pattern means the two
 * characters an author types. The same string feeds two outputs with opposite rules:
 * `<name>.docs.md` is ordinary markdown, where a backslash would be VISIBLE noise, and
 * `<name>.gallery.md` is a rendered DECK, where `[x]` inside inline code now decodes to a
 * state mark (`lib/core/checks-registry.js`).
 *
 * So the escape belongs here, on the deck side only, rather than in the manifest. Written
 * into the manifest it would leak a literal backslash into every docs page and every
 * consumer of `dist/docs/layouts.json`; written here, a manifest author never has to
 * know the deck grammar exists.
 *
 * Only the canonical markers, and only inside a single-backtick span — the same narrow
 * set the decoder dispatches on (built from the kernel's MARKER_CLASS), so this can never
 * escape something that was not going to be decoded.
 */
const DECK_MARKER_SPAN_RE = new RegExp(`\`(\\[${MARKER_CLASS}\\])\``, 'g');
function escapeDeckMarkers(text) {
  return String(text).replace(DECK_MARKER_SPAN_RE, '`\\$1`');
}

function renderClosingSlide(m) {
  // `index` is closing's list-bearing variant: the related list renders as a
  // centered reference index on the dark canvas, legible in BOTH themes.
  // A plain `closing silent` left the list unstyled, so its descriptions
  // inherited --text-body and vanished on the dark canvas under the light
  // theme. See closing.styles.css and closing.manifest.json.
  const items = m.related.map((r) => `- \`${r.name}\` — ${r.when}`).join('\n');
  return `${metaComment({ class: 'closing silent index' })}

## See also.

\`Related components\`

${items}`;
}

/**
 * Page count the gallery is expected to produce. Used by the per-
 * component integration test to assert the renderer matches the
 * manifest's declared variant count.
 */
function expectedGallerySlideCount(m) {
  return galleryPlan(m).length;
}

// Resolve the on-disk directory for a component. Tolerates three shapes
// during the Phase 3 migration: bucket-nested (preferred), flat per-
// component, and the rare diagram-like collision where the component
// name matches a bucket name. The first existing path wins; if none
// exist (a brand-new component being scaffolded), fall back to the
// bucket-nested shape.
function layoutDir(m) {
  const bucket = manifestBucket(m);
  const candidates = [
    bucket ? libLayoutDir(m, LAYOUTS_DIR) : null,
    path.join(LAYOUTS_DIR, m.name),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

function targetPaths(m) {
  const dir = layoutDir(m);
  return {
    docs: path.join(dir, `${m.name}.docs.md`),
    gallery: path.join(dir, `${m.name}.gallery.md`),
  };
}

function writeIfChanged(file, content) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (current === content) return { wrote: false, file };
  fs.writeFileSync(file, content);
  return { wrote: true, file };
}

function buildOne(m) {
  if (!isEnriched(m)) return { skipped: true, name: m.name };
  const paths = targetPaths(m);
  const docs = renderDocs(m);
  const a = writeIfChanged(paths.docs, docs);
  // Hand-authored gallery (galleryAuthored: true) — generator emits
  // docs.md but leaves gallery.md alone. Used for components where
  // variation lives in slide content, not modifier classes (e.g.
  // `diagram`'s per-Mermaid-type showcase).
  let b = { wrote: false, file: paths.gallery };
  if (!m.galleryAuthored) {
    const gallery = renderGallery(m);
    b = writeIfChanged(paths.gallery, gallery);
  }
  return {
    name: m.name,
    docsWrote: a.wrote,
    galleryWrote: b.wrote,
    galleryAuthored: !!m.galleryAuthored,
    expectedPages: m.galleryAuthored ? null : expectedGallerySlideCount(m),
    paths,
  };
}

function checkOne(m) {
  if (!isEnriched(m)) return { name: m.name, skipped: true, stale: false };
  const paths = targetPaths(m);
  const docs = renderDocs(m);
  const docsStale = !fs.existsSync(paths.docs) || fs.readFileSync(paths.docs, 'utf8') !== docs;
  // Hand-authored galleries are never "stale relative to generator
  // output" — by definition the source is the canonical content.
  let galleryStale = false;
  if (!m.galleryAuthored) {
    const gallery = renderGallery(m);
    galleryStale = !fs.existsSync(paths.gallery) || fs.readFileSync(paths.gallery, 'utf8') !== gallery;
  } else {
    galleryStale = !fs.existsSync(paths.gallery);
  }
  return { name: m.name, stale: docsStale || galleryStale, docsStale, galleryStale };
}

// The base modifier reference, generated from lib/base/base.manifest.json and the groups
// lib/layouts/index.js builds from it (W5 of
// engineering/decisions/2026-11-19-deterministic-authoring-audit.md). Hand-written docs explain;
// this page lists, so a word the engine accepts cannot be missing from it.
const BASE_REFERENCE = path.join(__dirname, '..', 'lib', 'base', 'base.modifiers.docs.md');
function renderBaseReference() {
  const base = require('../lib/base/base.manifest.json');
  const { MODIFIER_GROUPS } = require('../lib/layouts');
  const summaries = new Map(base.groups.filter((g) => g.name).map((g) => [g.name, g.summary]));
  const code = (t) => `\`${t}\``;
  const lines = [
    '<!-- GENERATED by tools/build-layout-docs.js from lib/base/base.manifest.json — do not edit; edit the manifest. -->',
    '',
    '# Base modifiers and registers — the reference',
    '',
    'Every class word a slide accepts without a component declaring it, by group, and every front-matter register with the groups it stamps. `lattice lint` knows exactly these words: a word in none of them is an `unknown-class`. The explanations live in [base.docs.md](./base.docs.md) and [base.registers.docs.md](./base.registers.docs.md); this page is the list.',
    '',
    '## Which kind of word is it',
    '',
    '| Kind | The test |',
    '|---|---|',
    ...base.kinds.map((k) => `| ${k.kind} | ${tableCell(k.test)} |`),
    '',
    '## Modifier groups',
    '',
    'A group that **acts on** a surface is offered only after a component that has that surface (`lib/layouts/surfaces.js`). A group that is **not offered** is accepted but never suggested.',
    '',
  ];
  for (const g of MODIFIER_GROUPS) {
    lines.push(`### ${g.label} — ${code(g.name)}`);
    lines.push('');
    const summary = summaries.get(g.name) || (g.plugin ? `The \`${g.name}:\` register the ${code(g.plugin)} plugin declares.` : '');
    if (summary) lines.push(summary, '');
    const surface = !g.surface ? 'the slide' : typeof g.surface === 'string' ? g.surface : Object.entries(g.surface).map(([t, s]) => `${t === '*' ? 'the rest' : code(t)} → ${s}`).join(', ');
    const facts = [`Acts on: ${surface}.`];
    if (g.offer === false) facts.push('Not offered.');
    if (g.exclusive) facts.push('Pick one.');
    lines.push(facts.join(' '), '');
    if (g.axes) {
      for (const axis of g.axes) lines.push(`- one of ${axis.map(code).join(' · ')}`);
      const loose = g.tokens.filter((t) => !g.axes.some((a) => a.includes(t)));
      if (loose.length) lines.push(`- and ${loose.map(code).join(' · ')}`);
    } else {
      lines.push(`- ${g.tokens.map(code).join(' · ')}`);
    }
    for (const [t, deps] of Object.entries(g.follows || {})) lines.push(`- after ${code(t)}: ${deps.map(code).join(' · ')}`);
    lines.push('');
  }
  lines.push('## Registers', '', 'A register is a front-matter key. It stamps its value as class words on every slide; a slide writes the same words to change one slide.', '');
  lines.push('| Key | Stamps the words of | Note |', '|---|---|---|');
  for (const r of base.registers) lines.push(`| ${code(`${r.key}:`)} | ${r.groups.length ? r.groups.map(code).join(', ') : '—'} | ${tableCell(r.why || '')} |`);
  lines.push('', 'Plugins declare their own registers (`spark:`, `icon:`, `avatar:` and the image and video registers) in their manifests; their groups are listed above under the plugin\'s name.', '');
  return lines.join('\n');
}

function main(argv) {
  const args = new Set(argv.filter((a) => a.startsWith('--')));
  const onlyIdx = argv.indexOf('--only');
  const only = onlyIdx >= 0 ? argv[onlyIdx + 1] : null;
  const manifests = loadAll();
  const filtered = only ? manifests.filter((m) => m.name === only) : manifests;
  if (only && filtered.length === 0) {
    process.stderr.write(`error: no component named "${only}"\n`);
    return 2;
  }

  if (args.has('--list')) {
    for (const m of filtered) {
      if (isEnriched(m)) process.stdout.write(`${m.name}\n`);
    }
    return 0;
  }

  if (args.has('--check')) {
    let staleCount = 0;
    for (const m of filtered) {
      const r = checkOne(m);
      if (r.stale) {
        process.stderr.write(`stale: ${m.name} (`);
        const parts = [];
        if (r.docsStale) parts.push('docs.md');
        if (r.galleryStale) parts.push('gallery.md');
        process.stderr.write(`${parts.join(', ')})\n`);
        staleCount += 1;
      }
    }
    if (!only) {
      const cur = fs.existsSync(BASE_REFERENCE) ? fs.readFileSync(BASE_REFERENCE, 'utf8') : '';
      if (cur !== renderBaseReference()) {
        process.stderr.write('stale: lib/base/base.modifiers.docs.md\n');
        staleCount += 1;
      }
    }
    if (staleCount) {
      process.stderr.write(`\n${staleCount} component(s) stale. Run \`node tools/build-layout-docs.js\` to regenerate.\n`);
      return 1;
    }
    process.stdout.write(`${filtered.length} component(s) checked, all up to date.\n`);
    return 0;
  }

  let wrote = 0;
  let skipped = 0;
  if (!only && writeIfChanged(BASE_REFERENCE, renderBaseReference()).wrote) {
    wrote += 1;
    process.stdout.write('wrote lib/base/base.modifiers.docs.md\n');
  }
  for (const m of filtered) {
    const r = buildOne(m);
    if (r.skipped) {
      skipped += 1;
      continue;
    }
    if (r.docsWrote || r.galleryWrote) {
      wrote += 1;
      const parts = [];
      if (r.docsWrote) parts.push('docs.md');
      if (r.galleryWrote) parts.push('gallery.md');
      process.stdout.write(`wrote ${m.name} (${parts.join(', ')}; expected ${r.expectedPages} pages)\n`);
    }
  }
  if (!wrote) process.stdout.write(`no changes (${filtered.length - skipped} enriched, ${skipped} skipped)\n`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = {
  renderDocs,
  agentContractFacts,
  renderGallery,
  galleryPlan,
  antiPatternPages,
  ANTI_PATTERN_WORD_CAPS,
  antiPatternColumns,
  stressDocOf,
  injectFooter,
  expectedGallerySlideCount,
  compositionModifiersFor,
  COMPOSITION_MODIFIERS,
  isEnriched,
  buildOne,
  checkOne,
  targetPaths,
};
