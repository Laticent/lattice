#!/usr/bin/env node
/**
 * check-jank — does a component's layout STAY PUT as its content grows? Anchor DRIFT, silent COLLISION and CROWDING, measured over a rendered content sweep.
 *
 * The three failures every existing fit gate in this repo is blind to, because every one of
 * them asks whether the content FITS and none asks whether the layout MOVES.
 *
 * NOT the web-perf sense of jank (dropped frames, layout thrash). In a slide engine it
 * is: a fixed visual element does not stay fixed as the content around it varies. Three
 * failure modes, three different measurements:
 *
 *   DRIFT      an anchor that is supposed to hold position moves as content grows —
 *              measured on BOTH axes, because a mark can walk sideways off the slide
 *              without changing altitude by a pixel. A
 *              running section mark 22% down the canvas on a one-line heading and 14%
 *              down on a three-line one is a defect PRECISELY because the eye expects it
 *              in the same place on every slide. Fine in a still; it wobbles across a deck.
 *   COLLISION  the anchor reaches READABLE CONTENT — text, or a replaced element. The
 *              fatal case: one box is `position: absolute` and the other flex-centered, so
 *              they lay out independently and NEITHER overflows anything.
 *              `probeSectionOverflow` measures flowed children spilling past the section's
 *              rect; two boxes painting on top of each other never leave it, so no
 *              ⚠ OVERFLOW line, no red ring, no clipped tag. The anchor touching mere
 *              DECORATION is reported as CHROME and does not fail: one engine-drawn mark
 *              deliberately touching another is a design choice a geometry rig cannot
 *              second-guess, and shipped `cycle` makes it — its hub dot is centered ON the
 *              ring it straddles. Failing that cried wolf on a working component; the
 *              defect this tool was built from struck the eyebrow TEXT and cut the COPY.
 *   CROWDING   content stays inside the frame and eats all its breathing room — the
 *              engine's own warning text admits this case is untagged.
 *
 * WHY NOTHING ELSE ANSWERS IT. `calibrate-capacity` / `calibrate-density` read a BINARY
 * overflow verdict out of the CLI log, so a box that moves 200px without overflowing is
 * invisible to them. `check:overflow-corpus` is the same verdict corpus-wide.
 * `pixel-check` / `regress` need a committed golden and one content shape. `check-chart-fit`
 * is one component, one box, clip-based. Everything asks DOES IT FIT; nothing asks DOES IT
 * STAY PUT. Born from #2005 (issue #2020), where this run found a design that read
 * beautifully in a still and wobbled as a running mark, and a collision at five lines that
 * every channel in the engine reported as fine.
 *
 * WHAT IT MEASURES, and the two traps already paid for:
 *
 *  · THE INK, NOT THE BOX. The flowed block is the union of every box that actually paints
 *    — one carrying direct text, a replaced element, or one painting its own surface —
 *    descending THROUGH pure wrappers. Measuring a section's top-level children instead
 *    reads the Form's `.cell-stage`, which spans its whole grid area whatever is inside it,
 *    so a crowded slide and an empty one measure identical. Absolutely positioned boxes are
 *    excluded by construction: they are what an anchor IS, so name one with `--anchor`.
 *    Two things the first cut of that walk missed, both of which reported a hard overlap as
 *    CLEAN: a GENERATED box is not a child, so a pseudo painting chrome on a text-free
 *    wrapper was invisible (the engine bundle carries hundreds of such rules) — positioned
 *    pseudos are now reconstructed and folded in, and an offset in-flow one, whose static
 *    position the DOM does not expose, is COUNTED and suppresses the clean verdict rather
 *    than being dropped — and the descent CONTINUES past a painting box, because stopping
 *    there left every positioned pseudo below a painting box unseen, with no `unplaced`
 *    note — and the same held one level further down at any box carrying TEXT, which on
 *    shipped `pricing` meant 2 positioned pseudos per slide and 0 of them reached.
 *    A positioned pseudo's own TRANSFORM is applied: 21 positioned pseudo rules in the
 *    bundle carry one, and the `translate(-50%, 50%)` centering idiom displaces a box by
 *    half its own size — 15.3px for shipped `cycle`'s repeat mark, which is `1em` at
 *    `--fs-h3` (2.3958cqi, so 30.67px in a 1280px-wide section), halved.
 *    What the ink deliberately is NOT: the element's scroll extent. Text escaping its border
 *    box on the inline axis is not in the ink, because both richer measures tried for it
 *    invented collisions on layouts that are fine — a Range's line boxes carry the font's
 *    leading, and `scrollWidth` includes absolutely positioned descendants, so the named
 *    anchor returned through its own container and shipped `list-steps` reported a -219.1px
 *    collision against unmodified CSS. That case is not silent: the engine's overflow probe
 *    flags it, on the same row, in the `probe` column.
 *  · THE ANCHOR'S PAINTED EDGE, NOT ITS CONTENT BOX. A `::after` is `content-box`, so
 *    `getComputedStyle(el, '::after').height` is the glyph alone — beneath it sit its
 *    padding and the border that IS the hairline (21.48px in the case this came from).
 *    Using the content box understated every clearance by that much and moved the reported
 *    first collision a whole line late. Any pseudo you treat as a keep-out zone has this
 *    trap (engineering/gotchas/css.md, "an OVERLAP IS NOT AN OVERFLOW").
 *
 * Usage:
 *   node tools/check-jank.js "divider numbered" --anchor 'h2::after'
 *   node tools/check-jank.js cards-grid --axis count --max 8
 *   node tools/check-jank.js closing --axis heading --family tall --json
 *
 *   <component>       the `_class` string to sweep. Modifiers are allowed and are the
 *                     point ("divider numbered"); the FIRST word resolves the manifest.
 *   --anchor <sel>    what must hold still, as a CSS selector resolved inside the
 *                     section. A trailing `::before` / `::after` names a pseudo, which is
 *                     the usual case for an engine-drawn mark. Omit it and the sweep still
 *                     reports crowding and where the content sits — there is just nothing
 *                     to collide with.
 *   --axis            heading (grow the heading, hold the documented chrome — the default
 *                     for a component with no count axis) · count (grow the element count,
 *                     `capacity.axis`) · words (grow the words per element).
 *   --family          wide | square | tall | strip (default wide).
 *   --variant <name>  sweep the variant's OWN sample (`variantDocs.<name>.sample`) in place of the
 *                     skeleton, so a variant whose shape needs content the skeleton lacks is measured
 *                     with it: `closing qr` carries no code without its payload bullet, so a sweep of
 *                     the skeleton matched `.qr-tile` on 0 slides. The name must be one of the class
 *                     string's words.
 *   --max N           last step (heading/words: words; count: elements). Default 24 / 9.
 *   --count N         elements held fixed on the `words` axis. Default 3.
 *   --words N         words per element held fixed on the `count` axis. Default is the
 *                     component's own `density.soft` — the shape authors are told to write.
 *   --theme <name>    palette (default indaco — the theme the method was calibrated on).
 *   --style <css|f>   extra CSS, inline or a file path, injected as the deck's front-matter
 *                     `style:`. This is the falsifiability lever, and the reason the tool
 *                     can prove a fix rather than describe one: sweep once as shipped, once
 *                     with the fix's declarations neutralized, and the difference between
 *                     the two tables IS the evidence.
 *   --front-matter <k: v>
 *                     an extra deck-level front-matter key, repeatable. The lever for a
 *                     mark the engine GATES ON FRONT MATTER: `pagination: true` is what puts
 *                     `section.form::after` — the page number, the most widely shipped
 *                     running mark there is — on the page at all, so before this flag the
 *                     one tool built to measure a running mark could not reach it (#2168).
 *   --tight PX        clearance at or under this is reported TIGHT. Default 12.
 *   --max-drift PX    anchor movement over this fails, on either axis. Default 2 (sub-pixel
 *                     rounding, not a tolerance).
 *   --max-growth PX   anchor SIZE change over this fails, on either axis. Off by default: DRIFT
 *                     deliberately ignores a mark pinned at one edge that grows (the page
 *                     numeral, #2168), so the GROWTH line reports size separately, and a mark
 *                     whose contract is ONE size names the limit — `topic`'s lit tab, which
 *                     must be the same rectangle on every slide of a section.
 *   --help            print the flags and exit 0.
 *   --json            machine-readable rows + summary.
 *   --advisory        never exit 1. A SETUP failure still exits 2 — suppressing a verdict
 *                     the rig did produce is a choice; suppressing the news that it did not
 *                     run is the false clean this whole tool is built against.
 *
 * THE TOOL IS ON-DEMAND; ITS FALSIFIABILITY TEST IS NOT — and the distinction is worth
 * stating precisely, because the two are easy to conflate. Sweeping the CORPUS on every PR
 * would be the flake generator (`overflow:check` and `bench:check` are held back for the
 * same reason): dozens of Chromium renders whose verdicts are wall-clock-adjacent. What
 * runs per PR is `test/integration/invariants/jank-sweep.test.js` — 18 arms, measured
 * 100s serial against the `integration` job's p50 of 601s (ci.yml's own
 * table, n=86) — and it makes a
 * different claim: not that any component is clean, but that this rig can still go red. A
 * geometry rig degrades quietly, and every sweep after that reports "no collision" for the
 * same reason an unplugged smoke alarm reports no fire.
 * Exit 1 on a collision, or drift (or, when limited, growth) past the limit, 2 on a setup failure, 0 otherwise. The
 * exit-2 set is deliberately wide, because the failure that matters for a measurement rig is
 * not a crash — it is a confident CLEAN over something it never measured: no Chromium, no
 * manifest, an unknown or unusable flag, a `--style` path that does not exist (it would
 * inject nothing and silently match its own baseline), or an anchor that resolves on some
 * slides but not all (drift and clearance are claims across the whole sweep).
 */

const fs = require('node:fs');
const { classEntries } = require('../lib/core/class-entries.mjs');
const { readRecord, recordParts } = require('../lib/core/meta-door.mjs');
const {
  SIZE_ALIAS, FAMILIES, BUILDERS, words, cap, findManifest, gradedDeck, renderProbe,
} = require('./lib/calibrate-core.js');
const { resolveChrome } = require('./lib/resolve-chrome.js');
// Split out so the move-vs-grow discrimination is testable without a browser (#2168).
const { axisDrift, axisGrowth } = require('./lib/jank-drift.js');

// A pixel of slack, as in check-chart-fit: sub-pixel layout rounding routinely puts a box
// a few hundredths past its neighbor with nothing visibly touching.
const SLACK = 1.0;

// ── argv ──────────────────────────────────────────────────────────────────
//
// PARSED, NOT SCANNED. The first cut used `argv.indexOf('--max')` per flag, which
// silently ignored BOTH the `--flag=value` form (the one `lattice.js` itself
// accepts, so the natural thing to type) and any misspelling. `--anchor='h2::after'`
// therefore ran a full sweep with NO anchor: no DRIFT line, no COLLISION line, exit 0
// — a rig reporting clean because it was never told what to look at. Unknown flags and
// unusable values are now refusals, not shrugs.
const VALUE_FLAGS = new Set([
  'anchor', 'axis', 'family', 'max', 'count', 'words', 'theme', 'tight', 'max-drift', 'max-growth',
  'style', 'front-matter', 'variant',
]);
// REPEATABLE flags accumulate instead of overwriting. A `Map.set` per occurrence made
// `--front-matter 'pagination: true' --front-matter 'header: "x"'` silently keep only the
// LAST one — the sweep would then run without the key the caller asked for and report a
// clean verdict over a mark that was never on the page, which is the exact false clean
// this flag exists to remove.
const MULTI_FLAGS = new Set(['front-matter']);
const BOOL_FLAGS = new Set(['json', 'advisory', 'help', 'anchors']);
const NUMERIC = { max: 'int', count: 'int', words: 'int', tight: 'float', 'max-drift': 'float', 'max-growth': 'float' };

