import { Cloud, Loader2 } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tip } from '@/components/ui/tooltip';
import { joinBase } from '@/lib/base-url.mjs';
import { type AccountState, driveAccount, type Person } from '@/lib/drive-auth/account';
import { cn } from '@/lib/utils';
import { driveSync, type StudioSync, savedAt, wireDriveSync } from './drive-sync';
import { initials } from './live/live-model';
import { savedLine } from './storage-copy';

// The Library's account chip (design §7 and §4.2 of engineering/decisions/2026-11-22-local-first-drive-storage.md;
// slice 5). Its own module, loaded only when the Drive flag is on, so no one else pays for it. It shows who is
// signed in with a name and photo kept in this browser (ruling 14), pauses quietly when the sign-in lapses and
// renews only when the person taps it (ruling 9, amended 2026-12-11: the quiet pause), asks before switching to a
// different Google account (ruling 10), and disconnects.

export const DRIVE_PRIVACY_HREF = joinBase(import.meta.env.BASE_URL || '/', 'privacy/#google-drive-what-lattice-keeps');

function useAccount(): AccountState {
	const a = driveAccount();
	return React.useSyncExternalStore(a.subscribe, a.get, a.get);
}

function useSync(): StudioSync {
	return React.useSyncExternalStore(driveSync.subscribe, driveSync.get, driveSync.get);
}

/** What the chip says about sync once the account is connected (§6.3, an honest "Synced"; §9.1 copy). */
export const SYNC_WORDS: Record<StudioSync['phase'], string> = {
	off: 'Connected to Google Drive',
	syncing: 'Syncing…',
	synced: 'Synced to Google Drive',
	paused: 'Sync paused · tap to resume',
	mismatch: 'Choose an account',
	offline: 'Offline · your changes are saved here',
	quota: 'Google Drive is full · sync stopped',
	'folder-missing': 'The Lattice folder in Drive is missing or in the trash',
	'update-required': 'A newer Lattice wrote your Drive folder · reload to keep syncing',
	error: 'Sync hit a problem · it will try again',
};

/** The sync line for a connected account: another tab's sync, or this tab's engine, with what is left to send. */
export function syncLine(s: StudioSync): string {
	if (!s.leader && s.phase === 'syncing') return 'Syncing in another Lattice tab';
	const base = SYNC_WORDS[s.phase];
	return s.phase === 'syncing' && s.pending > 0 ? `${base} ${s.pending} to send` : base;
}

/** A person's photo, or their initials when there is none. The photo is a `data:` URL kept here, never Google's. */
export function AccountAvatar({ person, size = 24, className }: { person: Pick<Person, 'name' | 'photo'>; size?: number; className?: string }) {
	const [broken, setBroken] = React.useState(false);
	if (person.photo && !broken) {
		return <img src={person.photo} alt="" width={size} height={size} className={cn('shrink-0 rounded-full object-cover', className)} onError={() => setBroken(true)} data-account-photo />;
	}
	return (
		<span aria-hidden className={cn('grid shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] font-bold leading-none text-[var(--accent)]', className)} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} data-account-initials>
			{person.name ? initials(person.name) : <Cloud className="size-3/5" />}
		</span>
	);
}

const PHASE_WORDS: Record<AccountState['phase'], string> = {
	disconnected: 'Not connected',
	connecting: 'Connecting to Google Drive…',
	connected: 'Connected to Google Drive',
	paused: 'Sync paused · tap to resume',
	mismatch: 'Choose an account',
};

