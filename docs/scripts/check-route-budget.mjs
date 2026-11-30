// Per-route payload ledger — a BLOCKING build gate on the bytes a route ships.
//
// WHY THIS EXISTS. The Studio's eager JS grew from 615KB gz (2026-07-19, right after
// the Editor lazy split shipped) to 976KB gz a month later — heavier than the 816KB
// that split was written to fix — and nothing noticed. The only payload watch was
// `perf-nightly.yml`: nightly, non-blocking, and relative at 3%/10KB, which at this
// route's weight is roughly 40KB of headroom PER DAY. Slow accretion is exactly the
// failure mode a relative nightly cannot see, and it is what happened.
// See engineering/decisions/2026-08-17-studio-dynamic-loading-audit.md §7, §9.7.
//
// AND THAT NIGHTLY WATCH NO LONGER MEASURES BYTES AT ALL, which is why this ledger covers
// all five routes it measures rather than two. The nightly itself still runs — it watches
// LCP, CLS, TBT and the perf score, the things only a browser can see. Only the bytes moved.
//
// `script-size` claimed to be deterministic and was not: it summed Lighthouse NETWORK
// records, so it measured what happened to load during a visit. Across 140 (commit, URL, form-factor) triples read two or more times on an
// IDENTICAL commit, 35% moved further than its own 3% tolerance and the worst moved
// 104KB on a ~200KB page — surviving a median of three runs. A tolerance band wide
// enough to swallow that is 52%, which would pass a doubling of the payload, so the
// metric was deleted rather than widened (2026-09-05) and the three routes it covered
// joined this ledger. `check-route-budget.test.mjs` pins the two lists equal, so a route
// cannot be added to one and forgotten in the other.
// See engineering/decisions/2026-09-02-alarm-channel-saturation.md.
//
// WHY BYTES CAN BE GATED WHERE WALL CLOCK CANNOT. 2026-08-03-performance-guard.md
// established the rule: a shared runner cannot resolve anything smaller than ~2x, so
// durations became a nightly alarm and only DETERMINISTIC COUNTS gate the merge. Bytes
// off a built artifact are deterministic — same input, same number, no runner variance,
// nothing to flake.
//
// WHY IT IS A LEDGER AND NOT A THRESHOLD. 2026-06-15-docs-perf-gating-policy.md retired
// the old per-PR Lighthouse budget for TWO reasons: runner flapping AND absolute
// thresholds ROTTING as the site legitimately grows. Determinism answers the first only.
// So this follows the `tools/check-ownership.js` idiom the repo already uses for HARD
// RULES #20/#22/#26 — a committed budget that fails BOTH ways:
//
//   • OVER  → the route grew past its CEILING. Give the bytes back; raising a ceiling is
//             the owner's decision, made rarely, in its own PR.
//   • UNDER → the route is now well below its SOFT target, so the target is STALE-LOOSE
//             and must be ratcheted down. Without this the ledger rots into a number nobody
//             has to respect, and a hard-won reduction is silently re-spendable.
//
// THREE LAYERS (2026-09-29). The first cut had one number per metric, set to "the measurement
// plus about 280 bytes", so nearly every PR that touched the Studio edited the same line of
// route-budget.json: 14 of 49 commits on main in about 36 hours, and any two conflicted.
// Now each metric has a SOFT target and a CEILING (`hard`), both in route-budget.json:
//   1. A PR that keeps a route at or under soft may add up to PR_ALLOWANCE_BYTES of eager JS
//      without a word. Every byte that lands ABOVE soft must be declared, per route, in the
//      PR's own file under docs/route-budget.d/ (`studio: +5123` plus why). One file per PR,
//      so explanations never conflict.
//   2. Between soft and the ceiling the build passes; past the ceiling it fails.
//   3. Moving either number is a reset with a history entry (`route-budget:rebaseline`); a
//      test holds route-budget.json to the newest entry, so a ledger-only hand edit fails,
//      and CI flags any raise over the base on the summary page for the owner to see.
// The adversarial review that shaped this: engineering/decisions/2026-09-29-route-budget-soft-hard.md.
//
// This gate does NOT try to be a performance model. It counts bytes on five routes: the two
// heavy app shells and the three content routes that joined in 2026-09.
//
// WHAT IT COUNTS: every `/_astro/*.js` the route's HTML references, PLUS everything those
// chunks import statically, transitively. Until 2026-09-29 it counted only the HTML's direct
// references, which on the content routes missed React and the shared UI chunks their islands
// import (183KB gz of 260KB on home). It deliberately does not follow dynamic `import()`
// (that is the whole point of a lazy boundary), so code a page loads with `import()` at
// startup is only counted when inject-modulepreload.mjs lists it. It cannot see a script
// served from outside `/_astro/` except the engine (below), inline scripts except as HTML
// bytes, or CSS. So this is a deterministic watch on the EAGER JS path, not a payload total.
//
// THE ENGINE, `engineJsGz` (2026-10-14). The engine (`lattice-playground.js`) and the preview
// runtime (`lattice-runtime.js`) are served from `/playground/v/<hash>/`, not `/_astro/`, so
// `eagerJsGz` never saw them. Unwatched, the runtime grew from 163KB gz (2026-08-17 audit) to
// 383KB gz by 2026-10-14. `engineJsGz` counts the boot entries a route names (the ESM engine
// `esm/engine.js` since the same day, or the single-file `lattice-playground.js` before it, and
// the runtime), plus every file they import statically; the lazy providers beside them (KaTeX,
// dagre, Mermaid, the `esm/chart-*.js` kernels) load on demand and are not counted, for the same
// reason `import()` is not — and since 2026-10-15 two metrics of their own watch them, on the
// Studio only: `chartKernelGz`, `chartKernelsGz` and `lintCoreGz` (see LAZY_BUDGET_ROUTE). Bytes are a proxy for parse+hydrate,
// which — because the service worker serves /_astro/ cache-first — is the cost that
// actually RECURS per launch.
//
// Runs post-`astro build` in the docs `build` script, which `docs-build` runs in CI, and
// `docs-build` is in ci.needs — so this blocks the merge. Standalone:
// `npm run check:route-budget` (needs a built dist/).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..');
const DIST = path.join(HERE, '..', 'dist');
const LEDGER_PATH = path.join(HERE, '..', 'route-budget.json');
const HISTORY_PATH = path.join(HERE, '..', 'route-budget.history.md');
const HISTORY_ANCHOR = '<!-- resets: newest first, below this line -->';
const FRAGMENT_DIR = path.join(HERE, '..', 'route-budget.d');

// How far BELOW its budget a route may drift before the budget counts as stale-loose.
//
// PROPORTIONAL, and sized from measured behavior rather than taste. Three inputs:
//   • the audit measured ~0.4%/day of real drift on this route (~2.6KB/day at today's
//     weight), so a 5% floor is roughly a fortnight of ordinary churn — frequent enough
//     to catch accretion, rare enough that most PRs never touch the ledger;
//   • gzip output is implementation-dependent, so a CI Node/zlib bump can move the total
//     by more than a percent on its own. An absolute few-KB band would red-build on a
//     runtime upgrade that changed nothing about the app;
//   • the first cut of this gate used 12KB/20KB absolute, which left the studio route
//     ~4KB of room below budget — and the very next real improvement (taking theme-core
//     off the eager path, −10.7KB) tripped it. A gate that fires on its own wins is a
//     gate people learn to silence.
const STALE_SLACK_PCT = 0.05;

