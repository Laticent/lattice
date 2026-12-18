/**
 * ratchet — the fit harness's nightly guard: per component, per box and venue, the clipped,
 * unreadable and lost-content slides of the split that SHIPS today, compared against a committed baseline.
 *
 * It counts the `structural` arm only, because that is the engine's real export path; the
 * policy arms are simulated until P2 builds one (2026-10-28-fit-everywhere-model.md §9). It
 * complements `tools/check-overflow-corpus.js`, which renders every shipped deck at its own
 * size: this one renders each component's gallery at the boxes and venues its author did not
 * write it for, and also counts lost text.
 *
 * A count may only go down. A source the baseline does not name starts at zero, so a new
 * component that clips is named on its first night.
 *
 * NOT SCORED IS A RESULT, NOT A SILENCE. A gallery whose renders fail, or whose markup the
 * harness rejects, produces no rows. Comparing only the rows a run produced would read such a
 * run as clean: every render failing would report "no count rose". So the caller passes the
 * cells it EXPECTED (every gallery × box × venue), and a cell with no rows is `unscored`. The
 * baseline records the cells already unscored when it was blessed (the diagram gallery's split
 * emits broken markup), so they stay visible; a cell that is newly unscored fails.
 *
 * Pure and fs-free, so it is unit-tested.
 */

// A cut outside the footer is a clip; crammed or clipped prose with no cut is `unreadable`
// (2026-10-28-fit-everywhere-model.md §12), tracked as its own count.
const clipsContent = (r) => r.pages.some((p) => !p.fits && p.cut !== 'footer' && p.cut !== 'unreadable');
const unreadable = (r) => !clipsContent(r) && r.pages.some((p) => p.cut === 'unreadable');

/**
 * { [src]: { [`${size}@${venue}`]: { clip, unreadable, lost } | { unscored: true } } } over the original
 * slides of one arm. `expected` is [src, cell] pairs; an expected cell with no rows is unscored.
 */
function tally(rows, expected = [], arm = 'structural') {
  const out = {};
  for (const r of rows) {
    if (r.arm !== arm || r.variant !== 'orig') continue;
    const cell = `${r.size}@${r.venue}`;
    const t = ((out[r.src] ??= {})[cell] ??= { clip: 0, unreadable: 0, lost: 0 });
    if (clipsContent(r)) t.clip++;
    if (unreadable(r)) t.unreadable++;
    if (r.lost) t.lost++;
  }
  for (const [src, cell] of expected) (out[src] ??= {})[cell] ??= { unscored: true };
  return out;
}

/**
 * regressions: a count above its baseline, a new source that clips or loses, or a cell scored
 * at bless time that this run did not score. wins: a count that fell. scored: a cell unscored
 * at bless time that this run scored (bless to start tracking it).
 *
 * A baseline cell this run never produced at all — its source was not walked — is NOT SCORED too
 * (`missing: true`). The loop used to cover only the run's own cells, so when the chart kinds
 * moved out of `lib/components` and the source walk lost them, 28 baseline sources went unscored
 * every night with "no count rose". `inScope(src, cell)` names the baseline cells this run was
 * asked for (a `--only` or `--sizes` run asks for fewer); by default, all of them.
 */
function compare(baseline, now, { inScope = () => true } = {}) {
  const regressions = [];
  const wins = [];
  const scored = [];
  for (const [src, cells] of Object.entries(now)) {
    for (const [cell, t] of Object.entries(cells)) {
      const b = baseline[src]?.[cell];
      if (t.unscored) {
        if (!b?.unscored) regressions.push({ src, cell, metric: 'unscored' });
        continue;
      }
      if (b?.unscored) {
        scored.push({ src, cell, now: t });
        continue;
      }
      const base = b ?? {};
      for (const k of ['clip', 'unreadable', 'lost']) {
        const was = base[k] ?? 0;
        const now = t[k] ?? 0;
        if (now > was) regressions.push({ src, cell, metric: k, was, now });
        else if (now < was) wins.push({ src, cell, metric: k, was, now });
      }
    }
  }
  for (const [src, cells] of Object.entries(baseline)) {
    for (const cell of Object.keys(cells)) {
      if (now[src]?.[cell] === undefined && inScope(src, cell)) regressions.push({ src, cell, metric: 'unscored', missing: true });
    }
  }
  const cells = Object.values(now).flatMap((c) => Object.values(c));
  const nothingScored = cells.length === 0 || cells.every((t) => t.unscored);
  return { regressions, wins, scored, nothingScored };
}

