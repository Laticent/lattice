import { Loader2, Mic, UsersRound } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { LobbyActions, LobbyView } from './live-model';
import { LIVE_PRIVACY_HREF } from './privacy-link';

// The guest's lobby (§4.2 of engineering/decisions/2026-10-06-studio-live-collaboration.md):
// a centered card over the dimmed Studio, so the guest sees where they are going before they
// arrive. Every stage the card can be in is drawn here; nothing turns a device on.

const COPY: Record<LobbyView['stage'], { title: string; body: string } | null> = {
	connecting: { title: 'Connecting…', body: 'Finding the host. This usually takes a second or two.' },
	ready: null,
	waiting: { title: 'Waiting for the host', body: '' },
	denied: { title: "The host didn't let you in", body: 'Ask them to send the link again if this was a mistake.' },
	'host-absent': { title: 'Nobody answered', body: "Either the host doesn't have the deck open right now, or your network blocks direct browser-to-browser connections. Hotel, office and school wifi often do, especially when both of you are on the same wifi. Ask the host to check that the deck is open and their screen is on, or put one of you on mobile data." },
	full: { title: 'This session is full', body: 'A live session holds up to 4 people.' },
	outdated: { title: 'Reload to join', body: "The host's Studio is a different version from yours. Reload this page, and ask the host to reload theirs." },
	'bad-link': { title: "This link isn't complete", body: 'Part of the link is missing or changed, which often happens when an email or chat app breaks a long link across lines. Ask the host to send it again.' },
};

/** Back after a reload. The host is asked nothing, and its side can take seconds to see that the old page is gone. */
const RETURNING = { title: 'Getting you back in…', body: 'This can take a few seconds.' };
const STILL_RETURNING = { title: 'Still getting you back in…', body: "The host's browser hasn't noticed yet that your earlier page is gone. You can keep waiting, or cancel and open the link again." };
const NOT_BACK = { title: "You're not back in yet", body: "The host's browser still sees you on another page. Close any other tab or window with this session, then try again." };
/** When the wait is long enough to say that it goes on. Most are over after 10 to 12 s. */
export const LONG_WAIT_MS = 15_000;

/** What the card says: null while it asks for a name instead. */
function textOf(view: LobbyView, long: boolean): { title: string; body: string } | null {
	const plain = COPY[view.stage];
	if (view.returning && view.stage === 'denied') return NOT_BACK;
	if (view.stage !== 'waiting') return plain;
	if (view.returning) return long ? STILL_RETURNING : RETURNING;
	return plain && { ...plain, body: `${view.hostName ?? 'The host'} has been asked to let you in.` };
}

/** True once `on` has lasted `LONG_WAIT_MS`. */
function useLongWait(on: boolean): boolean {
	const [long, setLong] = React.useState(false);
	React.useEffect(() => {
		if (!on) return;
		const t = setTimeout(() => setLong(true), LONG_WAIT_MS);
		return () => {
			clearTimeout(t);
			setLong(false);
		};
	}, [on]);
	return long;
}

/** The ways on from each stage. */
function LobbyButtons({ view, actions, canKnock }: { view: LobbyView; actions: LobbyActions; canKnock: boolean }) {
	const instead = <Button variant="ghost" onClick={actions.cancel}>Open the Studio instead</Button>;
	switch (view.returning && view.stage === 'denied' ? 'host-absent' : view.stage) {
		case 'ready':
			return <Button onClick={actions.knock} disabled={!canKnock}>Ask to join</Button>;
		case 'connecting':
		case 'waiting':
			return <Button variant="outline" onClick={actions.cancel}>Cancel</Button>;
		case 'host-absent':
			return <>{instead}<Button onClick={actions.retry}>Try again</Button></>;
		case 'outdated':
			return <>{instead}<Button onClick={() => location.reload()}>Reload</Button></>;
		default:
			return <Button onClick={actions.cancel}>Open the Studio</Button>;
	}
}

export function LiveLobby({ view, actions }: { view: LobbyView; actions: LobbyActions }) {
	const copy = textOf(view, useLongWait(view.stage === 'waiting' && !!view.returning));
	const nameRef = React.useRef<HTMLInputElement>(null);
	React.useEffect(() => {
		if (view.stage === 'ready') nameRef.current?.focus();
	}, [view.stage]);
	const canKnock = view.stage === 'ready' && view.name.trim().length > 0;
	return (
		<div role="dialog" aria-modal="true" aria-labelledby="live-lobby-title" className="fixed inset-0 z-50 grid place-items-center bg-background/85 p-4 backdrop-blur-sm" data-live-lobby>
			<div className="w-full max-w-[380px] rounded-2xl border border-border bg-card p-5 shadow-lg">
				<div className="mb-4 flex items-start gap-3">
					<span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
						<UsersRound className="size-[18px]" />
					</span>
					<div className="min-w-0">
						<p className="text-[12px] text-muted-foreground">{view.hostName ? `${view.hostName} invited you to` : 'You were invited to'}</p>
						<h2 id="live-lobby-title" className="truncate text-[17px] font-semibold text-[var(--text-heading)]">{view.title ?? 'a live deck'}</h2>
						{(view.slides !== null || view.theme) && (
							<p className="text-[12px] text-muted-foreground">{[view.slides !== null ? `${view.slides} slides` : null, view.theme].filter(Boolean).join(' · ')}</p>
						)}
					</div>
				</div>

				{copy ? (
					<div className="mb-4 rounded-xl border border-border bg-background px-3 py-3" aria-live="polite">
						<p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
							{(view.stage === 'connecting' || view.stage === 'waiting') && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
							{copy.title}
						</p>
						<p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
							{copy.body}
						</p>
					</div>
				) : (
					<form
						className="mb-4 flex flex-col gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							if (canKnock) actions.knock();
						}}
					>
						<label htmlFor="live-lobby-name" className="text-[12px] font-semibold text-foreground">Your name</label>
						<Input id="live-lobby-name" ref={nameRef} value={view.name} maxLength={40} autoComplete="name" onChange={(e) => actions.setName(e.target.value)} placeholder="How others will see you" />
						<p className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
							<Mic className="size-3.5" /> Your mic and camera stay off. You can join the call later.
						</p>
					</form>
				)}

				<div className="flex justify-end gap-2">
					<LobbyButtons view={view} actions={actions} canKnock={canKnock} />
				</div>
				<p className="mt-4 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
					Your edits and calls go directly between browsers. Feybon has no server that sees them.
					<span className="mt-1.5 block" data-live-privacy-note>
						Your browser connects directly to the host and everyone in the session, so they see your IP address, even while you wait to be let in. So do the public servers that help browsers find each other, run by Google, Cloudflare and independent relay operators. They see your address, not your edits.{' '}<a className="underline underline-offset-2 hover:text-foreground" href={LIVE_PRIVACY_HREF} target="_blank" rel="noopener noreferrer" data-live-privacy-link>Who sees what</a>
					</span>
				</p>
			</div>
		</div>
	);
}