// A route's ceiling starts this far above its soft target, and a reset that moves the
// ceiling (`--ceiling`) puts it back there. The owner set 10% on 2026-09-29: room for weeks
// of growth, so the ceiling is a decision made rarely rather than a ritual every two days.
export const CEILING_PCT = 0.1;

// How much eager JS a PR may add to a route without a word, as long as the route stays at or
// under its soft target. The owner set 2KB: 8 of the Studio's last 10 raises before the switch
// were under it (the two over were +2,220 and +5,202 bytes).
export const PR_ALLOWANCE_BYTES = 2048;

export const METRICS = ['eagerJsGz', 'engineJsGz', 'htmlRaw', 'chartKernelGz', 'chartKernelsGz', 'lintCoreGz'];

const kb = (n) => `${(n / 1024).toFixed(1)}KB`;
export const ceilingFor = (soft) => soft + Math.round(soft * CEILING_PCT);

// Static imports in a minified chunk: `import{a}from"./x.js"`, `import"./x.js"`,
// `export{b}from"./x.js"`. Not `import("./x.js")`: the `(` never matches.
const STATIC_IMPORT = /(?<![\w$.])(?:import|export)\s*(?:[^'"()]*?\bfrom\s*)?["']\.\/([A-Za-z0-9._-]+\.js)["']/g;

// THREE HASHES MOVE WITH ANY ENGINE CHANGE AND GZIP DIFFERENTLY (followups.d/2718-p5).
//   • The asset version, `/playground/v/<12 hex>/`, which sync-playground-assets.mjs hashes from
//     every staged asset. Two `_astro` chunks carry it (authoring-door, code-record-source).
//   • Rollup's chunk file names, `name.<8 chars>.js`. Those two chunks are content-hashed, so a new
//     version renames them, and the rename cascades: every chunk that imports or preloads them
//     names a different file, and so do the chunks that import THOSE. A bundle-free PR then moved
//     StudioIsland +3, architect -2 and so on, and an over-soft route owed a declaration for it
//     (#2708, #2718). Found by building one tree twice with only the version changed: the version
//     string is in no EAGER chunk, so replacing it alone changed zero bytes.
//   • esbuild's engine chunk names, `chunk-<8 A-Z0-9>.js`, which `esm/engine.js` and `esm/chart-*.js`
//     name in their imports. A CI runner showed all 29 differ between base and PR. They are in
//     engineJsGz, chartKernelGz, chartKernelsGz and lintCoreGz (ledger-checked, not base-compared),
//     never in eagerJsGz, so they do not move the per-PR allowance; they can tip a metric near a limit.
// The gate gzips each chunk with all three replaced by a fixed string of the SAME LENGTH. Only the
// measured copy changes: STATIC_IMPORT and every file lookup still read the real text, and the
// fixed lengths mean no real size move is hidden. Zeros gzip a little smaller than random
// characters, so absolute numbers fall about 1% (studio 508630 against 514320 on one build), well
// inside STALE_SLACK_PCT; base and PR are measured by this same code, so the allowance is unaffected.
const ASSET_VERSION = /\/playground\/v\/[a-f0-9]{12}\//g;
const ASSET_VERSION_FIXED = '/playground/v/000000000000/';
const CHUNK_HASH = /\.[A-Za-z0-9_-]{8}\.js(?![\w-])/g;
const CHUNK_HASH_FIXED = '.00000000.js';
const ESBUILD_CHUNK = /chunk-[A-Z0-9]{8}\.js(?![\w-])/g;
const ESBUILD_CHUNK_FIXED = 'chunk-00000000.js';
export const withFixedHashes = (buf) =>
	Buffer.from(buf.toString('latin1').replace(ASSET_VERSION, ASSET_VERSION_FIXED).replace(CHUNK_HASH, CHUNK_HASH_FIXED).replace(ESBUILD_CHUNK, ESBUILD_CHUNK_FIXED), 'latin1');

/**
 * Walk a module graph from `entries` (paths relative to `dist`), following static imports
 * only, and return the gzip total of every file reached that is not in `exclude`, plus the
 * set reached. A file the graph names that is not on disk is a BROKEN BUILD, and skipping it
 * would under-count, which this gate would then report as "STALE, ratchet it down",
 * laundering the breakage into a smaller committed budget. So it throws instead.
 */
function closure(entries, dist, exclude = new Set(), owner = 'the route') {
	const seen = new Set(entries);
	const queue = [...entries];
	let gz = 0;
	// Each file's share, under its name with the content hash fixed, so a base build and a PR build
	// name the same chunk alike and a byte overage can say which file grew (followup 2749-p3 route-budget delta).
	const files = {};
	while (queue.length) {
		const rel = queue.pop();
		const file = path.join(dist, rel);
		if (!fs.existsSync(file)) {
			throw new Error(`check-route-budget: ${owner} needs /${rel}, which is not in dist/ — the build is broken, not smaller.`);
		}
		const src = fs.readFileSync(file);
		if (!exclude.has(rel)) {
			const n = zlib.gzipSync(withFixedHashes(src), { level: 6 }).length;
			gz += n;
			const key = withFixedHashes(Buffer.from(rel, 'latin1')).toString('latin1');
			files[key] = (files[key] || 0) + n;
		}
		for (const m of src.toString('utf8').matchAll(STATIC_IMPORT)) {
			const next = path.posix.join(path.posix.dirname(rel), m[1]);
			if (!seen.has(next)) {
				seen.add(next);
				queue.push(next);
			}
		}
	}
	return { gz, seen, files };
}

/**
 * The files whose gzip bytes changed most between two `eagerFiles` maps, largest change first, as
 * `name +N` / `name -N` (a file only one side has counts in full). PURE. The answer to "this PR adds
 * 13 bytes and changes no code: where are they?" — a shared chunk that a dependency or a generated
 * file grew, named instead of guessed (#2785 went 69 bytes over through one).
 */
export function grewFiles(actualFiles, baseFiles, n = 5) {
	if (!actualFiles || !baseFiles) return [];
	const names = new Set([...Object.keys(actualFiles), ...Object.keys(baseFiles)]);
	return [...names]
		.map((f) => [f, (actualFiles[f] || 0) - (baseFiles[f] || 0)])
		.filter(([, d]) => d !== 0)
		.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || (a[0] < b[0] ? -1 : 1))
		.slice(0, n)
		.map(([f, d]) => `${f} ${d > 0 ? '+' : '-'}${Math.abs(d)}`);
}

/**
 * A route's EAGER JS: every `/_astro/*.js` referenced in its HTML and, transitively, every
 * chunk those import statically — all of which the browser fetches before the route is
 * interactive. It does NOT follow dynamic `import()`, which is the whole point of a lazy
 * boundary. The two lazy metrics are measured for LAZY_BUDGET_ROUTE only (see there).
 */
export function measure(route, routeHtml, dist = DIST) {
	const html = fs.readFileSync(path.join(dist, routeHtml), 'utf8');
	// The lookahead ends the name at `.js`: a content hash may itself start with `js` (`landing.jss7kTPN.css`), and without
	// it that stylesheet read as a missing `landing.js` and failed the build (PR 2985).
	const direct = [...new Set((html.match(/\/_astro\/[A-Za-z0-9._-]+\.js(?![\w.-])/g) || []).map((r) => r.slice(1)))];
	const eager = closure(direct, dist, new Set(), routeHtml);
	const engine = measureEngine(html, dist);
	const out = { eagerJsGz: eager.gz, engineJsGz: engine.gz, htmlRaw: Buffer.byteLength(html), chunks: eager.seen.size, eagerFiles: eager.files };
	if (route === LAZY_BUDGET_ROUTE) {
		Object.assign(out, measureCharts(engine, dist), measureLintCore(engine, dist));
	}
	return out;
}

// The engine's boot entries. Everything else under /playground/v/<hash>/ is a lazy provider.
const ENGINE_ENTRY = /\/playground\/v\/[a-f0-9]+\/(?:esm\/engine|lattice-playground|lattice-runtime)\.js/g;

/** The engine a route names: its boot entries plus their static imports, gzipped. */
function measureEngine(html, dist = DIST) {
	const entries = [...new Set(html.match(ENGINE_ENTRY) || [])].map((u) => u.slice(1));
	return { entries, ...closure(entries, dist, new Set(), 'the route\'s engine') };
}

// ── The code that loads with import() (2026-10-15) ─────────────────────────────────────────
//
// eagerJsGz and engineJsGz stop at import(), on purpose, so two lazy payloads grew where no
// gate looked: a chart kernel (map is ~78KB gz beyond the engine) and the lint core. These two
// metrics watch them. Both count only the bytes BEYOND the engine the route already loaded,
// because that is what the lazy load costs a visitor. (Since 2026-10-15 the lint core is an entry
// of the ESM engine build, esm/lint.js, so it shares the engine's chunks; the door that loads it
// is a few hundred bytes in /_astro/ and is not counted.)
//
// They are measured on ONE route. The chart kernels are the same files on every route that
// loads the ESM engine, so a per-route copy would be the same number five times, and every
// reset would write five rows for one change. The Studio is the route that loads both.
export const LAZY_BUDGET_ROUTE = 'studio';

/**
 * chartKernelGz: the LARGEST closure of one `esm/chart-<layout>.js` beyond the engine. A deck
 * pays for the kernels it names, so the largest is the worst a single chart costs. Also
 * returns which kernel that is, for the report.
 *
 * chartKernelsGz: the UNION of every kernel's closure beyond the engine, each shared chunk
 * counted once. The largest alone cannot see a smaller kernel grow while it stays under the
 * largest (hub-spoke had 36KB of room on 2026-10-15); the union moves with growth in ANY
 * kernel or in the chunks they share. The owner picked it on 2026-10-15 (engine-spine note §11).
 */
function measureCharts(engine, dist) {
	const esm = engine.entries.find((e) => e.endsWith('/esm/engine.js'));
	// Without the ESM engine there are no kernels to find, and returning nothing would let the
	// metric drop out of the gate unseen, so stop instead.
	if (!esm) throw new Error('check-route-budget: the studio route no longer names esm/engine.js, so chartKernelGz has no kernels to measure. Teach measureCharts where the kernels live now.');
	const dir = path.posix.dirname(esm);
	const kernels = fs.readdirSync(path.join(dist, dir)).filter((f) => /^chart-[a-z0-9-]+\.js$/.test(f));
	if (!kernels.length) {
		throw new Error(`check-route-budget: /${dir}/ has no chart-*.js kernels — the build is broken, not smaller.`);
	}
	// A kernel the engine imports statically is counted as engine, so it would vanish from both
	// chart metrics and the gate would bank that as a win. It is the opposite: it is on startup.
	const eager = kernels.filter((k) => engine.seen.has(`${dir}/${k}`));
	if (eager.length) {
		throw new Error(`check-route-budget: the engine imports ${eager.join(', ')} statically, so that chart kernel is back on startup. Kernels load on demand by design (engine-spine note §11).`);
	}
	let chartKernelGz = 0;
	let chartKernel = '';
	for (const k of kernels.sort()) {
		const { gz } = closure([`${dir}/${k}`], dist, engine.seen, `/${dir}/${k}`);
		if (gz > chartKernelGz) [chartKernelGz, chartKernel] = [gz, k];
	}
	const chartKernelsGz = closure(kernels.map((k) => `${dir}/${k}`), dist, engine.seen, `/${dir}/chart-*.js`).gz;
	return { chartKernelGz, chartKernelsGz, chartKernel };
}

/**
 * lintCoreGz: the lint core, `esm/lint.js` beside the engine (engine-spine note §10), plus its static
 * imports, beyond the engine's own closure: the chunks they share are already loaded.
 */
function measureLintCore(engine, dist) {
	const esm = engine.entries.find((e) => e.endsWith('/esm/engine.js'));
	if (!esm) throw new Error('check-route-budget: the studio route no longer names esm/engine.js, so lintCoreGz has no lint core to find beside it.');
	const lint = `${path.posix.dirname(esm)}/lint.js`;
	if (!fs.existsSync(path.join(dist, lint))) {
		throw new Error(`check-route-budget: /${lint} is missing. The lint core moved; teach measureLintCore where it lives now, or this metric measures nothing.`);
	}
	// An engine that imports the lint core statically would measure as ~0 beyond the engine, and the
	// gate would call that a win to bank. It is the opposite: the lint core is back on startup.
	if (engine.seen.has(lint)) {
		throw new Error('check-route-budget: the engine imports esm/lint.js statically, so the lint core is back on startup. It loads after first paint by design (engine-spine note §5).');
	}
	return { lintCoreGz: closure([lint], dist, engine.seen, `/${lint}`).gz };
}

/**
 * Compare one route's measurement against its soft target and ceiling. PURE — no fs, no
 * dist — so it is unit-testable without a built site (the docs test tier runs before
 * `npm run build`, so a dist-dependent test would silently skip in CI).
 *
 * Returns { problems, warnings }: problems fail the build, warnings print and pass.
 */
export function evaluateRoute(route, actual, budget, slackPct = STALE_SLACK_PCT) {
	const problems = [];
	const warnings = [];
	for (const metric of METRICS) {
		const { soft, hard } = budget[metric] ?? {};
		const got = actual[metric];
		if (typeof soft !== 'number' || typeof hard !== 'number' || typeof got !== 'number') continue;
		if (got > hard) {
			problems.push(
				`${route} ${metric}: ${kb(got)} EXCEEDS its ceiling ${kb(hard)} (soft ${kb(soft)}, +${kb(got - hard)} past the ceiling).\n` +
					`    Give the bytes back. Raising a ceiling is the owner's decision, made rarely and in its own PR\n` +
					`    (\`npm run route-budget:rebaseline -- --raise --ceiling --reason "..."\` after the owner's OK),\n` +
					`    or inside this PR from an approved plan's allowance (\`-- --plan\`, docs/route-budget.d/README.md).`,
			);
		} else if (got > soft) {
			warnings.push(`${route} ${metric}: ${kb(got)} is ${kb(got - soft)} over its soft target ${kb(soft)}; ${kb(hard - got)} left before the ceiling ${kb(hard)}.`);
		} else if (got < soft - Math.round(soft * slackPct)) {
			problems.push(
				`${route} ${metric}: ${kb(got)} is ${kb(soft - got)} under its soft target ${kb(soft)} — the budget is STALE.\n` +
					`    Ratchet it down to ${got} (${kb(got)}) so the win is banked and cannot be silently re-spent:\n` +
					`    \`npm run route-budget:rebaseline -- --reason "<what shrank>"\` does it and records it.`,
			);
		}
	}
	return { problems, warnings };
}

/**
 * The bytes of growth a PR may add to a route without declaring them: up to
 * PR_ALLOWANCE_BYTES, and only the part that stays at or under soft. PURE.
 */
export const freeBytes = (base, soft, allowance = PR_ALLOWANCE_BYTES) => Math.max(0, Math.min(allowance, soft - base));

/**
 * Hold one route's growth against `main` to the allowance. PURE. `declared` is the bytes
 * this PR's explanation files declare for the route (`studio: +5123`). Returns
 * { problems, line }.
 */
export function evaluateAllowance(route, actual, base, soft, declared = 0, allowance = PR_ALLOWANCE_BYTES) {
	if (typeof actual?.eagerJsGz !== 'number' || typeof base?.eagerJsGz !== 'number' || typeof soft !== 'number') {
		return { problems: [], line: `${route} eagerJsGz: no main number to compare against` };
	}
	const delta = actual.eagerJsGz - base.eagerJsGz;
	const owed = delta - freeBytes(base.eagerJsGz, soft, allowance);
	// Which files moved: a base measured before this field existed has no map, and then nothing is named.
	const grew = delta !== 0 ? grewFiles(actual.eagerFiles, base.eagerFiles) : [];
	const line = `${route} eagerJsGz ${delta >= 0 ? '+' : '-'}${Math.abs(delta)} bytes vs main${owed > 0 ? `, ${owed} to declare (declared ${declared})` : ''}${grew.length ? ` (${grew.join(', ')})` : ''}`;
	if (owed > 0 && declared < owed) {
		return {
			line,
			problems: [
				`${route} eagerJsGz: this PR adds ${delta} bytes of eager JS vs main, and ${owed} of them are not free\n` +
					`    (a PR gets up to ${allowance} bytes, and only while the route stays at or under soft ${soft}).\n` +
					(grew.length ? `    Grew most (gzip bytes, hashes fixed): ${grew.join(', ')}.\n` : '') +
					`    Give bytes back, or add docs/route-budget.d/<slug>.md to this PR with the line \`${route}: +${owed}\`\n` +
					`    and a sentence on what grew and why. One file per PR; the next reset folds it into the history.`,
			],
		};
	}
	return { problems: [], line };
}

/**
 * Per-route byte declarations in explanation files: lines like `studio: +5123`. A file
 * counts only if it also says something besides declarations. PURE.
 */
export function parseDeclarations(text) {
	const out = {};
	let prose = false;
	for (const raw of text.split('\n')) {
		const line = raw.trim();
		const m = line.match(/^[-*]?\s*`?([a-z][a-z0-9-]*):\s*\+(\d+)`?\s*$/);
		if (m) out[m[1]] = (out[m[1]] || 0) + Number(m[2]);
		// A plan allowance's `allowance:` and `plan:` lines are numbers and a link, not a reason.
		else if (line && !isAllowanceShaped(line)) prose = true;
	}
	return prose ? out : {};
}

// A PLAN ALLOWANCE (the owner's decision 3, 2026-11-29: a size budget is set at plan time). An
// approved 🗺️ plan (engineering/workflow/fleet.md §🗺️ Plan gate) carries a byte allowance per route.
// A feature PR on that plan spends part of it by adding, to its own explanation file, the plan
// link and one line per route: `allowance: studio +12000 of 20000`. That PR raises the route's
// eager-JS CEILING by exactly the bytes it spends, inside the same PR
// (`route-budget:rebaseline -- --plan`), with no separate reset PR and no ask. Spends already
// on the base under the same plan count against the total, so the allowance runs out across the
// plan's PRs, not per PR. The rules and their limits: the 2026-09-29 decision doc, §9.
//
// Only a line shaped like one is read as one (`allowance: <route> +…`, `plan: https://…`), so
// a reason sentence that happens to start with "plan:" stays prose.
const ALLOWANCE_SHAPED = /^[-*]?\s*`?(?:allowance:\s*[a-z][a-z0-9-]*\s+\+|plan:\s*https?:)/;
const ALLOWANCE_LINE = /^[-*]?\s*`?allowance:\s*([a-z][a-z0-9-]*)\s+\+(\d+)\s+of\s+(\d+)`?\s*$/;
// The plan card is a comment on a pull request or an issue. The key is the comment alone
// (`<owner>/<repo>#issuecomment-<id>`, lower-cased): GitHub serves one comment under both `pull/N`
// and `issues/N`, and its id is unique, so no other spelling of the link can start a new total.
const PLAN_LINE = /^[-*]?\s*`?plan:\s*https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(pull|issues)\/(\d+)#issuecomment-(\d+)`?\s*$/;
const isAllowanceShaped = (line) => ALLOWANCE_SHAPED.test(line);

/**
 * A plan allowance in one explanation file: the plan's key and the bytes this file spends per
 * route, out of the plan's total. PURE. `problems` lists a malformed allowance-shaped line, an
 * allowance with no plan link, a plan link with no allowance, a repeated line, and a spend
 * larger than its total.
 */
export function parseAllowance(text) {
	const out = { plan: null, routes: {}, problems: [] };
	for (const raw of text.split('\n')) {
		const line = raw.trim();
		if (!isAllowanceShaped(line)) continue;
		const a = line.match(ALLOWANCE_LINE);
		const p = line.match(PLAN_LINE);
		if (a) {
			const [, route, spent, total] = a;
			if (out.routes[route]) out.problems.push(`two allowance lines for ${route}`);
			else out.routes[route] = { spent: Number(spent), total: Number(total) };
			if (Number(spent) > Number(total)) out.problems.push(`allowance: ${route} spends ${spent} of ${total}, more than the plan allows`);
		} else if (p) {
			const key = `${p[1]}/${p[2]}#issuecomment-${p[5]}`.toLowerCase();
			if (out.plan) out.problems.push('two plan lines');
			else out.plan = key;
		} else {
			out.problems.push(
				`"${line}" is not \`allowance: <route> +<bytes> of <total>\` or \`plan: https://github.com/<owner>/<repo>/pull/<N>#issuecomment-<id>\``,
			);
		}
	}
	if (Object.keys(out.routes).length && !out.plan) out.problems.push('an allowance needs a `plan:` line linking the approved 🗺️ plan card');
	if (out.plan && !Object.keys(out.routes).length) out.problems.push('a plan line needs at least one `allowance:` line');
	return out;
}

/**
 * The explanation files a reset folds into the history: those that declare a route it raises.
 * A plan allowance file is never folded: it is the record of what its plan has spent, and the
 * plan's later PRs count it (evaluatePlanAllowance). PURE.
 */
export const foldable = (fragments, raisedRoutes) =>
	fragments.filter((f) => !hasAllowance(f.text) && Object.keys(parseDeclarations(f.text)).some((r) => raisedRoutes.has(r)));

/** True when a file carries any plan allowance, valid or not. PURE. */
export const hasAllowance = (text) => text.split('\n').some((l) => isAllowanceShaped(l.trim()));

/**
 * Hold this PR's ceiling raises to its plan allowance. PURE.
 * - `raises`: what the PR's ledger raises over the base, `{ route, metric, key, was, now }`.
 * - `added`: `{ name, text }` for each explanation file this PR adds.
 * - `earlier`: the same for each file already on the base (spends already made).
 * - `changed`: `{ status, name, text }` for each base file this PR deletes, edits or renames
 *   (`git diff --name-status -M`; `text` is the base's copy).
 * Returns { problems, covered, notes }: `covered` holds the raises the allowance pays for, so
 * the caller does not also flag them as needing a reset PR of their own.
 */
export function evaluatePlanAllowance(raises, added, earlier = [], changed = []) {
	const problems = [];
	const notes = [];
	const covered = [];
	// An earlier plan file is the record of what the plan already spent. Removing or editing it
	// would refill the plan for every PR after this one, so only a reset that raises the route's
	// soft target (which closes the plan's accounting on purpose, with the owner's OK) may.
	const softRaised = new Set(raises.filter((r) => r.metric === 'eagerJsGz' && r.key === 'soft').map((r) => r.route));
	for (const c of changed) {
		if (!hasAllowance(c.text)) continue;
		const a = parseAllowance(c.text);
		const routes = Object.keys(a.routes);
		if (routes.length && routes.every((r) => softRaised.has(r))) {
			// Allowed, and said aloud: removing the record closes the plan's accounting for these routes.
			for (const r of routes) notes.push(`${r}: this reset closes plan ${a.plan} (${c.name}: ${a.routes[r].spent} of ${a.routes[r].total} spent)`);
			continue;
		}
		problems.push(
			`docs/route-budget.d/${c.name}: this PR ${c.status === 'D' ? 'deletes' : c.status.startsWith('R') ? 'renames' : 'edits'} an earlier plan allowance file. ` +
				'It records what the plan already spent; only a reset that raises the route\'s soft target may remove it.',
		);
	}
	const mine = {}; // route → { spent, total, plan }
	for (const f of added) {
		const a = parseAllowance(f.text);
		for (const p of a.problems) problems.push(`docs/route-budget.d/${f.name}: ${p}`);
		if (a.problems.length) continue;
		for (const [route, { spent, total }] of Object.entries(a.routes)) {
			const m = mine[route];
			if (m && (m.plan !== a.plan || m.total !== total)) {
				problems.push(`${route}: this PR's files name two allowances (${m.plan} of ${m.total}, ${a.plan} of ${total}); one plan per route per PR`);
				continue;
			}
			mine[route] = { plan: a.plan, total, spent: (m?.spent || 0) + spent };
		}
	}
	for (const [route, m] of Object.entries(mine)) {
		let before = 0;
		for (const f of earlier) {
			const a = parseAllowance(f.text);
			if (a.plan !== m.plan || !a.routes[route]) continue;
			if (a.routes[route].total !== m.total) {
				problems.push(`${route}: ${f.name} gives plan ${m.plan} a total of ${a.routes[route].total}, this PR says ${m.total}; the plan has one total`);
			}
			before += a.routes[route].spent;
		}
		if (before + m.spent > m.total) {
			problems.push(
				`${route}: the plan allowance ran out. ${m.plan} allows +${m.total}; earlier PRs spent ${before}, and this PR asks for ${m.spent}.\n` +
					`    Give bytes back, or ask the owner to raise the plan's allowance (engineering/workflow/fleet.md §🗺️ Plan gate).`,
			);
			continue;
		}
		// A spend is what the ceiling rose by, exactly: a spend with no raise would use up the plan for nothing.
		const raise = raises.find((r) => r.route === route && r.metric === 'eagerJsGz' && r.key === 'hard');
		const by = raise ? raise.now - raise.was : 0;
		if (by !== m.spent) {
			problems.push(
				`${route} eagerJsGz: this PR spends +${m.spent} of its plan allowance, but the ceiling rises ${by} bytes` +
					`${raise ? ` (${raise.was} -> ${raise.now})` : ''}. The two must match: run \`route-budget:rebaseline -- --plan\`, or spend only what the ceiling needs.`,
			);
			continue;
		}
		covered.push(raise);
		notes.push(`${route}: plan allowance ${m.plan}: this PR spends +${m.spent}; ${m.total - before - m.spent} of +${m.total} left after it`);
	}
	return { problems, covered, notes };
}

/**
 * The ceiling a plan allowance moves: to the BASE's ceiling plus exactly the bytes this PR spends,
 * and only when the route is over the base's ceiling now. Counting from the base, not from this
 * branch's ledger, makes a second run after an edited spend land on the same number. PURE.
 * `baseRoutes` is the base's ledger routes; without it, the current ledger stands in. Returns
 * { changes, refused } like `rebaseline`.
 */
export function planRaise(ledgerRoutes, measured, spends, baseRoutes = ledgerRoutes) {
	const changes = [];
	const refused = [];
	for (const [route, spent] of Object.entries(spends)) {
		const now = ledgerRoutes[route]?.eagerJsGz;
		const base = baseRoutes[route]?.eagerJsGz ?? now;
		const budget = now && base ? { soft: now.soft, hard: base.hard, current: now.hard } : null;
		const got = measured[route]?.eagerJsGz;
		if (!budget || typeof got !== 'number') {
			refused.push({ route, metric: 'eagerJsGz', why: 'the route has no eager-JS budget or measurement' });
			continue;
		}
		const change = { route, metric: 'eagerJsGz', from: budget.soft, to: budget.soft, hardFrom: budget.current, hardTo: budget.hard + spent };
		const was = `ceiling ${budget.hard}`;
		if (got <= budget.hard) refused.push({ route, metric: 'eagerJsGz', why: `${was}: the route is still under it (${got}); nothing to raise, so spend nothing` });
		else if (got > budget.hard + spent) refused.push({ route, metric: 'eagerJsGz', why: `${was}: the route is ${got - budget.hard} bytes over it, more than the +${spent} this PR's allowance spends` });
		else changes.push(change);
	}
	return { changes, refused };
}

/** Declarations from the explanation files this PR ADDS, relative to `baseSha`. */
function addedDeclarations(baseSha) {
	const out = execFileSync('git', ['diff', '--name-only', '--diff-filter=A', baseSha, 'HEAD', '--', 'docs/route-budget.d/'], {
		cwd: REPO,
		encoding: 'utf8',
	});
	const totals = {};
	for (const f of out.split('\n')) {
		if (!/^docs\/route-budget\.d\/[^/]+\.md$/.test(f) || f.endsWith('/README.md')) continue;
		for (const [route, n] of Object.entries(parseDeclarations(fs.readFileSync(path.join(REPO, f), 'utf8')))) {
			totals[route] = (totals[route] || 0) + n;
		}
	}
	return totals;
}

/**
 * The explanation files this PR ADDS, the ones already on `baseSha` (read from the base), and
 * the base files it deletes, edits or renames (`changed`, with the base's text). Each
 * `{ name, text }`. `worktree`: count files added in the working tree too, committed or not, for
 * `--plan`, which runs before the author commits. Throws when git cannot read `baseSha` (a base
 * CI could not fetch); the caller decides what that means.
 */
export function explanationFiles(baseSha, { worktree = false, repo = REPO } = {}) {
	const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
	const DIR = 'docs/route-budget.d/';
	const isFile = (f) => /^docs\/route-budget\.d\/[^/]+\.md$/.test(f) && !f.endsWith('/README.md');
	const read = (f) => ({ name: path.basename(f), text: fs.readFileSync(path.join(repo, f), 'utf8') });
	const fromBase = (f) => ({ name: path.basename(f), text: git('show', `${baseSha}:${f}`) });
	const head = worktree ? [baseSha] : [baseSha, 'HEAD'];
	// -M and --no-renames are spelled out so a checkout's diff.renames setting cannot change what counts.
	const status = git('diff', '--name-status', '-M', ...head, '--', DIR)
		.split('\n')
		.filter(Boolean)
		.map((l) => l.split('\t'));
	const names = status.filter(([st]) => st === 'A').map(([, f]) => f);
	if (worktree) names.push(...git('ls-files', '--others', '--exclude-standard', '--', DIR).split('\n'));
	const added = [...new Set(names)].filter(isFile).map(read);
	// A rename carries its new name too: the new file is counted as added, the old one as changed.
	for (const [st, , to] of status) if (st.startsWith('R') && isFile(to)) added.push(read(to));
	const changed = status
		.filter(([st, f]) => (st === 'D' || st === 'M' || st.startsWith('R')) && isFile(f))
		.map(([st, f]) => ({ status: st, ...fromBase(f) }));
	const earlier = git('ls-tree', '-r', '--name-only', baseSha, '--', DIR).split('\n').filter(isFile).map(fromBase);
	return { added, earlier, changed };
}

/** Explanation files waiting to be folded into the history by the next reset. */
function pendingFragments() {
	if (!fs.existsSync(FRAGMENT_DIR)) return [];
	return fs
		.readdirSync(FRAGMENT_DIR)
		.filter((f) => f.endsWith('.md') && f !== 'README.md')
		.sort()
		.map((f) => ({ file: path.join(FRAGMENT_DIR, f), name: f, text: fs.readFileSync(path.join(FRAGMENT_DIR, f), 'utf8').trim() }));
}

/**
 * The resets to make. PURE. Lowering a stale soft target is routine. Raising soft needs
 * `raise` (the owner's OK), and never past the ceiling unless `ceiling` (also the owner's
 * OK) moves the ceiling to CEILING_PCT above the new soft target.
 */
export function rebaseline(ledgerRoutes, measured, { slackPct = STALE_SLACK_PCT, raise = false, ceiling = false, metrics = METRICS } = {}) {
	const changes = [];
	const refused = [];
	for (const [route, budget] of Object.entries(ledgerRoutes)) {
		for (const metric of metrics) {
			const got = measured[route]?.[metric];
			if (typeof got !== 'number') continue;
			// A metric the route has no budget for yet is adopted at its measurement: a raise
			// from 0, so it needs --raise --ceiling like any other. A route that ships none of
			// it (engineJsGz on a page with no engine) is not given a budget of zero.
			if (!budget[metric] && got === 0) continue;
			const { soft = 0, hard = 0 } = budget[metric] ?? {};
			const change = { route, metric, from: soft, to: got, hardFrom: hard, hardTo: hard };
			if (got > soft) {
				if (!raise) refused.push({ ...change, why: 'a raise needs the owner\'s OK, then --raise' });
				else if (got > hard && !ceiling) refused.push({ ...change, why: 'it is past the ceiling; moving a ceiling needs the owner\'s OK, then --ceiling' });
				else changes.push(ceiling ? { ...change, hardTo: Math.max(hard, ceilingFor(got)) } : change);
			} else if (got < soft - Math.round(soft * slackPct)) {
				// A banked win pulls the ceiling down with it, so the gap stays CEILING_PCT.
				changes.push({ ...change, hardTo: Math.min(hard, ceilingFor(got)) });
			}
		}
	}
	return { changes, refused };
}

/** The ledger's routes, narrowed to `routes` when the reset names some (`--route`). PURE. */
export function onlyRoutes(ledgerRoutes, routes) {
	if (!routes) return ledgerRoutes;
	return Object.fromEntries(Object.entries(ledgerRoutes).filter(([name]) => routes.includes(name)));
}

/** The newest history row per route/metric: { soft, hard }. PURE. */
export function newestHistory(history) {
	const at = history.indexOf(HISTORY_ANCHOR);
	const end = history.indexOf('\n## ', at);
	const section = history.slice(at, end === -1 ? undefined : end);
	const out = {};
	for (const m of section.matchAll(/^\| ([a-z][a-z0-9-]*) \| ([A-Za-z]+) \| \d+ \| (\d+) \| [^|]+ \| (\d+) \|$/gm)) {
		const key = `${m[1]}.${m[2]}`;
		if (!(key in out)) out[key] = { soft: Number(m[3]), hard: Number(m[4]) };
	}
	return out;
}

function writeReset(ledger, changes, reason, planLines = []) {
	for (const c of changes) ledger.routes[c.route][c.metric] = { soft: c.to, hard: c.hardTo };
	fs.writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2) + '\n');

	let base = 'unknown';
	try {
		base = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		// Not a git checkout (a tarball build): the entry says "unknown" rather than failing.
	}
	const date = new Date().toISOString().slice(0, 10);
	const signed = (n) => `${n >= 0 ? '+' : '-'}${Math.abs(n)}`;
	const rows = changes.map((c) => `| ${c.route} | ${c.metric} | ${c.from} | ${c.to} | ${signed(c.to - c.from)} | ${c.hardTo} |`);
	// Fold only the explanation files that declare a route this reset RAISES; a reset that
	// only lowers a stale target leaves them for the raise they explain.
	const raised = changes.filter((c) => c.metric === 'eagerJsGz' && c.to > c.from);
	const raisedRoutes = new Set(raised.map((c) => c.route));
	const fragments = foldable(pendingFragments(), raisedRoutes);
	const declared = {};
	for (const f of fragments) for (const [r, n] of Object.entries(parseDeclarations(f.text))) declared[r] = (declared[r] || 0) + n;
	const accounting = raised.length
		? `Of the eager-JS raises, declared in explanation files: ${raised.map((c) => `${c.route} ${declared[c.route] || 0} of ${c.to - c.from} bytes`).join('; ')}.\n\n`
		: '';
	const folded = fragments.length
		? `Explanation files folded in:\n\n${fragments.map((f) => `- **${f.name}** — ${f.text.replace(/\s*\n\s*/g, ' ')}`).join('\n')}\n\n`
		: '';
	const entry =
		`### ${date} — measured on the built tree at ${base}\n\n${reason}\n\n` +
		`| Route | Metric | Soft before | Soft after | Change | Ceiling after |\n|---|---|---|---|---|---|\n` +
		rows.join('\n') +
		'\n\n' +
		(planLines.length ? `${planLines.join('\n')}\n\n` : '') +
		accounting +
		folded;
	const history = fs.readFileSync(HISTORY_PATH, 'utf8');
	const at = history.indexOf(HISTORY_ANCHOR);
	if (at === -1) throw new Error(`check-route-budget: ${HISTORY_PATH} has lost its "${HISTORY_ANCHOR}" line.`);
	const cut = at + HISTORY_ANCHOR.length + 1;
	fs.writeFileSync(HISTORY_PATH, history.slice(0, cut) + '\n' + entry + history.slice(cut).replace(/^\n+/, ''));
	for (const f of fragments) fs.unlinkSync(f.file);
}

