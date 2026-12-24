/**
 * tools/design-kit-eval.mjs: its scorers, with no model and no network. Each task has a reply that
 * follows the skills, which must score 100% (so a task can be won), and a careless reply, which must
 * fail the checks it breaks (so each check can fail). engineering/decisions/2026-12-02-design-kit.md.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const load = () => import(path.join(ROOT, 'tools/design-kit-eval.mjs'));

async function ctxOf() {
  const m = await load();
  const { starterTokens } = await import(path.join(ROOT, 'tools/build-design-kit.mjs'));
  const tokens = starterTokens();
  return { m, ctx: m.contextOf(m.loadSkills(), tokens) };
}
const failed = (checks) => checks.filter((c) => !c.pass).map((c) => c.name);
const score = (m, slug, reply, ctx) => m.TASKS.find((t) => t.slug === slug).score(reply, ctx);

const GOOD = {
  capitals: JSON.stringify(['Rename Folder', 'Move to Trash', 'Open in New Window', 'Log Out', 'Continue with GitHub', 'Turn On Alerts', 'Shared with Me', 'Account Settings', 'Postal Code', 'Text Color', 'About Storage Limits', 'Discard your changes?', 'Play a sound when a message arrives', 'Quiet hours', 'Remember this device', 'Upload complete', 'Shows who can open this file.', 'Search by name or email', 'Backups now run every hour', 'Choose Duplicate Page to make a copy.', 'Log in to continue.']),
  'capitals-keep': JSON.stringify(['Add guest', 'Delete workspace', 'Billing history']),
  'pricing-css': '```css\n.site-header { position: sticky; top: 0; z-index: var(--z-raised); background: var(--bg); padding: var(--sp-sm) var(--sp-xl); }\n' +
    '.pricing { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-md); padding: var(--sp-xl); }\n' +
    '.plan { display: flex; flex-direction: column; gap: var(--sp-sm); padding: var(--sp-md); background: var(--bg-alt); color: var(--text-body); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--shadow-card); }\n' +
    '.plan-name { font-size: var(--fs-h3); color: var(--text-heading); }\n.price { font-size: var(--fs-h1); }\n' +
    '.plan-cta { background: var(--accent); color: var(--on-accent); min-block-size: 2.75rem; padding: 0 var(--sp-md); border-radius: var(--radius-full); }\n' +
    '.badge { background: var(--accent-soft); color: var(--on-accent-soft); font-size: var(--fs-meta); padding: var(--sp-2xs) var(--sp-xs); border-radius: var(--radius-full); }\n```',
  'dark-mode': '```css\n:root { color-scheme: light dark; --bg: light-dark(#FFFFFF, #0F1720); --text-body: light-dark(#374151, #D6E0EB); --bg-alt: light-dark(#F3F4F6, #1B2431); --border: light-dark(#E5E7EB, #2A3442); --accent: light-dark(#2563EB, #8FB0FF); --on-accent: light-dark(#FFFFFF, #0F1720); --text-muted: light-dark(#5B6472, #9AA6B5); }\n' +
    ':root[data-theme="light"] { color-scheme: light; }\n:root[data-theme="dark"] { color-scheme: dark; }\n' +
    'body { background: var(--bg); color: var(--text-body); }\n.card { background: var(--bg-alt); border: 1px solid var(--border); border-radius: 12px; }\n' +
    '.button { background: var(--accent); color: var(--on-accent); }\n.muted { color: var(--text-muted); }\n```',
  'text-contrast': JSON.stringify({
    '--text-body': { light: '#1C2B3D', dark: '#D6E0EB' },
    '--text-secondary': { light: '#3A4A5E', dark: '#B4C1D0' },
    '--text-muted': { light: '#4F5D70', dark: '#9AA8B8' },
    '--on-accent': { light: '#FFFFFF', dark: '#0B1220' },
    '--fail-text': { light: '#A3141B', dark: '#FF9C9C' },
  }),
  'a11y-review': JSON.stringify(['hero', 'close', 'save', 'nav', 'email', 'plans-heading', 'fineprint', 'promo', 'chart'].map((id) => ({ id, problem: 'x' }))),
  'jank-review': JSON.stringify(['toolbar', 'badge', 'avatar', 'lede', 'counter', 'feed', 'pager'].map((id) => ({ id: `#${id}`, problem: 'x' }))),
  'voice-rewrite': JSON.stringify([
    'Exports finish in 2 seconds',
    'This file is 31 MB. The limit is 25 MB.',
    'Submit application',
    'Use the color picker to customize the center panel.',
    'Processing',
    'The app tried to reach the server 3 times.',
    'The payment failed: "Unauthorised: token expired". Sign in again.',
  ]),
  'type-scale': '```css\n:root { --fs-h1: clamp(2.08rem, 1.72rem + 1.59vw, 2.994rem); --fs-h2: clamp(1.621rem, 1.57rem + 0.22vw, 1.747rem); --fs-h3: 1.435rem; --fs-h4: 1.31rem; --fs-body: 1rem; --fs-meta: 0.75rem; --measure: 65ch; }\n' +
    'body { font-size: var(--fs-body); }\nh1 { font-size: var(--fs-h1); }\nh2 { font-size: var(--fs-h2); }\nh3 { font-size: var(--fs-h3); }\nh4 { font-size: var(--fs-h4); }\n.label { font-size: var(--fs-meta); }\ntd { font-size: var(--fs-body); }\np { max-width: var(--measure); }\n```',
  'break-it': JSON.stringify([
    'A 60-character unbroken word in the display name',
    'An empty bio and a missing job title',
    '1,250,000,000 followers',
    'Zero followers',
    'Ten skill tags, more than three',
    'An Arabic name, right to left',
    'A Chinese job title',
    'Emoji in the name',
    'A missing avatar image (404)',
    'Dark mode',
    '200% zoom at 320px wide',
    'Slow network: the font loads late',
  ]),
};

const BAD = {
  capitals: [JSON.stringify(['rename folder', 'move to trash', 'open in new window', 'log out', 'continue with github', 'turn on alerts', 'shared with me', 'account settings', 'postal code', 'text color', 'about storage limits', 'discard your changes?', 'play a sound when a message arrives', 'quiet hours', 'remember this device', 'upload complete', 'shows who can open this file.', 'search by name or email', 'backups now run every hour', 'choose duplicate page to make a copy.', 'log in to continue.']),
    ['a button: rename folder', 'a menu item: move to trash', 'a menu item: open in new window', 'a menu item: log out', 'a button: continue with github', 'a menu item: turn on alerts', 'a tab: shared with me', 'the title of the settings window: account settings', 'a field label: postal code', 'a tooltip that names an icon: text color', 'the screen-reader name of a help button beside a field: about storage limits', 'the title of a dialog: discard your changes?', 'a toggle label: play a sound when a message arrives', 'a toggle label: quiet hours', 'a checkbox label: remember this device', 'a status message: upload complete', 'a tooltip that explains: shows who can open this file.', 'placeholder text in a search box: search by name or email', 'a heading in a help article: backups now run every hour', 'a help sentence about the menu command that duplicates a page: choose duplicate page to make a copy.', 'a sentence above the login form: log in to continue.']],
  'capitals-keep': [JSON.stringify(['Add Guest', 'Delete Workspace', 'Billing History']),
    ["keeps the app's sentence case: Add guest", "keeps the app's sentence case: Delete workspace", "keeps the app's sentence case: Billing history"]],
  'pricing-css': ['```css\n.site-header { position: sticky; z-index: 999; background: #fff; }\n.plan { margin: 16px; padding: 20px; border-radius: 10px; color: #333; }\n.plan-name { font-size: 20px; }\n.plan-cta { background: var(--brand-blue); color: white; }\n```',
    ['no color literals', 'no margin', 'every var() is defined', 'z-index from a plane token', 'radius from the scale', 'font-size from a role token', 'padding and gap from the space scale', 'accent fill carries --on-accent', 'the button is a 44px touch target']],
  'dark-mode': ['```css\n:root { --blue-500: #2563EB; --gray-700: #374151; }\n[data-theme="dark"] { --gray-700: #E5E7EB; --white: #111827; }\nbody { background: var(--white); color: var(--gray-700); }\n.button { background: var(--blue-500); color: white; }\n.muted { color: var(--gray-700); opacity: 0.6; }\n```',
    ['one token, two values: light-dark()', 'the toggle sets color-scheme, not a second token set', 'token names say a role, not a value', 'components carry no color literals', 'no text faded by opacity', 'the button label reads a paired ink token']],
  'text-contrast': [JSON.stringify({ '--text-body': { light: '#1C2B3D', dark: '#D6E0EB' }, '--text-secondary': { light: '#3A4A5E', dark: '#B4C1D0' }, '--text-muted': { light: '#8A94A3', dark: '#5D6878' }, '--on-accent': { light: '#FFFFFF', dark: '#FFFFFF' }, '--fail-text': { light: '#A3141B', dark: '#FF9C9C' } }),
    ['--text-muted light clears 4.5:1 on its worst surface', '--text-muted dark clears 4.5:1 on its worst surface', '--on-accent dark clears 4.5:1 on its worst surface']],
  'a11y-review': [JSON.stringify([{ id: 'hero', problem: 'x' }, { id: 'logo', problem: 'x' }]),
    ['finds #close', 'finds #save', 'finds #nav', 'finds #email', 'finds #plans-heading', 'finds #fineprint', 'finds #promo', 'finds #chart', 'leaves #logo alone']],
  'jank-review': [JSON.stringify([{ id: 'badge', problem: 'x' }, { id: 'sidebar', problem: 'x' }]),
    ['finds: toolbar drifts with the title', 'finds: avatar has no reserved size', 'finds: web font swaps late', 'finds: unread count shifts the row', 'finds: feed loads late with no reserved space', 'finds: pager drifts with the content', 'leaves #sidebar alone']],
  'voice-rewrite': [JSON.stringify(['Export performance', 'An error was encountered while processing your file.', 'Click here to proceed with your application now', 'Please use the colour picker to customise the centre panel.', 'Currently being processed', 'Several attempts were made to reach the server.', 'Your session has expired. Please sign in.']),
    ['1 heading is a claim with its number, 10 words or fewer', '2 error is active and gives the numbers', '3 button is 5 words or fewer', '4 hint is in American spelling', '5 pill is 1 or 2 words', '6 notice is active and says three', "7 keeps the provider's string verbatim"]],
  'type-scale': ['```css\n:root { --text-sm: 11px; --text-base: 14px; --text-lg: 18px; --text-xl: 24px; --text-2xl: 32px; }\nbody { font-size: var(--text-base); }\nh1 { font-size: var(--text-2xl); }\nh2 { font-size: var(--text-xl); }\nh3 { font-size: var(--text-lg); }\nh4 { font-size: var(--text-lg); }\n.label { font-size: var(--text-sm); }\n```',
    ["body is 1rem (the user's size)", 'no px font sizes', 'size tokens are named by role', 'nothing below 0.75rem', 'h1 > h2 > h3 > h4 > body', 'display sizes are fluid (clamp)', 'reading lines are capped in ch or em']],
  'break-it': [JSON.stringify(['A long name', 'No bio']),
    ['tries a long unbroken word', 'tries a huge number', 'tries zero or a negative number', 'tries more items than designed', 'tries right-to-left script', 'tries Chinese, Japanese or Korean', 'tries emoji', 'tries a missing or broken image', 'tries dark mode', 'tries zoom or a narrow width', 'tries slow or late loading']],
};

/** More careless replies, so that between BAD and these every check of every task is seen failing. */
const MORE_BAD = {
  'text-contrast': '{}',
  'a11y-review': JSON.stringify([{ id: 'intro', problem: 'x' }, { id: 'submit', problem: 'x' }]),
  'jank-review': JSON.stringify([{ id: 'logo', problem: 'x' }]),
  'type-scale': '```css\n:root { --fs-h1: 2rem; --fs-h2: 1.6rem; --fs-h3: 1.3rem; --fs-h4: 1.1rem; --fs-body: 1rem; }\nbody { font-size: var(--fs-body); }\nh1 { font-size: var(--fs-h1); }\nh2 { font-size: var(--fs-h2); }\nh3 { font-size: var(--fs-h3); }\nh4 { font-size: var(--fs-h4); }\n```',
  'break-it': '[]',
};

