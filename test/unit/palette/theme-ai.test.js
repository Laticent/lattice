/**
 * Unit: lib/palette/ai.js — the Theme Studio AI tier's pure pieces.
 *
 * The model only PROPOSES; this layer turns a (possibly messy) reply into a
 * valid essential set, and the deterministic derivation disposes. Tested
 * end-to-end with a fake model reply: reply → coerce → derive → contrast-clean,
 * the same shape the note's "Mock-tested" verification stance calls for.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { askMessages, coerceEssentials } = require('../../../lib/palette/ai.js');
const { deriveTheme, ESSENTIAL_KEYS, RAMP_STRATEGIES } = require('../../../lib/palette/derive.js');
const { auditBoth } = require('../../../lib/palette/contrast.js');
const { STARTERS } = require('../../../lib/palette/starters.js');

const FALLBACK = STARTERS[0].essentials;

describe('theme-ai', () => {
  test('askMessages threads the current palette + the request, with the JSON contract', () => {
    const msgs = askMessages(FALLBACK, 'warm editorial, terracotta');
    assert.equal(msgs[0].role, 'system');
    assert.match(msgs[0].content, /JSON/i);
    for (const k of ESSENTIAL_KEYS) assert.match(msgs[0].content, new RegExp(`"${k}"`));
    assert.equal(msgs[1].role, 'assistant');
    assert.deepEqual(JSON.parse(msgs[1].content), FALLBACK); // current palette as context
    assert.equal(msgs.at(-1).content, 'warm editorial, terracotta');
  });

  test('askMessages handles both originate and adjust phrasing', () => {
    assert.equal(askMessages(FALLBACK, 'a navy corporate palette').at(-1).content, 'a navy corporate palette');
    assert.equal(askMessages(FALLBACK, 'cooler').at(-1).content, 'cooler');
  });

  test('askMessages falls back to a default brief when empty', () => {
    assert.ok(askMessages(FALLBACK, '').at(-1).content.length > 0);
    assert.ok(askMessages(FALLBACK, null).at(-1).content.length > 0);
  });

  test('coerceEssentials accepts a clean object and derives contrast-clean', () => {
    const reply = { ...STARTERS[1].essentials };
    const { essentials, ok, filled } = coerceEssentials(reply, FALLBACK);
    assert.ok(ok);
    assert.deepEqual(filled, []);
    assert.ok(auditBoth(deriveTheme(essentials)).ok, 'AI-seeded theme not AA-clean');
  });

  test('coerceEssentials parses a JSON string (incl. prose-wrapped)', () => {
    const json = JSON.stringify(STARTERS[2].essentials);
    assert.ok(coerceEssentials(json, FALLBACK).ok);
    const wrapped = 'Here is your palette:\n```json\n' + json + '\n```\nEnjoy!';
    const r = coerceEssentials(wrapped, FALLBACK);
    assert.ok(r.ok, 'should extract the JSON object from surrounding prose');
  });

  test('coerceEssentials remaps aliased / snake_case keys', () => {
    const reply = {
      background: '#ffffff', bg_alt: '#eeeeee', heading: '#111111', body: '#333333',
      muted: '#999999', accent: '#2244cc', 'accent-soft': '#e7ecfb',
      success: '#1f7a4d', warning: '#b26a00', error: '#c0392b',
    };
    const { essentials, ok } = coerceEssentials(reply, FALLBACK);
    assert.ok(ok, 'aliased keys should all map');
    assert.equal(essentials.bg, '#ffffff');
    assert.equal(essentials.accentSoft, '#e7ecfb');
    assert.equal(essentials.fail, '#c0392b');
  });

  test('coerceEssentials fills missing/malformed keys from the fallback', () => {
    const reply = { bg: '#ffffff', accent: 'not-a-color', /* rest missing */ };
    const { essentials, filled, applied, ok } = coerceEssentials(reply, FALLBACK);
    assert.ok(!ok, 'incomplete reply is not ok');
    assert.ok(filled.includes('accent'), 'malformed accent → fallback');
    assert.ok(filled.includes('warn'), 'missing warn → fallback');
    assert.ok(applied.includes('bg'));
    assert.equal(essentials.accent, FALLBACK.accent);
    // still a complete, derivable set
    assert.ok(auditBoth(deriveTheme(essentials)).ok);
  });

  test('coerceEssentials on a no-model floor (echoed fallback) reads not-ok', () => {
    // The adapter floors json:true to the fallback object — every key equals
    // the fallback, so applied>0 but it is the SAME palette: treat as no-op.
    const r = coerceEssentials({}, FALLBACK); // empty reply ≈ floor
    assert.ok(!r.ok);
    assert.equal(r.applied.length, 0);
  });

  test('askMessages carries the token canon + the rampStrategy contract', () => {
    const sys = askMessages(FALLBACK, 'warm editorial').at(0).content;
    assert.match(sys, /OKLCH/, 'canon should explain the derivation space');
    assert.match(sys, /indaco/i, 'canon should include the worked example');
    assert.match(sys, /rampStrategy/, 'output contract should request a strategy');
    for (const s of RAMP_STRATEGIES) assert.match(sys, new RegExp(`"${s}"`));
  });

  test('askMessages requests an editable name + description for the export header', () => {
    const sys = askMessages(FALLBACK, 'warm editorial').at(0).content;
    assert.match(sys, /"name"/, 'output contract should request a name');
    assert.match(sys, /"description"/, 'output contract should request a description');
  });

  test('coerceEssentials slugifies the name + cleans the description (advisory metadata)', () => {
    const r = coerceEssentials({ ...STARTERS[1].essentials, name: 'Harbor Slate!', description: '  A calm, cool palette\nfor finance decks.  ' }, FALLBACK);
    assert.equal(r.name, 'harbor-slate', 'name is a valid engine slug');
    assert.equal(r.description, 'A calm, cool palette for finance decks.', 'description collapses whitespace');
    assert.ok(r.ok, 'name/description never block ok');
  });

  test('coerceEssentials accepts aliased name/description keys and degrades to empty', () => {
    const aliased = coerceEssentials({ ...STARTERS[1].essentials, title: 'Ember Dusk', caption: 'Warm and editorial.' }, FALLBACK);
    assert.equal(aliased.name, 'ember-dusk');
    assert.equal(aliased.description, 'Warm and editorial.');
    // absent → empty strings (the UI falls back to its own derived name)
    const bare = coerceEssentials(STARTERS[1].essentials, FALLBACK);
    assert.equal(bare.name, '');
    assert.equal(bare.description, '');
    // an unusable name (all punctuation / leading digits) slugs to ''
    assert.equal(coerceEssentials({ ...STARTERS[1].essentials, name: '123 !!!' }, FALLBACK).name, '');
  });

  test('coerceEssentials surfaces a normalized rampStrategy (advisory, never blocks ok)', () => {
    const clean = coerceEssentials({ ...STARTERS[1].essentials, rampStrategy: 'triad' }, FALLBACK);
    assert.equal(clean.rampStrategy, 'triad');
    assert.ok(clean.ok, 'a valid strategy must not change ok');
    // snake_case alias + unknown value both normalize, never throw.
    assert.equal(coerceEssentials({ ...STARTERS[1].essentials, ramp_strategy: 'analogous' }, FALLBACK).rampStrategy, 'analogous');
    assert.equal(coerceEssentials({ ...STARTERS[1].essentials, rampStrategy: 'bogus' }, FALLBACK).rampStrategy, 'spectrum');
    assert.equal(coerceEssentials(STARTERS[1].essentials, FALLBACK).rampStrategy, 'spectrum'); // absent → default
  });
});
