/**
 * Unit: lib/plugins/chart-family/kinds/map/map.transform.js — kernel for the `map`
 * chart-family member, the one component on the `spatial` form.
 *
 * Section dispatch + chart-frame wrapping live in chart-family.dispatch.js (map is one
 * of CHART_LAYOUTS); this kernel produces the figure HTML. Tests here cover:
 *
 *   1. Name binding: full name / postal code / curated alias all resolve,
 *      case- and punctuation-insensitively.
 *   2. Unmatched reporting: names the basemap can't place are surfaced in a
 *      data-unmatched attribute + a muted legend row, never dropped.
 *   3. Choropleth: each region is classed into one of the nine --seq-N steps
 *      (equal intervals) and stamped data-ramp; a flat series pins to step 9.
 *   4. Highlight: each named region carries its --catN slot var-reference.
 *   5. Basemap integrity: the baked asset has 51 regions and a valid viewBox.
 */

const { tagsOf, innerOf } = require('../../helpers/svg-tags');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  parseMap,
  buildMap,
  pickVariant,
  pickBasemap,
  normName,
  BASEMAP,
  WORLD_BASEMAP,
  WORLD_ROBINSON_BASEMAP,
  RAMP_STEPS,
  rampClass,
} = require('../../../lib/plugins/chart-family/kinds/map/map.transform');
const {
  findUnknownMapRegions,
  nearestRegion,
  editDistance,
} = require('../../../lib/authoring/lint-core');
const { buildMapVocab } = require('../../../lib/authoring/lint');

// Build the rendered-<li> inner HTML the dispatcher hands the kernel. Each row
// is `<li>Name <code>value</code></li>`, matching Marp Core / emulator output.
function ul(rows) {
  return rows.map(([name, value]) =>
    `<li>${name}${value != null ? ` <code>${value}</code>` : ''}</li>`).join('');
}