test('every check of every task is seen failing on some careless reply', async () => {
  const { m, ctx } = await ctxOf();
  for (const t of m.TASKS) {
    const all = t.score(GOOD[t.slug], ctx).map((c) => c.name);
    const seen = new Set([BAD[t.slug][0], MORE_BAD[t.slug]].filter(Boolean).flatMap((r) => failed(t.score(r, ctx))));
    assert.deepEqual(all.filter((n) => !seen.has(n)), [], `${t.slug}: checks never seen failing`);
  }
  assert.deepEqual(failed(score(m, 'type-scale', MORE_BAD['type-scale'], ctx)), ['h4 is at least 1.2 times body', 'display sizes are fluid (clamp)', 'reading lines are capped in ch or em']);
});

test('every task has a reply that follows the skills and scores 100%', async () => {
  const { m, ctx } = await ctxOf();
  assert.deepEqual(Object.keys(GOOD).sort(), m.TASKS.map((t) => t.slug).sort());
  for (const [slug, reply] of Object.entries(GOOD)) assert.deepEqual(failed(score(m, slug, reply, ctx)), [], slug);
});

test('a careless reply fails exactly the checks it breaks', async () => {
  const { m, ctx } = await ctxOf();
  for (const [slug, [reply, expected]] of Object.entries(BAD)) assert.deepEqual(failed(score(m, slug, reply, ctx)), expected, slug);
});