function die(msg, code = 2) { console.error(`check-jank: ${msg}`); process.exit(code); }

const USAGE = [
  "usage: node tools/check-jank.js <component> [--anchor 'h2::after'] [options]",
  '',
  '  --anchor <sel>   what must hold still (a trailing ::before/::after names a pseudo)',
  '  --axis           heading | count | words',
  '  --family         wide | square | tall | strip        --theme <name>',
  '  --max N          last step             --count N     --words N',
  '  --tight PX       clearance at or under this is TIGHT (default 12)',
  '  --max-drift PX   anchor movement over this fails (default 2)',
  '  --max-growth PX  anchor SIZE change over this fails (default: reported, never failed)',
  '  --style <css|f>  CSS injected as the deck\'s front-matter `style:`',
  "  --front-matter <k: v>  extra deck front matter, repeatable (e.g. 'pagination: true')",
  '  --anchors        list the marks this component HAS, and how far each moves',
  '  --json           machine-readable      --advisory    never exit 1 (setup failures still exit 2)',
  '',
  'The header of tools/check-jank.js is the long form. engineering/jank.md is the method.',
].join('\n');

const { opts, positionals } = (() => {
  const o = new Map();
  const pos = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const eq = a.indexOf('=');
    const name = (eq >= 0 ? a.slice(2, eq) : a.slice(2)).trim();
    if (BOOL_FLAGS.has(name)) {
      if (eq >= 0) die(`--${name} takes no value.`);
      o.set(name, true);
      continue;
    }
    if (!VALUE_FLAGS.has(name)) {
      die(`unknown option '--${name}'. Known: ${[...VALUE_FLAGS, ...BOOL_FLAGS].sort().join(', ')}.\n\n${USAGE}`);
    }
    // A VALUE may legitimately begin with `--`: injected CSS often neutralizes a custom
    // property. So the next argv entry is taken verbatim rather than sniffed.
    const value = eq >= 0 ? a.slice(eq + 1) : argv[++i];
    if (value === undefined) die(`--${name} requires a value.`);
    if (MULTI_FLAGS.has(name)) o.set(name, [...(o.get(name) || []), value]);
    else o.set(name, value);
  }
  return { opts: o, positionals: pos };
})();

if (opts.get('help')) { console.log(USAGE); process.exit(0); }

const flag = (name, def) => (opts.has(name) ? opts.get(name) : def);
const num = (name, def) => {
  const raw = flag(name, def);
  const v = NUMERIC[name] === 'int' ? Number(raw) : Number.parseFloat(raw);
  if (NUMERIC[name] === 'int' && Number.isFinite(v) && !Number.isInteger(v)) {
    // `parseInt` truncated silently: `--max 2.9` swept 2 steps and `--max 2e1` swept 2.
    die(`--${name} needs a whole number, got '${raw}'.`);
  }
  // NaN is the silent one: `--max-drift banana` used to print "(limit NaN) ok" and exit 0
  // on a sweep with real drift, because every comparison against NaN is false.
  if (!Number.isFinite(v)) die(`--${name} needs a number, got '${raw}'.`);
  return v;
};

const JSON_OUT = !!opts.get('json');
const ANCHORS_MODE = !!opts.get('anchors');
const ADVISORY = !!opts.get('advisory');
// An EMPTY anchor is a missing one. `--anchor ''` (an unset shell variable) kept the empty
// string, which is falsy, so the anchor path was skipped AND the partial-anchor refusal was
// skipped — reproducing the first-cut failure verbatim: no DRIFT line, no COLLISION line,
// exit 0.
const ANCHOR = (() => {
  const raw = flag('anchor', null);
  if (raw == null) return null;
  if (!raw.trim()) die('--anchor was given an empty selector. Drop the flag, or name what must hold still.');
  return raw.trim();
})();
const FAMILY = flag('family', 'wide');
const THEME = flag('theme', 'indaco');
const TIGHT = num('tight', '12');
const MAX_DRIFT = num('max-drift', '2');
// OFF unless named. Most marks may legitimately change size — the page numeral gains a digit
// at page 10 — so failing growth by default would reopen the #2168 false verdict. A mark
// whose contract is one size (the `topic` tab) names the limit.
const MAX_GROWTH = opts.has('max-growth') ? num('max-growth', null) : null;
if (MAX_GROWTH != null && MAX_GROWTH < 0) die(`--max-growth cannot be negative, got '${MAX_GROWTH}' — it would fail every run.`);
const COUNT = num('count', '3');

// A path that does not exist is a REFUSAL, not CSS. `--style ./my-fix.css` with a typo
// used to inject the path text itself, which the engine drops — so the "sweep with the fix
// neutralized" run came back byte-identical to the baseline and read as proof that the fix
// held. The falsifiability lever must not fail open. A value carrying `{` is inline CSS.
const STYLE = (() => {
  const raw = flag('style', null);
  if (raw == null) return null;
  if (raw.includes('{')) return raw;
  if (!fs.existsSync(raw)) {
    die(`--style '${raw}' is neither a readable file nor CSS (no \`{\` in it). `
      + 'A missing stylesheet would inject nothing and the sweep would silently match its baseline.');
  }
  // AND THE FILE HAS TO CARRY CSS. The missing-path refusal was written because an empty
  // injection makes the "swept with the fix neutralized" run byte-identical to its baseline
  // and read as proof the fix held — and a file that EXISTS and is empty, or is prose, does
  // exactly the same thing. Measured: `--style empty.css` produced JSON identical to the
  // un-styled run.
  // AND IT HAS TO BE READABLE AS A FILE. `existsSync` is true for a DIRECTORY, and the read
  // then threw EISDIR at module scope — outside `main()`'s catch — so Node exited **1** with
  // a stack trace. Exit 1 is this tool's "a collision or drift was found": a wrapper keying
  // on the exit code read a mistyped path as a found defect, inverting the refusal contract
  // this whole flag list is built on.
  let text;
  try {
    text = fs.readFileSync(raw, 'utf8');
  } catch (err) {
    die(`--style '${raw}' cannot be read (${err.code || err.message}). A stylesheet that does `
      + 'not load would inject nothing, and the sweep would silently match its own baseline.');
  }
  if (!/\{|^\s*@/m.test(text)) {
    die(`--style '${raw}' exists but carries no CSS (no rule block, no at-rule). It would `
      + 'inject nothing, and the sweep would silently match its own baseline.');
  }
  return raw;
})();

/**
 * Extra deck-level front-matter keys, as `key: value`, repeatable.
 *
 * WHY THIS EXISTS AT ALL. `gradedDeck` (tools/lib/calibrate-core.js) emits front matter
 * carrying exactly one key — `size:` — so any mark whose rendering is GATED ON FRONT
 * MATTER could never be put on the page, and the rig had no way to say so. The case that
 * forced it is the page number: `section.form::after` is positioned by
 * lib/forms/cell/pagination-right/pagination-right.css, but its content is
 * `attr(data-lattice-pagination)` (lib/engine/css.js) and lib/engine/css.js suppresses the
 * pseudo outright when the slide has no such attribute — which only `pagination: true`
 * supplies. So the most widely shipped running mark in the engine, present on every
 * paginated slide, had never been measured by the one tool built to measure exactly that
 * (#2168). It is also the archetype the tool was written for: `inset`-pinned to the section
 * frame, so it cannot DRIFT, and its only available failure is the silent COLLISION where
 * an absolutely positioned box and flex-centered content overlap without either
 * overflowing.
 *
 * WHY `--style` IS NOT THIS FLAG, though it looks like it could be. `--style
 * 'section.form::after { content: "12" !important }'` really does put a box on the page —
 * the pagination content mask (lib/engine/css.js `maskNonPaginationContent`) packs the
 * THEME, not the deck's own `style:` front matter, so an injected `content` survives. But
 * that SIMULATES the mark with a fixed literal: it pins the glyph count that the real
 * `attr()` varies with page number, and it edits the very declaration under test. A rig
 * that reports on a stand-in is the failure mode this tool is built against, so the lever
 * had to make the SHIPPED configuration render, not a lookalike.
 *
 * EVERY REFUSAL BELOW IS A WAY TO FAIL OPEN. A malformed entry that injected nothing would
 * leave the mark absent and the sweep would report a confident CLEAN over it — the same
 * false clean, arrived at through the fix.
 */
const FRONT_MATTER = (() => {
  const raw = flag('front-matter', null);
  if (raw == null) return [];
  const seen = new Map();
  for (const entry of raw) {
    // A LINE BREAK ESCAPES THE FLAG. Front matter is line-oriented and terminated by a
    // `---` line, so a value carrying a newline can append arbitrary keys — or close the
    // block and make the rest of the deck body. Refused rather than escaped: there is no
    // legitimate multi-line key this sweep needs, and `--style` already owns the one
    // block-scalar case.
    // ALL FOUR of them. `[\r\n]` was the first cut and U+2028/U+2029 walked straight
    // through it, because JavaScript's own LineTerminator set has four members and the
    // engine's two front-matter readers disagree about the other two: `parseFrontMatter`
    // splits on /\r?\n/ and then matches a key with an un-anchored `.`, which cannot cross
    // U+2028 — so the line silently fails to match and is DROPPED — while
    // `frontMatterValue` uses /m/, where `^` does break there, so it SEES the smuggled
    // second key. Both halves of that split are defects, and both were reproduced:
    //   · `'pagination: true\u2028size: 4:3'` set `size`, the key this flag refuses by name,
    //     overriding the rig's own family control (`error: unknown size: 4:3`);
    //   · the requested `pagination: true` was dropped, and the sweep then reported a
    //     confident CLEAN over a page number that was never on the page — exit 0.
    // The second is the precise false clean every refusal in this block exists to prevent,
    // arrived at THROUGH the guard meant to stop it.
    if (/[\r\n\u2028\u2029]/.test(entry)) {
      die(`--front-matter '${entry.replace(/[\r\n\u2028\u2029]+/g, '\\n')}' contains a line `
        + 'break. Front matter is line-oriented; pass one `key: value` per flag.');
    }
    const at = entry.indexOf(':');
    if (at < 0) {
      die(`--front-matter '${entry}' is not a mapping entry. Write it as \`key: value\`, `
        + "e.g. --front-matter 'pagination: true'.");
    }
    const key = entry.slice(0, at).trim();
    const value = entry.slice(at + 1).trim();
    // A KEY THE ENGINE CANNOT READ INJECTS NOTHING. `paginate :true`, a quoted key, a key
    // with a space — each parses as something other than the directive the caller meant,
    // and the sweep then runs without it and reports clean.
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) {
      die(`--front-matter '${entry}' has an unusable key '${key}'. A directive key is `
        + 'a bare word: letters, digits, _ and - only.');
    }
    if (!value) {
      die(`--front-matter '${entry}' has an empty value. A key with no value sets nothing, `
        + 'and the sweep would silently match its own baseline.');
    }
    // TWO KEYS THIS RIG ALREADY OWNS. `size:` is how the sweep selects the family — a
    // second one is a duplicate mapping key, which YAML resolves silently and which would
    // let a caller override the rig's own control without the report saying so. `style:`
    // is `--style`'s channel and is emitted as a block scalar; a second plain `style:`
    // beside it either loses or swallows the other's CSS depending on order.
    if (key === 'size' || key === 'style') {
      die(`--front-matter cannot set '${key}' — the sweep owns it `
        + `(${key === 'size' ? 'use --family' : 'use --style'}).`);
    }
    if (seen.has(key)) {
      die(`--front-matter sets '${key}' twice ('${seen.get(key)}' then '${value}'). `
        + 'A duplicate mapping key resolves silently, so the sweep would run under one of '
        + 'them with no way to tell which.');
    }
    seen.set(key, value);
  }
  return [...seen].map(([k, v]) => `${k}: ${v}`);
})();

