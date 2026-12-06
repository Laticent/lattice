/**
 * venue-capacity — how the docs surfaces print a component's per-venue budget.
 *
 * The numbers live in each manifest's `venueCapacity` (lib/components/manifest.schema.json),
 * measured by tools/calibrate-capacity.js at a wide @size. lint-core reads the same numbers
 * through lib/authoring/venue-capacity.generated.js, so the component docs, the pick list and
 * `lattice lint` state one budget. Record: engineering/decisions/2026-09-25-font-scale-fit.md,
 * Amendment 2026-09-27.
 *
 * Two formatters, one per surface: `venueDocsLine` for a component's `.docs.md` (a sentence an
 * author reads before writing), and `venuePickCell` for dist/docs/components.pick.md (four
 * numbers an agent scans while choosing).
 */

const VENUES = Object.freeze(['laptop', 'huddle', 'conference', 'hall']);

/** The venue row an author is told to write for: the component's `density.soft` where a row is
 * measured at it, else the longest measured length. (Rows measured past `soft` — list-tabular's
 * 13 to 16 words, which find its wrap step — do not move the headline.) */
function authoredRow(vc, soft) {
  const lengths = Object.keys(vc.byWords).map(Number).sort((a, b) => a - b);
  const words = lengths.includes(Number(soft)) ? Number(soft) : lengths[lengths.length - 1];
  return { words, row: vc.byWords[String(words)], lengths };
}

/**
 * The component's editorial ceiling at a wide @size — `capacity.hard`, tightened by
 * `adapt.capacity.wide.hard` the way lint-core's capacity loop tightens it. Past it,
 * `capacity-overflow` fires whatever the room, so a venue budget above it is not a budget an
 * author can use: `split-compare` measures 4 side by side at laptop, and holds 2 by design.
 */
function hardCap(m) {
  const caps = [m.capacity?.hard, m.adapt?.capacity?.wide?.hard].filter((n) => Number.isInteger(n));
  return caps.length ? Math.min(...caps) : null;
}

/** One cell: the measured count, capped by the component's own `hard`, with a `+` where the rig
 * never saw the component overflow (`atLeast`) and the cap did not bind. */
function count(vc, row, venue, cap) {
  if (cap != null && row[venue] >= cap) return String(cap);
  return `${row[venue]}${(vc.atLeast || []).includes(venue) ? '+' : ''}`;
}

/**
 * The `.docs.md` line. `noun` pluralizes the axis (the docs generator's own `axisNoun`), so the
 * line reads "items", "rows" or "lanes" the way the Capacity line above it does.
 */