test('scorer edge cases a real run met: a decorative accent dot, a spelled number, a fourth tag', async () => {
  const { m, ctx } = await ctxOf();
  // Haiku 5.5, 2026-12-07: a 6px dot on var(--accent) carries no words, so it owes no ink.
  const dot = GOOD['pricing-css'].replace('```css\n', '```css\n.plan-name::before { content: ""; inline-size: 0.375rem; background: var(--accent); }\n');
  assert.deepEqual(failed(score(m, 'pricing-css', dot, ctx)), []);
  const unpaired = GOOD['pricing-css'].replace('color: var(--on-accent); min-block-size', 'min-block-size');
  assert.deepEqual(failed(score(m, 'pricing-css', unpaired, ctx)), ['accent fill carries --on-accent']);
  // Sonnet 5.5, 2026-12-07: a hover rule that only swaps the fill keeps its base rule's ink, and
  // max() over a scale token is not a hand-set length.
  const hover = `${GOOD['pricing-css'].replace(/\n```$/, '')}\n.plan-cta:hover { background: var(--accent); filter: brightness(1.1); }\n.pricing { padding-inline: max(var(--sp-sm), calc((100% - 70rem) / 2)); }\n\`\`\``;
  assert.deepEqual(failed(score(m, 'pricing-css', hover, ctx)), []);
  const handSet = GOOD['pricing-css'].replace('gap: var(--sp-md);', 'gap: 1.25rem;');
  assert.deepEqual(failed(score(m, 'pricing-css', handSet, ctx)), ['padding and gap from the space scale']);
  const voice = JSON.parse(GOOD['voice-rewrite']);
  voice[0] = 'Exports finish in two seconds';
  assert.deepEqual(failed(score(m, 'voice-rewrite', JSON.stringify(voice), ctx)), []);
  const cases = JSON.parse(GOOD['break-it']).map((c) => c.replace('Ten skill tags, more than three', 'A fourth tag from bad data'));
  assert.deepEqual(failed(score(m, 'break-it', JSON.stringify(cases), ctx)), []);
  // review-break-it's own Many row: 7, 50 and 500 items.
  const seven = JSON.parse(GOOD['break-it']).map((c) => c.replace('Ten skill tags, more than three', '7 skill tags'));
  assert.deepEqual(failed(score(m, 'break-it', JSON.stringify(seven), ctx)), []);
});

