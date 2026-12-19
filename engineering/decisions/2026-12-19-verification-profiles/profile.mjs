import fs from 'node:fs';

const rows = fs.readFileSync(new URL('./cards.jsonl', import.meta.url), 'utf8').trim().split('\n').map(JSON.parse);
// Kind of work, from the files a PR touched; first match in this order wins (most user-visible risk first).
const KINDS = [
  ['export', (f) => /^lib\/export\//.test(f) && !/\.generated\./.test(f)],
  ['slide layout', (f) => /^lib\/(components|layout|forms)\//.test(f) || /^lib\/base\/.*\.css$/.test(f) || f === 'lattice.css'],
  ['theme token', (f) => /^themes\//.test(f) || /^lib\/(tokens|theme)\//.test(f) || /^lib\/base\/base\.tokens\.css$/.test(f)],
  ['finish', (f) => /^lib\/finishes\//.test(f)],
  ['chart / diagram', (f) => /^lib\/plugins\//.test(f)],
  ['engine', (f) => /^lib\/(engine|core|runtime|integrations|transformers|typography|motion|adaptive)\//.test(f) || f === 'lattice.js'],
  ['desktop', (f) => /^desktop\//.test(f)],
  ['studio ui', (f) => /^docs\/src\/(components\/(studio|playground|ui|catalog|craft|map-rail|model|proto)|lib|playground|styles)\//.test(f)],
  ['docs site', (f) => /^docs\/src\/(pages|content|components)\//.test(f)],
  ['lint / authoring', (f) => /^lib\/authoring\//.test(f)],
  ['ci', (f) => /^\.github\//.test(f)],
  ['workflow tooling', (f) => /^(tools|\.claude)\//.test(f) || /^engineering\/(workflow|operating-mode|hard-rules|roles|fleet)/.test(f) || f === 'CLAUDE.md'],
  ['tests only', (f) => /^(test|docs\/e2e)\//.test(f)],
  ['docs only', (f) => /\.md$/.test(f)],
];
const kindOf = (r) => (KINDS.find(([, m]) => r.files.some(m)) || ['other'])[0];
// What a card names as its limit or its raise, by keyword.
const CAUSES = [
  ['real device', /\b(iphone|ipad|real device|touch|ios safari|android)\b/i],
  ['after merge / a person', /\b(after merge|post-merge|merge queue|nightly|a person|label|workflow_dispatch|on actions|scheduled)\b/i],
  ['owner look', /\b(taste|look|sign-off|owner'?s? (check|eye|call)|renders page)\b/i],
  ['other browser', /\b(webkit|gecko|firefox|safari)\b/i],
  ['windows / macos', /\b(windows|macos|mac os)\b/i],
  ['review found bugs', /\b(review|fix(es|ed)?|bug|defect)\b/i],
  ['missing test', /\b(test|failing arm|arm|coverage)\b/i],
  ['render / golden', /\b(render|golden|pdf|slide|screenshot|390|820|1440)\b/i],
  ['performance', /\b(perf|bench|ms\b|memory|speed)\b/i],
  ['ci run', /\b(ci|green|check)\b/i],
];
const causes = (text) => CAUSES.filter(([, re]) => re.test(text)).map(([k]) => k);
const by = {};
for (const r of rows) {
  const k = kindOf(r);
  const cards = r.cards;
  const first = cards[0] || {};
  const last = cards.at(-1) || {};
  const m = /(\d+)\s+rounds?/i.exec(last.raised || '') || /rounds?\s+1-(\d+)/i.exec(last.raised || '');
  const rounds = m ? +m[1] : /\bround 1\b/i.test(last.raised || '') ? 1 : 0;
  const lim = [first['confidence'], first['raise it'], first['ceiling why'], first['ceiling who']].join(' ');
  const raisedBy = [last['raised']].join(' ');
  (by[k] ||= []).push({ n: r.n, first: first.level, last: last.level, cards: cards.length, rounds, limCauses: causes(lim), raiseCauses: causes(raisedBy), who: first['ceiling who'] || '', title: r.title });
}
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0) + '%';
const out = [];
for (const [k, rs] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) {
  const n = rs.length;
  const vhFirst = rs.filter((r) => r.first === 'VERY HIGH').length;
  const clean = rs.filter((r) => r.first === 'VERY HIGH' && r.cards === 1 && r.rounds === 0).length;
  const rounds = rs.reduce((a, r) => a + r.rounds, 0);
  const endBelow = rs.filter((r) => r.last && r.last !== 'VERY HIGH').length;
  const tally = (key) => {
    const counts = {};
    for (const c of rs.flatMap((r) => r[key])) counts[c] = (counts[c] || 0) + 1;
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([c, v]) => `${c} ${pct(v, n)}`)
      .join(', ');
  };
  out.push({ kind: k, n, vhFirst: pct(vhFirst, n), rightFirst: pct(clean, n), roundsPerPr: (rounds / n).toFixed(1), endBelowVH: pct(endBelow, n), limitedBy: tally('limCauses'), raisedBy: tally('raiseCauses'), ownerOrDevice: pct(rs.filter((r) => /owner|device/i.test(r.who)).length, n) });
}

for (const o of out) console.log(`${o.kind} (${o.n}): VH first ${o.vhFirst}, right first time ${o.rightFirst}, ${o.roundsPerPr} rounds/PR, end below VH ${o.endBelowVH}, owner/device ceiling ${o.ownerOrDevice}\n   limited by: ${o.limitedBy}\n   raised by: ${o.raisedBy}`);
