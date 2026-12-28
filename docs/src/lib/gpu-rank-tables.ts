// detect-gpu's benchmark tables, served from OUR origin (engineering/decisions/2026-11-12-device-capability-tiers.md §3.1).
//
// `import.meta.glob` with `?url` makes Vite copy each table into the build as a hashed asset and gives back its URL (a
// `data:` URL inside this chunk for the few tables under 4 KB). No table is requested until detect-gpu asks for one
// (`d-nvidia.json` and so on), after first paint, and only that one. The library's own default is unpkg, which the app does
// not depend on.
//
// A first visit's glow waits for the rank, so this file spends no extra round trip: the library is a static import, part of
// this chunk, and the URLs are `eager`, because a lazy one is a script of its own that holds a single string.
//
// Kept apart from gpu-rank.ts so the unit tests of the ranking never import a Vite-only glob.

import { getGPUTier } from 'detect-gpu';

const TABLES = import.meta.glob<string>('../../node_modules/detect-gpu/dist/benchmarks/*.json', { query: '?url', import: 'default', eager: true });

/** detect-gpu's `loadBenchmarks`: the table named `file`, parsed, from our own origin. */
export async function loadGpuTable(file: string): Promise<unknown> {
	const key = Object.keys(TABLES).find((k) => k.endsWith(`/${file}`));
	if (!key) throw new Error(`no detect-gpu table named ${file}`);
	const res = await fetch(TABLES[key]);
	if (!res.ok) throw new Error(`detect-gpu table ${file}: HTTP ${res.status}`);
	// Each table starts with its format version ("5"); detect-gpu's own loader drops it, so this one does too.
	const rows = (await res.json()) as unknown[];
	if (typeof rows[0] === 'string') rows.shift();
	return rows;
}

/** The real dependencies for rankGpu: the library itself and the self-hosted tables. */
export function browserGpuRankDeps(nav: Navigator = navigator) {
	// iPadOS reports a Mac user agent; a touch screen tells it apart.
	const appleMobile = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
	return { getGPUTier: getGPUTier as unknown as import('./gpu-rank').GpuRankDeps['getGPUTier'], loadBenchmarks: loadGpuTable, appleMobile };
}