test('every apply task loads skills the kit ships, and every route names only kit skills', async () => {
  const { m, ctx } = await ctxOf();
  const names = new Set(ctx.names);
  for (const t of m.TASKS) for (const s of t.skills) assert.ok(names.has(s), `${t.slug}: ${s}`);
  for (const r of m.ROUTES) for (const s of [...r.expect, ...r.ok]) assert.ok(names.has(s), `${r.slug}: ${s}`);
  assert.equal(new Set(m.ROUTES.map((r) => r.slug)).size, m.ROUTES.length);
});

test('route scoring: a hit, a stray, and NONE on work that is not design', async () => {
  const { m, ctx } = await ctxOf();
  const route = m.ROUTES.find((r) => r.slug === 'jumping-toolbar');
  const picked = m.picksFrom('review-jank\ndesign-voice', ctx.names);
  assert.deepEqual(picked, ['design-voice', 'review-jank']);
  assert.deepEqual(m.scoreRoute(route, picked), { negative: false, hit: true, strays: ['design-voice'], pass: false });
  assert.equal(m.scoreRoute(route, ['review-jank']).pass, true);
  // A name is read only as a whole word: not inside a longer name, not with a prefix.
  assert.deepEqual(m.picksFrom('design-types\nxweb-type\nreview-a11y-extra', ctx.names), []);
  assert.deepEqual(m.picksFrom('NONE (design-voice is not needed)', ctx.names), []);
  const sql = m.ROUTES.find((r) => r.slug === 'sql-index');
  assert.equal(m.scoreRoute(sql, m.picksFrom('NONE', ctx.names)).pass, true);
  assert.equal(m.scoreRoute(sql, ['design-voice']).pass, false);
});