const CLASS = positionals[0] || null;
if (!CLASS) die(`a component is required.\n\n${USAGE}`);
if (positionals.length > 1) {
  die(`more than one component given (${positionals.join(', ')}). Quote a class string with modifiers: "divider numbered".`);
}

const COMP = CLASS.trim().split(/\s+/)[0];
const manifest = findManifest(COMP);
if (!manifest) die(`no manifest for '${COMP}'.`);
const VARIANT = flag('variant', null);
if (VARIANT) {
  if (!CLASS.trim().split(/\s+/).slice(1).includes(VARIANT)) die(`--variant '${VARIANT}' is not one of the class string's modifiers ("${CLASS}").`);
  if (!manifest.variantDocs?.[VARIANT]?.sample) die(`'${COMP}' documents no sample for its '${VARIANT}' variant (variantDocs.${VARIANT}.sample).`);
}
if (!SIZE_ALIAS[FAMILY]) die(`unknown family '${FAMILY}'. Known: ${FAMILIES.join(', ')}.`);

// The default axis is the component's own. `capacity.axis` already encodes what a deck
// author adds more of, and a component with none (an anchor slide: `adapt.mode: native`,
// one heading, no repeating element) has exactly one thing that can grow — the heading.
//
// EXCEPT IN DISCOVERY. `--anchors` asks "what positioned marks does this component HAVE",
// and a count sweep answers it from a GENERATED deck: `calibrate-core.js` BUILDERS emit one
// plain repeated element, so every mark that lives on the component's optional chrome is
// invisible. Measured on two components the day a `capacity` was added to each:
// `pricing` lost its `*Most chosen*` corner tag (`em`) and its `[/]` slashed badge, and
// `split-compare` lost `div.verdict::before` — the RECOMMENDATION tag, which is the most
// position-sensitive mark it has. Nothing warned in either case; two arms of
// `jank-sweep.test.js` failing on pricing is the only reason it surfaced, and split-compare
// has no arm at all. So discovery reads the component's OWN sample unless told otherwise.
// (Not changed for the MEASURING modes: there a count sweep is the point — grow the
// collection and watch what moves — and the builders feed `calibrate-capacity` /
// `calibrate-density`, where a heavier element would shift the measured ceilings.)
const AXIS = flag('axis', ANCHORS_MODE ? 'heading' : (manifest.capacity?.axis && BUILDERS[COMP] ? 'count' : 'heading'));
if (!['heading', 'count', 'words'].includes(AXIS)) die(`unknown --axis '${AXIS}' (heading | count | words).`);
const MAX = num('max', AXIS === 'count' ? '9' : '24');
if (!(MAX > 1)) die('--max must be at least 2 — a sweep of one step measures nothing.');

// ── the sweep deck ────────────────────────────────────────────────────────

/**
 * The component's documented shape with the heading swapped for a graded one.
 *
 * The skeleton is the manifest's own authored form, so the sweep carries the real chrome
 * — for a divider that is the eyebrow, and the eyebrow is the TOP of the block. #2005's
 * first advisory rule measured the `h2` and so read a line late; a sweep that renders a
 * bare heading reproduces that mistake.
 */
