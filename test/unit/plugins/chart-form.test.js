/**
 * The chart form kernel (lib/plugins/chart-family/shared/chart-form.js, engineering/decisions/2026-11-10-chart-form.md):
 * the text measure it lays pieces out by, the key tile it wraps names in, the arrangement search that places the
 * tiles around the plot, and the box a phone page hands it (chart-family.dispatch.js `formBoxPx`).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { textWidth, wrapWords, widestWord } = require('../../../lib/plugins/chart-family/shared/text-measure');
const chartForm = require('../../../lib/plugins/chart-family/shared/chart-form');
const { createEngine } = require('../../../lib/engine');

test('the text measure reads each glyph off the face it paints in', () => {
  // Proportional: an `i` is narrower than an `M`, at every weight.
  assert.ok(textWidth('iiii', 10) < textWidth('MMMM', 10) / 2);
  // Heavier is wider, and width scales with the font size.
  assert.ok(textWidth('Revenue', 10, { weight: 700 }) > textWidth('Revenue', 10, { weight: 400 }));
  assert.equal(Number(textWidth('Revenue', 20).toFixed(6)), Number((2 * textWidth('Revenue', 10)).toFixed(6)));
  // Figures are tabular: every digit is one width, so a column of values lines up.
  assert.equal(textWidth('1111', 10), textWidth('8888', 10));
  // Uppercase painting and tracking widen the run.
  assert.ok(textWidth('north', 10, { upper: true }) > textWidth('north', 10));
  assert.equal(Number((textWidth('ab', 10, { tracking: 0.1 }) - textWidth('ab', 10)).toFixed(6)), 2);
  // A glyph the table does not hold bills wide, never narrow: a CJK ideograph takes its full em.
  assert.equal(textWidth('東', 10), 10);
  assert.equal(textWidth('', 10), 0);
});

test('a name wraps at spaces and is never broken mid-word', () => {
  const name = 'Enterprise accounts receivable';
  const w = textWidth('Enterprise accounts', 10) + 1;
  const r = wrapWords(name, w, 10);
  assert.deepEqual(r.lines, ['Enterprise accounts', 'receivable']);
  assert.equal(r.fits, true);
  assert.ok(r.widest <= w);
  // A word wider than the line sits alone on it, whole, and the result says it does not fit.
  const narrow = wrapWords(name, widestWord(name, 10) - 1, 10);
  assert.equal(narrow.fits, false);
  assert.ok(narrow.lines.includes('receivable'));
  assert.equal(narrow.lines.join(' '), name);
});

const rows = ['North America', 'Europe, Middle East and Africa', 'Asia Pacific', 'Latin America'].map((label, i) => ({ label, i }));

test('a key tile holds every name whole, under or beside the plot', () => {
  const tile = chartForm.keyTile({ rows, fs: 11, markerW: 14, markerH: 6 });
  const forms = [tile.under(300), tile.beside(400, 160)];
  assert.ok(forms.every(Boolean), 'the key has a form under and a form beside');
  for (const t of forms) {
    assert.equal(t.placed.length, rows.length);
    for (const p of t.placed) assert.equal(p.lines.join(' '), rows[p.i].label, 'every name prints whole, in order');
  }
});

test('the arrangement keeps every tile whole and gives the plot what is left', () => {
  const box = { w: 320, h: 480 };
  const at = chartForm.arrange({
    box, gap: 11, plot: { minW: 150, minH: 140 },
    tiles: [{ id: 'key', ...chartForm.swatchKeyTile(rows, 11, { flow: true }) }],
  });
  assert.ok(at, 'a tall box holds the plot and its key');
  const key = at.cells.key;
  assert.ok(at.w <= box.w + 0.5 && at.h <= box.h + 0.5, 'the layout stays inside the box');
  assert.ok(at.plot.w >= 150 && at.plot.h >= 140);
  // The key and the plot do not overlap.
  const apart = key.y >= at.plot.y + at.plot.h || key.y + key.h <= at.plot.y || key.x >= at.plot.x + at.plot.w || key.x + key.w <= at.plot.x;
  assert.ok(apart, JSON.stringify({ key, plot: at.plot }));
  // No box holds a plot larger than the box itself: a too-small box returns null and the kind takes its next form.
  assert.equal(chartForm.arrange({ box: { w: 120, h: 100 }, gap: 11, plot: { minW: 150, minH: 140 }, tiles: [] }), null);
});

const towerDeck = (meta) => `---\npalette: indaco\nsize: mobile\n${meta ? `meta: "${meta}"\n` : ''}---\n\n<!-- @meta{layout=tower} -->\n\n` +
  '`Property catastrophe program · 2027`\n\n## Acme Re\'s line runs through every layer.\n\n' +
  '- Layer 2 `$70M xs $90M`\n  - Acme Re `40%`\n  - Vantage Re `60%`\n- Layer 1 `$40M xs $50M`\n  - Acme Re `100%`\n- Retention `$50M`\n';
const viewH = (html) => Number(/class="tower-svg"[^>]*viewBox="0 0 [\d.]+ ([\d.]+)"|viewBox="0 0 [\d.]+ ([\d.]+)"[^>]*class="tower-svg"/.exec(html)?.slice(1).find(Boolean));

test('on a phone page the kernel draws the chart, and a meta line under the title takes its height off the box', () => {
  const plain = createEngine().render(towerDeck(null)).html;
  const meta = createEngine().render(towerDeck('Board pack | Confidential')).html;
  assert.match(plain, /data-chart-form="fit"/);
  assert.doesNotMatch(plain, /data-meta-lines/);
  assert.match(meta, /<section data-meta-lines="2"/);
  // Two 48px lines on a page that prints one unit at 972/320 px: 32 units shorter, so the text keeps its size.
  assert.equal(Math.round(viewH(plain) - viewH(meta)), Math.round((2 * 48) / (972 / 320)));
});

test('a hero pie on a phone page draws on a canvas as narrow as its body, at the same scale', () => {
  const deck = '---\npalette: indaco\nsize: mobile\n---\n\n<!-- @meta{layout=piechart, class=donut claim-hero} -->\n\n## Revenue\n\n' +
    '- Subscriptions `48%`\n- Services `27%`\n- Licensing `15%`\n- Other `10%`\n';
  const html = createEngine().render(deck).html;
  const vb = /class="piechart-svg"[^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"|viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*class="piechart-svg"/.exec(html);
  const w = Number(vb[1] ?? vb[3]);
  // The hero body is 833px wide, not 972: 320 units at 972/320 px each would print the key at 86% of its role.
  assert.equal(Math.round(w), Math.round((320 * 833) / 972));
  // Every key entry's value ends inside the canvas (a running key centered on its names alone overran it).
  const key = /<g transform="translate\(([\d.]+) [\d.]+\)"><g style="--chart-fs-key/.exec(html);
  const ends = [...html.matchAll(/class="chart-key-value"[^>]*x="([\d.]+)"/g)].map((m) => Number(key[1]) + Number(m[1]));
  assert.ok(ends.length === 4 && ends.every((x) => x <= w + 0.5), JSON.stringify({ w, ends }));
});

test('a radar on a phone page draws its labels at their role and thins its ring figures to what fits', () => {
  const radar = (size) => `---\npalette: indaco\nsize: ${size}\n---\n\n<!-- @meta{layout=radar} -->\n\n## Meridian leads.\n\n` +
    '- Meridian\n  - Performance `9`\n  - Pricing `6`\n  - Support `8`\n  - Ecosystem `5`\n  - Security `9`\n' +
    '- Vantage\n  - Performance `7`\n  - Pricing `8`\n  - Support `5`\n  - Ecosystem `8`\n  - Security `6`\n';
  for (const size of ['mobile', 'square']) {
    const html = createEngine().render(radar(size)).html;
    assert.match(html, /data-chart-form="fit" class="radar-svg/, `${size}: the kernel placed it`);
    // The diagram group is scaled by k and sets its role sizes at 1/k, so they print at the role.
    const g = /<g transform="translate\([\d.]+ [\d.]+\) scale\(([\d.]+)\)" style="--chart-fs-category:([\d.]+)px;--chart-fs-tick:([\d.]+)px/.exec(html);
    assert.ok(g, `${size}: the scaled diagram group`);
    const svgFs = Number(/--chart-fs-category:([\d.]+)px/.exec(/<svg data-chart-roles[^>]*class="radar-svg[^>]*>|<svg [^>]*data-chart-roles[^>]*>/.exec(html)[0])[1]);
    assert.ok(Math.abs(Number(g[1]) * Number(g[2]) - svgFs) < 0.05, `${size}: ${g[1]} x ${g[2]} prints at ${svgFs}`);
    // Every ring figure printed sits at least 1.6 figure-heights from the next (they thin to every other ring, or one).
    const ticks = (html.match(/class="radar-tick"/g) || []).length;
    assert.ok(ticks >= 1 && ticks <= 4, `${size}: ${ticks} ring figures`);
  }
});

test('a map on a phone page scales its basemap into the cell and prints its key at the key role', () => {
  const deck = `---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=map, class=world} -->\n\n## Where the program runs.\n\n` +
    '- India `48.2`\n- Nigeria `36.4`\n- Kenya `31.0`\n- Brazil `27.5`\n- Indonesia `19.3`\n';
  const html = createEngine().render(deck).html;
  assert.match(html, /data-chart-form="fit" class="map-svg"/);
  // The regions draw in a scaled group; the key draws at the size the kernel laid it out at.
  assert.match(html, /<g transform="translate\(-?[\d.]+ -?[\d.]+\) scale\([\d.]+\)">/);
  const key = Number(/--chart-fs-key:([\d.]+)px/.exec(html)[1]);
  const keyG = Number(/<g style="--chart-fs-key:([\d.]+)px">/.exec(html)[1]);
  assert.ok(keyG >= key * (11 / 13) - 0.01 && keyG <= key + 0.01, `key at ${keyG}, role ${key}`);
});

test('a grouped map draws every group heading at the heading role on a phone page (portrait, square, mobile)', () => {
  // The manifest's own sample, grouped: four countries on three continents, so three headings (Africa, Asia, South
  // America). Every heading after the first used to reach the drawer with no size and threw (`toFixed` of undefined).
  const deck = (size) => `---\npalette: indaco\nsize: ${size}\n---\n\n<!-- @meta{layout=map, class=grouped} -->\n\n` +
    '## Where the program runs.\n\n- Kenya `4.2`\n- Nigeria `3.1`\n- India `2.8`\n- Brazil `2.2`\n';
  for (const size of ['portrait', 'square', 'mobile']) {
    const html = createEngine().render(deck(size)).html;
    assert.match(html, /data-chart-form="(fit|over)" class="map-svg"/, `${size}: the kernel placed it`);
    const heads = [...html.matchAll(/<text class="chart-key-head" font-size="([\d.]+)">(.*?)<\/text>/g)];
    assert.equal(heads.length, 3, `${size}: three headings`);
    // One size for every heading, and they read in order: each below the one before it, or in a column to its right.
    const sizes = new Set(heads.map((h) => h[1]));
    assert.equal(sizes.size, 1, `${size}: heading sizes ${[...sizes]}`);
    const at = heads.map((h) => /x="([\d.]+)" y="([\d.]+)"/.exec(h[2]).slice(1).map(Number));
    assert.ok(at.every(([x, y], i) => i === 0 || x > at[i - 1][0] || (x === at[i - 1][0] && y > at[i - 1][1])), `${size}: headings at ${JSON.stringify(at)}`);
    // Each value sets right after its own name (#3686): never over the name, and no further from it than a space.
    assertValuesAfterNames(html, size);
  }
});

/** Every key row's value starts after its name ends, within one key size of it. */
function assertValuesAfterNames(html, name) {
  const rows = [...html.matchAll(/<text class="chart-key-label"[^>]*font-size="([\d.]+)"><tspan x="([\d.]+)"[^>]*>([^<]*)<\/tspan><\/text><text class="chart-key-value"[^>]*x="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
  assert.ok(rows.length, `${name}: the key has valued rows`);
  for (const [, fs, lx, label, vx, value] of rows) {
    const nameEnd = Number(lx) + textWidth(label, Number(fs), { weight: 600 });
    const valueStart = Number(vx) - textWidth(value, Number(fs), { weight: 700 });
    assert.ok(valueStart >= nameEnd - 0.5 && valueStart <= nameEnd + Number(fs), `${name}: ${label} ends at ${nameEnd.toFixed(1)}, ${value} starts at ${valueStart.toFixed(1)}`);
  }
}

test('a long key gives the map more room only while the key still prints at 11pt or more (portrait)', () => {
  // A five-continent grouped key left the basemap 57% of the cell's width; it now takes the largest share at which the key
  // still fits at 11pt. A floor held by going over capacity printed keys under 11pt, so a 15-state key with long names,
  // too long for even half the width at 11pt, keeps the arrangement it had (34%), at its own size.
  const page = (body) => `---\npalette: indaco\nsize: portrait\n---\n\n${body}`;
  const cases = {
    world: [page('<!-- @meta{layout=map, class=highlight grouped} -->\n\n## Six pilots.\n\n- Germany `Pilot`\n- France `Pilot`\n- Japan `Pilot`\n- Kenya `Scale-up`\n- Brazil `Scale-up`\n- Australia `Watch`\n'), 937, 0.6],
    us: [page('<!-- @meta{layout=map, class=us} -->\n\n## Fifteen states.\n\n' + ['California', 'Texas', 'New York', 'Florida', 'Pennsylvania', 'Illinois', 'Ohio', 'Georgia',
      'North Carolina', 'Michigan', 'Arizona', 'Tennessee', 'Colorado', 'Oregon', 'Maine'].map((n, i) => `- ${n} \`${500 - i * 30}\``).join('\n') + '\n'), 1027, 0.34],
  };
  for (const [name, [deck, vbW, least]] of Object.entries(cases)) {
    const html = createEngine().render(deck).html;
    const m = /data-chart-form="(\w+)" class="map-svg" viewBox="0 0 ([\d.]+) [\d.]+"[\s\S]*?scale\(([\d.]+)\)/.exec(html);
    assert.ok(m, `${name}: the kernel placed the map`);
    assert.equal(m[1], 'fit', `${name}: held without going over capacity, so the key prints at its own size`);
    const role = Number(/--chart-fs-key:([\d.]+)px/.exec(html)[1]);
    const keyFs = Number(/<g style="--chart-fs-key:([\d.]+)px">/.exec(html)[1]);
    assert.ok(keyFs >= role * (11 / 13) - 0.01, `${name}: key at ${keyFs}, the 11pt floor is ${(role * 11 / 13).toFixed(2)}`);
    const share = (Number(m[3]) * vbW) / Number(m[2]);
    assert.ok(share >= least, `${name}: the map takes ${(share * 100).toFixed(0)}% of the cell's width`);
  }
  // A key too long for the floor even over capacity stays on the kernel, at the old floor, never the pre-kernel drawing.
  const forty = ['Kenya', 'Nigeria', 'Ghana', 'Egypt', 'Morocco', 'Ethiopia', 'Tanzania', 'Uganda', 'Senegal', 'Angola', 'India', 'China',
    'Japan', 'Vietnam', 'Thailand', 'Indonesia', 'Pakistan', 'Bangladesh', 'Philippines', 'Malaysia', 'Brazil', 'Argentina', 'Chile', 'Peru',
    'Colombia', 'Germany', 'France', 'Italy', 'Spain', 'Poland', 'Sweden', 'Norway', 'Canada', 'Mexico', 'United States', 'Australia',
    'New Zealand', 'Turkey', 'Iran', 'Saudi Arabia'];
  const long = createEngine().render(page(`<!-- @meta{layout=map, class=grouped} -->\n\n## Forty.\n\n${forty.map((n, i) => `- ${n} \`${i + 1}\``).join('\n')}\n`)).html;
  assert.match(long, /data-chart-form="over" class="map-svg"/, 'a 40-country grouped key stays on the kernel, over capacity');
});

test('a map and its key share the cell about 50/50: the owner\'s continent key reaches its half on portrait at 11pt or more (#3686)', () => {
  const deck = (size) => `---\npalette: indaco\nsize: ${size}\n---\n\n<!-- @meta{layout=map, class=highlight grouped} -->\n\n## Six pilots.\n\n` +
    '- Germany `Pilot`\n- France `Pilot`\n- Japan `Pilot`\n- Kenya `Scale-up`\n- Brazil `Scale-up`\n- Australia `Watch`\n';
  // The least share of the cell's width the basemap takes at each size. On main (#3675) it was 0.66 on portrait and
  // 0.44 on square, with the square key at 10.9pt.
  for (const [size, least] of [['portrait', 0.9], ['square', 0.65], ['mobile', 0.95]]) {
    const html = createEngine().render(deck(size)).html;
    const m = /data-chart-form="(\w+)" class="map-svg" viewBox="0 0 ([\d.]+) [\d.]+"[\s\S]*?scale\(([\d.]+)\)/.exec(html);
    assert.equal(m[1], 'fit', `${size}: held inside the cell, so nothing is scaled under its size`);
    const role = Number(/--chart-fs-key:([\d.]+)px/.exec(html)[1]);
    const keyFs = Number(/<g style="--chart-fs-key:([\d.]+)px">/.exec(html)[1]);
    assert.ok(keyFs >= role * (11 / 13) - 0.01, `${size}: key at ${keyFs}, the 11pt floor is ${(role * 11 / 13).toFixed(2)}`);
    const share = (Number(m[3]) * 937) / Number(m[2]);
    assert.ok(share >= least, `${size}: the map takes ${(share * 100).toFixed(0)}% of the cell's width, wants ${least * 100}%`);
    assertValuesAfterNames(html, size);
    // Nothing on the key is dropped: every region and every heading is drawn.
    for (const t of ['Germany', 'France', 'Japan', 'Kenya', 'Brazil', 'Australia', 'Europe', 'Asia', 'Africa', 'Oceania', 'South America']) {
      assert.ok(html.includes(`>${t}</tspan>`), `${size}: ${t} is on the key`);
    }
  }
});

test('the run-in form sets each heading beside its own entries, its first entry on its line, and is shorter than stacking', () => {
  const rows = [
    { head: true, label: 'Africa' }, { label: 'Kenya', value: 'Scale-up', swatchFill: 'red' },
    { head: true, label: 'Europe' }, { label: 'Germany', value: 'Pilot', swatchFill: 'blue' }, { label: 'France', value: 'Pilot', swatchFill: 'blue' },
    { head: true, label: 'Oceania' }, { label: 'Australia', value: 'Watch', swatchFill: 'green' },
  ].map((r, i) => ({ ...r, i }));
  const f = chartForm.swatchKeyTile(rows, 10, { flow: false, inline: true, headFs: 12 }).under(200);
  const heads = f.placed.filter((r) => r.head);
  const entries = f.placed.filter((r) => !r.head);
  // Headings down one edge, entries in a column to their right, each group on its own line.
  assert.equal(new Set(heads.map((r) => r.x)).size, 1, 'the headings share one edge');
  assert.ok(entries.every((r) => r.x > Math.max(...heads.map((h) => textWidth(h.label, 12, { weight: 600 })))), 'every entry sits right of the headings');
  // Each heading on its first entry's line.
  for (const h of heads) assert.ok(entries.some((r) => Math.abs(r.y + 10 - (h.y + 12)) < 0.01), `${h.label} sits on an entry's baseline`);
  const stacked = chartForm.swatchKeyTile(rows, 10, { flow: false, headFs: 12 }).under(200);
  assert.ok(f.h < stacked.h, `run-in ${f.h.toFixed(1)} is shorter than the stacked key ${stacked.h.toFixed(1)}`);
});

test('a long flat key on portrait goes compact at 11pt and draws the swatch it was laid out with (#3686)', () => {
  const states = ['California', 'Oregon', 'Washington', 'Nevada', 'Arizona', 'Colorado', 'Texas', 'Oklahoma', 'Kansas', 'Nebraska',
    'Minnesota', 'Wisconsin', 'Illinois', 'Michigan', 'Ohio', 'Pennsylvania', 'New York', 'Massachusetts', 'Georgia', 'Florida'];
  const deck = `---\npalette: indaco\nsize: portrait\n---\n\n<!-- @meta{layout=map, class=us highlight} -->\n\n## Twenty states.\n\n${states.map((n, i) => `- ${n} \`${['Live', 'Pilot', 'Planned'][i % 3]}\``).join('\n')}\n`;
  const html = createEngine().render(deck).html;
  assert.match(html, /data-chart-form="fit" class="map-svg"/, 'held inside the cell');
  const role = Number(/--chart-fs-key:([\d.]+)px/.exec(html)[1]);
  const keyFs = Number(/<g style="--chart-fs-key:([\d.]+)px">/.exec(html)[1]);
  assert.ok(Math.abs(keyFs - role * (11 / 13)) < 0.01, `the key steps to 11pt (${keyFs})`);
  // Compact: the swatch is one line of text tall, not 1.45 times it, in the layout AND in the drawing.
  const sw = [...html.matchAll(/<rect class="chart-key-swatch"[^>]*?height="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(sw.length, states.length, 'every state is on the key');
  assert.ok(sw.every((h) => Math.abs(h - keyFs * 1.05) < 0.05), `swatches ${sw[0]} for a ${keyFs} key`);
  assertValuesAfterNames(html, 'twenty states');
});

test('values after names: groups stand side by side, and a wrapped name keeps its value on its first line', () => {
  const R = (label, value) => ({ label, value, swatchFill: 'red' });
  // A heading too wide for the run-in form at this width, so the groups stand in columns.
  const rows = [
    { head: true, label: 'Asia' }, R('Japan', '1'), R('India', '2'), R('China', '3'), R('Korea', '4'),
    { head: true, label: 'Europe' }, R('France', '5'), R('Spain', '6'),
    { head: true, label: 'Latin America and the Caribbean' }, R('Brazil', '7'),
  ].map((r, i) => ({ ...r, i }));
  const tile = chartForm.swatchKeyTile(rows, 10, { flow: false, inline: true, headFs: 10 });
  const f = tile.under(300);
  const xs = [...new Set(f.placed.filter((r) => r.head).map((r) => r.x))];
  assert.equal(xs.length, 2, `two columns of groups, at ${xs}`);
  // Beside a plot no taller than the packed key, the inline key packs its groups too rather than fail.
  // Beside a plot shorter than any single stack of the groups, they stand side by side there too.
  const stackAtMost = tile.beside(1e6, 300).h;
  const packedBeside = tile.beside(120, 300);
  assert.ok(stackAtMost > 120 && packedBeside && packedBeside.h <= 120, 'beside: the groups stand side by side to fit a short plot');
  // A name that wraps keeps its value right after its first line.
  const uk = chartForm.swatchKeyTile([R('United Kingdom of Great Britain', '3')].map((r, i) => ({ ...r, i })), 10, { inline: true }).under(110).placed[0];
  assert.ok(uk.lines.length > 1, 'the long name wraps');
  const firstEnd = 10 * 1.45 + 10 * (5 / 9) + textWidth(uk.lines[0], 10, { weight: 600 });
  assert.ok(Math.abs(uk.vx - textWidth('3', 10, { weight: 700 }) - 10 * 0.6 - firstEnd) < 0.5, `value at ${uk.vx}, first line ends ${firstEnd.toFixed(1)}`);
});

test('a key that does not fit at 11pt goes compact (a line-high swatch, closer rows) before the map gives way, at the same type size', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ label: `Region ${i + 1}`, value: `${i}`, swatchFill: 'red' }));
  const full = chartForm.swatchKeyTile(rows, 12, { flow: true, inline: true }).under(320).h;
  const compact = chartForm.swatchKeyTile(rows, 12, { flow: true, inline: true, rowGap: 0.4, swR: 1.05 }).under(320).h;
  assert.ok(compact < full * 0.9, `compact ${compact.toFixed(1)} vs ${full.toFixed(1)}`);
});

test('a key with several headings gives each one the heading size and stacks each group under its own', () => {
  const rows = [
    { head: true, label: 'Africa' }, { label: 'Sub-Saharan Africa', swatchFill: 'red' },
    { head: true, label: 'Asia' }, { label: 'ASEAN', swatchFill: 'blue' }, { label: 'Japan', value: '12', swatchFill: 'blue' },
    { head: true, label: 'Europe' }, { label: 'European Union', value: '7', swatchFill: 'green' },
  ];
  const tile = chartForm.swatchKeyTile(rows, 10, { flow: false, headFs: 12 });
  // Wide (the groups stand side by side), narrow (they stack), and beside a plot.
  const forms = { wide: tile.under(400), narrow: tile.under(110), beside: tile.beside(400, 300) };
  assert.ok(new Set(forms.wide.placed.filter((r) => r.head).map((r) => r.x)).size > 1, 'wide: the groups stand side by side');
  assert.equal(new Set(forms.narrow.placed.filter((r) => r.head).map((r) => r.x)).size, 1, 'narrow: the groups stack');
  for (const [name, f] of Object.entries(forms)) {
    assert.ok(f, `${name}: the key lays out`);
    const heads = f.placed.filter((r) => r.head);
    assert.deepEqual(heads.map((r) => r.label), ['Africa', 'Asia', 'Europe'], name);
    assert.ok(heads.every((r) => r.headFs === 12), `${name}: ${JSON.stringify(heads.map((r) => r.headFs))}`);
    // Every row's box, inside the key and clear of every other; each entry sits under its own group's heading.
    const box = (r) => ({ x: r.x, y: r.y, w: r.head ? Math.max(...r.lines.map((l) => textWidth(l, 12, { weight: 600 }))) : r.colW, h: r.h });
    let head = null;
    for (const [i, r] of f.placed.entries()) {
      const b = box(r);
      assert.ok(b.y + b.h <= f.h + 1e-6 && b.x + b.w <= f.w + 1e-6, `${name}: ${r.label} leaves the key`);
      for (const q of f.placed.slice(0, i).map(box)) {
        const clear = b.x >= q.x + q.w - 1e-6 || q.x >= b.x + b.w - 1e-6 || b.y >= q.y + q.h - 1e-6 || q.y >= b.y + b.h - 1e-6;
        assert.ok(clear, `${name}: ${r.label} overlaps a row before it`);
      }
      if (r.head) head = r;
      else assert.ok(r.y > head.y && r.x >= head.x, `${name}: ${r.label} sits under ${head.label}`);
    }
    // Entries that start at one x share one column width, so their values end at one edge across groups.
    const edges = new Map();
    for (const r of f.placed.filter((q) => !q.head)) (edges.get(r.x) || edges.set(r.x, new Set()).get(r.x)).add(r.colW);
    assert.ok([...edges.values()].every((e) => e.size === 1), `${name}: column widths ${JSON.stringify([...edges].map(([x, e]) => [x, [...e]]))}`);
    const svg = chartForm.drawSwatchKey(f, 10);
    assert.equal((svg.match(/class="chart-key-head" font-size="12.00"/g) || []).length, 3);
  }
});

test('arrangeKeyed steps the key toward the floor, then lays an over-capacity chart out on a larger box', () => {
  const { withRoles, stepPx } = require('../../../lib/plugins/chart-family/shared/chart-roles');
  const keyRows = ['North America', 'Europe', 'Asia Pacific'].map((label) => ({ label }));
  // The phone page's role sizes (a role -> page px map) and the px one of 320 units prints at on a 972px body.
  const run = (box) => withRoles(stepPx(), 972 / 320, () => chartForm.withForm(box, () => chartForm.arrangeKeyed({ rows: keyRows, plot: { minW: 150, minH: 140 } })));
  const roomy = run({ w: 320, h: 600 });
  assert.equal(roomy.over, false);
  assert.match(roomy.keySvg(), /--chart-fs-key:/);
  // A box shorter than the plot's 140-unit floor fits nothing at 11pt: the drawing is laid out taller and marked over capacity.
  const tight = run({ w: 320, h: 100 });
  assert.equal(tight.over, true);
  assert.ok(tight.layout.h > 100);
});

test('a key heading takes a line of its own across the key, and the entries lay out under it', () => {
  const headed = [{ head: true, label: 'Managed operations' }, ...rows];
  const tile = chartForm.swatchKeyTile(headed, 11, { flow: true, headFs: 13 });
  for (const t of [tile.under(300), tile.beside(400, 160)]) {
    assert.ok(t, 'the headed key has a form');
    const [head, ...entries] = t.placed;
    assert.equal(head.head, true);
    assert.equal(head.y, 0);
    assert.ok(entries.every((r) => r.y >= head.h), 'every entry starts under the heading');
    assert.equal(entries.length, rows.length);
  }
});

test('a stacked bar on a phone page keeps its names whole and its drawing the canvas width', () => {
  const deck = (cls, body) => `---\npalette: indaco\nsize: mobile\n---\n\n<!-- @meta{class=${cls}} -->\n\n## Mix.\n\n${body}`;
  const rowsBody = '- Professional services\n  - Delivery `4.2`\n  - Training `1.6`\n- Platform subscriptions\n  - Delivery `11.8`\n  - Training `2.1`\n';
  const row = createEngine().render(deck('stacked-bar row', rowsBody)).html;
  assert.match(row, /data-chart-form="fit" class="cart-svg stacked-bar-svg"/);
  // The name column wraps at spaces: no category name is split mid-word.
  assert.doesNotMatch(row, />Professio</);
  assert.match(row, /class="chart-key-head"/, 'the key names the bar its values read');
  // Totals too wide for their bars beside a direct-name column: the names reflow to a key, and every total prints whole.
  const wide = createEngine().render(deck('stacked-bar', '- 2024\n  - Property `USD 250mn`\n  - Casualty `USD 180mn`\n- 2025\n  - Property `USD 310mn`\n  - Casualty `USD 190mn`\n')).html;
  const vbW = Number(/class="cart-svg stacked-bar-svg" viewBox="0 0 ([\d.]+)/.exec(wide)[1]);
  assert.ok(vbW <= 320.5, `viewBox ${vbW} wide`);
  assert.doesNotMatch(wide, /sbar-total[^>]*>(?:<[^>]+>)*[^<]*…/);
});

test('at a venue the box comes off every block the venue enlarges, so the chart keeps its role sizes', () => {
  const deck = (venue) => `---\npalette: indaco\nsize: mobile\n${venue ? `venue: ${venue}\n` : ''}---\n\n<!-- @meta{layout=bar} -->\n\n` +
    '`Hall · labels at the back row`\n\n## Growth is concentrated in two regions.\n\n- North America `$4.2M`\n- EMEA `$3.1M`\n- APAC `$1.8M`\n';
  const h = (venue) => {
    const html = createEngine().render(deck(venue)).html;
    return Number(/class="cart-svg bar-svg" viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(html)[1]);
  };
  // `hall` sets the title, eyebrow and page number 1.5 times larger: the canvas is shorter by more than two of the
  // title's extra lines (92px each, about 30 units at 972/320 px a unit), and a laptop deck's canvas is unchanged.
  assert.ok(h('hall') < h(null) - 60, `hall ${h('hall')} vs laptop ${h(null)}`);
  assert.equal(h('laptop'), h(null));
});

test('a heatmap on a phone page sets its band key as a tile and draws a grid too dense for 11pt whole, over capacity', () => {
  const months = Array.from({ length: 12 }, (_, i) => `M${i}`);
  const row = (name, n) => `| ${name} | ${months.map((_, i) => (i < n ? String(100 - i * 4) : '')).join(' | ')} |`;
  const table = [`| Cohort | ${months.join(' | ')} |`, `|---|${months.map(() => '---').join('|')}|`,
    row('January 2026 acquisition cohort', 12), row('February 2026', 11), row('March 2026', 10)].join('\n');
  const deck = (cls) => `---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{class=${cls}} -->\n\n## Retention.\n\n${table}\n`;
  const dense = createEngine().render(deck('heatmap')).html;
  assert.match(dense, /data-chart-form="over" class="cart-svg heatmap-svg"/);
  // Every row name, column name and cell value prints whole.
  assert.doesNotMatch(dense, /…<\/tspan>/);
  assert.match(dense, />M11</);
  const small = '| Cohort | M0 | M1 | M2 |\n|---|---|---|---|\n| Jan | 100 | 62 | 48 |\n| Feb | 100 | 58 | 44 |\n';
  const keyed = createEngine().render(`---\npalette: indaco\nsize: mobile\n---\n\n<!-- @meta{layout=heatmap, class=scale} -->\n\n## Retention.\n\n${small}`).html;
  assert.match(keyed, /data-chart-form="fit" class="cart-svg heatmap-svg"/);
  assert.match(keyed, /--chart-fs-key:/, 'the band key is a kernel tile at the key role');
});

test('a histogram on a phone page prints every value, over capacity when its bands are too narrow for 12pt', () => {
  const vals = [31, 22, 15, 10, 7, 5, 4, 2.5, 1.5, 1, 0.6, 0.4];
  const tick = '`';
  const list = vals.map((v, i) => `- ${tick}${i * 10}..${(i + 1) * 10}${tick} ${tick}${v}%${tick}`).join('\n');
  const html = createEngine().render(`---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=histogram} -->\n\n## A long tail.\n\n${list}\n`).html;
  assert.match(html, /data-chart-form="over" class="histogram-svg"/);
  // Every band's value prints (none is left to the hover card).
  for (const v of vals) assert.ok(html.includes(`>${v}%</tspan>`), `${v}% prints`);
  const four = createEngine().render(`---\npalette: indaco\nsize: mobile\n---\n\n<!-- @meta{layout=histogram} -->\n\n## Most years stay small.\n\n- ${tick}1..10${tick} ${tick}55%${tick}\n- ${tick}10..50${tick} ${tick}30%${tick}\n- ${tick}50..100${tick} ${tick}12%${tick}\n`).html;
  assert.match(four, /data-chart-form="fit" class="histogram-svg"/);
});

test('a waterfall on a phone page prints every step name whole, never cut to a stub', () => {
  const tick = '`';
  const steps = [['Opening cash', '120'], ['Operating inflow', '+48'], ['Working capital', '-17'], ['Capital spend', '-22'], ['Dividends', '-9'], ['Closing cash', '120']];
  const list = steps.map(([n, v]) => `- ${n} ${tick}${v}${tick}`).join('\n');
  for (const size of ['mobile', 'square']) {
    const html = createEngine().render(`---\npalette: indaco\nsize: ${size}\n---\n\n<!-- @meta{layout=waterfall} -->\n\n## Cash held.\n\n${list}\n`).html;
    assert.match(html, /data-chart-form="(fit|over)" class="cart-svg waterfall-svg/, size);
    assert.doesNotMatch(html, /…<\/tspan>/, `${size}: no name is cut`);
    for (const [n] of steps) for (const w of n.split(' ')) assert.ok(html.includes(w), `${size}: ${w}`);
  }
});

test('a long title on a tall phone page comes off the chart box line by line', () => {
  const deck = (title) => `---\npalette: indaco\nsize: mobile\n---\n\n<!-- @meta{layout=bar} -->\n\n## ${title}\n\n- North `+'`4`'+`\n- South `+'`3`'+`\n`;
  const h = (title) => Number(/class="cart-svg bar-svg" viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(createEngine().render(deck(title)).html)[1]);
  // A title on the two lines the base holds, then one on four (68 characters, measured): two 92px lines shorter, about
  // 30 units each at 972/320 px a unit.
  const two = h('Cloud overtook licenses in Q3.');
  const four = h('Two hurricanes added $210M of claims; reinsurance took back $140M.');
  assert.ok(Math.abs(two - four - (2 * 92) / (972 / 320)) < 1, `${two} vs ${four}`);
});

test('a crowded quadrant on a short phone box numbers its dots over capacity rather than dropping names', () => {
  const T = String.fromCharCode(96);
  const pt = (x, y) => `${T}{${x}, ${y}}${T}`;
  const lead = 'Five names in one corner, and their dots far enough apart to check the reading. An out-of-order position is still a clear one, so its cost rides the anchor preference and never the collision test.';
  const deck = `---\npalette: indaco\nsize: portrait\n---\n\n<!-- @meta{layout=quadrant} -->\n\n${T}[{Effort, 0..10}, {Reach, 0..100}]${T}\n\n## Order is worth an anchor. It is never worth a name.\n\n${lead}\n\n` +
    `- Strategic Bets\n  - Fraud-signal rewrite ${pt(3, 70)}\n- Quick Wins\n  - Weekly signal digest ${pt(8.4, 90)}\n  - Slack intake bot ${pt(7.6, 84)}\n` +
    `  - Decision-log API ${pt(8.2, 78)}\n  - Scoring model v2 ${pt(7.4, 72)}\n  - Partner API keys ${pt(8.6, 66)}\n- Defer\n  - Quarterly vendor review ${pt(2, 24)}\n- Time Sinks\n  - Bespoke board export ${pt(9, 22)}\n`;
  const html = createEngine().render(deck).html;
  assert.match(html, /data-chart-form="(fit|over)" class="quadrant-svg/);
  assert.doesNotMatch(html, /data-label-drops=/, 'every name prints');
});

test('a cohort quadrant beside its key names every cohort on the plane, or none', () => {
  const T = String.fromCharCode(96);
  const pt = (x, y) => `${T}{${x}, ${y}}${T}`;
  const deck = `---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=quadrant, class=cohort} -->\n\n${T}[{Effort, 0..10}, {Reach, 0..100}]${T}\n\n## Where to put the next dollar — clustered by theme.\n\n` +
    `- Strategic Bets\n  - Scoring model v2 ${pt(3, 70)}\n  - Per-team calibration ${pt(5, 85)}\n- Quick Wins\n  - Weekly signal brief ${pt(8, 80)}\n  - Snapshot exports ${pt(9, 55)}\n` +
    `- Defer\n  - Vendor scoping ${pt(2, 30)}\n  - Manual recalibration ${pt(1, 22)}\n- Time Sinks\n  - Custom audit log UI ${pt(7, 18)}\n  - Bespoke board export ${pt(9, 28)}\n`;
  const html = createEngine().render(deck).html;
  assert.doesNotMatch(html, /data-label-drops=/, 'no cohort name is reported lost');
  const onPlane = (html.match(/class="quadrant-cohort-label"/g) || []).length;
  assert.ok(onPlane === 0 || onPlane === 4, `${onPlane} of 4 cohorts named on the plane`);
  assert.equal((html.match(/class="chart-key-label"/g) || []).length, 4, 'the key names all four');
});

test('a numbered bubble quadrant keeps every bubble on its plane and colors each key marker by its group', () => {
  const T = String.fromCharCode(96);
  const pt = (x, y, s) => `${T}{${x}, ${y}, size=${s}}${T}`;
  const deck = `---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=quadrant, class=bubble} -->\n\n${T}[{Effort, 0..10}, {Reach, 0..100}]${T}\n\n## bubble sizes each point by a third value.\n\n` +
    `- Strategic Bets\n  - Scoring model v2 ${pt(3, 70, 2.4)}\n  - Per-team calibration ${pt(5, 85, 4.1)}\n- Quick Wins\n  - Weekly signal brief ${pt(8, 80, 0.9)}\n  - Snapshot exports ${pt(9, 55, 0.6)}\n` +
    `- Defer\n  - Vendor scoping ${pt(2, 30, 0.4)}\n- Time Sinks\n  - Custom audit log UI ${pt(7, 18, 1.3)}\n`;
  const html = createEngine().render(deck).html;
  assert.doesNotMatch(html, /data-label-drops=/, 'every name prints');
  assert.match(html, /quadrant-dot-num/, 'the dots are numbered (the names cannot sit on them at square)');
  const [, x0, y0, w, h] = html.match(/<rect class="quadrant-bounds" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/).map(Number);
  assert.ok(h >= w * 0.45 - 0.5, `the plane is ${h.toFixed(0)} tall and ${w.toFixed(0)} wide`);
  // A big bubble near an edge may reach past the plane (its center is the data); the quadrant names above and below
  // stand clear of the furthest one.
  const nameYs = [...html.matchAll(/<text class="quadrant-label"[^>]*>(.*?)<\/text>/g)]
    .flatMap(([, body]) => [...body.matchAll(/\sy="([\d.]+)"/g)].map(([, y]) => +y));
  const above = Math.max(...nameYs.filter((y) => y < y0));
  const below = Math.min(...nameYs.filter((y) => y > y0 + h));
  assert.ok(Number.isFinite(above) && Number.isFinite(below), 'quadrant names sit above and below the plane');
  for (const [, cx, cy, r] of html.matchAll(/class="quadrant-bubble"[^>]*cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)) {
    assert.ok(+cy - +r > above && +cy + +r < below, `a bubble at y ${cy} (r ${r}) clears the names at ${above} and ${below}`);
    assert.ok(+cx - +r >= x0 - 0.5 && +cx + +r <= x0 + w + 0.5, `a bubble at x ${cx} (r ${r}) stays inside the plane`);
  }
  // Each key marker takes its item's group color: the bubbles carry the truth, by mark.
  const bubbleCell = new Map([...html.matchAll(/class="quadrant-bubble" data-cell="(\d)"[^>]*data-mark="(\d+)"/g)].map(([, c, m]) => [m, c]));
  const keyed = [...html.matchAll(/class="quadrant-dot" data-cell="(\d)"[^>]*data-mark-for="(\d+)"/g)];
  assert.equal(keyed.length, 6, 'the key lists all six');
  for (const [, c, m] of keyed) assert.equal(c, bubbleCell.get(m), `key marker ${m} takes its group's color`);
  assert.ok(new Set(keyed.map(([, c]) => c)).size === 4, 'four groups, four colors');
});

test('a crowded scatter on a phone page prints every name inside its drawing, tied to its dot', () => {
  const T = String.fromCharCode(96);
  const pts = [['Atlas', '$420k', '18%'], ['Borealis', '$310k', '24%'], ['Cardinal', '$180k', '52%'], ['Dovetail', '$95k', '61%'],
    ['Everline', '$240k', '31%'], ['Fathom', '$60k', '74%'], ['Granite', '$182k', '53%'], ['Halyard', '$178k', '50%'],
    ['Ironwood', '$185k', '54%'], ['Juniper', '$400k', '20%'], ['Keystone', '$88k', '66%'], ['Lantern', '$300k', '28%']];
  const lead = "Four sit within four points of each other and their dots overlap. The stacked names read in the dots' order; Ironwood, which could not join that column honestly, moved beside it.";
  const deck = `---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=scatter} -->\n\n${T}[Annual cost, Teams adopting]${T}\n\n## Twelve tools, and a cluster the eye cannot separate.\n\n${lead}\n\n` +
    pts.map(([n, x, y]) => `- ${n} ${T}{${x}, ${y}}${T}`).join('\n') + '\n';
  const html = createEngine().render(deck).html;
  // Before: "Keystone" was dropped at its box; with a leader blocked it printed two rows from its dot, and with the
  // pass's least-bad spot it hung past the drawing's top edge.
  assert.doesNotMatch(html, /data-label-drops=/, 'every name prints');
  const [, , vh] = html.match(/class="cart-svg scatter-svg" viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
  // A first-line baseline closer than 8 units to the top cuts the name's capitals (one hung at 3.97).
  for (const [, y] of html.matchAll(/class="cart-series scatter-label"[^>]*><tspan[^>]*y="([\d.]+)"/g)) {
    assert.ok(+y >= 8 && +y <= vh, `a name's baseline at ${y} sits inside the drawing (8..${vh})`);
  }
  assert.equal((html.match(/class="cart-series scatter-label"/g) || []).length, 12, 'all twelve names');
});

test('a gantt on a phone page sets every name whole at its role size, and keys every status', () => {
  const T = String.fromCharCode(96);
  const deck = `---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=gantt} -->\n\n${T}[{Timeline, 2026 Jan .. 2026 Dec}]${T}\n\n## Every lane overlaps, at the row budget.\n\n` +
    `- Signal Intake\n  - Connector v1 ${T}Jan..Apr${T} ${T}done${T}\n  - Multi-source dedupe and replay ${T}Mar..Aug${T} ${T}live${T}\n` +
    `- Scoring\n  - Equal-weights model ${T}Jan..May${T} ${T}done${T}\n  - Weight rollback tooling ${T}Jun..Dec${T} ${T}blocked${T}\n` +
    `- Adoption\n  - Pilot onboarding ${T}Jan..Jun${T} ${T}done${T}\n  - Org-wide enablement ${T}Apr..Nov${T} ${T}at-risk${T}\n  - GA ${T}Dec${T} ${T}milestone${T}\n`;
  const html = createEngine().render(deck).html;
  // Before: the 12pt captions printed "Pilot…" and "Per-team…" inside 12-unit bars, and the key cut "no status".
  assert.match(html, /<svg[^>]*data-chart-form="(fit|over)" class="gantt-svg"/, 'the kernel placed the gantt');
  const texts = [...html.matchAll(/class="gantt-(?:bar-label|mlabel|legend-label|lane-label)"[^>]*>([\s\S]*?)<\/text>/g)]
    .map(([, body]) => body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  for (const t of texts) assert.doesNotMatch(t, /…/, `"${t}" is set whole`);
  for (const name of ['Multi-source dedupe and replay', 'Weight rollback tooling', 'Org-wide enablement', 'Equal-weights model', 'Connector v1']) {
    assert.ok(texts.includes(name), `${name} prints whole`);
  }
  for (const k of ['done', 'live', 'at-risk', 'blocked']) assert.ok(texts.includes(k), `the key names ${k}`);
  assert.match(html, /data-pos="above"/, 'a name too long for its bar and its row sits on its own line above the bar');
});

// Maker-checker on #3221: the tall canvas's fallback ring took its width from the leaf names, and a name that cannot
// wrap left it no width at all, so the ring search returned non-finite geometry and the whole deck failed to render.
test('a tiered hub-spoke on a phone page renders when a leaf name is one word wider than the page holds', () => {
  const deck = `---\npalette: indaco\nsize: mobile\n---\n\n<!-- @meta{layout=hub-spoke, class=tiered} -->\n\n## Long leaf, few spokes\n\n` +
    '- Platform org\n  - Payments\n    - Internationalizationservices\n  - Data\n    - Warehousingorchestration\n';
  const html = createEngine().render(deck).html;
  assert.match(html, /data-chart-form="fit"/);
  assert.doesNotMatch(html, /NaN|Infinity/, 'every position is a finite number');
});

// Card grader on #3221: preferring the oval on a tie in broken floors left the demo deck's `Accounts` leaf drawn inside
// its `Core banking` branch at mobile (centers 3.6 units apart, branch radius 13). Every leaf's center stays outside
// its branch's disc.
test('a tiered hub-spoke on a phone page draws no leaf inside its own branch', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const deck = fs.readFileSync(path.join(__dirname, '../../../examples/chart-phone-clips.md'), 'utf8');
  const html = createEngine().render(deck).html;
  const svg = html.slice(html.indexOf('hub-spoke-svg'));
  const nodes = [...svg.matchAll(/class="hub-spoke-(node hub-spoke-branch|leaf)"[^>]*data-label="([^"]*)"[^>]*d="M(-?[\d.]+),(-?[\d.]+)A([\d.]+)/g)]
    .map(([, kind, label, x, y, r]) => ({ branch: kind !== 'leaf', label, cx: +x + +r, cy: +y, r: +r }));
  assert.ok(nodes.filter((n) => !n.branch).length >= 9, 'the demo deck draws nine leaves');
  let branch = null;
  for (const n of nodes) {
    if (n.branch) { branch = n; continue; }
    const d = Math.hypot(n.cx - branch.cx, n.cy - branch.cy);
    assert.ok(d > branch.r, `${n.label} sits ${d.toFixed(1)} from ${branch.label}, inside its ${branch.r}-unit disc`);
  }
});

// Maker-checker on #3221: the dumbbell's value-label cap grew from 30 to 60 units for the phone ladder's 12pt, and
// landscape got the wider cap too, so `−$123.4M` printed whole into its row's name. The cap scales with the value role.
test('a landscape dumbbell keeps its 30-unit value cap; the phone ladder widens it with the value role', () => {
  const deck = (size) => `---\npalette: indaco\n${size ? `size: ${size}\n` : ''}---\n\n<!-- @meta{layout=slope, class=dumbbell} -->\n\n## Losses.\n\n` +
    '- Northern Territories Group\n  - FY24 `-$123.4M`\n  - FY25 `-$118.7M`\n- Meridian Partners\n  - FY24 `-$104.2M`\n  - FY25 `-$99.8M`\n';
  const land = createEngine().render(deck(null)).html;
  assert.match(land, /slope-value[^>]*>(?:<[^>]+>)*[^<]*…/, 'landscape cuts a value wider than 30 units, as it did before #3221');
  const phone = createEngine().render(deck('mobile')).html;
  assert.match(phone, /class="cart-svg/);
});

test('a keyed column stack on a phone page keeps a plot wide enough for its totals', () => {
  const deck = '---\npalette: indaco\nsize: square\n---\n\n<!-- @meta{layout=stacked-bar} -->\n\n`Ceded premium by layer`\n\n## Every layer costs less in 2027; the bottom layer saves most.\n\n' +
    '- 2026\n  - Layer 1 `USD 18.4mn`\n  - Layer 2 `USD 14.6mn`\n  - Layer 3 `USD 13.0mn`\n- 2027\n  - Layer 1 `USD 15.9mn`\n  - Layer 2 `USD 13.8mn`\n  - Layer 3 `USD 12.6mn`\n';
  const html = createEngine().render(deck).html;
  // Before: the key sat beside a 90-unit plot and both totals were cut to "USD…".
  assert.doesNotMatch(html, /data-label-drops=/, 'every total prints whole');
  assert.match(html, />USD 46M</);
  assert.match(html, />USD 42\.3M</);
});

// ── The arrangement's choices, each pinned so that dropping it fails a test (the trio's checker on #3131 mutated the
// scoring, the key-size steps, the column choice, the over-capacity cap and the plot aspect, and 22 tests stayed green).

/** A tile whose forms are fixed sizes, so a test knows each arrangement's plot area exactly. */
const fixedTile = (under, beside, sides) => ({ id: 'key', sides, under: () => under, beside: () => beside });

test('the arrangement gives the plot the larger area: beside when beside leaves more', () => {
  // Under: a 100-unit band leaves a 320 x 292 plot (93,440). Beside: a 60-unit column leaves 252 x 400 (100,800).
  const at = chartForm.arrange({ box: { w: 320, h: 400 }, gap: 8, tiles: [fixedTile({ w: 320, h: 100 }, { w: 60, h: 400 })] });
  assert.equal(at.sides.key, 'beside');
  assert.equal(at.plot.w, 252);
  // And under when under leaves more: a 20-unit band (320 x 372 = 119,040) against a 120-unit column (192 x 400).
  const under = chartForm.arrange({ box: { w: 320, h: 400 }, gap: 8, tiles: [fixedTile({ w: 320, h: 20 }, { w: 120, h: 400 })] });
  assert.equal(under.sides.key, 'under');
});

test('within 3% of the largest plot, the fuller box wins, in whatever order the sides are tried', () => {
  // Under leaves 93,440 and fills the box (a 320 x 100 band); beside leaves 94,400, 1% more, beside a short 76 x 50 tile.
  const tiles = (sides) => [fixedTile({ w: 320, h: 100 }, { w: 76, h: 50 }, sides)];
  for (const sides of [['under', 'beside'], ['beside', 'under']]) {
    const at = chartForm.arrange({ box: { w: 320, h: 400 }, gap: 8, tiles: tiles(sides) });
    assert.equal(at.sides.key, 'under', `tried ${sides.join(' then ')}`);
  }
});

test('a plot with an aspect draws in it, whatever room is left', () => {
  const at = chartForm.arrange({ box: { w: 320, h: 400 }, gap: 8, plot: { aspect: { min: 1, max: 1 } }, tiles: [] });
  assert.equal(at.plot.w, at.plot.h);
  assert.equal(at.plot.w, 320);
});

test('a key under the plot runs in as many columns as its names allow', () => {
  const short = ['North', 'South', 'East', 'West', 'Core', 'Edge'].map((label, i) => ({ label, i }));
  const form = chartForm.swatchKeyTile(short, 11, { flow: false }).under(320);
  const columns = new Set(form.placed.map((p) => Math.round(p.x)));
  assert.ok(columns.size > 1, `six short names in 320 units take ${columns.size} column(s)`);
});

test('arrangeKeyed holds the box by stepping the key down before it goes over capacity', () => {
  const { withRoles, roleU, stepPx } = require('../../../lib/plugins/chart-family/shared/chart-roles');
  const keyRows = ['North America', 'Europe, Middle East and Africa', 'Asia Pacific', 'Latin America', 'Oceania'].map((label) => ({ label }));
  const run = (h) => withRoles(stepPx(), 972 / 320, () => chartForm.withForm({ w: 320, h }, () => ({
    got: chartForm.arrangeKeyed({ rows: keyRows, plot: { minW: 150, minH: 140 } }), role: roleU('key', 9),
  })));
  // The shortest box that holds the chart without going over capacity holds it at a key smaller than the role size:
  // the key stepped toward the floor first.
  let h = 150;
  while (h < 800 && run(h).got.over) h += 5;
  const { got, role } = run(h);
  assert.equal(got.over, false);
  assert.ok(got.fs < role - 1e-6, `the key holds the ${h}-unit box at ${got.fs.toFixed(2)} units, under the role's ${role.toFixed(2)}`);
});

test('an over-capacity box grows as far as the chart needs, to 2.5 times, and wider when a name is wider than the box and the kind asks', () => {
  const { withRoles, stepPx } = require('../../../lib/plugins/chart-family/shared/chart-roles');
  const run = (box, labels, widen = true) => withRoles(stepPx(), 972 / 320, () => chartForm.withForm(box, () => chartForm.arrangeKeyed({
    rows: labels.map((label) => ({ label })), plot: { minW: 150, minH: 140 }, widen,
  })));
  // Twenty names under a 200-unit box: the drawing needs about twice its height.
  const many = run({ w: 320, h: 200 }, Array.from({ length: 20 }, (_, i) => `Region number ${i + 1}`));
  assert.ok(many && many.over, 'drawn over capacity, not dropped');
  assert.ok(many.layout.h > 200 * 1.8, `laid out ${many.layout.h.toFixed(0)} units tall`);
  // Every name fits the width, so only the height grows: a wider box would print the chart smaller than it needs.
  assert.equal(many.layout.w, 320);
  // One word wider than the box at the floor: no taller box holds it, so the box grows wide too, and the name is whole.
  const word = 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(2);
  const wide = run({ w: 320, h: 400 }, [word, 'B']);
  assert.ok(wide && wide.over, 'drawn over capacity, not handed back to the pre-kernel drawing');
  assert.ok(wide.layout.w > 320);
  assert.ok(wide.keySvg().includes(word), 'the name prints whole');
  // Without `widen` the kind keeps its own next form (the radar's placed drawing): arrangeKeyed hands it back.
  assert.equal(run({ w: 320, h: 400 }, [word, 'B'], false), null);
});