describe('map kernel', () => {
  describe('parseMap — name binding', () => {
    test('resolves full names, postal codes, and curated aliases', () => {
      const m = parseMap(ul([['California', '4'], ['TX', '3'], ['Calif.', '9'], ['N.Y.', '2']]));
      // California + Calif. collapse to one CA row (last value wins); TX + NY resolve.
      const postals = m.matched.map((r) => r.ids[0]);
      assert.deepEqual(postals, ['CA', 'TX', 'NY']);
      assert.equal(m.matched.find((r) => r.ids[0] === 'CA').num, 9, 'duplicate region: last value wins');
      assert.equal(m.unmatched.length, 0);
    });

    test('is case- and whitespace-insensitive', () => {
      const m = parseMap(ul([['  new YORK ', '1'], ['washington', '2']]));
      assert.deepEqual(m.matched.map((r) => r.ids[0]), ['NY', 'WA']);
    });

    test('parses commas and units in the value', () => {
      const m = parseMap(ul([['California', '1,240 grants'], ['Texas', '$980']]));
      assert.equal(m.matched[0].num, 1240);
      assert.equal(m.matched[1].num, 980);
      assert.equal(m.matched[0].valueRaw, '1,240 grants');
    });

    test('returns null only when there are no list items', () => {
      assert.equal(parseMap(''), null);
      assert.ok(parseMap(ul([['Atlantis', '1']])), 'an all-unmatched list still returns a model');
    });
  });

  describe('parseMap — unmatched reporting', () => {
    test('collects names the basemap cannot place, never drops them', () => {
      const m = parseMap(ul([['California', '4'], ['Atlantis', '9'], ['Westeros', '1']]));
      assert.deepEqual(m.matched.map((r) => r.ids[0]), ['CA']);
      assert.deepEqual(m.unmatched.map((r) => r.name), ['Atlantis', 'Westeros']);
    });

    test('buildMap stamps data-unmatched on the figure and adds muted legend rows', () => {
      const m = parseMap(ul([['California', '4'], ['Atlantis', '9']]));
      const html = buildMap(m, 'choropleth');
      assert.match(html, /data-unmatched="Atlantis"/);
      // SVG-native key (2026-06-13-svg-native-legend.md): the unmatched row is a
      // hollow swatch (fill:transparent) with a "?" value, inside the diagram <svg>.
      const swatch = tagsOf(html).find((t) => (t.attrs.class || '').includes('chart-key-swatch') && t.attrs.fill === 'transparent');
      assert.ok(swatch, 'a hollow (fill:transparent) chart-key-swatch');
      const values = tagsOf(html, 'text').filter((t) => (t.attrs.class || '').includes('chart-key-value'));
      assert.ok(values.some((t) => innerOf(html, t) === '?'), 'a chart-key-value reads "?"');
    });

    test('no unmatched names → no data-unmatched attribute', () => {
      const html = buildMap(parseMap(ul([['California', '4']])), 'choropleth');
      assert.doesNotMatch(html, /data-unmatched/);
    });
  });

  describe('buildMap — choropleth (default)', () => {
    // The choropleth classes each value into one of the nine steps of the theme's sequential ramp (THEME 1.0 §4.1) and
    // stamps it as `data-ramp`; the stylesheet paints `--seq-N`. The kernel computes no color.
    const steps = (html, cls) => tagsOf(html).filter((t) => (t.attrs.class ?? '').endsWith(cls) && 'data-ramp' in t.attrs)
      .map((t) => +t.attrs['data-ramp']);

    test('classes each named region into a ramp step, equal intervals, the extremes on the ends', () => {
      const m = parseMap(ul([['California', '100'], ['Texas', '50'], ['Florida', '0']]));
      const html = buildMap(m, 'choropleth');
      const s = steps(html, 'map-region--on');
      assert.equal(s.length, 3);
      assert.equal(RAMP_STEPS, 9, 'nine steps, ColorBrewer\'s ceiling');
      assert.deepEqual([...s].sort((a, b) => a - b), [1, 5, 9], 'min → 1, the middle → 5, max → 9');
      // (The key's spine is a see-through wash of the accent, not a ramp color.)
      assert.doesNotMatch(html, /--mix|chart-ramp-hue|map-base\)/, 'the kernel mixes no ramp color');
    });

    // Every ninth of the range is one class: class k covers [lo + (k-1)/9·span, lo + k/9·span), and the max closes class 9.
    const assertEqualInterval = (cls) => {
      for (const [lo, hi] of [[0, 90], [-10, -1], [3, 4]]) {
        const span = hi - lo;
        for (let k = 1; k <= 9; k += 1) {
          for (const f of [0.001, 0.5, 0.999]) {
            const v = lo + ((k - 1 + f) / 9) * span;
            assert.equal(cls(v, lo, hi), k, `value ${v} in [${lo}, ${hi}] belongs to class ${k}`);
          }
        }
        assert.equal(cls(hi, lo, hi), 9, 'the maximum closes the last class');
      }
    };

    test('rampClass is equal-interval, monotone, closed at the top, and flat-safe', () => {
      for (let v = 0; v <= 90; v += 1) assert.ok(rampClass(v + 1, 0, 90) >= rampClass(v, 0, 90), `monotone at ${v}`);
      assert.equal(rampClass(0, 0, 90), 1);
      assert.equal(rampClass(9.99, 0, 90), 1);
      assert.equal(rampClass(10, 0, 90), 2, 'each class is a ninth of the range');
      assert.equal(rampClass(90, 0, 90), 9, 'the maximum lands in the last class, not past it');
      assert.equal(rampClass(5, 5, 5), 9, 'a flat series pins to the top, as the continuous ramp pinned to its ceiling');
      assert.equal(rampClass(Number.NaN, 0, 1), 9);
      assert.equal(rampClass(1e308, -1e308, 1e308), 9, 'a span that overflows to Infinity never yields NaN');
      assert.doesNotThrow(() => assertEqualInterval(rampClass));
    });

    test('failing arm: the equal-interval check rejects a skewed or non-monotone classing', () => {
      const quantile = (v, lo, hi) => (v - lo < (hi - lo) / 90 ? 1 : v - lo < (hi - lo) / 45 ? 5 : 9); // a skew-driven cut
      assert.throws(() => assertEqualInterval(quantile));
      assert.throws(() => assertEqualInterval((v, lo, hi) => 10 - rampClass(v, lo, hi)), 'a reversed classing fails');
    });

    test('the key swatch paints its region\'s step and carries the same data-ramp', () => {
      const m = parseMap(ul([['California', '100'], ['Texas', '50'], ['Florida', '0']]));
      const html = buildMap(m, 'choropleth');
      const sw = tagsOf(html, 'rect').filter((t) => (t.attrs.class ?? '').includes('chart-key-swatch') && 'data-ramp' in t.attrs);
      assert.equal(sw.length, 3);
      for (const t of sw) assert.equal(t.attrs.fill, `var(--seq-${t.attrs['data-ramp']})`, t.raw);
    });

    test('a flat series (all equal) pins to the top step', () => {
      const m = parseMap(ul([['California', '5'], ['Texas', '5']]));
      const html = buildMap(m, 'choropleth');
      assert.deepEqual(steps(html, 'map-region--on'), [9, 9], 'both regions carry data-ramp="9"');
    });

    test('draws every basemap region — named colored, the rest neutral', () => {
      const html = buildMap(parseMap(ul([['California', '4']])), 'choropleth');
      const total = (html.match(/class="map-region/g) || []).length;
      assert.equal(total, Object.keys(BASEMAP.regions).length, 'all 51 regions drawn');
      assert.equal((html.match(/map-region--on/g) || []).length, 1, 'one region filled');
    });
  });

  describe('buildMap — highlight', () => {
    test('each named region carries a --catN slot var-reference, rotating the six-hue cap', () => {
      const names = ['California', 'Texas', 'New York', 'Florida', 'Illinois', 'Ohio', 'Georgia'];
      const m = parseMap(ul(names.map((n, i) => [n, String(i)])));
      const html = buildMap(m, 'highlight');
      // Region <path>s emit in basemap order; the SVG-native key swatches
      // preserve authored order, so assert slot rotation off the swatch fills.
      // The swatch reads the family's BODY tier now — one token instead of the
      // 82% recipe retyped per call site, which is what let five of ten sites
      // drift onto var(--bg) and paint a key that did not match its own marks.
      // Split on the class, then read forward from the start of each chunk with
      // ONE anchored `[^>]*`. The obvious `class="…"[^>]*?fill="…"` form pairs a
      // lazy quantifier with a following literal the quantifier can also match,
      // which backtracks polynomially on a crafted string (CodeQL flagged it as
      // a high-severity ReDoS on library input). Anchoring makes it linear.
      const slots = html
        .split('class="chart-key-swatch"')
        .slice(1)
        .map((chunk) => /^[^>]*fill="var\(--chart-cat-(\d)-body\)/.exec(chunk))
        .filter(Boolean)
        .map((x) => +x[1]);
      assert.deepEqual(slots, [1, 2, 3, 4, 5, 6, 1], 'seventh region wraps back to slot 1');
    });
  });

  describe('pickVariant', () => {
    test('defaults to choropleth, opts into highlight on the token', () => {
      assert.equal(pickVariant(['map']), 'choropleth');
      assert.equal(pickVariant(['map', 'highlight']), 'highlight');
    });
    test('the data decides: numbers are a magnitude, labels or no values are a set', () => {
      const model = (vals) => ({ matched: vals.map((v) => ({ valueRaw: v })) });
      assert.equal(pickVariant(['map'], model(['48.2', '36.4', '9.6'])), 'choropleth');
      assert.equal(pickVariant(['map'], model(['$1.2M', '12%', '3k'])), 'choropleth');
      assert.equal(pickVariant(['map'], model(['East Africa', 'West Africa'])), 'highlight');
      assert.equal(pickVariant(['map'], model(['48.2', 'pilot'])), 'highlight', 'one label makes it a set');
      assert.equal(pickVariant(['map'], model(['', ''])), 'highlight', 'names alone are membership');
      assert.equal(pickVariant(['map', 'highlight'], model(['1', '2'])), 'highlight', 'the class still forces categories');
    });
    test('a category is a label: the same label is the same color, and bare names are one set', () => {
      const engine = require('../../../lib/engine');
      // One linear pass over the tags (svg-tags), then a fixed `--chart-cat-N-hue` read, not a
      // `class="…"[^>]*--region-hue:…` scrape (js/polynomial-redos, #1958 §3, §7).
      const hues = (md) =>
        tagsOf(engine.render(md).html)
          .filter((t) => (t.attrs.class || '').split(/\s+/).includes('map-region--hl'))
          .map((t) => (/--region-hue:var\(--chart-cat-(\d)-hue\)/.exec(t.raw) || [])[1])
          .filter(Boolean);
      const labeled = '---\nmarp: true\n---\n\n<!-- @meta{layout=map} -->\n\n## Where\n\n- Brazil `Latin America`\n- Peru `Latin America`\n- Kenya `East Africa`\n';
      const h = hues(labeled);
      assert.equal(new Set(h).size, 2, `two labels, two colors: ${h.join(',')}`);
      const bare = '---\nmarp: true\n---\n\n<!-- @meta{layout=map} -->\n\n## Where\n\n- Brazil\n- Peru\n- Kenya\n';
      assert.deepEqual([...new Set(hues(bare))], ['1'], 'a set of names is one color');
    });
    test('a labeled map renders category solids with no class at all, and lint calls `highlight` redundant', () => {
      const engine = require('../../../lib/engine');
      const { lintText } = require('../../../lib/authoring/lint');
      const md = '---\nmarp: true\n---\n\n<!-- @meta{layout=map} -->\n\n## Where\n\n- Kenya `East Africa`\n- India `South Asia`\n';
      assert.match(engine.render(md).html, /map-region--hl/);
      const hl = md.replace('@meta{layout=map}', '@meta{layout=map, class=highlight}');
      assert.ok(lintText(hl).some((f) => f.rule === 'map-highlight-implied'));
      assert.ok(!lintText(hl.replace('`East Africa`', '`1`').replace('`South Asia`', '`2`')).some((f) => f.rule === 'map-highlight-implied'));
    });
  });

  describe('normName', () => {
    test('lowercases, drops periods/apostrophes, collapses whitespace', () => {
      assert.equal(normName('  N.Y. '), 'ny');
      assert.equal(normName("Hawai'i"), 'hawaii');
      assert.equal(normName('New  York'), 'new york');
    });
  });

  describe('basemap asset integrity', () => {
    test('US ships 51 regions (50 states + DC), each with a path', () => {
      const ids = Object.keys(BASEMAP.regions);
      assert.equal(ids.length, 51);
      for (const id of ids) {
        assert.ok(BASEMAP.regions[id].d.startsWith('M'), `${id} has an SVG path`);
        assert.ok(BASEMAP.regions[id].name, `${id} has a name`);
      }
      assert.match(BASEMAP.viewBox, /^-?\d+ -?\d+ \d+ \d+$/);
      assert.equal(BASEMAP.id, 'us-states');
    });

    test('world ships ~175 countries with continents + dated blocs', () => {
      assert.equal(WORLD_BASEMAP.id, 'world');
      assert.equal(WORLD_BASEMAP.projection, 'equal-earth');
      assert.ok(Object.keys(WORLD_BASEMAP.regions).length > 150);
      // Six inhabited continents present as groups.
      const continents = Object.values(WORLD_BASEMAP.groups).filter((g) => g.kind === 'continent').map((g) => g.label).sort();
      assert.deepEqual(continents, ['Africa', 'Asia', 'Europe', 'North America', 'Oceania', 'South America']);
      // Dated blocs carry provenance.
      const eu = WORLD_BASEMAP.groups['european-union'];
      assert.equal(eu.kind, 'bloc');
      assert.ok(eu.asOf, 'a bloc records the year its membership is asserted');
      assert.ok(eu.members.length >= 24);
    });

    test('robinson variant mirrors the default world but reprojects', () => {
      assert.equal(WORLD_ROBINSON_BASEMAP.projection, 'robinson');
      // Same logical basemap — identical region + group sets…
      assert.deepEqual(
        Object.keys(WORLD_ROBINSON_BASEMAP.regions).sort(),
        Object.keys(WORLD_BASEMAP.regions).sort(),
      );
      assert.deepEqual(
        Object.keys(WORLD_ROBINSON_BASEMAP.groups).sort(),
        Object.keys(WORLD_BASEMAP.groups).sort(),
      );
      // …but reprojected path data (and viewBox) differ.
      assert.notEqual(WORLD_ROBINSON_BASEMAP.regions.US.d, WORLD_BASEMAP.regions.US.d);
    });

    test('robinson file is geometry only; the join gives every region the Equal Earth record', () => {
      // The file on disk holds one path per region and nothing the Equal Earth file
      // already carries: a full second copy cost ~9.9KB gz in the map chart kernel,
      // which the studio route budget watches (chartKernelGz, chartKernelsGz).
      const geo = require('../../../lib/plugins/chart-family/kinds/map/map.basemap.world-robinson.json');
      assert.equal(geo.aliases, undefined);
      assert.equal(geo.groups, undefined);
      assert.ok(Object.values(geo.regions).every((d) => typeof d === 'string' && d.startsWith('M')));
      // The joined basemap is WORLD_BASEMAP with Robinson's header and paths.
      assert.equal(WORLD_ROBINSON_BASEMAP.aliases, WORLD_BASEMAP.aliases);
      assert.equal(WORLD_ROBINSON_BASEMAP.groups, WORLD_BASEMAP.groups);
      assert.equal(WORLD_ROBINSON_BASEMAP.viewBox, geo.viewBox);
      assert.deepEqual(Object.keys(WORLD_ROBINSON_BASEMAP.regions), Object.keys(WORLD_BASEMAP.regions));
      for (const [id, r] of Object.entries(WORLD_ROBINSON_BASEMAP.regions)) {
        const { d, ...meta } = r;
        const { d: _ee, ...eeMeta } = WORLD_BASEMAP.regions[id];
        assert.deepEqual(meta, eeMeta, id);
        assert.equal(d, geo.regions[id], id);
      }
    });
  });

  // ── world basemap + grouping ──────────────────────────────────────────────
  describe('pickBasemap', () => {
    test('the world map is the default; us/usa selects US states', () => {
      assert.equal(pickBasemap(['map']).id, 'world');           // bare map → world
      assert.equal(pickBasemap(['map', 'world']).id, 'world');  // explicit, same
      assert.equal(pickBasemap(['map', 'us']).id, 'us-states');
      assert.equal(pickBasemap(['map', 'usa']).id, 'us-states');
    });

    test('robinson swaps in the Robinson world; default world is Equal Earth; us wins', () => {
      assert.equal(pickBasemap(['map']).projection, 'equal-earth');
      assert.equal(pickBasemap(['map', 'robinson']).projection, 'robinson');         // bare robinson → world robinson
      assert.equal(pickBasemap(['map', 'world', 'robinson']).projection, 'robinson');
      // us wins over a (world-only) robinson token, which is a no-op on US.
      assert.equal(pickBasemap(['map', 'us', 'robinson']).id, 'us-states');
    });
  });

  describe('world — country + alias + group resolution', () => {
    const wul = (rows) => rows.map(([n, v]) => `<li>${n}${v != null ? ` <code>${v}</code>` : ''}</li>`).join('');

    test('resolves country names, ISO codes, exonyms, and group names', () => {
      const m = parseMap(wul([['Brazil', '5'], ['BR', '4'], ['Burma', '3'], ['European Union', '9'], ['Atlantis', '1']]), WORLD_BASEMAP);
      // Brazil + BR collapse to one region row; Burma→Myanmar; EU is a group.
      const region = m.matched.filter((r) => r.kind === 'region');
      const group = m.matched.filter((r) => r.kind === 'group');
      assert.deepEqual(region.map((r) => r.ids[0]), ['BR', 'MM']);
      assert.equal(group.length, 1);
      assert.ok(group[0].ids.length >= 24, 'EU expands to its member set');
      assert.deepEqual(m.unmatched.map((r) => r.name), ['Atlantis']);
    });

    test('a group fills every member region', () => {
      const m = parseMap(wul([['Sub-Saharan Africa', '7']]), WORLD_BASEMAP);
      const html = buildMap(m, 'choropleth', ['map', 'world']);
      const filled = (html.match(/map-region--on/g) || []).length;
      assert.equal(filled, m.matched[0].ids.length, 'all SSA members shaded');
      assert.ok(filled > 30, 'Sub-Saharan Africa is dozens of countries');
    });

    test('grouped modifier clusters the legend by continent', () => {
      const m = parseMap(wul([['Brazil', '1'], ['Japan', '2'], ['European Union', '3']]), WORLD_BASEMAP);
      const html = buildMap(m, 'highlight', ['map', 'world', 'grouped']);
      const heads = tagsOf(html).filter((t) => (t.attrs.class ?? '').endsWith('chart-key-head'))
        .map((t) => html.slice(t.end)).filter((rest) => rest.startsWith('<tspan'))
        .map((rest) => { const sp = tagsOf(rest, 'tspan')[0]; return rest.slice(sp.end, rest.indexOf('<', sp.end)); }).filter(Boolean);
      assert.ok(heads.includes('South America') && heads.includes('Asia') && heads.includes('Groups'));
    });
  });

  // ── the deterministic "did you mean" (no LLM) ─────────────────────────────
  describe('findUnknownMapRegions — did you mean', () => {
    const vocab = buildMapVocab();

    test('flags an unresolved country with the nearest suggestion', () => {
      const deck = '<!-- @meta{layout=map, class=world} -->\n\n## x\n\n- Brasil `3`\n- United States `4`\n';
      const f = findUnknownMapRegions(deck, vocab);
      assert.equal(f.length, 1);
      assert.equal(f[0].rule, 'unknown-map-region');
      assert.ok(f[0].message.includes('Brasil') && f[0].message.includes("did you mean 'Brazil'"), f[0].message);
    });

    test('resolves valid names, codes, aliases, and groups silently', () => {
      const deck = '<!-- @meta{layout=map, class=world} -->\n\n## x\n\n- Brazil `1`\n- BR `2`\n- Burma `3`\n- European Union `4`\n';
      assert.equal(findUnknownMapRegions(deck, vocab).length, 0);
    });

    test('uses the basemap the slide selects (world default, us opt-in)', () => {
      // Bare `map` is a world map: a misspelled country resolves against world.
      const world = '<!-- @meta{layout=map} -->\n\n## x\n\n- Brazl `1`\n';
      const fw = findUnknownMapRegions(world, vocab);
      assert.equal(fw.length, 1);
      assert.match(fw[0].message, /country the world basemap/);
      assert.match(fw[0].message, /Brazil/);
      // `map us` selects the US states: a misspelled state resolves against US.
      const us = '<!-- @meta{layout=map, class=us} -->\n\n## x\n\n- Califrnia `1`\n';
      const fu = findUnknownMapRegions(us, vocab);
      assert.equal(fu.length, 1);
      assert.match(fu[0].message, /state the us basemap/);
      assert.match(fu[0].message, /California/);
    });

    test('an unrecognizable name gets flagged without a bogus suggestion', () => {
      const deck = '<!-- @meta{layout=map, class=world} -->\n\n## x\n\n- Wakanda `9`\n';
      const f = findUnknownMapRegions(deck, vocab);
      assert.equal(f.length, 1);
      assert.doesNotMatch(f[0].message, /did you mean/);
    });

    test('non-map slides are never touched', () => {
      assert.equal(findUnknownMapRegions('<!-- @meta{layout=list} -->\n\n- Brasil\n', vocab).length, 0);
    });

    test('nested per-region detail bullets are NOT linted as regions', () => {
      // The mark-detail feature lets a region carry an indented sublist; those
      // bullets are prose, not country names, and must not trip the linter.
      const deck = '<!-- @meta{layout=map, class=world} -->\n\n## x\n\n' +
        '- Kenya `4.2`\n' +
        '  - Anchor market, 3 hubs\n' +
        '  - Up 28% YoY\n' +
        '- Brazil `2.2`\n';
      assert.equal(findUnknownMapRegions(deck, vocab).length, 0);
    });

    test('a genuinely wrong top-level region is still caught alongside detail', () => {
      const deck = '<!-- @meta{layout=map, class=world} -->\n\n## x\n\n' +
        '- Wakanda `9`\n' +
        '  - fictional nation\n';
      const f = findUnknownMapRegions(deck, vocab);
      assert.equal(f.length, 1);
      assert.match(f[0].message, /Wakanda/);
    });
  });

  describe('editDistance + nearestRegion', () => {
    test('bounded edit distance', () => {
      assert.equal(editDistance('kitten', 'sitting', 5), 3);
      assert.equal(editDistance('abc', 'xyz', 1), 2, 'bails past max');
    });
    test('nearest only suggests a genuinely close name', () => {
      assert.equal(nearestRegion('Brazil', ['Brazil', 'Bolivia']), 'Brazil');
      assert.equal(nearestRegion('Zorptania', ['Brazil', 'Japan', 'Kenya']), null);
    });
  });

  describe('per-region detail (interactive reveal substrate)', () => {
    // A row may carry an optional nested sublist — captured as present-mode
    // detail (inert <template> + speaker-note), byte-identical export.
    const withDetail =
      '<li>California <code>4.2</code><ul><li>West coast</li><li>Tech hub <code>hi</code></li></ul></li>' +
      '<li>Texas <code>3.1</code></li>';

    test('a plain map emits no detail payload and no note', () => {
      const html = buildMap(parseMap(ul([['California', '4.2'], ['Texas', '3.1']]), BASEMAP), 'choropleth', ['us']);
      assert.doesNotMatch(html, /chart-details/);
      assert.doesNotMatch(html, /<!--/);
    });

    test('the region path carries data-mark and an inert template by index', () => {
      const html = buildMap(parseMap(withDetail, BASEMAP), 'choropleth', ['us']);
      const region = tagsOf(html, 'path').find((t) => (t.attrs.class || '').startsWith('map-region') && t.attrs['data-mark'] === '0');
      assert.ok(region, 'the region path carries data-mark="0"');
      assert.match(html, /<template class="chart-detail" data-mark="0">/);
      assert.equal((html.match(/class="chart-detail"/g) || []).length, 1);
    });

    test('the same detail folds into a speaker note (`@note{…}`)', () => {
      const html = buildMap(parseMap(withDetail, BASEMAP), 'choropleth', ['us']);
      assert.match(html, /<!-- @note\{California \(4\.2\): West coast · Tech hub hi\} -->/);
    });
  });
});
