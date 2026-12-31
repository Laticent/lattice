// The Deleted tab beside History in the version-history sheet (the owner's pick, 2026-12-14): every deck and photo
// in the vault's Trash, newest deleted first, each with Restore and Delete now, and no Empty Trash. Its data is
// trash-list.ts; the rules underneath are lib/vault/README.md §The Trash. Loaded lazily, only when the tab is shown.
import { FileText, ImageIcon, Trash2, Video } from 'lucide-react';
import * as React from 'react';
import { PanelBody, PanelEmpty } from '@/components/ui/panel';
import { useObjectUrl } from './MediaCard';
import { isStagedDeletesKey, STAGED_DELETES_EVENT } from './studio-store';
import { type DeletedItem, deletedLabel, deleteNow, listDeleted, pictureOf, RestoreRefused, restoreDeleted, studioTrashDeps, type TrashDeps } from './trash-list';

/** Raise a notice through the shell's listener (lib/notify.ts NOTIFY_ACTION_EVENT): this chunk loads lazily, and
 *  importing the notify kernel from it would reshuffle the first-paint chunks (download.js, the same reason). */
function notice(message: string, action?: { label: string; onClick: () => void }): void {
	if (typeof window === 'undefined') return;
	const detail = { message, opts: action ?? {} };
	if (window.dispatchEvent(new CustomEvent('feybon:notify-action', { cancelable: true, detail }))) console.info(`[deleted] ${message}`);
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

/** Load the list's code and its storage modules ahead of its first open (the deck switcher's menu opening calls it), so
 *  Deleted shows its rows at once instead of after a chunk load. */
export function warmDeleted(): void {
	void studioDeps().catch(() => {});
}

/** How long after a release its click may still come: a finger's click is an event of its own, a moment later. */
const CLICK_AFTER_MS = 500;

/** Resolves when the press that just began (`first`, its pointer) is over: with its click, or without one (released
 *  elsewhere, turned into a scroll, the window left, or a release that never reached this page, seen by the next move with
 *  no button down). A second finger, or a second press before that, keeps it going. */
function pressOver(first: number): Promise<void> {
	return new Promise((resolve) => {
		const down = new Set([first]);
		let late = 0;
		const stop = new AbortController();
		const on = (type: string, fn: (e: Event) => void) => window.addEventListener(type, fn, { signal: stop.signal });
		const over = () => {
			stop.abort();
			resolve();
		};
		for (const type of ['click', 'pointercancel', 'contextmenu', 'blur']) on(type, over);
		on('pointerdown', (e) => {
			down.add((e as PointerEvent).pointerId);
			window.clearTimeout(late);
		});
		on('pointerup', (e) => {
			down.delete((e as PointerEvent).pointerId);
			if (!down.size) late = window.setTimeout(over, CLICK_AFTER_MS);
		});
		on('pointermove', (e) => (e as PointerEvent).buttons === 0 && down.has((e as PointerEvent).pointerId) && over());
	});
}

export default function DeletedList({
	deps: given,
	now = Date.now,
	onRestoredDeck,
	onUndoDeck,
	onPurgeStagedDeck,
}: {
	deps?: TrashDeps;
	now?: () => number;
	/** A deck came back: the shell reads its deck list again. */
	onRestoredDeck?: (id: string) => void;
	/** Undo a deck's restore: the shell deletes it the way it deletes any deck (its guards, its flush, its Undo window). */
	onUndoDeck?: (id: string) => void;
	/** Delete now on a deck still inside its Undo window: the shell ends the window the way its timer does (its undo
	 *  history and photos with it). False when the deck is no longer staged. */
	onPurgeStagedDeck?: (id: string) => boolean;
}) {
	const [items, setItems] = React.useState<DeletedItem[] | null>(null);
	const [busy, setBusy] = React.useState<string | null>(null);
	const [confirming, setConfirming] = React.useState<string | null>(null);
	const lockWait = useLockWait(busy !== null);
	const waiting = lockWait === 'other-tab';
	// The shell hands a new function each render: read through a ref, so the list is not read again on every render.
	const purgeStagedRef = React.useRef(onPurgeStagedDeck);
	purgeStagedRef.current = onPurgeStagedDeck;
	const deps = React.useCallback(async (): Promise<TrashDeps> => {
		const d = given ?? (await studioDeps());
		return { ...d, purgeStaged: (id) => (purgeStagedRef.current ?? d.purgeStaged)(id) };
	}, [given]);
	// Where the keyboard goes when the control it was on leaves the screen: `[row key, which control]`, or the list's top.
	const listRef = React.useRef<HTMLUListElement>(null);
	const [focusTo, setFocusTo] = React.useState<{ key: string | null; control: 'restore' | 'delete' | 'keep' } | null>(null);
	React.useLayoutEffect(() => {
		// Not while a row is busy: its buttons are disabled then, and a disabled button takes no focus. The request waits
		// for the render that clears `busy`.
		if (!focusTo || busy !== null || !listRef.current) return;
		const rows = [...listRef.current.querySelectorAll<HTMLElement>('[data-deleted-key]')];
		const row = rows.find((r) => r.dataset.deletedKey === focusTo.key) ?? rows[0];
		(row?.querySelector<HTMLElement>(`[data-control="${focusTo.control}"]`) ?? row?.querySelector<HTMLElement>('[data-control="restore"]'))?.focus();
		setFocusTo(null);
	}, [focusTo, busy]);
	/** The row after `key` (or before it, at the end), where focus goes once `key` leaves the list. */
	const neighbor = (key: string) => {
		const at = items?.findIndex((i) => i.key === key) ?? -1;
		return items?.[at + 1]?.key ?? items?.[at - 1]?.key ?? null;
	};

	// Reads can overlap (a staged change lands while one is out): only the newest one's result is shown. It waits for a press
	// in the list to end: a row that moves between press and release takes no click.
	const readSeq = React.useRef(0);
	const pressed = React.useRef<Promise<void> | null>(null);
	const reload = React.useCallback(async () => {
		const n = ++readSeq.current;
		const list = await deps()
			.then(listDeleted)
			.catch((err): DeletedItem[] => {
				console.error('[deleted] the list could not be read', err);
				return [];
			});
		while (pressed.current) await pressed.current;
		if (n === readSeq.current) setItems(list);
	}, [deps]);
	React.useEffect(() => {
		// The list reads at once, and again once this tab's deck work has landed: a window's end clears the stage, then moves
		// the deck's files to the Trash a moment later. A read in between finds the deck in neither, so it reads again after.
		// The first read does the same: the list can open in that gap, after the stage's event and before the files land.
		const readTwice = () => {
			void reload()
				.then(() => deps())
				.then((d) => d.settled())
				.then(reload)
				.catch(() => {});
		};
		readTwice();
		// The staged set changed: a delete, its Undo, or its window's end, in this tab or another.
		const onStaged = readTwice;
		const onStorage = (e: StorageEvent) => {
			if (isStagedDeletesKey(e.key)) void reload();
		};
		window.addEventListener(STAGED_DELETES_EVENT, onStaged);
		window.addEventListener('storage', onStorage);
		// Another tab's files reaching or leaving the Trash (its window's end, its Restore or Delete now).
		let stopWatch: (() => void) | undefined;
		let live = true;
		void deps()
			.then((d) => {
				if (live) stopWatch = d.watch?.(() => void reload());
			})
			.catch(() => {});
		return () => {
			live = false;
			stopWatch?.();
			window.removeEventListener(STAGED_DELETES_EVENT, onStaged);
			window.removeEventListener('storage', onStorage);
		};
	}, [reload, deps]);

	const restore = async (item: DeletedItem) => {
		setBusy(item.key);
		const next = neighbor(item.key);
		try {
			const d = await deps();
			const done = await restoreDeleted(item, d);
			if (item.kind === 'deck') onRestoredDeck?.(item.id);
			notice(done.message, {
				label: 'Undo',
				onClick: () => void undoRestore(item, d, onUndoDeck).then(reload),
			});
			setFocusTo({ key: next, control: 'restore' });
		} catch (err) {
			notice(err instanceof RestoreRefused ? err.message : `Could not restore “${item.name}”.`);
			if (!(err instanceof RestoreRefused)) console.error('[deleted] restore failed', err);
			setFocusTo({ key: item.key, control: 'restore' });
		} finally {
			// Busy until the list is read again, so a row already restored cannot be pressed twice.
			await reload();
			setBusy(null);
		}
	};

	const purge = async (item: DeletedItem) => {
		setConfirming(null);
		setBusy(item.key);
		const next = neighbor(item.key);
		try {
			await deleteNow(item, await deps());
			notice(`Deleted “${item.name}” for good`);
			setFocusTo({ key: next, control: 'restore' });
		} catch (err) {
			notice(err instanceof RestoreRefused ? err.message : `Could not delete “${item.name}”.`);
			if (!(err instanceof RestoreRefused)) console.error('[deleted] delete now failed', err);
			setFocusTo({ key: next, control: 'restore' });
		} finally {
			await reload();
			setBusy(null);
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
			<ul ref={listRef} onPointerDown={(e) => (pressed.current ??= pressOver(e.pointerId).then(() => void (pressed.current = null)))} className="space-y-0.5" aria-label="Deleted items">
				{items.map((item) => (
					<li key={item.key} className="flex gap-2.5 rounded-md px-1.5 py-2 hover:bg-[var(--accent-soft)]" data-deleted-key={item.key} data-staged={item.staged ? '' : undefined} data-lock-wait={busy === item.key ? lockWait : undefined}>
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
									<button type="button" data-control="delete-for-good" disabled={busy !== null} onClick={() => void purge(item)} className="rounded-md border border-destructive disabled:opacity-50 px-2 py-0.5 text-[11px] font-semibold text-destructive hover:bg-background">
										Delete for good
									</button>
									<button
										type="button"
										data-control="keep"
										disabled={busy !== null}
										onClick={() => {
											setConfirming(null);
											setFocusTo({ key: item.key, control: 'delete' });
										}}
										className="rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-background disabled:opacity-50"
									>
										Keep
									</button>
								</fieldset>
							) : (
								<span className="flex flex-wrap items-center gap-1.5">
									<button type="button" data-control="restore" disabled={busy !== null} onClick={() => void restore(item)} aria-label={`Restore “${item.name}”`} className="rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-background disabled:opacity-50">
										{busy === item.key ? 'Restoring…' : 'Restore'}
									</button>
									<button
										type="button"
										data-control="delete"
										disabled={busy !== null}
										onClick={() => {
											setConfirming(item.key);
											// Keep is the safe answer, so the question opens on it.
											setFocusTo({ key: item.key, control: 'keep' });
										}}
										aria-label={`Delete “${item.name}” now`} className="rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-background disabled:opacity-50">
										Delete now
									</button>
								</span>
							)}
							{busy === item.key && waiting && (
								<span role="status" className="text-[11px] leading-snug text-muted-foreground">
									Waiting for another Feybon tab. Open it, or close it, and this finishes.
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
	// A photo with no thumbnail in its record shows its own picture, read from the Trash (MediaCard's object URL, freed
	// on unmount).
	const [blob, setBlob] = React.useState<Blob | undefined>(undefined);
	React.useEffect(() => {
		if (item.thumb || item.kind !== 'image') return;
		let live = true;
		void deps()
			.then((d) => pictureOf(item, d))
			.then((b) => {
				if (b && live) setBlob(b);
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	}, [item, deps]);
	const url = useObjectUrl(blob);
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
async function undoRestore(item: DeletedItem, deps: TrashDeps, onUndoDeck?: (id: string) => void): Promise<void> {
	if (item.kind === 'deck') {
		// Through the shell's own delete: it refuses while Live needs the deck, saves an open deck first, takes it off the
		// switcher and offers its own Undo. Without the shell (a test), there is no deck list to keep in step.
		onUndoDeck?.(item.id);
		return;
	}
	const { deleteAsset } = await import('./library/asset-store.js');
	await deleteAsset(item.id);
	deps.announce();
}

/** The library's locks: the vault's (lib/vault/core `VAULT_LOCK`) and a deck's (deck-vault `withDeckLock`). */
const LIBRARY_LOCK = /^feybon-(vault$|vault:|deck-doc:)/;
const LOCK_WAIT_MS = 3000;
/** What the last look found: none yet, no other tab in the way, or another tab holding a lock this one asks for. The
 *  busy row carries it as `data-lock-wait`, so a test waits on the look itself, not on a guessed interval. */
type LockWait = 'unknown' | 'none' | 'other-tab';
let selfP: Promise<string | undefined> | null = null;
/** This tab's Web Locks client id: read off a lock only this tab holds, for the moment it holds it. */
function selfClientId(locks: LockManager): Promise<string | undefined> {
	selfP ??= (async () => {
		const name = `feybon-self-${Math.random().toString(36).slice(2)}`;
		return locks.request(name, async () => (await locks.query()).held?.find((l) => l.name === name)?.clientId).catch(() => undefined);
	})();
	return selfP;
}
/** True while an action has run past LOCK_WAIT_MS and waits for a library lock another tab holds: a tab busy with a
 *  long write, or perhaps one a phone suspended in the background mid-write (the owner's "it hangs on restore",
 *  2026-12-21; not reproduced in the iOS Simulator, #4457). The action says why it waits and what frees it, and
 *  finishes by itself the moment the lock is let go. */
function useLockWait(active: boolean): LockWait {
	const [waiting, setWaiting] = React.useState<LockWait>('unknown');
	React.useEffect(() => {
		setWaiting('unknown');
		const locks = (globalThis.navigator as Navigator | undefined)?.locks;
		if (!active || !locks?.query) return;
		let live = true;
		let timer = 0;
		const look = async () => {
			const q = await locks.query().catch(() => null);
			if (!live) return;
			// Only another tab's hold: this tab asks for a library lock that a different tab holds. A lock this tab holds
			// itself (its own first read, slow on an iPhone) is not "another tab". `query` lists the whole origin's locks.
			const self = await selfClientId(locks);
			if (!live) return;
			const asked = new Set((q?.pending ?? []).filter((l) => l.clientId === self && LIBRARY_LOCK.test(l.name ?? '')).map((l) => l.name));
			setWaiting(self && q?.held?.some((l) => asked.has(l.name) && l.clientId !== self) ? 'other-tab' : 'none');
			timer = window.setTimeout(look, 1000);
		};
		timer = window.setTimeout(look, LOCK_WAIT_MS);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [active]);
	return waiting;
}
