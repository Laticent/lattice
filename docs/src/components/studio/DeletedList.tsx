// The Deleted tab beside History in the version-history sheet (the owner's pick, 2026-12-14): every deck and photo
// in the vault's Trash, newest deleted first, each with Restore and Delete now, and no Empty Trash. Its data is
// trash-list.ts; the rules underneath are lib/vault/README.md §The Trash. Loaded lazily, only when the tab is shown.
import { FileText, ImageIcon, Trash2, Video } from 'lucide-react';
import * as React from 'react';
import { PanelBody, PanelEmpty } from '@/components/ui/panel';
import { type DeletedItem, deletedLabel, deleteNow, listDeleted, pictureOf, RestoreRefused, restoreDeleted, studioTrashDeps, type TrashDeps } from './trash-list';

/** Raise a notice through the shell's listener (lib/notify.ts NOTIFY_ACTION_EVENT): this chunk loads lazily, and
 *  importing the notify kernel from it would reshuffle the first-paint chunks (download.js, the same reason). */
function notice(message: string, action?: { label: string; onClick: () => void }): void {
	if (typeof window === 'undefined') return;
	const detail = { message, opts: action ?? {} };
	if (window.dispatchEvent(new CustomEvent('lattice:notify-action', { cancelable: true, detail }))) console.info(`[deleted] ${message}`);
}

const KIND_WORD: Record<DeletedItem['kind'], string> = { deck: 'Deck', image: 'Photo', video: 'Video' };

let depsP: Promise<TrashDeps> | null = null;
const studioDeps = () => {
	depsP ??= studioTrashDeps().catch((err) => {
		depsP = null;
		throw err;
	});
	return depsP;
};

