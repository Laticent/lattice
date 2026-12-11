import { Cloud, Loader2 } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tip } from '@/components/ui/tooltip';
import { joinBase } from '@/lib/base-url.mjs';
import { type AccountState, driveAccount, type Person } from '@/lib/drive-auth/account';
import { cn } from '@/lib/utils';
import { initials } from './live/live-model';

// The Library's account chip (design §7 and §4.2 of engineering/decisions/2026-11-22-local-first-drive-storage.md;
// slice 5). Its own module, loaded only when the Drive flag is on, so no one else pays for it. It shows who is
// signed in with a name and photo kept in this browser (ruling 14), renews the sign-in on a storage click
// (ruling 9), asks before switching to a different Google account (ruling 10), and disconnects.

export const DRIVE_PRIVACY_HREF = joinBase(import.meta.env.BASE_URL || '/', 'privacy/#google-drive-what-lattice-keeps');

function useAccount(): AccountState {
	const a = driveAccount();
	return React.useSyncExternalStore(a.subscribe, a.get, a.get);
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
	paused: 'Sign-in paused. Your work stays on this device.',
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
					<li>Your browser talks to Google directly. Lattice has no server that sees your files or your sign-in.</li>
					<li>The sign-in lasts about an hour and is never saved. After that, the Drive button asks Google again when you click it.</li>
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

/** The chip itself, for the Library header. `open`: the Library is open, which is a storage click (ruling 9). */
/** `labelClass`: when the button's word shows, the header's own rule (the Import button's). */
export function AccountChip({ open, labelClass }: { open: boolean; labelClass: string }) {
	const a = driveAccount();
	const state = useAccount();
	const [consent, setConsent] = React.useState(false);
	React.useEffect(() => {
		if (!open) return;
		a.preload();
		// Opening the Library renews a lapsed sign-in, but only when Google's script is already here and the
		// page has a live user activation: a Live peer you follow can open your Library, and that is not your
		// click (ruling 9). `renew({ quiet })` holds the rest of the rule.
		const activation = (navigator as { userActivation?: { isActive: boolean } }).userActivation;
		void a.renew({ quiet: true, activated: activation ? activation.isActive : undefined });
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
	return (
		<>
			{/* Not modal: a modal menu turns off pointer events on the page as it opens on pointerdown, so the click
			    that renews (below) never reached the chip. */}
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger asChild>
					<Button
						variant="ghost"
						size="icon-sm"
						className="relative shrink-0 rounded-full"
						aria-label={`${account.name || 'Google account'}: ${PHASE_WORDS[state.phase]}`}
						data-drive-chip
						data-drive-phase={state.phase}
						// The account chip is a storage click (ruling 9): a lapsed sign-in renews here.
						onClick={() => void a.renew()}
					>
						<AccountAvatar person={account} size={24} />
						{(paused || state.phase === 'connecting') && (
							<span aria-hidden className={cn('absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-[var(--bg)]', paused ? 'bg-[var(--warn)]' : 'bg-[var(--accent)]')} data-drive-dot />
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
								{state.error ?? PHASE_WORDS[state.phase]}
							</span>
						</span>
					</DropdownMenuLabel>
					<DropdownMenuSeparator />
					{paused && <DropdownMenuItem onSelect={() => void a.renew()}>Reconnect</DropdownMenuItem>}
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