function headingSweep() {
  const skeleton = VARIANT ? manifest.variantDocs[VARIANT].sample : (manifest.skeleton || manifest.sample);
  if (!skeleton) die(`'${COMP}' has no skeleton or sample in its manifest to sweep.`);
  // The class comes off (the sweep sets its own); a record keeps its other fields (`@meta{topic, track=…}`).
  const lines = skeleton.split('\n').map(withoutClass).filter((l) => l !== null);
  const at = lines.findIndex((l) => /^#{1,6}\s+\S/.test(l));
  if (at < 0) {
    die(`'${COMP}'s skeleton has no heading line, so there is nothing to grow on the heading `
      + 'axis. Sweep --axis count (or --axis words) instead.');
  }
  const level = lines[at].match(/^#+/)[0];
  const { carried, sampleHeading } = sampleDirectives(lines);
  // Every directive line — carried from the sample, or already in the skeleton (a manifest
  // with no skeleton sweeps its sample, whose `_track` names the sample's heading) — gets the
  // swept heading in place of the sample's, so the lit label grows with the axis.
  // A setting line in either spelling: a `_track:` comment, or a record holding the track (the meta sweep merged topic's
  // track into its class record, and a `_key:`-only test left the lit label fixed while the heading grew).
  const swap = (l, heading) => (sampleHeading && carriesSetting(l) ? l.replaceAll(sampleHeading, heading) : l);
  return {
    steps: Array.from({ length: MAX }, (_, i) => i + 1),
    slideFor: (n) => {
      const heading = `${cap(words(n))}.`;
      return {
        slide: [
          ...carried.map((l) => swap(l, heading)),
          ...lines.map((l, i) => (i === at ? `${level} ${heading}` : swap(l, heading))),
        ].join('\n'),
      };
    },
  };
}

/**
 * The SAMPLE's per-slide directives (`<!-- _track: … -->`) that the skeleton does not carry.
 *
 * A skeleton is the shape an author WRITES, and on `topic` that shape has no track: the
 * kernel derives one from the section's sibling slides, and a one-slide-per-step sweep deck
 * has no siblings. So the sweep drew no track at all, and the lit tab — the mark on this
 * component that most needs to hold still — was "measurable on 0 of 24 slides". The
 * sample names the track outright with `_track`, which is the same markup the derivation
 * writes, so carrying it across puts the real chrome back on every step.
 *
 * Where a directive quotes the sample's own heading, the swept heading replaces it. That is
 * what a derived track does — the lit label IS the slide's heading — so the lit column grows
 * with the axis instead of sitting still on a word the slide no longer says.
 *
 * Read from the manifest, never keyed on a component name: today `topic` is the only
 * manifest whose sample carries a directive its skeleton lacks, and a second one is swept
 * the same way without an edit here.
 */
const DIRECTIVE = /^\s*<!--\s*_(?!class\b)[\w-]+\s*:.*-->\s*$/;

/** A line with the slide's class taken off: a class comment goes (null), a record keeps every field that is not a class
 *  word, and any other line is itself. A field is a class word when the door's own reader turns it into `class` and
 *  nothing else (`layout`, `variant`, `class`, a register such as `finish=ledger`), so registers count without a list. */
function withoutClass(line) {
  if (!classEntries(line).length) return line;
  const t = line.trim();
  const parts = t.startsWith('<!--') && t.endsWith('-->') ? recordParts(t.slice(4, -3).trim()) : null;
  if (!parts) return null;
  const kept = parts.items.filter((it) => {
    const d = readRecord(`@meta{${it.text}}`)?.d || {};
    return !(Object.keys(d).length === 1 && d.class !== undefined);
  });
  return kept.length ? `<!-- ${parts.lead}{${kept.map((it) => it.text).join(', ')}} -->` : null;
}

/** A sample line that sets a slide setting other than the class: a `_key:` comment, or a record with such a field. */
const carriesSetting = (line) => DIRECTIVE.test(line) || (/^\s*<!--\s*(?:@meta)?\{/.test(line) && withoutClass(line) !== null);
function sampleDirectives(skeletonLines) {
  const sample = (manifest.sample || '').split('\n');
  const h = sample.find((l) => /^#{1,6}\s+\S/.test(l));
  const sampleHeading = h ? h.replace(/^#+\s+/, '').trim() : null;
  if (!manifest.sample || !manifest.skeleton) return { carried: [], sampleHeading };
  const have = new Set(skeletonLines.filter(carriesSetting).map((l) => withoutClass(l).trim()));
  const carried = sample.filter(carriesSetting).map((l) => withoutClass(l).trim()).filter((l) => !have.has(l));
  return { carried, sampleHeading };
}

/** calibrate-capacity's experiment: hold the body, grow the element COUNT. */
function countSweep() {
  const build = BUILDERS[COMP];
  if (!build) {
    die(`no element builder for '${COMP}' — add one to tools/lib/calibrate-core.js BUILDERS, or `
      + 'sweep --axis heading.');
  }
  const per = num('words', String(manifest.density?.soft || 12));
  return {
    steps: Array.from({ length: MAX }, (_, i) => i + 1),
    slideFor: (n) => ({
      label: `${n} element${n === 1 ? '' : 's'}`,
      body: Array.from({ length: n }, () => build(per)).join('\n'),
    }),
  };
}

/** calibrate-density's experiment: hold the count, grow the WORDS per element. */
function wordsSweep() {
  const build = BUILDERS[COMP];
  if (!build) {
    die(`no element builder for '${COMP}' — add one to tools/lib/calibrate-core.js BUILDERS, or `
      + 'sweep --axis heading.');
  }
  // From three words — below that a "body" is a fragment, not the shape an author writes.
  if (MAX < 5) die('--axis words needs --max 5 or more (the sweep starts at 3 words).');
  return {
    steps: Array.from({ length: MAX - 2 }, (_, i) => i + 3),
    slideFor: (n) => ({
      label: `${n} words per element`,
      body: Array.from({ length: COUNT }, () => build(n)).join('\n'),
    }),
  };
}

const sweep = AXIS === 'heading' ? headingSweep() : AXIS === 'count' ? countSweep() : wordsSweep();

// ── the measurement, in the page ──────────────────────────────────────────

/**
 * Per section: where the ink sits, where the anchor sits, and how much room is left.
 *
 * Runs as one `page.evaluate` so every rect comes from a single layout — reading them
 * across round trips would let a lazy relayout land between two numbers that are supposed
 * to be comparable.
 */
function measureInPage(anchorSel, anchorPseudo, slack) {
  const REPLACED = new Set(['IMG', 'SVG', 'CANVAS', 'VIDEO', 'PICTURE', 'IFRAME', 'HR']);
  const num = (v) => Number.parseFloat(v) || 0;
  const round = (v) => (Number.isFinite(v) ? +v.toFixed(1) : null);

  /**
   * Does this pseudo put TEXT on the slide? Its resolved `content` answers: a quoted
   * string, a `counter()`, an `attr()` — words. An empty string or a bare image is
   * decoration. Errs toward content, which errs toward reporting a collision rather than
   * missing one.
   */
  const generatesText = (ps) => {
    const c = (ps.content || '').trim();
    if (!c || c === 'none' || c === 'normal' || c === '""' || c === "''") return false;
    return !/^(?:url|image-set|-webkit-image-set|linear-gradient|radial-gradient|conic-gradient)\(/.test(c);
  };

  /** A fully transparent background paints nothing, whatever its channels say. */
  const transparent = (color) => {
    if (color === 'transparent') return true;
    // `rgb()`/`hsl()`/`#rrggbbaa` all serialize to `rgba(...)` in Chromium, but `oklch()`,
    // `lab()` and `color()` keep their own form — and an alpha-0 one of those read as
    // PAINTING, which stops the walk at an invisible wrapper and pushes its whole rect.
    const m = /^(?:rgba?|hsla?|oklch|oklab|lch|lab|color)\(([^)]+)\)$/.exec(color);
    if (!m) return false;
    const alpha = /\/\s*([\d.]+%?)\s*$/.exec(m[1]);
    if (alpha) return Number.parseFloat(alpha[1]) === 0;
    const parts = m[1].split(',').map((v) => v.trim());
    return parts.length > 3 && Number.parseFloat(parts[3]) === 0;
  };

  /** Does this box paint a surface of its own? Then IT is the visible edge, not its text. */
  const paints = (cs) => (
    !transparent(cs.backgroundColor)
    || cs.backgroundImage !== 'none'
    || [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth]
      .some((w) => num(w) > 0)
  );

  /**
   * The rect an ABSOLUTELY POSITIONED pseudo paints, reconstructed from computed style —
   * there is no rect API for a generated box. Shared by the anchor and by the ink walk,
   * because the same reconstruction answers both "where is the mark" and "is there other
   * chrome up here". Returns null when the box cannot be placed.
   *
   * The containing block is the nearest ancestor that ESTABLISHES one — and `position` is
   * not the only property that does. `transform`, `filter`, `perspective`, `contain` and
   * `container-type` all make a static element the containing block for an absolutely
   * positioned descendant, and this engine puts `container-type: size` on every section.
   * Walking on `position` alone resolves the SECTION-level case correctly by accident (the
   * section is `position: relative` as well as `container-type: size`) and the nested one
   * wrongly: `list-criteria` (retired 2026-09-25) put `container-type: size` on a STATIC
   * `ol`/`ul` that hosted a positioned `li::before`, so a position-only walk skipped past it to the section
   * and placed every bullet against the wrong origin.
   */
  const establishesCb = (el) => {
    const cs = getComputedStyle(el);
    if (cs.position !== 'static') return true;
    if (cs.transform !== 'none' || cs.perspective !== 'none') return true;
    if (cs.filter !== 'none' || (cs.backdropFilter && cs.backdropFilter !== 'none')) return true;
    // The INDIVIDUAL longhands establish one too and do NOT show up in `transform`, which
    // computes to `none` beside them. `applyTransform` refuses them for the same reason.
    if (['translate', 'rotate', 'scale'].some((k) => cs[k] && cs[k] !== 'none')) return true;
    if (cs.contentVisibility && cs.contentVisibility !== 'visible') return true;
    if (cs.willChange && /transform|perspective|filter|contain/.test(cs.willChange)) return true;
    if (cs.contain && /(^|\s)(layout|paint|strict|content)(\s|$)/.test(cs.contain)) return true;
    if (cs.containerType && cs.containerType !== 'normal') return true;
    return false;
  };

  /**
   * A 2D transform applied to a reconstructed box, as its axis-aligned bounding box.
   * `placedBox` builds the box from `top`/`left`/`width`/`height`, which are the UNtransformed
   * used values — so a mark placed with the near-universal `translate(-50%, 50%)` centering
   * idiom was reported 15.3px from where it paints (measured against CDP `DOM.getBoxModel` on
   * the shipped `cycle` component, and six positioned pseudos in the bundle carry one).
   * `matrix3d` and anything unparseable return null, which becomes a refusal upstream: a
   * confident wrong number is the one thing this tool must not produce.
   */
  function applyTransform(box, cs) {
    // THE INDIVIDUAL LONGHANDS ARE A SEPARATE CHANNEL, and `transform` computes to `none`
    // beside them — so reading `transform` alone drops the displacement silently and places
    // the box where it does not paint. Measured on `pricing`: the same mark spelled
    // `translate: 0 400px` reported COLLISION none and exit 0, while `transform:
    // translateY(400px)` reported the -40px strike. `establishesCb` already knew these
    // exist; the geometry did not. REFUSED rather than composed — the composition order and
    // the percentage basis are two more chances to be confidently wrong, and no rule in the
    // bundle puts one on a positioned pseudo today (0 of 92).
    if (['translate', 'rotate', 'scale'].some((k) => cs[k] && cs[k] !== 'none')) return null;
    if (!cs.transform || cs.transform === 'none') return box;
    const m = /^matrix\(([^)]+)\)$/.exec(cs.transform);
    if (!m) return null;
    const [a, b, c, d, e, f] = m[1].split(',').map((v) => Number.parseFloat(v));
    if ([a, b, c, d, e, f].some((v) => !Number.isFinite(v))) return null;
    const [ox, oy] = (cs.transformOrigin || '0px 0px').split(/\s+/).map(num);
    const px = box.left + ox;
    const py = box.top + oy;
    const pts = [[box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]]
      .map(([x, y]) => {
        const dx = x - px;
        const dy = y - py;
        return [px + (a * dx) + (c * dy) + e, py + (b * dx) + (d * dy) + f];
      });
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    const top = Math.min(...ys);
    const left = Math.min(...xs);
    const bottom = Math.max(...ys);
    const right = Math.max(...xs);
    return { top, left, bottom, right, width: right - left, height: bottom - top };
  }

  /**
   * Returns `{ box }` or `{ why }` — never a bare null. FOUR different conditions leave a
   * generated box unplaceable, and the report attributed all four to the first one: a box
   * that is neither in-flow nor offset was announced as "an offset in-flow pseudo has no
   * exposed static position", which sends the next debugger to the wrong branch.
   */
  function placedBox(base, cs) {
    if (!/px$/.test(cs.top) || !/px$/.test(cs.left)) {
      return { why: `its top/left resolve to '${cs.top}'/'${cs.left}', not px` };
    }
    let originTop = 0;
    let originLeft = 0;
    if (cs.position !== 'fixed') {
      // FROM THE ORIGINATING ELEMENT, not its parent. A pseudo is a child of the element it
      // hangs on, so that element is its own containing block the moment it establishes one
      // — and that is the shape of the design this tool exists to reject: a mark hung on a
      // positioned heading rides the heading and drifts with it.
      let cb = base;
      while (cb && !establishesCb(cb)) cb = cb.parentElement;
      if (!cb) return { why: 'no ancestor establishes a containing block for it' };
      const cbr = cb.getBoundingClientRect();
      const cbs = getComputedStyle(cb);
      // A TRANSFORMED containing block mixes coordinate spaces: its rect comes back
      // post-transform while the pseudo's `top`/`width` are its own untransformed used
      // values, so under a `scale` the two cannot be added. Refuse rather than report.
      if (cbs.transform !== 'none') {
        return { why: `its containing block <${cb.tagName.toLowerCase()}> is transformed, which mixes coordinate spaces` };
      }
      originTop = cbr.top + num(cbs.borderTopWidth);
      originLeft = cbr.left + num(cbs.borderLeftWidth);
    }
    // A `fixed` box resolves against the viewport, which IS the coordinate space every rect
    // here already lives in — so its origin is 0,0 and no ancestor is consulted.
    const grow = cs.boxSizing === 'border-box'
      ? { w: 0, h: 0 }
      : {
        w: num(cs.paddingLeft) + num(cs.paddingRight) + num(cs.borderLeftWidth) + num(cs.borderRightWidth),
        h: num(cs.paddingTop) + num(cs.paddingBottom) + num(cs.borderTopWidth) + num(cs.borderBottomWidth),
      };
    const top = originTop + num(cs.top) + num(cs.marginTop);
    const left = originLeft + num(cs.left) + num(cs.marginLeft);
    const height = num(cs.height) + grow.h;
    const width = num(cs.width) + grow.w;
    if (!(width > 0) || !(height > 0)) return { why: `it resolves to ${width}x${height} — no box` };
    const box = applyTransform({
      top, left, bottom: top + height, right: left + width, width, height,
    }, cs);
    if (!box) {
      return {
        why: cs.transform && cs.transform !== 'none'
          ? `its transform '${cs.transform}' is not a 2D matrix this walk can apply`
          : 'it carries an individual translate/rotate/scale, which this walk refuses rather than guesses',
      };
    }
    return { box };
  }

  /**
   * Every generated box an element hangs, folded into the ink and recorded as a candidate.
   * Split out of `ink()` because THE SECTION HANGS THEM TOO and the walk starts at the
   * section's CHILDREN: the engine's whole running-mark family is `section::before` /
   * `section::after` (13 distinct such selectors in the bundle — `mark-orbit`, `mark-ticks`,
   * `mark-chevron` and the rest), so the archetype this tool was built for, a mark 22% down
   * the canvas that a longer heading walks into, was the one thing it could neither see as
   * an obstacle nor name as an anchor. `--anchor 'section::before'` refused with "no match",
   * because `sec.querySelectorAll` matches descendants and the section is not its own.
   */
  function pseudoBoxes(el, acc, unplaced, skip, candidates) {
    const tag = el.tagName.toLowerCase();
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content === 'none' || ps.display === 'none' || ps.visibility === 'hidden') continue;
      // `opacity: 0` paints nothing while reporting a full background and border. The
      // bundle really does ship one (`.scene-control`), so an invisible box would otherwise
      // enter the ink as chrome and move `ink top`, `breathe` and CROWDING on that sweep.
      if (num(ps.opacity) === 0) continue;
      const named = el === skip.el && pseudo === skip.pseudo;
      if (ps.position === 'absolute' || ps.position === 'fixed') {
        const { box, why } = placedBox(el, ps);
        if (!box) { unplaced.push(`${tag}${pseudo} — ${why}`); continue; }
        // DISCOVERY SEES THE NAMED ANCHOR TOO. `--anchors` reads this list, so excluding the
        // anchor from it made `--anchors --anchor 'h2::after'` print "this component draws no
        // positioned pseudo the walk can place" about the very box it was measuring — adding
        // a flag to a command that worked turned a correct table into a false statement.
        const sel = `${tag}${[...el.classList].map((c) => `.${c}`).join('')}${pseudo}`;
        candidates.push({ sel, top: box.top, left: box.left, width: box.width, height: box.height, named });
        // THE ANCHOR IS NOT ITS OWN OBSTACLE. Folding the named pseudo into the ink makes
        // every sweep collide with itself — the shipped divider reported a -136.2px
        // collision against its own section mark the moment this walk learned to see
        // generated boxes.
        if (named) continue;
        // A generated box is CHROME only when it generates no text. Hardcoding it chrome was
        // wrong: the bundle carries a couple of dozen absolutely positioned pseudo rules
        // (17 by the narrowest reading of `content`, 20 by the broadest) whose `content` is
        // a counter, an `attr()` or a quoted label — card numerals, 'DECISION', the matrix
        // axis names — every one of them words a reader reads. The tool printed "no readable
        // content in it" over a 32-character label.
        acc.push({ ...box, kind: generatesText(ps) ? 'content' : 'chrome' });
        continue;
      }
      if (named) continue;
      // An in-flow pseudo lays out inside its originating element's box, so the element's
      // own rect already covers it — UNLESS it is offset out of that box by `relative`,
      // which paints somewhere this tool cannot compute (its static position is not
      // exposed). Counted, never silently dropped: a clean verdict is not claimed over ink
      // nobody measured.
      if (ps.position === 'relative'
        && [ps.top, ps.left, ps.bottom, ps.right].some((v) => /px$/.test(v) && num(v) !== 0)) {
        unplaced.push(`${tag}${pseudo} — an offset in-flow pseudo has no exposed static position`);
      }
    }
  }

  /**
   * The ink: the union of every box that paints, descending through pure wrappers.
   * A wrapper contributes nothing of its own — the Form's `.cell-stage` fills its grid
   * area whether it holds one line or twelve — so stopping at the section's children
   * measures the grid, not the content.
   *
   * TWO BOXES, NOT ONE, and the difference is the whole content/chrome split:
   *  · what an element PAINTS is its border box;
   *  · what a reader READS is its CONTENT box — inside the border and the padding.
   * Taking the border box for text was a false-positive generator, and not a subtle one:
   * padding is how the engine RESERVES room for a mark, so a bullet drawn in its own host's
   * `padding-left` intersects that host's border box by construction. Shipped `roadmap`
   * reported `COLLISION step 1: clearance -233.5px` against unmodified CSS on the sweep its
   * own `--anchors` output tells you to run — the status dot sitting exactly where the
   * padding reserved for it, touching nothing a reader can see. Crying wolf is the more
   * corrosive failure: the next person to see it stops trusting the tool.
   */
  function ink(el, acc, unplaced, skip, candidates) {
    if (el === skip.el && !skip.pseudo) {
      skip.dropped += 1 + el.querySelectorAll('*').length;
      // RECORDED, THEN DROPPED. Discovery lists what an operator can name, and the anchor is
      // the one thing they demonstrably can — so leaving it out made `--anchors --anchor X`
      // answer "this component draws no positioned pseudo the walk can place" about the box
      // it was measuring. Same reason the named pseudo stays in `candidates`.
      const ar = el.getBoundingClientRect();
      if (ar.width > 0 && ar.height > 0) {
        candidates.push({
          sel: `${el.tagName.toLowerCase()}${[...el.classList].map((c) => `.${c}`).join('')}`,
          top: ar.top, left: ar.left, width: ar.width, height: ar.height, named: true,
        });
      }
      return;
    }
    if (el.hasAttribute('data-lattice-berth')) return;
    // A FINISH IS THE PAGE, NOT THE INK. A deck `finish:` injects `<div class="finish-layer"
    // aria-hidden="true">` (lib/core/finish-layer.js) as a full-bleed child of the section: the
    // slide's atmosphere, painted behind everything. It paints its own surface, so the walk
    // took it for content — and a 1280x720 box of "ink" swallows every step. Under any preset
    // with a finish (`editorial`'s ledger, `brand`'s strata) the ink sat at 0..720 on every
    // step, CROWDING fired at -88px on step 1, and the vacuity warning ended the run with
    // every verdict meaningless. Only the section's own backdrop is skipped, never a
    // component's element that merely shares the class name.
    if (el.classList.contains('finish-layer') && el.parentElement && el.parentElement.tagName === 'SECTION') return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || num(cs.opacity) === 0) return;

    // GENERATED BOXES ARE NOT CHILDREN, and the first cut of this walk therefore could not
    // see them: a wrapper with no direct text and no background read as a pure wrapper, so
    // the walk descended into `el.children` and every pixel its pseudo painted was invisible
    // to the tool. That is not an exotic case — the eyebrow `<p><code>` is exactly that
    // shape, and the engine bundle carries hundreds of `::before`/`::after` rules painting
    // chrome. A hard, full-width overlap with the anchor reported COLLISION none, exit 0.
    pseudoBoxes(el, acc, unplaced, skip, candidates);

    const r = el.getBoundingClientRect();
    // OUT OF FLOW IS NOT OUT OF THE INK. This walk used to return on any absolutely
    // positioned element, on the reasoning that "an absolutely positioned mark is what an
    // anchor IS". That reasoning covers the ANCHOR, which `skip` already excludes — it
    // never covered readable content, and the engine positions plenty: `image`'s whole
    // full-bleed headline block, `scene`'s `.scene-text`, `pricing`'s corner tag,
    // `state-chart`'s `.state-index`. Laying the divider's eyebrow over its numeral out of
    // flow reported `COLLISION none … ok` on a strike 61px x 116.8px on both axes, and on
    // `image` the tool went further and blamed the operator: the heading grew 1 → 4 lines
    // in its own `lines` column while the vacuity warning said the axis was not moving the
    // content and told them to raise `--max`.
    const outOfFlow = cs.position === 'absolute' || cs.position === 'fixed';
    // An out-of-flow box is a candidate an operator can name, the same as a generated one —
    // `--anchors` walked pseudos only, so `pricing`'s actual mark, an absolutely positioned
    // `<em>`, was invisible to discovery for the same reason it was invisible to the ink.
    if (outOfFlow && r.width > 0 && r.height > 0) {
      candidates.push({
        sel: `${el.tagName.toLowerCase()}${[...el.classList].map((c) => `.${c}`).join('')}`,
        top: r.top, left: r.left, width: r.width, height: r.height, named: false,
      });
    }

    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const readable = ownText || REPLACED.has(el.tagName.toUpperCase());

    // THE BORDER BOX for what paints, and nothing cleverer. One richer measure was tried
    // and it manufactured collisions on layouts that are fine:
    //   · `scrollWidth`/`scrollHeight` include the border boxes of ABSOLUTELY POSITIONED
    //     descendants for which the element is the containing block — so every out-of-flow
    //     box came back in through its container's scroll extent, the named ANCHOR
    //     included. Measured: shipped `list-steps` (a `position: relative` li with a
    //     painting `li::after` chevron) reported a -219.1px COLLISION against unmodified
    //     CSS. They also count CLIPPED text, which paints nowhere.
    // What that costs: text escaping its box on the inline axis (a `nowrap` heading) is not
    // in the ink. That case is not silent — the engine's own overflow probe flags it, and
    // the `probe` column reports it on the same row.
    if (paints(cs) && r.width > 0 && r.height > 0) {
      acc.push({
        top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height, kind: 'chrome',
      });
    }
    // CONTENT is what a reader reads: a box with its own text, or a replaced element,
    // measured at its CONTENT box. A PAINTING ANCESTOR DOES NOT SWALLOW IT — an earlier
    // cut stopped the walk at any painting box, and the engine puts `border-bottom` on
    // `.cell-masthead`, so on every Form component the heading and the eyebrow became
    // decoration and a mark laid straight through an `h2` exited 0. One cosmetic hairline
    // decided whether a heading strike was a defect.
    if (readable) {
      const top = r.top + num(cs.borderTopWidth) + num(cs.paddingTop);
      const bottom = r.bottom - num(cs.borderBottomWidth) - num(cs.paddingBottom);
      const left = r.left + num(cs.borderLeftWidth) + num(cs.paddingLeft);
      const right = r.right - num(cs.borderRightWidth) - num(cs.paddingRight);
      // ONE BOX PER LINE OF THE ELEMENT'S OWN TEXT, not one box for the element.
      //
      // An element's content box is a SUPERSET of where its glyphs are, on both axes, and
      // the gap is not small. On the inline axis it spans the whole line even when the
      // text does not: shipped `pricing` drew its badge mark on an IN-FLOW `::before`
      // disc, and the first glyph starts 6.0px past where the mark ends — but an in-flow
      // pseudo is never a rect of its own, it is absorbed into its host, and the host
      // carries text, so "mark on decoration" and "mark on words" were the same picture.
      // On the block axis it is worse: an element with its own text AND element children
      // has a content box spanning ALL of them, so the card title of a `pricing` <li>
      // contributed a rect covering the entire card — a phantom box no reader can see,
      // which is what made that mark a −255.1px collision on the sweep the tool's own
      // `--anchors` output recommends.
      //
      // A line box is the honest unit: its WIDTH is the text advance, exactly. Its HEIGHT
      // carries the font's leading, ~5px more than the glyphs — which is why an earlier
      // cut, taking ONE Range over the whole element including its descendants, read a
      // mark just above a paragraph as a strike. Per line, over the element's OWN text
      // nodes only, keeps the precision and drops the case that broke.
      const lines = [];
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        const rng = document.createRange();
        rng.selectNodeContents(n);
        for (const q of rng.getClientRects()) {
          if (q.width <= 0 || q.height <= 0) continue;
          // Clamped to the content box on both axes: text escaping its own box stays out
          // of the ink, because the engine's overflow probe owns that case and reports it
          // in the `probe` column of the same row.
          const b = {
            top: Math.max(top, q.top),
            left: Math.max(left, q.left),
            bottom: Math.min(bottom, q.bottom),
            right: Math.min(right, q.right),
          };
          if (b.right - b.left > 0 && b.bottom - b.top > 0) lines.push(b);
        }
      }
      for (const b of lines) {
        acc.push({ ...b, width: b.right - b.left, height: b.bottom - b.top, kind: 'content' });
      }
      // A replaced element has no text nodes; its content box IS the picture.
      if (!lines.length && !ownText && right - left > 0 && bottom - top > 0) {
        acc.push({ top, left, bottom, right, width: right - left, height: bottom - top, kind: 'content' });
      }
    }

    // THE DESCENT CONTINUES THROUGH EVERYTHING, and there is no longer a suppression flag
    // riding down with it. Returning at a text-bearing element left every positioned pseudo
    // BELOW it unreachable, with no `unplaced` note, so the clean line still said `ok` —
    // measured on shipped `pricing`: 2 positioned pseudos per slide, 0 of them reached.
    // The first fix for that carried a `covered` flag down instead, suppressing the boxes of
    // in-flow descendants on the reasoning that a readable ancestor's box already covered
    // them. That reasoning died with the border box: an element now contributes its OWN text
    // nodes' line boxes and nothing else, so a descendant's text is not in its ancestor's
    // rects and suppressing it LOSES real ink. There is no double count left to prevent —
    // every element contributes its own painted box and its own lines, once.
    for (const kid of el.children) ink(kid, acc, unplaced, skip, candidates);
  }

  /**
   * The anchor's PAINTED border box, in viewport coordinates.
   *
   * An element hands one over directly. A pseudo does not — there is no rect API for it —
   * so it is reconstructed from computed style, which only resolves when the pseudo is
   * positioned. `top` is measured from the containing block's PADDING box (the nearest
   * positioned ancestor), and the box is the content height PLUS its padding and border:
   * the hairline under a section numeral is a `border-bottom`, and it is exactly the edge
   * the copy has to clear.
   */
  function anchorBox(base, pseudo) {
    if (!pseudo) {
      const r = base.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { rect: r } : { error: 'the anchor element paints no box' };
    }
    const cs = getComputedStyle(base, pseudo);
    if (cs.content === 'none' || cs.display === 'none') return { error: `${pseudo} generates no box` };
    if (cs.position !== 'absolute' && cs.position !== 'fixed') {
      return { error: `${pseudo} is \`position: ${cs.position}\` — an in-flow pseudo has no measurable rect; name an element anchor instead` };
    }
    const { box, why } = placedBox(base, cs);
    if (!box) return { error: `${pseudo} cannot be placed: ${why}` };
    return { rect: box };
  }

  const rows = [];
  for (const sec of document.querySelectorAll('section[data-lattice-slide]')) {
    const sr = sec.getBoundingClientRect();
    const scs = getComputedStyle(sec);
    // The CONTENT box: inside the border AND the padding. Ink past this edge is still
    // inside the frame — nothing overflows, nothing clips — and is exactly the "overflows
    // by padding alone" case the engine's own warning text says it does not tag.
    const content = {
      top: sr.top + num(scs.borderTopWidth) + num(scs.paddingTop),
      bottom: sr.bottom - num(scs.borderBottomWidth) - num(scs.paddingBottom),
      left: sr.left + num(scs.borderLeftWidth) + num(scs.paddingLeft),
      right: sr.right - num(scs.borderRightWidth) - num(scs.paddingRight),
    };

    let anchor = null;
    let anchorError = null;
    let anchorCount = 0;
    const skip = { el: null, pseudo: anchorPseudo, dropped: 0 };
    if (anchorSel) {
      let found = [];
      try {
        // THE SECTION IS NOT ITS OWN DESCENDANT. `querySelectorAll` alone could not resolve
        // `section::before` — the engine's entire running-mark family — so the archetype in
        // this tool's own opening paragraph refused with "no match".
        //
        // ONLY FOR A PSEUDO ANCHOR, and that restriction is the whole of it. Admitting the
        // section for a BARE selector let `--anchor 'section'` (or `.numbered`, or any class
        // the section carries) resolve to the frame itself: everything on the slide is then
        // ink, the frame "collides" with all of it, and the run exits 1 — this tool's "a
        // defect was found" — on a question nobody asked. Exit 2 is the honest answer, and
        // it is what the same command did before the section was reachable at all.
        const sectionMatches = anchorPseudo && sec.matches(anchorSel);
        found = [...(sectionMatches ? [sec] : []), ...sec.querySelectorAll(anchorSel)];
      } catch {
        anchorError = `'${anchorSel}' is not a valid CSS selector`;
      }
      anchorCount = found.length;
      if (anchorError) {
        // reported as-is
      } else if (!found.length) {
        anchorError = 'no match';
      } else {
        skip.el = found[0];
        const box = anchorBox(found[0], anchorPseudo);
        if (box.error) anchorError = box.error; else anchor = box.rect;
      }
    }

    const rects = [];
    const unplaced = [];
    const candidates = [];
    pseudoBoxes(sec, rects, unplaced, skip, candidates);
    for (const kid of sec.children) ink(kid, rects, unplaced, skip, candidates);
    const heading = sec.querySelector('h1, h2, h3');
    // Line boxes, not an estimate: a Range over the heading's text returns a rect per inline
    // BOX, so `<strong>` in a heading would count twice on one line. Distinct rounded tops,
    // which is the unit a reader actually sees the block grow in.
    let lines = null;
    if (heading) {
      const range = document.createRange();
      range.selectNodeContents(heading);
      lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size || null;
    }

    const row = {
      slide: +sec.id || rows.length + 1,
      chars: heading ? heading.textContent.trim().length : null,
      lines,
      anchorCount,
      anchorError,
      // NAMING A CONTAINER DELETES ITS CONTENTS. The anchor element and its whole subtree
      // are dropped from the ink, which is right for a mark (its children ride with it) and
      // silently wrong for a container: `--anchor '.cell-stage'` measured the masthead alone
      // and reported `COLLISION none  ok` on the same row where the overflow probe read
      // OVER. Counted so the run can say so instead of looking clean.
      anchorSubtree: skip.dropped,
      unplaced: [...new Set(unplaced)],
      // Section-relative, so a candidate's spread across the sweep IS its drift.
      candidates: candidates.map((c) => ({
        sel: c.sel,
        top: round(c.top - sr.top),
        left: round(c.left - sr.left),
        // THE DIMENSIONS AS NUMBERS, not only as the display string. Discovery needs the FAR
        // edges to tell a box that moves from one that grows, and for a while this reshape
        // kept `size` alone — so the far edge silently equalled the near one and discovery
        // reported every widening mark as drift.
        w: round(c.width),
        h: round(c.height),
        size: `${round(c.width)}x${round(c.height)}`,
      })),
    };

    if (!rects.length) {
      rows.push({ ...row, empty: true });
      continue;
    }
    // THE INK IS THE CONTENT — the words and the pictures, which is what the reader reads
    // and what the #2005 defect actually struck (the numeral through the eyebrow, the
    // hairline through the copy). Chrome is measured too, and reported, but it does not
    // decide the verdict: a component can draw one decoration deliberately touching
    // another, and shipped `cycle` does exactly that — its hub dot is centered ON the ring
    // it straddles. Failing that is crying wolf on a component that is working as designed.
    const contentRects = rects.filter((r) => r.kind === 'content');
    const chromeRects = rects.filter((r) => r.kind !== 'content');
    const union = (list) => (list.length ? {
      top: Math.min(...list.map((r) => r.top)),
      bottom: Math.max(...list.map((r) => r.bottom)),
      left: Math.min(...list.map((r) => r.left)),
      right: Math.max(...list.map((r) => r.right)),
    } : null);
    // THE INK IS EVERYTHING THAT PAINTS — chrome included. Narrowing it to content moved
    // `ink top`, `ink bot`, `clearance` and `breathe` on 12 of 12 sampled components (a
    // masthead band vanished from the block, overstating clearance by 90–280px) and left
    // CROWDING blind: a painted box eating the top padding printed no row at all. The split
    // belongs to the VERDICT and nowhere else — everything is measured, everything is
    // printed, and only `intersects` asks whether what was struck is readable.
    const inkBox = union(rects);

    // Breathing room: how far the ink stays inside the section's content box, worst edge.
    // Negative means it has eaten into the padding — inside the frame, past the margin the
    // layout reserved for it.
    const edges = {
      top: inkBox.top - content.top,
      bottom: content.bottom - inkBox.bottom,
      left: inkBox.left - content.left,
      right: content.right - inkBox.right,
    };
    const worst = Object.entries(edges).sort((a, b) => a[1] - b[1])[0];
    // WHICH boxes are in the crowded band. A reserved keep-out band reads as CROWDING, and
    // the number moves depending on whether the mark that lives there was named as the
    // anchor — so the row says what is in the band rather than leaving the operator to
    // guess whether the ink eating the margin is copy or a deliberate decoration.
    // NOT THE ANCHOR ITSELF. The anchor is excluded from the ink whose crowding this
    // reports, so naming it here would point at the one box that is not in the number —
    // the exact opposite of what the advisory exists to clarify.
    const crowdBand = [...new Set(candidates.filter((c) => !c.named).filter((c) => (
      worst[0] === 'top' ? c.top < content.top
        : worst[0] === 'bottom' ? c.top + c.height > content.bottom
          : worst[0] === 'left' ? c.left < content.left
            : c.left + c.width > content.right
    )).map((c) => c.sel))];

    let clearance = null;
    let side = null;
    let intersects = false;
    let chromeHit = false;
    if (anchor) {
      const anchorMid = (anchor.top + anchor.bottom) / 2;
      const inkMid = (inkBox.top + inkBox.bottom) / 2;
      side = anchorMid <= inkMid ? 'above' : 'below';
      clearance = side === 'above' ? inkBox.top - anchor.bottom : anchor.top - inkBox.bottom;
      // PER RECT, NOT THE UNION. `inkBox` is a bounding box over everything that paints,
      // so an anchor sitting in a GAP between two pieces of ink — a mark centered between a
      // heading above and a body below — is enveloped by the union while touching neither.
      // Asserting on the union made that a COLLISION and a failing exit; the union is the
      // right thing to REPORT a clearance against, and the wrong thing to fail on.
      const hits = (list) => list.some((r) => (
        Math.min(anchor.bottom, r.bottom) - Math.max(anchor.top, r.top) > slack
        && Math.min(anchor.right, r.right) - Math.max(anchor.left, r.left) > slack
      ));
      intersects = hits(contentRects.length ? contentRects : rects);
      chromeHit = hits(chromeRects);
    }

    rows.push({
      ...row,
      inkTop: round(inkBox.top - sr.top),
      inkBottom: round(inkBox.bottom - sr.top),
      inkHeight: round(inkBox.bottom - inkBox.top),
      inkWidth: round(inkBox.right - inkBox.left),
      anchorTop: anchor ? round(anchor.top - sr.top) : null,
      anchorBottom: anchor ? round(anchor.bottom - sr.top) : null,
      // BOTH AXES. Drift used to be read off the block axis alone, so a mark that walked
      // 604px sideways — off the edge of the slide on the first step — reported 0.0px and
      // "ok". An anchor holds a POSITION, not an altitude.
      anchorLeft: anchor ? round(anchor.left - sr.left) : null,
      anchorRight: anchor ? round(anchor.right - sr.left) : null,
      side,
      clearance: round(clearance),
      intersects,
      chromeHit,
      // Counted per slide so the classifier is OBSERVABLE. Without this the only way to
      // check that a painted box reached the measurement is through the ink union, and a
      // union moves for layout reasons too — an arm written that way passed while chrome
      // collection was mutated out entirely.
      contentBoxes: contentRects.length,
      chromeBoxes: chromeRects.length,
      breathing: round(worst[1]),
      breathingEdge: worst[0],
      crowdBand,
      section: { width: round(sr.width), height: round(sr.height) },
    });
  }
  return rows;
}