/** A reset measured on a branch behind main would bake in a stale number. */
function behindMain() {
	try {
		execFileSync('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD'], { cwd: REPO, stdio: 'ignore' });
		return false;
	} catch (e) {
		return e.status === 1; // 1 = not an ancestor; anything else (no origin/main) is not a refusal
	}
}

/** The numbers this PR's ledger raises over the base's: `{ route, metric, key, was, now }`. */
function ledgerRaises(baseSha, ledger) {
	let base;
	try {
		base = JSON.parse(execFileSync('git', ['show', `${baseSha}:docs/route-budget.json`], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
	} catch {
		return [];
	}
	const out = [];
	for (const [route, b] of Object.entries(ledger.routes)) {
		for (const metric of METRICS) {
			for (const key of ['soft', 'hard']) {
				// A metric the base ledger lacks is a raise from 0: adopting one needs the OK too.
				const was = base.routes?.[route] ? (base.routes[route][metric]?.[key] ?? 0) : undefined;
				const now = b[metric]?.[key];
				if (typeof was === 'number' && typeof now === 'number' && now > was) out.push({ route, metric, key, was, now });
			}
		}
	}
	return out;
}

function summary(markdown) {
	if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + '\n');
}

function main() {
	const args = process.argv.slice(2);
	const ledger = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));

	// `--measure <dist>`: print one build's numbers as JSON. measure-route-base.sh runs this
	// against a build of `main`, and the gate below reads it back as the per-PR baseline.
	if (args[0] === '--measure') {
		const dist = path.resolve(args[1] || DIST);
		const out = {};
		for (const [route, budget] of Object.entries(ledger.routes)) {
			if (fs.existsSync(path.join(dist, budget.html))) out[route] = measure(route, budget.html, dist);
		}
		process.stdout.write(JSON.stringify(out, null, 2) + '\n');
		return;
	}

	if (!fs.existsSync(DIST)) {
		process.stderr.write('check-route-budget: no dist/ — run `npm run build` first.\n');
		process.exit(1);
	}
	const measured = {};
	for (const [route, budget] of Object.entries(ledger.routes)) measured[route] = measure(route, budget.html);

	if (args.includes('--rebaseline')) {
		const i = args.indexOf('--reason');
		const reason = i === -1 ? '' : (args[i + 1] || '').trim();
		if (!reason) {
			process.stderr.write('route-budget:rebaseline needs --reason "<what grew or shrank, and why>".\n');
			process.exit(1);
		}
		// `--plan` counts this PR's files against origin/main, and a stale copy would count a merged
		// PR's file as this one's. Refresh it before the behind-main check, so that check sees it too.
		if (args.includes('--plan')) {
			try {
				execFileSync('git', ['fetch', '-q', 'origin', 'main'], { cwd: REPO, stdio: 'ignore' });
			} catch {
				process.stderr.write('route-budget:rebaseline --plan: could not fetch origin/main; counting against the local copy.\n');
			}
		}
		if (behindMain()) {
			process.stderr.write('route-budget:rebaseline: this branch is behind origin/main, so its numbers are stale. Rebase first.\n');
			process.exit(1);
		}
		// `--metric <name>[,<name>]` resets those metrics only, e.g. adopting new ones without
		// touching the rest.
		const m = args.indexOf('--metric');
		const metrics = m === -1 ? METRICS : String(args[m + 1] || '').split(',');
		if (!metrics.every((x) => METRICS.includes(x))) {
			process.stderr.write(`route-budget:rebaseline: --metric must be one of ${METRICS.join(', ')}.\n`);
			process.exit(1);
		}
		// `--route <name>[,<name>]` resets those routes only, so an OK for one route's ceiling moves
		// that route and no other route that happens to sit above its soft target.
		const r = args.indexOf('--route');
		const routes = r === -1 ? null : String(args[r + 1] || '').split(',').filter(Boolean);
		if (routes && (!routes.length || !routes.every((x) => Object.hasOwn(ledger.routes, x)))) {
			process.stderr.write(`route-budget:rebaseline: --route must name routes in route-budget.json: ${Object.keys(ledger.routes).join(', ')}.\n`);
			process.exit(1);
		}
		// `--plan` spends this PR's plan allowance: it raises the eager-JS ceiling of each route
		// the PR's own explanation file allows, by exactly the bytes it spends, and nothing else.
		let plan = null;
		if (args.includes('--plan')) {
			if (args.includes('--raise') || args.includes('--ceiling') || m !== -1 || r !== -1) {
				process.stderr.write('route-budget:rebaseline --plan moves only the ceilings its allowance names; drop --raise, --ceiling, --metric and --route.\n');
				process.exit(1);
			}
			const spends = {};
			const plans = {};
			const { added } = explanationFiles('origin/main', { worktree: true });
			process.stdout.write(`  counting this PR's plan files: ${added.filter((f) => hasAllowance(f.text)).map((f) => f.name).join(', ') || 'none'}\n`);
			let baseRoutes = ledger.routes;
			try {
				baseRoutes = JSON.parse(execFileSync('git', ['show', 'origin/main:docs/route-budget.json'], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).routes;
			} catch {
				// No base ledger to read: the branch's own stands in.
			}
			for (const f of added) {
				const a = parseAllowance(f.text);
				if (a.problems.length) {
					process.stderr.write(`route-budget:rebaseline --plan: docs/route-budget.d/${f.name}: ${a.problems.join('; ')}.\n`);
					process.exit(1);
				}
				for (const [route, { spent, total }] of Object.entries(a.routes)) {
					spends[route] = (spends[route] || 0) + spent;
					plans[route] = `${a.plan}, of ${total}`;
				}
			}
			if (!Object.keys(spends).length) {
				process.stderr.write('route-budget:rebaseline --plan: this branch adds no docs/route-budget.d/ file with an `allowance:` line (README there).\n');
				process.exit(1);
			}
			plan = planRaise(ledger.routes, measured, spends, baseRoutes);
			plan.lines = plan.changes.map((c) => `Ceiling raised ${c.hardFrom} -> ${c.hardTo} (+${c.hardTo - c.hardFrom}) from plan ${plans[c.route]}.`);
			if (plan.refused.length) {
				// Every spend must raise its ceiling; a spend that raises nothing would use up the plan.
				for (const c of plan.refused) process.stderr.write(`  NOT changed: ${c.route} ${c.metric}: ${c.why}.\n`);
				process.stderr.write('route-budget:rebaseline --plan: fix the allowance lines above; nothing was written.\n');
				process.exit(1);
			}
		}
		const { changes, refused } = plan ?? rebaseline(onlyRoutes(ledger.routes, routes), measured, { raise: args.includes('--raise'), ceiling: args.includes('--ceiling'), metrics });
		for (const c of refused) process.stdout.write(`  NOT changed: ${c.route} ${c.metric}${c.from === undefined ? '' : ` ${c.from} -> ${c.to}`}: ${c.why}.\n`);
		// A `--plan` re-run whose ceiling is already where the spend puts it changes nothing, so it writes nothing.
		if (plan) changes.splice(0, changes.length, ...changes.filter((c) => c.hardTo !== c.hardFrom || c.to !== c.from));
		if (plan && !changes.length) {
			process.stdout.write('route-budget:rebaseline --plan: already applied; the ceiling is where the spend puts it. Nothing written.\n');
			return;
		}
		if (!changes.length) {
			const waiting = pendingFragments().length;
			process.stdout.write(`route-budget:rebaseline — nothing to reset${waiting ? `; ${waiting} explanation file(s) wait for the next reset` : ''}.\n`);
			return;
		}
		writeReset(ledger, changes, reason, plan?.lines);
		for (const c of changes) process.stdout.write(`  ${c.route} ${c.metric}: soft ${c.from} -> ${c.to}, ceiling ${c.hardTo}\n`);
		process.stdout.write(
			plan
				? 'Wrote docs/route-budget.json and docs/route-budget.history.md. Commit both in this feature PR, beside its route-budget.d/ file.\n'
				: 'Wrote docs/route-budget.json and docs/route-budget.history.md. Commit both, in a PR of their own.\n',
		);
		return;
	}

	const problems = [];
	const warnings = [];
	const lines = [`  ${'route'.padEnd(16)} ${'metric'.padEnd(14)} ${'measured'.padStart(9)} ${'soft'.padStart(9)} ${'ceiling'.padStart(9)}`];
	for (const [route, budget] of Object.entries(ledger.routes)) {
		const actual = measured[route];
		const r = evaluateRoute(route, actual, budget);
		problems.push(...r.problems);
		warnings.push(...r.warnings);
		for (const metric of METRICS) {
			const { soft, hard } = budget[metric] ?? {};
			if (typeof soft !== 'number') continue;
			lines.push(`  ${route.padEnd(16)} ${metric.padEnd(14)} ${kb(actual[metric]).padStart(9)} ${kb(soft).padStart(9)} ${kb(hard).padStart(9)}`);
		}
		lines.push(`  ${route.padEnd(16)} ${'chunks'.padEnd(14)} ${String(actual.chunks).padStart(9)}`);
		if (actual.chartKernel) lines.push(`  ${route.padEnd(16)} ${'kernel'.padEnd(14)} ${actual.chartKernel.padStart(9)}`);
	}

	// The per-PR allowance needs main's numbers, which exist only when something built main
	// first: CI does on pull_request (measure-route-base.sh). Without them, say so.
	const basePath = process.env.ROUTE_BUDGET_BASE_JSON;
	let allowance = 'per-PR allowance: NOT checked (no main build to compare against; CI checks it on pull requests).';
	if (basePath && fs.existsSync(basePath)) {
		const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
		const declared = addedDeclarations(process.env.ROUTE_BUDGET_BASE_SHA || 'origin/main');
		const rows = [];
		for (const [route, budget] of Object.entries(ledger.routes)) {
			const r = evaluateAllowance(route, measured[route], base[route], budget.eagerJsGz?.soft, declared[route] || 0);
			problems.push(...r.problems);
			rows.push(r.line);
		}
		allowance = `per-PR allowance:\n${rows.map((l) => `    ${l}`).join('\n')}`;
	}
	// A PR that RAISES a number needs the owner's OK. Nothing here can prove the OK was given,
	// so say it where the owner looks before approving: the log and the summary page.
	// The one exception is a ceiling raise a plan allowance pays for (§9 of the decision doc):
	// the owner approved those bytes when they approved the plan.
	const baseSha = process.env.ROUTE_BUDGET_BASE_SHA;
	if (baseSha) {
		const raises = ledgerRaises(baseSha, ledger);
		let files = { added: [], earlier: [], changed: [] };
		try {
			files = explanationFiles(baseSha);
		} catch {
			// CI writes the base sha before it fetches it; a base it could not fetch is reported, not a crash.
			warnings.push(`plan allowance: NOT checked (git cannot read the base ${baseSha}).`);
		}
		const plan = evaluatePlanAllowance(raises, files.added, files.earlier, files.changed);
		problems.push(...plan.problems);
		for (const n of plan.notes) warnings.push(n);
		for (const r of raises) {
			const text = `${r.route} ${r.metric} ${r.key} ${r.was} -> ${r.now}`;
			if (plan.covered.includes(r)) warnings.push(`${text} — this PR raises the ceiling inside its plan allowance (shown above).`);
			else warnings.push(`${text} — this PR RAISES the budget; it needs the owner's OK and belongs in a reset PR of its own.`);
		}
	}
	lines.push('', `  ${allowance}`);
	summary(
		`### Route budget\n\n${problems.length ? `❌ ${problems.length} problem(s)\n\n${problems.map((p) => `- ${p.replace(/\n\s*/g, ' ')}`).join('\n')}` : '✅ within budget'}\n\n` +
			`${warnings.map((w) => `- ⚠ ${w}`).join('\n')}\n\n\`\`\`\n${lines.join('\n')}\n\`\`\``,
	);

	for (const w of warnings) process.stdout.write(`⚠ check:route-budget — ${w}\n`);
	if (problems.length) {
		process.stderr.write(`check-route-budget FAILED — ${problems.length} problem(s):\n`);
		for (const p of problems) process.stderr.write(`  • ${p}\n`);
		process.stderr.write('\nMeasured:\n' + lines.join('\n') + '\n');
		process.exit(1);
	}
	process.stdout.write(`✓ check:route-budget — ${Object.keys(ledger.routes).length} route(s) under their ceilings.\n`);
	process.stdout.write(lines.join('\n') + '\n');
}

// Only run the gate when INVOKED, not when imported by its tests.
//
// realpathSync on BOTH sides: Node's ESM loader resolves symlinks in `import.meta.url`
// but `process.argv[1]` keeps the path as typed. A checkout reached through a symlinked
// parent (macOS /tmp → /private/tmp, some CI cache mounts) made these two disagree, and
// the gate then exited 0 having printed nothing — a merge gate that silently vanishes is
// worse than no gate, because the build still looks clean.
const invokedAs = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
const selfPath = fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedAs === selfPath) {
	main();
}
