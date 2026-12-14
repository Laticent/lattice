#!/usr/bin/env node
/**
 * `lattice facts <deck.md>`: every fact Lente knows about a deck, from lib/core/deck-facts.mjs
 * (engineering/decisions/2026-12-12-lente-deck-facts.md §3 rule 7, slice F6).
 *
 *   lattice facts <deck.md> [--json] [--lens <id>] [--version <N>]
 *
 * The output names its `catalog` and `catalogHash`, so a reader knows which names it can expect. Every answer is one of
 * the five states (§3 rule 4). Slides are numbered from 1, in author order; Lente's slide ids live for one session and
 * are not printed. `--version` answers as an older catalog defines each name; a version this Lattice lacks is refused.
 * Every released version's output on a fixed set of decks is kept in test/fixtures/facts/<version>/, and a later build
 * must reproduce every answer whose name both versions know (test/unit/cli/facts-cli.test.js).
 *
 * `uses` (asked per component) and `cssModules` (an estimate against a style index; `lattice css` is the exact sheet) are
 * left out.
 *
 * Exit codes: 0 success · 1 the deck cannot be read · 2 usage error.
 */
import fs from 'node:fs';
import { CATALOG, CATALOG_HASH, CATALOG_VERSION, createDeckFacts, pinnedVersion } from '../core/deck-facts.mjs';
import { openDeck } from '../core/lente-host.mjs';

const USAGE = `usage: lattice facts <deck.md> [--json] [--lens <id>] [--version <N>]
  --json          one JSON record: catalog, catalogHash, deck, derived and slides
  --lens <id>     the derived facts of one lens's members (the deck facts stay the deck's)
  --version <N>   answer as catalog version N defines each name (this Lattice has 1 to ${CATALOG_VERSION})`;

/**
 * Every fact of `source`, as plain data: the record `--json` prints.
 * @param {string} source
 * @param {{ lens?: string, version?: number }} [o]
 */
export function deckFactsRecord(source, o = {}) {
  const version = pinnedVersion(o.version);
  const facts = createDeckFacts(openDeck(String(source ?? '')));
  const live = CATALOG.filter((r) => r.since <= version && !(r.retired !== undefined && r.retired <= version));
  /** @type {Record<string, unknown>} */
  const deck = {};
  for (const r of live) if (r.tier === 'deck') deck[r.name] = facts.get(r.name, { version });
  /** @type {Record<string, unknown>} */
  const derived = {};
  for (const r of live) if (r.tier === 'derived' && r.name !== 'uses' && r.name !== 'cssModules') derived[r.name] = facts.get(r.name, { version, ...(o.lens ? { lens: o.lens } : {}) });
  const slides = facts.doc.units.map((/** @type {{ id: string }} */ u, /** @type {number} */ i) => ({ n: i + 1, ...facts.slide(u.id, { version }) }));
  return { catalog: version, catalogHash: CATALOG_HASH, ...(o.lens ? { lens: o.lens } : {}), deck, derived, slides };
}

/** One answer as a short line of text. @param {any} a */
const said = (a) => ('value' in a ? JSON.stringify(a.value) + (a.estimate ? ' (estimate)' : '') : a.absent ? '(absent)' : a.unrecognized ? `(unrecognized: ${JSON.stringify(a.raw)})` : a.unknown ? `(unknown to catalog ${a.catalog})` : `(retired: use ${a.use})`);

function main(argv) {
  /** @type {{ file?: string, json: boolean, lens?: string, version?: number }} */
  const o = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      console.log(USAGE);
      return 0;
    }
    if (a === '--json') o.json = true;
    else if (a === '--lens' && argv[i + 1]) o.lens = argv[++i];
    else if (a === '--version' && argv[i + 1]) o.version = Number(argv[++i]);
    else if (!a.startsWith('-') && !o.file) o.file = a;
    else {
      console.error(`lattice facts: unknown argument ${JSON.stringify(a)}\n${USAGE}`);
      return 2;
    }
  }
  if (!o.file) {
    console.error(USAGE);
    return 2;
  }
  let source;
  try {
    source = fs.readFileSync(o.file, 'utf8');
  } catch (e) {
    console.error(`lattice facts: cannot read ${o.file}: ${/** @type {Error} */ (e).message}`);
    return 1;
  }
  let rec;
  try {
    rec = deckFactsRecord(source, o);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    console.error(`lattice facts: ${e.message}`);
    return 2;
  }
  if (o.json) {
    console.log(JSON.stringify(rec, null, 2));
    return 0;
  }
  console.log(`catalog ${rec.catalog} · ${rec.catalogHash.slice(0, 12)}${rec.lens ? ` · lens ${rec.lens}` : ''}`);
  for (const [k, a] of Object.entries(rec.deck)) console.log(`${k.padEnd(18)} ${said(a)}`);
  for (const [k, a] of Object.entries(rec.derived)) console.log(`${k.padEnd(18)} ${said(a)}`);
  for (const s of rec.slides) console.log(`slide ${String(s.n).padEnd(4)} ${said(s.component)} · ${said(s.title)} · ${said(s.words)} words${s.hidden?.value ? ' · hidden' : ''}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