// ── run ───────────────────────────────────────────────────────────────────

async function main() {
  const chrome = resolveChrome();
  // EXIT 2, never a silent 0: a sweep that measured nothing must not read as a clean one
  // (HARD RULE #23). Matches check-chart-fit and check-geometry-parity.
  if (!chrome) die('no Chromium (set CHROME_PATH) — nothing was measured.');

  const anchorPseudo = ANCHOR && /::?(?:before|after)$/i.test(ANCHOR)
    ? `::${ANCHOR.match(/::?(before|after)$/i)[1].toLowerCase()}`
    : null;
  const anchorSel = anchorPseudo ? ANCHOR.replace(/::?(?:before|after)$/i, '').trim() : ANCHOR;
  if (anchorPseudo && !anchorSel) die('--anchor needs an element to hang the pseudo on, e.g. \'h2::after\'.');

  let deck = gradedDeck({
    comp: CLASS, size: SIZE_ALIAS[FAMILY], steps: sweep.steps, slideFor: sweep.slideFor,
  });
  if (STYLE) {
    // Normalized at the read (#1349): the CSS goes into a YAML BLOCK SCALAR, where a stray
    // CR rides to the end of every line and a BOM lands mid-document. A user's stylesheet
    // is outside-world text like any other deck the CLI takes.
    const css = (fs.existsSync(STYLE) ? fs.readFileSync(STYLE, 'utf8') : STYLE)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
    // A block scalar in the front matter the deck already opens with, so the injected CSS
    // rides the same path an author's `style:` does rather than a second mechanism.
    const block = css.trimEnd().split('\n').map((l) => `  ${l}`).join('\n');
    deck = deck.replace(/^---\n/, `---\nstyle: |\n${block}\n`);
  }
  // AFTER the style block on purpose: this insert also targets the leading `---`, so
  // running it second puts the plain scalar keys ABOVE `style: |`. The other order would
  // leave them indented under nothing in particular, immediately after a block scalar —
  // where a parser reads them as more CSS, not as directives.
  // THE SECTION RAIL STAYS OUT unless the caller asks for it. The sweep's deck is N copies of
  // one component, so a divider sweep is a deck of N sections and would draw the deck's section
  // marker on every step (progress.transform.js), docked in the bottom band where the rail sits.
  // Deck-level wayfinding is not the component under test, and fixed marker ink once froze the ink
  // union's edges so a `nowrap` heading running off the slide read as an INERT sweep
  // (jank-sweep.test.js); `--front-matter 'progress-track: on'` puts the marker back when it is.
  const fm = FRONT_MATTER.some((e) => /^progress-track\s*:/.test(e)) ? FRONT_MATTER : ['progress-track: off', ...FRONT_MATTER];
  deck = deck.replace(/^---\n/, `---\n${fm.join('\n')}\n`);
  const render = renderProbe(deck, `jank-${COMP}-${FAMILY}`, { format: 'html', palette: THEME, keep: true });
  let rows;
  try {
    if (!fs.existsSync(render.out)) throw new Error('the emulator produced no HTML output');
    const puppeteer = require('puppeteer');
    const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      // The emulator's HTML pins each section's size in px, so the measurement does not
      // depend on this viewport (verified: identical rects at 800x600, 1280x720, 1920x1080).
      // It is set large enough only so nothing is scrolled out of the layout viewport.
      await page.setViewport({ width: 1920, height: 1200 });
      await page.goto(`file://${render.out}`, { waitUntil: 'networkidle0', timeout: 120_000 });
      rows = await page.evaluate(measureInPage, anchorSel, anchorPseudo, SLACK);
    } finally {
      await browser.close();
    }
  } finally {
    render.cleanup();
  }

  if (rows.length !== sweep.steps.length) {
    die(`the sweep rendered ${rows.length} slides for ${sweep.steps.length} steps — page N no `
      + 'longer maps to step N, so nothing below can be trusted.');
  }
  rows.forEach((r, i) => { r.step = sweep.steps[i]; r.over = render.overflowed.has(r.slide); });

  // ── verdicts ────────────────────────────────────────────────────────────
  const measured = rows.filter((r) => !r.empty);
  const withAnchor = measured.filter((r) => r.anchorTop != null);
  const anchorErrors = [...new Set(rows.map((r) => r.anchorError).filter(Boolean))];

  // DRIFT ON BOTH AXES, and the axis is named. The first cut read `anchorTop`/`anchorBottom`
  // only, so a mark that walked 604px SIDEWAYS across the sweep — entirely off the slide on
  // step 1 — reported `0.0px  ok` while the header promised "anchor movement". An anchor
  // holds a position, not an altitude.
  //
  // AND MOVING IS NOT THE SAME AS GROWING. `Math.max` over an axis's two edge spreads could
  // not tell them apart, so a mark pinned on one edge that merely got wider was reported
  // as having moved — the engine's own page number, at a constant 30px right inset, was
  // called `DRIFT 9.0px` because its numeral gained a digit at page 10 (#2168). The
  // discriminator and the measurements behind it live in tools/lib/jank-drift.js, where
  // they are pinned by metamorphic relations that need no browser.
  const colOf = (key) => withAnchor.map((r) => r[key]);
  const driftAxes = withAnchor.length > 1
    ? {
      vertical: axisDrift(colOf('anchorTop'), colOf('anchorBottom')),
      horizontal: axisDrift(colOf('anchorLeft'), colOf('anchorRight')),
    }
    : null;
  const drift = driftAxes ? Math.max(driftAxes.vertical, driftAxes.horizontal) : null;
  // SIZE, measured beside position and never folded into it (tools/lib/jank-drift.js).
  const growthAxes = withAnchor.length > 1
    ? {
      height: axisGrowth(colOf('anchorTop'), colOf('anchorBottom')),
      width: axisGrowth(colOf('anchorLeft'), colOf('anchorRight')),
    }
    : null;
  const growth = growthAxes ? Math.max(growthAxes.height, growthAxes.width) : null;
  const growthAxis = growthAxes && growthAxes.width > growthAxes.height ? 'width' : 'height';
  const grew = growth != null && MAX_GROWTH != null && growth > MAX_GROWTH;
  const driftAxis = driftAxes && driftAxes.horizontal > driftAxes.vertical ? 'horizontal' : 'vertical';
  // A COLLISION is an intersection on BOTH axes, not merely a negative gap on one. An
  // anchor in a corner and ink in a column beside it can pass each other on the block axis
  // for a whole sweep without ever touching, and failing that would make the tool cry wolf
  // on every side-set mark. The one-axis case is still worth saying out loud — it is a
  // collision waiting for a wider line — so it is reported, not failed.
  const collision = withAnchor.find((r) => r.intersects) || null;
  // Reported, never failed on. Two engine-drawn decorations touching is a design choice a
  // geometry rig cannot second-guess: shipped `cycle` centers its hub dot ON the ring.
  const chromeTouch = withAnchor.find((r) => !r.intersects && r.chromeHit) || null;
  const passes = withAnchor.find((r) => !r.intersects && r.clearance < 0) || null;
  const tight = withAnchor.find((r) => !r.intersects && r.clearance >= 0 && r.clearance <= TIGHT) || null;
  const crowded = measured.find((r) => r.breathing < -SLACK) || null;
  const firstOver = rows.find((r) => r.over) || null;

  // A sweep whose steps all lay out identically proves nothing — it means the axis never
  // moved the content, so every clean verdict below is vacuous. Say so rather than pass.
  // Height AND width: a sweep can move the content sideways (a `nowrap` heading runs off
  // the slide without gaining a pixel of height), and calling that "vacuous" told the
  // operator the axis was inert on the exact run where it was doing the most damage.
  const spreadRange = (key) => {
    const vals = measured.map((r) => r[key]).filter((v) => v != null);
    return vals.length > 1 ? Math.max(...vals) - Math.min(...vals) : 0;
  };
  // SIZE **AND** POSITION. Measuring the ink union's dimensions alone declared a sweep
  // "not moving the content" four lines under a DRIFT line reporting 300px of movement —
  // the block kept its shape and changed where it sat. Anything that moves counts.
  //
  // THE INK MAY GROW; THE ANCHOR MAY ONLY MOVE. For the ink, growth IS the axis doing its
  // job, so `inkHeight`/`inkWidth` belong here. For the anchor the opposite holds, and this
  // line read `spreadRange('anchorTop')`/`spreadRange('anchorLeft')` — the raw NEAR-edge
  // spread the move-vs-grow fix replaced everywhere else (#2168). An anchor that merely got
  // WIDER therefore certified an otherwise inert sweep as non-vacuous: `compare-code` at
  // `--max 10` laid out identically on all ten steps, and the only thing that moved was the
  // page numeral going 9 -> 10, worth 9.9px of `anchorLeft` spread. One step fewer and the
  // same run printed the vacuous warning. So the anchor contributes `drift` — the same
  // kernel measure the DRIFT verdict uses (HARD RULE #1) — and a growing mark can no longer
  // vouch for a sweep that moved nothing.
  const spread = measured.length > 1
    ? Math.max(spreadRange('inkHeight'), spreadRange('inkWidth'),
      spreadRange('inkTop'), spreadRange('inkBottom'), drift || 0)
    : 0;

  const summary = {
    component: CLASS, family: FAMILY, theme: THEME, axis: AXIS, steps: sweep.steps.length,
    anchor: ANCHOR, anchorErrors,
    drift, driftAxis, driftAxes, maxDrift: MAX_DRIFT,
    growth, growthAxis, growthAxes, maxGrowth: MAX_GROWTH,
    unplaced: [...new Set(rows.flatMap((r) => r.unplaced || []))],
    anchorMatches: [...new Set(rows.map((r) => r.anchorCount).filter((n) => n > 1))],
    collision: collision && { step: collision.step, slide: collision.slide, clearance: collision.clearance },
    chromeTouch: chromeTouch && { step: chromeTouch.step, slide: chromeTouch.slide },
    passesOnOneAxis: passes && { step: passes.step, clearance: passes.clearance },
    tight: tight && { step: tight.step, clearance: tight.clearance },
    crowded: crowded && { step: crowded.step, breathing: crowded.breathing, edge: crowded.breathingEdge },
    // Reported so the operator can tell "the words are eating the margin" from "a mark lives
    // in that band on purpose". CROWDING is measured over the whole ink and the named anchor
    // is excluded from it, so the same component reports 168.1px of crowding without
    // `--anchor` and none with it — which reads as a broken tool until you know that the
    // 168.1px IS the mark you would have named.
    crowdedBand: crowded ? crowded.crowdBand : [],
    anchorSubtree: Math.max(0, ...rows.map((r) => r.anchorSubtree || 0)),
    firstOverflow: firstOver ? firstOver.step : null,
    inkHeightSpread: +spread.toFixed(1),
    vacuous: spread <= SLACK,
    // The `--no-split` caveat reached the HUMAN path only, so a `--json` consumer at
    // `--family tall` got no signal that the sweep measured a slide shape the real render
    // may never emit. A machine reader needs the caveat more than a person does, not less.
    autosplitSuppressed: FAMILY !== 'wide',
  };

  // THE REFUSAL COMES FIRST. Printing the report and then dying meant `--json` emitted a
  // complete payload reading `collision: null` before exit 2, and the human-readable path
  // printed `COLLISION none … ok` on its way out — a clean verdict on a sweep with no
  // verdict, in the one place the tool is supposed to be loudest.
  // A SWEEP THAT MEASURED NOTHING IS NOT A CLEAN SWEEP. `withAnchor.length < measured.length`
  // is false when BOTH are zero, so a sweep whose every slide came back empty — one `display:
  // none` away, and `--style 'section.x > * { display: none }'` is exactly that — skipped the
  // refusal and printed no DRIFT line, no COLLISION line and exit 0, with an anchor named.
  // That is the one shape this tool exists to never produce.
  if (measured.length === 0) {
    die(`no slide in the sweep had any ink to measure (${rows.length} rendered) — there is `
      + 'nothing here to hold still, so every verdict below would be about an empty page.');
  }
  if (ANCHOR && withAnchor.length < measured.length) {
    die(`the anchor '${ANCHOR}' was measurable on ${withAnchor.length} of ${measured.length} slides `
      + `(${anchorErrors.join('; ') || 'no reason recorded'}) — drift and clearance are claims across the `
      + 'whole sweep, so a partial one has no verdict.');
  }

  // ── DISCOVERY. The tool's own thesis is that nobody forms the suspicion by looking, so a
  // mode that can only verify an anchor you already suspected contradicts it — and without
  // `--anchor` the run cannot fail at all, which makes the natural first invocation a
  // report-only mode that exits 0 on everything. This lists what there IS to watch, with the
  // spread of each across the sweep, so the operator picks an anchor from evidence.
  if (ANCHORS_MODE) {
    // ONE OCCURRENCE PER SLIDE, the first in document order. A selector like `li::before`
    // matches every item, so pooling all of them measures the spread BETWEEN SIBLINGS — a
    // list's second bullet is of course lower than its first — and reports it as drift. The
    // question is whether a given mark moves ACROSS THE SWEEP, so compare like with like.
    const seen = new Map();
    for (const r of rows) {
      const firstPerSel = new Map();
      for (const c of r.candidates || []) if (!firstPerSel.has(c.sel)) firstPerSel.set(c.sel, c);
      for (const [sel, c] of firstPerSel) {
        if (!seen.has(sel)) {
          seen.set(sel, { tops: [], lefts: [], bottoms: [], rights: [], size: c.size, perSlide: [] });
        }
        seen.get(sel).tops.push(c.top);
        seen.get(sel).lefts.push(c.left);
        // THE FAR EDGES, so discovery can ask the same question the verdict does. Without
        // them this path could only ever see a near edge move, which is a box GROWING as
        // readily as a box MOVING.
        //
        // REFUSED, not defaulted. The first cut wrote `c.width || 0`, and because the
        // reshape above was still dropping the number, every far edge silently equalled its
        // near edge and the whole fix was inert while looking applied — a zero standing in
        // for a measurement, which is this tool's defining failure.
        if (!Number.isFinite(c.w) || !Number.isFinite(c.h)) {
          die(`candidate '${sel}' came back without numeric dimensions (w=${c.w}, h=${c.h}) — `
            + 'discovery cannot measure a far edge without them.');
        }
        seen.get(sel).bottoms.push(c.top + c.h);
        seen.get(sel).rights.push(c.left + c.w);
        seen.get(sel).perSlide.push((r.candidates || []).filter((x) => x.sel === sel).length);
      }
    }
    // ONE MEASURE, SHARED WITH THE VERDICT. This path kept its own `Math.max` over the two
    // NEAR edges through the first cut of #2168, and the result was a tool that contradicted
    // itself: discovery printed `26.2px — does not hold position` about a right-pinned mark
    // whose numeral was widening, and the `--anchor` verdict on the same mark, in the same
    // run, cleared it at `0.0px ok`. Discovery is the step this tool's own output tells the
    // operator to run FIRST, so the disagreement lands before the verdict does — and by the
    // header's own standard ("crying wolf is the more corrosive failure"), that is worse
    // than either answer alone. Splitting the kernel out and moving only one of its two call
    // sites onto it is exactly the shape HARD RULE #1 exists to stop.
    const found = [...seen.entries()].map(([sel, v]) => ({
      sel,
      size: v.size,
      slides: v.tops.length,
      // How many match per slide — a selector matching several is not one mark, and naming
      // it measures whichever happens to be first in document order.
      per: Math.max(...v.perSlide),
      drift: +Math.max(
        axisDrift(v.tops, v.bottoms),
        axisDrift(v.lefts, v.rights),
      ).toFixed(1),
    })).sort((a, b) => b.drift - a.drift);
    if (JSON_OUT) { console.log(JSON.stringify({ component: CLASS, family: FAMILY, candidates: found }, null, 2)); return; }
    console.log(`\n  ${CLASS} · ${FAMILY} · ${AXIS} sweep, ${rows.length} slides — generated boxes this tool can watch\n`);
    if (!found.length) {
      console.log('  none. This component draws no positioned pseudo the walk can place, so there is\n'
        + '  nothing for --anchor to name. Crowding and the probe column still apply.');
    } else {
      console.log(`  ${'candidate'.padEnd(38)} ${'size'.padStart(12)} ${'slides'.padStart(6)} ${'per'.padStart(4)} ${'moves'.padStart(8)}`);
      for (const f of found) {
        console.log(`  ${f.sel.padEnd(38)} ${f.size.padStart(12)} ${String(f.slides).padStart(6)} `
          + `${String(f.per).padStart(4)} ${`${f.drift}px`.padStart(8)}`
          + `${f.per > 1 ? '  (many per slide — the FIRST is measured)' : ''}`
          + `${f.drift > MAX_DRIFT && f.per === 1 ? '  ← does not hold position' : ''}`);
      }
      // RECOMMEND ONE THAT CAN ACTUALLY BE SWEPT. A selector matching five boxes per slide
      // is not one mark, and the sweep that names it measures whichever is first in document
      // order — so offering it as the next command sent the operator straight into a run
      // whose drift number is sibling spread. Prefer a candidate matching once.
      const pick = found.find((f) => f.per === 1 && f.slides === rows.length) || found[0];
      console.log(`\n  Sweep one with:  node tools/check-jank.js "${CLASS}" --anchor '${pick.sel}'`
        + `${pick.per > 1 ? '   ← but narrow it first: it matches ' + pick.per + ' per slide' : ''}`);
      console.log('  `slides` is how many of the swept slides it appeared on — fewer than all means the\n'
        + '  mark is conditional, and a sweep naming it will refuse rather than half-measure.\n'
        + '  `moves` is the spread of the FIRST match across the sweep; for a selector matching\n'
        + '  several per slide that is one item\'s travel, not the set\'s, and it may be layout\n'
        + '  rather than drift. Narrow the selector before believing it.');
    }
    return;
  }

  if (JSON_OUT) {
    console.log(JSON.stringify({ summary, rows }, null, 2));
  } else {
    const axisLabel = { heading: 'heading words', count: 'elements', words: 'words/element' }[AXIS];
    console.log(`\n  ${CLASS} · ${FAMILY} (@size ${SIZE_ALIAS[FAMILY]}) · ${THEME} · ${AXIS} sweep, ${sweep.steps.length} steps`);
    if (ANCHOR) console.log(`  anchor: ${ANCHOR}`);
    const head = [
      'slide'.padStart(5), axisLabel.padStart(14), 'chars'.padStart(5), 'lines'.padStart(5),
      'ink top'.padStart(7), 'ink bot'.padStart(7), 'anchor'.padStart(7), 'clearance'.padStart(10),
      'breathe'.padStart(9), 'probe',
    ];
    console.log(`\n  ${head.join('  ')}`);
    for (const r of rows) {
      if (r.empty) {
        console.log(`  ${String(r.slide).padStart(5)}  ${String(r.step).padStart(14)}  (no ink measured on this slide)`);
        continue;
      }
      // The anchor column is the edge FACING the content — its bottom when it sits above
      // the ink, its top when below. That is the edge the clearance is measured from.
      const anchorEdge = r.anchorTop == null ? '—' : (r.side === 'above' ? r.anchorBottom : r.anchorTop);
      const clr = r.clearance == null ? '—' : (r.intersects ? `${r.clearance} ✱` : `${r.clearance}`);
      console.log(`  ${[
        String(r.slide).padStart(5),
        String(r.step).padStart(14),
        String(r.chars ?? '—').padStart(5),
        String(r.lines ?? '—').padStart(5),
        String(r.inkTop).padStart(7),
        String(r.inkBottom).padStart(7),
        String(anchorEdge).padStart(7),
        String(clr).padStart(10),
        // The edge letter matters: the worst edge is usually the inline start, which sits
        // flush at 0 by design, so a bare number reads as "no room left" when it means
        // "the text begins where the content box begins".
        `${r.breathing} ${r.breathingEdge[0].toUpperCase()}`.padStart(9),
        r.over ? 'OVER' : '·',
      ].join('  ')}`);
    }
    if (withAnchor.some((r) => r.intersects)) console.log('\n  ✱ the anchor and the ink genuinely intersect — not merely a negative gap on one axis.');

    console.log('');
    if (anchorErrors.length) console.log(`  ANCHOR    unmeasurable on some slides: ${anchorErrors.join('; ')}`);
    if (summary.anchorMatches.length) {
      console.log(`  ANCHOR    '${ANCHOR}' matches more than one element (${summary.anchorMatches.join(', ')}) — `
        + 'the FIRST in document order is measured and the rest are folded into the ink. Narrow it.');
    }
    if (summary.unplaced.length) {
      // EACH ONE SAYS WHY. The reason used to be a single hardcoded sentence naming one of
      // the four conditions that produce this note, so a box that was neither in-flow nor
      // offset was announced as "an offset in-flow pseudo", pointing the next debugger at
      // the wrong branch of `placedBox`.
      console.log(`  UNPLACED  ${summary.unplaced.length} generated box(es) paint where this tool cannot place them. `
        + 'A clean verdict below does NOT cover them:');
      for (const u of summary.unplaced) console.log(`              · ${u}`);
    }
    if (drift != null) {
      console.log(`  DRIFT     the anchor moved ${drift.toFixed(1)}px across the sweep, ${driftAxis} (limit ${MAX_DRIFT})`
        + `${drift > MAX_DRIFT ? '  ✗ it does not hold position' : '  ok'}`);
    }
    if (growth != null) {
      console.log(`  GROWTH    the anchor's ${growthAxis} changed by ${growth.toFixed(1)}px across the sweep`
        + `${MAX_GROWTH == null
          ? '  (advisory — pass --max-growth PX when this mark must hold one size)'
          : ` (limit ${MAX_GROWTH})${grew ? '  ✗ it does not hold its size' : '  ok'}`}`);
    }
    if (collision) {
      console.log(`  COLLISION step ${collision.step} (${collision.lines ?? '—'} lines, ${collision.chars ?? '—'} chars): `
        + `clearance ${collision.clearance}px${collision.over ? '' : ' — and the overflow probe says this slide is fine'}  ✗`);
    } else if (withAnchor.length) {
      // Never the bare word "ok" while something up there went unmeasured — that is the
      // shape of every false clean this tool is built to refuse.
      console.log(`  COLLISION none through step ${sweep.steps.at(-1)}`
        + `${tight ? `  (tightest ${tight.clearance}px at step ${tight.step} — at or under --tight ${TIGHT})` : ''}`
        + `${chromeTouch ? '  (it does touch DECORATION — see CHROME)' : ''}`
        + `${summary.unplaced.length ? '  — among the ink it could place; see UNPLACED' : '  ok'}`);
    }
    if (chromeTouch) {
      console.log(`  CHROME    step ${chromeTouch.step}: the anchor overlaps DECORATION — a painted box or a `
        + 'generated one, no readable content in it. Reported, not failed: one engine-drawn mark '
        + 'deliberately touching another is a design choice  (advisory)');
    }
    if (passes) {
      console.log(`  PASSES    step ${passes.step}: the ink is ${Math.abs(passes.clearance)}px past the anchor on the `
        + 'block axis without overlapping it — they do not share a column today, and a wider '
        + 'line is all that separates this from a collision  (advisory)');
    }
    if (crowded) {
      console.log(`  CROWDING  step ${crowded.step}: the ink is ${Math.abs(crowded.breathing)}px into the section's `
        + `${crowded.breathingEdge} padding — inside the frame, so no channel tags it  (advisory)`);
      // WHAT IS IN THE BAND, because the number alone is ambiguous and moves with an
      // unrelated flag. The named anchor is excluded from the ink, so `divider numbered`
      // reports 168.1px of top crowding on its own and none under `--anchor 'h2::after'` —
      // the 168.1px IS the numeral you would have named. Saying which box sits there turns
      // a confusing number into a decision.
      if (summary.crowdedBand.length) {
        console.log(`              a positioned box sits in that band: ${summary.crowdedBand.join(', ')} — if that `
          + 'is a deliberate keep-out mark, name it with --anchor and the band is its own.');
      }
    }
    if (summary.anchorSubtree > 0) {
      console.log(`  SUBTREE   the anchor element and everything inside it (${summary.anchorSubtree} boxes) are out of `
        + 'the ink by construction — a mark\'s children ride with it. Naming a CONTAINER '
        + 'therefore deletes its contents from the measurement  (advisory)');
    }
    console.log(`  SWEEP     moved: ink height ${spreadRange('inkHeight').toFixed(1)}px · `
      + `ink width ${spreadRange('inkWidth').toFixed(1)}px · ink top ${spreadRange('inkTop').toFixed(1)}px`
      + `${withAnchor.length ? ` · anchor ${drift == null ? '—' : drift.toFixed(1)}px` : ''}`);
    console.log(`  OVERFLOW  ${firstOver ? `the probe first flags step ${firstOver.step}` : 'the probe flags no step'}`);
    if (FAMILY !== 'wide') {
      console.log(`\n  ⚠ the sweep renders --no-split so page N stays step N, and autosplit is a NO-OP at`
        + `\n    wide but ACTIVE at ${FAMILY} — so this run measures a slide shape the real ${FAMILY}`
        + '\n    render may never emit. The heading axis is unaffected (a heading is one element).');
    }
    if (summary.vacuous) {
      // AND SAY WHEN THE ADVICE WOULD NOT HELP. The heading really can grow — the `lines`
      // column in the same table showed 1 → 4 — while the ink does not move, because the
      // thing that grew is not in the ink. Telling the operator to raise `--max` there is
      // worse than silence: it converts a coverage hole into a confident misdiagnosis.
      const linesMoved = spreadRange('lines') > 0;
      console.log(`\n  ⚠ every step laid out in the same place — this axis is not moving the ink, `
        + `so the clean verdicts above are vacuous.${linesMoved
          ? '\n    But the `lines` column DID move, so the growing thing is outside the ink:'
            + '\n    clipped, or a box this walk could not place (see UNPLACED). Raising --max will not help.'
          : ' Raise --max, or sweep a different --axis.'}`);
      if (collision) {
        console.log('    The COLLISION above is still real — it was found on a single step, which a '
          + 'vacuous sweep can still show.');
      }
    }
  }

  // NAMING AN ANCHOR THAT NEVER RESOLVES IS A SETUP FAILURE, not a clean sweep. Every
  // verdict that matters is measured against it, so a run that found none reported "no
  // collision" for the same reason an unplugged alarm reports no fire — and the one-line
  // ANCHOR note above is easy to read past. Exit 2, with the other tools' meaning: the rig
  // did not run, as distinct from the 1 that means it found something.
  const failed = (drift != null && drift > MAX_DRIFT) || grew || !!collision;
  process.exitCode = failed && !ADVISORY ? 1 : 0;
}

main().catch((err) => {
  console.error(`check-jank: ${err.message}`);
  process.exit(2);
});