/** Why Lattice asks, and what it keeps. Shown before Google's own window, which only the click below opens. */
function ConnectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
	const a = driveAccount();
	React.useEffect(() => {
		if (open) a.preload();
	}, [open, a]);
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md" data-drive-consent>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Cloud className="size-4 text-[var(--accent)]" />
						Connect Google Drive
					</DialogTitle>
					<DialogDescription>Google will ask you to allow Lattice to use the files it makes in your Drive.</DialogDescription>
				</DialogHeader>
				<ul className="flex list-disc flex-col gap-2 pl-5 text-[13px] leading-relaxed text-foreground">
					<li>Lattice sees only the files it creates in your Drive, never the rest of it.</li>
					<li>Your name and photo come from your Google account. Lattice keeps them in this browser to show who is signed in and to fill in your name for Live sessions. Disconnect deletes them.</li>
					<li>Lattice also keeps your Google email in this browser, only so Google picks the same account next time. Lattice never shows it or puts it in a file.</li>
					<li>Your browser talks to Google directly. Lattice has no server that sees your files or your sign-in.</li>
					<li>The sign-in lasts about an hour and is never saved. After that, sync pauses until you tap the Drive button. After 7 days without use, this browser forgets the sign-in.</li>
				</ul>
				<p className="text-[12px] text-muted-foreground">
					<a className="underline underline-offset-2 hover:text-foreground" href={DRIVE_PRIVACY_HREF} target="_blank" rel="noopener noreferrer" data-drive-privacy-link>
						What Lattice keeps, and where
					</a>
				</p>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button
						data-drive-continue
						onClick={() => {
							// Inside the click: Google's window must open from it, or the browser blocks it.
							void a.connect();
							onOpenChange(false);
						}}
					>
						Continue with Google
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Ruling 10: Google signed in a different account. Nothing uses its sign-in until the person picks. */
function MismatchDialog({ state }: { state: AccountState }) {
	const a = driveAccount();
	const mine = state.account;
	const other = state.other;
	return (
		<Dialog open={state.phase === 'mismatch'} onOpenChange={(o) => !o && void a.keepMine()}>
			<DialogContent className="max-w-md" data-drive-mismatch>
				<DialogHeader>
					<DialogTitle>A different Google account</DialogTitle>
					<DialogDescription>
						Google signed you in as {other?.name || 'another account'}. This browser is connected to {mine?.name || 'a different account'}. Lattice uses one account at a time.
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-2">
					{other && (
						<div className="flex items-center gap-2 text-[13px]">
							<AccountAvatar person={other} size={28} />
							<span className="truncate">{other.name || 'Unnamed account'}</span>
						</div>
					)}
				</div>
				<DialogFooter>
					<Button variant="ghost" onClick={() => void a.keepMine()} data-drive-keep>
						Keep {mine?.name || 'the current account'}
					</Button>
					<Button onClick={() => void a.switchToOther()} data-drive-use-other>
						Use {other?.name || 'this account'}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** The chip itself, for the Library header. `open`: the Library is open, so Google's script loads ahead of a tap. */
/** `labelClass`: when the button's word shows, the header's own rule (the Import button's). */
export function AccountChip({ open, labelClass }: { open: boolean; labelClass: string }) {
	const a = driveAccount();
	const state = useAccount();
	const sync = useSync();
	const [consent, setConsent] = React.useState(false);
	React.useEffect(wireDriveSync, []);
	React.useEffect(() => {
		if (!open) return;
		// Opening the Library never renews (the quiet pause): it only loads Google's script, so the tap on the
		// chip can open Google's window inside the tap, and re-reads the clock for a sign-in unused 7 days.
		a.preload();
		a.settle();
	}, [open, a]);

	const account = state.account;
	if (!account) {
		const busy = state.phase === 'connecting';
		return (
			<>
				<Tip label={state.error ?? 'Keep your work in your own Google Drive'}>
					<Button variant="outline" size="sm" className="shrink-0 gap-1.5" disabled={busy} onClick={() => setConsent(true)} aria-label="Connect Google Drive" data-drive-connect data-drive-phase={state.phase}>
						{busy ? <Loader2 className="size-3.5 animate-spin" /> : <Cloud className="size-3.5" />}
						<span className={labelClass}>{busy ? 'Connecting…' : 'Drive'}</span>
					</Button>
				</Tip>
				{state.error && (
					<span role="status" className="sr-only" data-drive-error>
						{state.error}
					</span>
				)}
				<ConnectDialog open={consent} onOpenChange={setConsent} />
			</>
		);
	}

	const paused = state.phase === 'paused';
	const words = state.phase === 'connected' ? syncLine(sync) : PHASE_WORDS[state.phase];
	const saved = savedLine(sync.leader ? (sync.savedAt ?? savedAt()) : savedAt(), state.phase, sync.phase);
	const trouble = state.phase === 'connected' && (sync.phase === 'quota' || sync.phase === 'folder-missing' || sync.phase === 'update-required' || sync.phase === 'error' || sync.phase === 'offline');
	return (
		<>
			{/* Not modal: a modal menu turns off pointer events on the page as it opens on pointerdown, so the click
			    that renews (below) never reached the chip. */}
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger asChild>
					<Button
						variant={paused ? 'outline' : 'ghost'}
						size="icon-sm"
						// Paused, the label widens the chip only where the header shows button words; elsewhere it
						// stays the 32px circle, the dot and the outline saying "paused".
						className={cn('shrink-0 rounded-full', paused && 'w-auto min-w-8 gap-1.5 px-1')}
						aria-label={`${account.name || 'Google account'}: ${words}`}
						data-drive-chip
						data-drive-phase={state.phase}
						data-sync-phase={sync.phase}
						// The chip is a storage action (ruling 9, amended): a paused sign-in renews here, and only on a tap.
						onClick={() => void a.renew()}
					>
						<span className="relative shrink-0">
							<AccountAvatar person={account} size={paused ? 20 : 24} />
							{(paused || trouble || state.phase === 'connecting' || (state.phase === 'connected' && sync.phase === 'syncing')) && (
								<span aria-hidden className={cn('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[var(--bg)]', paused || trouble ? 'bg-[var(--warn)]' : 'bg-[var(--accent)]')} data-drive-dot />
							)}
						</span>
						{paused && (
							<span className={cn(labelClass, 'pr-1.5')} data-drive-paused-label>
								Sync paused
							</span>
						)}
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-64">
					<DropdownMenuLabel className="flex items-center gap-2 font-normal">
						<AccountAvatar person={account} size={32} />
						<span className="flex min-w-0 flex-col">
							<span className="truncate text-[13px] font-semibold text-foreground" data-drive-name>
								{account.name || 'Google account'}
							</span>
							<span className="text-[11.5px] leading-snug text-muted-foreground" data-drive-status>
								{state.error ?? words}
							</span>
							{saved && (
								<span className="text-[11.5px] leading-snug text-muted-foreground" data-drive-saved>
									{saved}
								</span>
							)}
						</span>
					</DropdownMenuLabel>
					<DropdownMenuSeparator />
					{paused && (
						<DropdownMenuItem onSelect={() => void driveSync.syncNow()} data-drive-resume>
							Resume sync
						</DropdownMenuItem>
					)}
					{state.phase === 'connected' && sync.leader && sync.phase !== 'folder-missing' && sync.phase !== 'update-required' && (
						<DropdownMenuItem onSelect={() => void driveSync.syncNow()} data-drive-sync-now>
							Sync now
						</DropdownMenuItem>
					)}
					{state.phase === 'connected' && sync.phase === 'folder-missing' && (
						<DropdownMenuItem onSelect={() => void driveSync.recreateFolder()} data-drive-recreate>
							Make a new Lattice folder
						</DropdownMenuItem>
					)}
					<DropdownMenuItem asChild>
						<a href={DRIVE_PRIVACY_HREF} target="_blank" rel="noopener noreferrer">
							What Lattice keeps
						</a>
					</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => void a.disconnect()} data-drive-disconnect>
						Disconnect
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<MismatchDialog state={state} />
		</>
	);
}
