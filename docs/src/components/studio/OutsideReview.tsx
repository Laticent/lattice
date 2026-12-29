// The per-slide review of an edit made to the open deck outside Feybon (§6.4 and §7 of
// engineering/decisions/2026-11-22-local-first-drive-storage.md; rows and apply: outside-review.ts). Loaded only behind
// the Drive flag (StudioShell), so the Studio's eager bundle carries none of it.
//
// WHO SEES IT. Sync adopted the edit already (nothing is lost either way). The device that adopted it first wrote the
// review record and is the one that asks (`by`); every other device leaves the question to it. Before it asks, it saves
// the deck as it was before the edit as a PINNED version ("Before the Drive edit"), which never falls out of the
// 25-version cap. "Apply N choices" goes in as ONE undo step, so ⌘Z reverts the whole answer; "Keep Drive's version"
// keeps the deck as it is. Either closes the question on every device. Closing the dialog decides nothing: it asks
// again the next time the deck opens here.

import { CloudDownload } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { notify } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { appendCheckpoint, type Checkpoint } from './checkpoint-store';
import { applyChoices, type Choice, type ReviewRecord, type ReviewRow, reviewPath, reviewRows } from './outside-review';
import type { SourceIntent, TextIntent } from './studio-filo';
import { loadCheckpoints, slideCount } from './studio-store';

/** The answer goes in as one undo step under this label. `restore` rewrites much of the deck: one trimmed replace. */
export const REVIEW_INTENT: SourceIntent = { label: 'Review of the Drive edit', origin: 'restore' };

const PREVIEW_LINES = 6;
const preview = (t: string | null) => (t === null ? null : t.split('\n').slice(0, PREVIEW_LINES).join('\n'));
const KIND: Record<ReviewRow['kind'], string> = { changed: 'changed in Drive', added: 'added in Drive', removed: 'deleted in Drive' };