/** The report lines, each with the marker the nightly workflow reads; the verdict line first. */
function format({ regressions, wins, scored = [], nothingScored = false }) {
  const line = (x) => (x.missing ? `- ${x.src} at ${x.cell}: NOT SCORED (the baseline scores it, but this run never walked it; a source walk lost it, or it was deleted without a re-bless)` : x.metric === 'unscored' ? `- ${x.src} at ${x.cell}: NOT SCORED (no rows; render failed or rejected)` : `- ${x.src} at ${x.cell}: ${x.metric} ${x.was} -> ${x.now}`);
  const out = [];
  const unscored = regressions.filter((x) => x.metric === 'unscored');
  const rose = regressions.filter((x) => x.metric !== 'unscored');
  if (nothingScored) out.push('fit ratchet: NOTHING SCORED — no verdict; this run measured no gallery');
  else if (unscored.length) out.push(`fit ratchet: ${unscored.length} cell(s) NOT SCORED that the baseline scores — no verdict for them`);
  if (rose.length) out.push(`fit ratchet: ${rose.length} count(s) ROSE above the baseline`);
  if (!nothingScored && !regressions.length) out.push('fit ratchet: no count rose above the baseline');
  // Rises first: a dead nightly leg alone yields ~280 NOT SCORED lines, and the issue body keeps 80.
  out.push(...rose.map(line), ...unscored.map(line));
  if (wins.length) out.push(`fit ratchet: ${wins.length} count(s) fell; bank them with --bless`, ...wins.map(line));
  if (scored.length) out.push(`fit ratchet: ${scored.length} cell(s) scored for the first time; bless to start tracking them`, ...scored.map((x) => `- ${x.src} at ${x.cell}: clip ${x.now.clip}, unreadable ${x.now.unreadable ?? 0}, lost ${x.now.lost}`));
  return out.join('\n');
}

/** A baseline with its sources and cells in sorted order, so a re-bless diffs only the counts that moved. */
function sortBaseline(b) {
  return Object.fromEntries(Object.keys(b).sort().map((src) => [src, Object.fromEntries(Object.keys(b[src]).sort().map((c) => [c, b[src][c]]))]));
}

/**
 * One baseline from the bless files of runs that each scored a disjoint part of the cells (the
 * nightly's one-leg-per-venue split). A cell two parts both carry is a wiring error, not a
 * tie to break, so it throws rather than letting one leg's count silently win.
 */
function joinBaselines(parts) {
  const out = {};
  for (const part of parts) {
    for (const [src, cells] of Object.entries(part)) {
      for (const [cell, t] of Object.entries(cells)) {
        if (out[src]?.[cell] !== undefined) throw new Error(`fit ratchet: ${src} at ${cell} is in more than one bless file`);
        (out[src] ??= {})[cell] = t;
      }
    }
  }
  return sortBaseline(out);
}

/** Exit status for a run: 0 clean, 1 a count rose, 3 not (fully) scored. */
function exitCode({ regressions, nothingScored }) {
  if (nothingScored || regressions.some((x) => x.metric === 'unscored')) return 3;
  return regressions.length ? 1 : 0;
}

module.exports = { tally, compare, format, exitCode, clipsContent, unreadable, sortBaseline, joinBaselines };