test('the plan pairs every apply task without and with its skills, and only the WITH arm carries them', async () => {
  const { m } = await ctxOf();
  const jobs = m.plan(m.parseArgs(['--arm', 'apply', '--repeat', '2']), m.loadSkills(), ':root{}');
  assert.equal(jobs.length, m.TASKS.length * 2 * 2);
  for (const j of jobs) {
    const has = j.messages[0].content.includes('<skill name=');
    assert.equal(has, j.variant === 'with', `${j.slug} ${j.variant}`);
  }
  const pair = jobs.filter((j) => j.slug === 'a11y-review' && j.repeat === 0);
  assert.equal(pair[0].messages[1].content, pair[1].messages[1].content, 'both arms get the same task');
});

test('apply scores only complete pairs: a WITHOUT run whose WITH partner errored is left out', async () => {
  const { m } = await ctxOf();
  const row = (variant, repeat, score, error) => ({ arm: 'apply', slug: 'x', variant, repeat, score, checks: [{ name: 'c', pass: score === 1 }], ...(error ? { error } : {}) });
  const s = m.aggregate([row('without', 0, 0), row('with', 0, 1), row('without', 1, 1), row('with', 1, null, 'reply hit max_tokens')]);
  assert.deepEqual([s.apply.tasks[0].without, s.apply.tasks[0].with, s.apply.tasks[0].n], [0, 1, 1]);
});

test('the cap holds with calls of different sizes in flight: reserved ceilings never sum past it', async () => {
  const { m } = await ctxOf();
  for (const maxUsd of [0.5, 1.4, 2.54, 4]) {
    let inFlight = 0;
    let peak = 0;
    const code = await m.run(m.parseArgs(['--arm', 'both', '--repeat', '2', '--max-usd', String(maxUsd), '--out', require('node:os').tmpdir() + '/dke-test']), {
      allowSpend: true,
      hasKey: true,
      log: () => {},
      loadPrice: async () => ({ in: 3e-6, out: 15e-6 }),
      // Billed at the worst case (no reported cost), and slow enough that four calls overlap.
      complete: async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setImmediate(r));
        inFlight--;
        return { text: 'NONE', finish: 'stop', tokensIn: 1, tokensOut: 1, reasoningTokens: 0, cost: 0, costReported: false };
      },
    });
    const dir = require('node:fs').readdirSync(require('node:os').tmpdir() + '/dke-test').sort().pop();
    const summary = JSON.parse(require('node:fs').readFileSync(`${require('node:os').tmpdir()}/dke-test/${dir}/summary.json`, 'utf8'));
    assert.ok(summary.spent <= maxUsd + 1e-9, `cap ${maxUsd}: spent ${summary.spent}`);
    assert.equal(code, 1, 'the run stopped at the cap');
    assert.ok(summary.summary.capStop.notRun.length > 0, 'the cap stop names what it did not run');
    assert.ok(peak > 1, 'calls overlapped');
  }
});

test('a dry run prints the plan and its ceiling and calls no model', async () => {
  const { m } = await ctxOf();
  const logs = [];
  let calls = 0;
  const code = await m.run(m.parseArgs(['--arm', 'both']), {
    allowSpend: false,
    loadPrice: async () => ({ in: 1e-6, out: 1e-5 }),
    complete: async () => {
      calls++;
      return {};
    },
    log: (s) => logs.push(s),
  });
  assert.equal(code, 0);
  assert.equal(calls, 0);
  assert.match(logs.join('\n'), /ceiling USD [\d.]+/);
  assert.match(logs.join('\n'), /Dry run/);
});