export function OutsideReview({ record, onApply, onKeepDrive, onLater }: { record: ReviewRecord; onApply: (choices: Choice[], rows: ReviewRow[]) => void | Promise<void>; onKeepDrive: () => void; onLater: () => void }) {
	const rows = React.useMemo(() => reviewRows(record.before, record.after), [record]);
	// Feybon's side is the default on every row (§7).
	const [choices, setChoices] = React.useState<Choice[]>(() => rows.map(() => 'feybon'));
	React.useEffect(() => setChoices(rows.map(() => 'feybon')), [rows]);
	const feybon = choices.filter((c) => c === 'feybon').length;
	return (
		<Dialog open onOpenChange={(o) => !o && onLater()}>
			<DialogContent className="flex max-h-[min(88dvh,720px)] max-w-2xl flex-col" data-outside-review>
				<DialogHeader>
					<DialogTitle className="flex items-center justify-center gap-2 text-balance pr-6 sm:justify-start">
						<CloudDownload className="hidden size-4 shrink-0 text-[var(--accent)] sm:block" aria-hidden />
						This deck was edited in Google Drive
					</DialogTitle>
					<DialogDescription>
						Someone changed its Markdown file outside Feybon, and Feybon took the changes in. For each slide, keep Feybon's version or Drive's. Feybon's is picked; the deck as it was before is saved in Version history.
					</DialogDescription>
				</DialogHeader>
				<ol className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1" data-review-rows>
					{rows.map((row, k) => (
						<li key={`${row.kind}:${row.n}:${row.feybon ?? row.drive ?? ''}`} className="rounded-xl border border-border bg-card p-3" data-review-row={row.kind}>
							<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
								<span className="text-[12.5px] font-semibold text-[var(--text-heading)]">
									Slide {row.n} <span className="font-normal text-muted-foreground">· {KIND[row.kind]}</span>
								</span>
								<ToggleGroup
									type="single"
									value={choices[k]}
									onValueChange={(v) => v && setChoices((c) => c.map((x, i) => (i === k ? (v as Choice) : x)))}
									className="overflow-hidden rounded-lg border border-border text-[12px]"
									aria-label={`Slide ${row.n}: which version to keep`}
								>
									{(['feybon', 'drive'] as const).map((side) => (
										<ToggleGroupItem key={side} value={side} className="px-2.5 py-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground" data-review-choice={side}>
											{side === 'feybon' ? "Feybon's" : "Drive's"}
										</ToggleGroupItem>
									))}
								</ToggleGroup>
							</div>
							<div className="grid gap-2 sm:grid-cols-2">
								{(['feybon', 'drive'] as const).map((side) => {
									const text = preview(side === 'feybon' ? row.feybon : row.drive);
									return (
										<div key={side} className={cn('min-w-0 rounded-lg border p-2', choices[k] === side ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-border')}>
											<div className="mb-1 text-[11px] font-semibold text-muted-foreground">{side === 'feybon' ? 'Feybon' : 'Drive'}</div>
											{text === null ? (
												<div className="text-[12px] italic text-muted-foreground">{side === 'feybon' ? 'Not in the deck' : 'Deleted'}</div>
											) : (
												<pre className="overflow-hidden whitespace-pre-wrap break-words font-mono text-[11.5px] leading-snug text-foreground">{text}</pre>
											)}
										</div>
									);
								})}
							</div>
						</li>
					))}
				</ol>
				<DialogFooter className="gap-2 sm:justify-between">
					<Button variant="ghost" onClick={onKeepDrive} data-review-keep-drive>
						Keep Drive's version
					</Button>
					<Button onClick={() => void onApply(choices, rows)} data-review-apply>
						Apply {rows.length} {rows.length === 1 ? 'choice' : 'choices'}
						{feybon < rows.length ? ` (${feybon} Feybon's)` : ''}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/**
 * Shows the review for the open deck when this device holds its claim. `source` is the editor's text now; `apply`
 * puts a new text in as one undo step.
 */
/** A version that never falls out of the cap (checkpoint-store `capped`): the safety copy saved before a review shows
 *  (§6.4, "The review's safety version"). Settles once durable. Here, not in studio-store, so the Studio's eager bundle
 *  carries none of it (check:route-budget). */
function savePinnedCheckpoint(deckId: string, source: string, label: string, ts: number): Promise<boolean> {
	if (loadCheckpoints(deckId).some((c) => c.pinned && c.source === source)) return Promise.resolve(true);
	const cp: Checkpoint = { id: `cp-${ts.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ts, label, source, slides: slideCount(source), pinned: true };
	return appendCheckpoint(deckId, cp);
}

export default function OutsideReviewHost({ deckId, source, apply }: { deckId: string; source: () => string; apply: (text: string, intent: TextIntent) => void }) {
	const [record, setRecord] = React.useState<ReviewRecord | null>(null);
	const later = React.useRef<string | null>(null);
	React.useEffect(() => {
		let live = true;
		let stop = () => {};
		const look = async () => {
			const { shelfEngine } = await import('./deck-shelf-io');
			const dv = await shelfEngine();
			if (!dv || !live) return;
			const rec = await dv.review(deckId);
			const me = await dv.vault.deviceId();
			if (!live) return;
			if (!rec || rec.by !== me || rec.before === rec.after || later.current === rec.key || !reviewRows(rec.before, rec.after).length) return setRecord(null);
			// The safety version first (§6.4): a review never shows unless the text from before is kept.
			if (!(await savePinnedCheckpoint(deckId, rec.before, 'Before the Drive edit', Date.now()))) return;
			if (live) setRecord(rec);
		};
		void look();
		void import('./deck-shelf-io')
			.then((m) => m.shelfEngine())
			.then((dv) => {
				if (!dv || !live) return;
				const path = reviewPath(deckId);
				stop = dv.vault.watch((changes) => {
					if (changes.some((c) => c.path === path)) void look();
				});
			});
		return () => {
			live = false;
			stop();
		};
	}, [deckId]);
	if (!record) return null;
	const close = async () => {
		const dv = await (await import('./deck-shelf-io')).shelfEngine();
		await dv?.closeReview(deckId);
		setRecord(null);
	};
	return (
		<OutsideReview
			record={record}
			onLater={() => {
				later.current = record.key;
				setRecord(null);
			}}
			onKeepDrive={() => void close()}
			onApply={async (choices, rows) => {
				// Still this device's question? Two devices that adopted the same edit at once each claimed it, and Drive
				// keeps the older claim; the device that lost hears it on its next pull and stands down here (the checker's
				// finding 7). Two Apply presses before that pull can still both land: lib/drive-sync/README.md, Known gaps.
				const dv = await (await import('./deck-shelf-io')).shelfEngine();
				const now = await dv?.review(deckId);
				if (!dv || !now || now.key !== record.key || now.by !== (await dv.vault.deviceId())) {
					setRecord(null);
					notify('Another device is answering this review.');
					return;
				}
				const on = source();
				const out = applyChoices(on, record.after, rows, choices);
				if (out.text !== on) apply(out.text, { ...REVIEW_INTENT, on });
				if (out.skipped) notify(out.skipped === 1 ? '1 slide changed since; it was left as it is.' : `${out.skipped} slides changed since; left as they are.`);
				void close();
			}}
		/>
	);
}