function venueDocsLine(m, noun) {
  const vc = m.venueCapacity;
  if (!vc) return null;
  const how = 'Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.';
  if (vc.none) return `**By venue** no count budget. ${vc.none}`;
  const past = 'Past the room\'s number the slide still renders at the venue\'s size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export\'s `OVERFLOW` line and the Studio\'s ring name it.';
  if (vc.prose) {
    // One block of prose has no element count: the budget is the words in its primary slot.
    const row = vc.prose.row;
    const cell = VENUES.map((v) => `${v} ~${row[v]}${(vc.prose.atLeast || []).includes(v) ? '+' : ''}`).join(' · ');
    const regs = Object.entries(vc.prose.variants || {}).map(([tok, r]) => ` With \`${tok}\`: ${VENUES.map((v) => `${v} ~${r[v]}`).join(' · ')}.`).join('');
    // The same slot on the other canvases, measured by tools/calibrate-venue-prose.js; lint reads these for a deck of that shape.
    const fams = Object.entries(vc.prose.families || {}).map(([f, r]) => ` On a ${f} canvas: ${VENUES.map((v) => `${v} ~${r.row[v]}${(r.atLeast || []).includes(v) ? '+' : ''}`).join(' · ')}${Object.keys(r.variants || {}).length ? ` (each register has its own row in the manifest)` : ''}.`).join('');
    return `**By venue** (\`venue:\`) its ${vc.prose.slot} holds ${cell} words on a wide canvas.${regs}${fams} A 0 means that register has no room for its prose at that venue. ${past} Measured on the real slide by growing that slot until the page clips (\`tools/calibrate-venue-prose.js\`); \`lattice lint\` reads the same numbers.`;
  }
  if (vc.lines) {
    const fmt = (r) => VENUES.map((v) => `${v} ~${r[v]}`).join(' · ');
    // Lint reads `code`'s and compare-code's line budgets (lint-core, the code-pane rule).
    const callout = vc.lines.insight ? ` Ending in a \`> …\` callout: ${fmt(vc.lines.insight)}${vc.lines.eyebrowInsight ? ` (${fmt(vc.lines.eyebrowInsight)} under an eyebrow)` : ''}.` : '';
    // A heading lint wraps to two lines costs the pane one to two lines (`headed`, `--heading-lines`).
    const two = vc.lines.headed?.['2'];
    const headed = two ? ` Under a two-line heading: ${fmt(two.bare)} (${fmt(two.eyebrow)} under an eyebrow).` : '';
    return `**By venue** the pane holds ${fmt(vc.lines.bare)} lines (${fmt(vc.lines.eyebrow)} under an eyebrow).${callout}${headed} ${past} ${how}`;
  }
  const { words, row, lengths } = authoredRow(vc, m.density?.soft);
  const cap = hardCap(m);
  const main = VENUES.map((v) => `${v} ~${count(vc, row, v, cap)}`).join(' · ');
  const short = lengths.length > 1
    ? ` At ~${lengths[0]} words each: ${VENUES.map((v) => count(vc, vc.byWords[String(lengths[0])], v, cap)).join(' · ')}.`
    : '';
  const floor = (vc.atLeast || []).some((v) => cap == null || row[v] < cap)
    ? ' A `+` means the rig tried that many and the slide still fit.'
    : '';
  const capped = cap != null && Object.values(vc.byWords).some((r) => VENUES.some((v) => r[v] > cap))
    ? ` No venue goes past the Capacity max of ${cap}, which holds in every room.`
    : '';
  // A variant with its own row, and the cost of a trailing insight callout, when measured
  // (lint-core `scaleCapacityFor` applies both). Each at its longest measured length.
  const at = (byWords) => {
    const len = Object.keys(byWords).map(Number).sort((a, b) => a - b).find((l) => l >= words) ?? Math.max(...Object.keys(byWords).map(Number));
    return { len, r: byWords[String(len)] };
  };
  const variants = Object.entries(vc.variants || {}).map(([tok, v]) => {
    const { len, r } = at(v.byWords);
    // `compact` lifts the cap to `withCompact.hard` (lint-core judges a compact slide by it).
    const vCap = tok === 'compact' && Number.isInteger(m.capacity?.withCompact?.hard) ? m.capacity.withCompact.hard : cap;
    return ` With \`${tok}\` (~${len} words): ${VENUES.map((x) => count(vc, r, x, vCap)).join(' · ')}.`;
  }).join('');
  const insight = vc.insight
    ? (() => {
      const len = Object.keys(vc.insight.byWords)[0];
      const r = vc.insight.byWords[len];
      return ` Ending in a \`> …\` callout (~${len} words): ${VENUES.map((x) => count(vc, r, x, cap)).join(' · ')}.`;
    })()
    : '';
  // Under an eyebrow, when measured (`--eyebrow`; lint-core subtracts its cost at the slide's length).
  const eyebrow = vc.eyebrow
    ? (() => {
      const { len, r } = at(vc.eyebrow.byWords);
      return ` Under an eyebrow (~${len} words): ${VENUES.map((x) => count(vc, r, x, cap)).join(' · ')}.`;
    })()
    : '';
  // A claim panel's line geometry (`venueCapacity.panel.lines`), which lint-core `panelOver` wraps
  // the slide's own heading and lede into. Said as what an author can count: the lede lines the
  // column holds under a one-line eyebrow and a two-line heading, and the characters a lede line takes.
  const panel = vc.panel
    ? (() => {
      const lede = (g) => VENUES.map((x) => `${x} ~${Math.floor((g.budget[x] - (g.eyebrow ? g.eyebrow[x][1] : 0) - 2 * g.heading[x][1]) / g.lede[x][1])} lines of ~${Math.floor(g.lede[x][0])} characters`).join(' · ');
      const regs = Object.entries(vc.panel.lines).filter(([r]) => r !== 'bare').map(([r, g]) => ` With \`${r}\`: ${lede(g)}${g.question ? ', less the lines an opening `*question*` takes' : ''}.`).join('');
      return ` The claim panel is judged by LINES, not words: under a one-line eyebrow and a two-line heading its lede holds ${lede(vc.panel.lines.bare)}.${regs}`;
    })()
    : '';
  return `**By venue** (\`venue:\`, ~${words} words each) it holds ${main} ${noun}.${short}${variants}${insight}${eyebrow}${panel}${capped}${floor} ${past} ${how}`;
}

/** The pick-list cell: laptop/huddle/conference/hall at the authored length, capped by the
 * component's `hard`, or `—`. */
function venuePickCell(m) {
  const vc = m.venueCapacity;
  if (!vc || vc.none) return '—';
  if (vc.prose) return `${VENUES.map((v) => `${vc.prose.row[v]}${(vc.prose.atLeast || []).includes(v) ? '+' : ''}`).join('/')} words`;
  if (vc.lines) return `${VENUES.map((v) => vc.lines.bare[v]).join('/')} lines`;
  const { row } = authoredRow(vc, m.density?.soft);
  const cap = hardCap(m);
  return VENUES.map((v) => count(vc, row, v, cap)).join('/');
}

module.exports = { VENUES, hardCap, authoredRow, venueDocsLine, venuePickCell };
