// The "import them?" strip for a deck's pictures from other sites (portable-packages trio follow-up 11; the owner's
// ruling on #3581, 2026-12-11).
//
// A deck's web references stay blocked: each one would tell its server who opened the deck and when, and the Studio's
// own policy admits no other site's picture (docs/scripts/csp.mjs). The preview shows a drawn placeholder in each one's
// place (lib/core/remote-ref.js `blockWebImages`); this strip says why, names the sites, and offers to IMPORT them:
// each picture is fetched once through the sealed picture frame, kept in the Library, and the deck points at the copy
// (web-image-import.ts). The choice is also remembered for THIS deck and THESE sites (`setDeckWebOrigins`), because a
// diagram's link to one of them is not a picture to import: it draws once the site is allowed, and fetches nothing
// until it is clicked. An edit that adds a new site asks again, and the choice can be taken back.

import { Image as ImageIcon, ImageOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WebImageSummary } from './web-images';

/** The origins in `summary` the author has not allowed yet. */
function unallowedOrigins(summary: WebImageSummary, allowed: string[]): string[] {
	const ok = new Set(allowed);
	return summary.origins.filter((o) => !ok.has(o));
}

/** How many references come from `origins`. */
function countFrom(summary: WebImageSummary, origins: string[]): number {
	return origins.reduce((n, o) => n + (summary.byOrigin[o] ?? 0), 0);
}

/** A site list for a sentence: "a.com", "a.com and b.com", "a.com, b.com and 2 more". */
function siteList(origins: string[]): string {
	const hosts = origins.map((o) => o.replace(/^https?:\/\//, ''));
	if (hosts.length <= 2) return hosts.join(' and ');
	return `${hosts.slice(0, 2).join(', ')} and ${hosts.length - 2} more`;
}

// Helpers live here, not in web-images.ts, so the Studio's eager bundle carries this strip
// without the scanner and the kernel behind it (both load on the first deck that needs them).

export function WebImagesNotice({ summary, allowed, busy, onImport, onBlock }: { summary: WebImageSummary; allowed: string[]; busy: boolean; onImport: (origins: string[]) => void; onBlock: () => void }) {
	if (!summary.count) return null;
	const blocked = unallowedOrigins(summary, allowed);
	const done = summary.origins.filter((o) => allowed.includes(o));
	const row = 'flex items-center gap-2 border-b border-border px-3.5 py-1.5 text-[12px]';
	if (blocked.length || busy) {
		const sites = blocked.length ? blocked : summary.origins;
		const n = countFrom(summary, sites);
		const what = `${n} picture${n === 1 ? '' : 's'} from ${siteList(sites)}`;
		// The reason is the second sentence, and in a narrow pane (a phone, a tablet's split) it took the strip to four
		// lines; there it rides as the strip's tooltip instead.
		const why = 'Blocked, since loading them tells those sites you opened it. Importing fetches each once and keeps a copy in your Library.';
		return (
			<div role="status" data-slot="web-images" data-state={busy ? 'importing' : 'blocked'} title={why} className={`${row} bg-[var(--accent-soft)] text-[var(--text-heading)]`}>
				<ImageOff className="size-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
				<span className="min-w-0 flex-1">
					<span className="font-semibold">This deck uses {what}.</span> <span className="sr-only text-muted-foreground @[36rem]:not-sr-only">{why}</span>
				</span>
				<Button size="xs" variant="outline" className="shrink-0" disabled={busy} onClick={() => onImport(blocked)} aria-label={`Import ${what}`}>
					{busy ? 'Importing…' : 'Import them'}
				</Button>
				{/* Some sites allowed, a new one waiting: the earlier choice stays reversible. */}
				{!busy && done.length > 0 && (
					<Button size="xs" variant="ghost" className="shrink-0" onClick={onBlock} aria-label="Block this deck's web images again">
						Block again
					</Button>
				)}
			</div>
		);
	}
	// Every site allowed, and the deck still names some: a picture the site would not share, a video, a stylesheet
	// background, or a diagram's link. The import's notice named each; this says what is still from the web.
	return (
		<div role="status" data-slot="web-images" data-state="loaded" className={`${row} text-muted-foreground`}>
			<ImageIcon className="size-3.5 shrink-0" aria-hidden />
			<span className="min-w-0 flex-1 truncate">This deck still names {siteList(done)}: download what you need and drop it into the Library.</span>
			<Button size="xs" variant="ghost" className="shrink-0" onClick={onBlock} aria-label="Block this deck's web images again">
				Block again
			</Button>
		</div>
	);
}