export default function DeletedList({ deps: given, now = Date.now, onRestoredDeck }: { deps?: TrashDeps; now?: () => number; onRestoredDeck?: (id: string) => void }) {
	const [items, setItems] = React.useState<DeletedItem[] | null>(null);
	const [busy, setBusy] = React.useState<string | null>(null);
	const [confirming, setConfirming] = React.useState<string | null>(null);
	const deps = React.useCallback(() => (given ? Promise.resolve(given) : studioDeps()), [given]);

	const reload = React.useCallback(async () => {
		try {
			setItems(await listDeleted(await deps()));
		} catch (err) {
			console.error('[deleted] the list could not be read', err);
			setItems([]);
		}
	}, [deps]);
	React.useEffect(() => {
		void reload();
	}, [reload]);

	const restore = async (item: DeletedItem) => {
		setBusy(item.key);
		try {
			const d = await deps();
			await restoreDeleted(item, d);
			if (item.kind === 'deck') onRestoredDeck?.(item.id);
			notice(`Restored “${item.name}”`, {
				label: 'Undo',
				onClick: () => void undoRestore(item).then(reload),
			});
		} catch (err) {
			notice(err instanceof RestoreRefused ? err.message : `Could not restore “${item.name}”.`);
			if (!(err instanceof RestoreRefused)) console.error('[deleted] restore failed', err);
		} finally {
			setBusy(null);
			await reload();
		}
	};

	const purge = async (item: DeletedItem) => {
		setConfirming(null);
		setBusy(item.key);
		try {
			await deleteNow(item, await deps());
			notice(`Deleted “${item.name}” for good`);
		} catch (err) {
			console.error('[deleted] delete now failed', err);
			notice(`Could not delete “${item.name}”.`);
		} finally {
			setBusy(null);
			await reload();
		}
	};

	if (items === null) return <PanelBody center><p className="text-[12px] text-muted-foreground">Reading deleted items…</p></PanelBody>;
	if (!items.length) {
		return (
			<PanelBody center>
				<PanelEmpty icon={<Trash2 />} title="Nothing deleted">
					Decks and photos you delete stay here for 7 days, so you can bring them back.
				</PanelEmpty>
			</PanelBody>
		);
	}
	const t = now();
	return (
		<PanelBody padded={false} className="px-4 py-3">
			<p className="mb-2 text-[11.5px] text-muted-foreground">Kept for 7 days after you delete them, then gone for good.</p>
			<ul className="space-y-0.5" aria-label="Deleted items">
				{items.map((item) => (
					<li key={item.key} className="flex gap-2.5 rounded-md px-1.5 py-2 hover:bg-[var(--accent-soft)]" data-deleted-key={item.key}>
						<Thumb item={item} deps={deps} />
						{/* Name and when, full width so the days left never truncate in the narrow sheet; the actions on their own line. */}
						<span className="flex min-w-0 flex-1 flex-col gap-1.5">
							<span className="min-w-0">
								<span className="block truncate text-[12.5px] font-semibold text-[var(--text-heading)]">{item.name}</span>
								{/* The pieces as a wrapping row with real gaps: the dots read as separators, not as one run of text. */}
								<span className="flex flex-wrap gap-x-1.5 text-[11px] leading-snug text-muted-foreground">
									{[KIND_WORD[item.kind], ...deletedLabel(item, t).split(' · ')].map((part, i) => (
										<React.Fragment key={part}>
											{/* The spaces are for the row's text (what a screen reader reads, and a search finds); a flex row
											    draws none of them, so the gap is the only space on screen. */}
											{i > 0 && (
												<>
													{' '}
													<span aria-hidden>·</span>{' '}
												</>
											)}
											<span>{part}</span>
										</React.Fragment>
									))}
								</span>
							</span>
							{confirming === item.key ? (
								<fieldset className="flex flex-wrap items-center gap-1.5 border-0 p-0" aria-label={`Delete “${item.name}” for good?`}>
									<span className="text-[11px] text-muted-foreground">Gone for good?</span>
									<button type="button" onClick={() => void purge(item)} className="rounded-md border border-destructive px-2 py-0.5 text-[11px] font-semibold text-destructive hover:bg-background">
										Delete for good
									</button>
									<button type="button" onClick={() => setConfirming(null)} className="rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-background">
										Keep
									</button>
								</fieldset>
							) : (
								<span className="flex flex-wrap items-center gap-1.5">
									<button type="button" disabled={busy !== null} onClick={() => void restore(item)} aria-label={`Restore “${item.name}”`} className="rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-background disabled:opacity-50">
										{busy === item.key ? 'Restoring…' : 'Restore'}
									</button>
									<button type="button" disabled={busy !== null} onClick={() => setConfirming(item.key)} aria-label={`Delete “${item.name}” now`} className="rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-background disabled:opacity-50">
										Delete now
									</button>
								</span>
							)}
						</span>
					</li>
				))}
			</ul>
		</PanelBody>
	);
}

function Thumb({ item, deps }: { item: DeletedItem; deps: () => Promise<TrashDeps> }) {
	const box = 'mt-0.5 flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm,4px)] border border-border bg-background text-muted-foreground';
	// A photo with no thumbnail in its record shows its own picture, read from the Trash (an object URL, freed on unmount).
	const [url, setUrl] = React.useState<string | null>(null);
	React.useEffect(() => {
		if (item.thumb || item.kind !== 'image') return;
		let made: string | null = null;
		let live = true;
		void deps()
			.then((d) => pictureOf(item, d))
			.then((b) => {
				if (!b || !live) return;
				made = URL.createObjectURL(b);
				setUrl(made);
			})
			.catch(() => {});
		return () => {
			live = false;
			if (made) URL.revokeObjectURL(made);
		};
	}, [item, deps]);
	const src = item.thumb ?? url;
	if (src) return <img src={src} alt="" className={`${box} object-cover`} />;
	const Icon = item.kind === 'deck' ? FileText : item.kind === 'video' ? Video : ImageIcon;
	return (
		<span className={box} aria-hidden>
			<Icon className="size-4" />
		</span>
	);
}

/** Undo a restore: delete it again, the way the Studio deletes it, so it goes back to the Trash. */
async function undoRestore(item: DeletedItem): Promise<void> {
	if (item.kind === 'deck') {
		const { deleteDeck } = await import('./studio-store');
		deleteDeck(item.id);
		return;
	}
	const { deleteAsset } = await import('./library/asset-store.js');
	await deleteAsset(item.id);
}
