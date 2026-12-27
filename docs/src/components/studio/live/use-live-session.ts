import * as React from 'react';
import { notify, notifyAction } from '@/lib/notify';
import { guardHandOff } from '../../../../../lib/core/link-open.mjs';
import type { LiveController } from './live-controller';
import { IDLE_VIEW, type LiveActions, type LobbyActions } from './live-model';
import { hasLiveFragment, type LiveCollab, type LiveDeps, type LiveHost, takeLiveIntent } from './live-store';

// The always-loaded half of the Studio's live session. It does almost nothing on its own: it takes a
// `#live=` link into memory (on load, or pasted into an open tab), and it loads the session code (live-controller.ts, with
// Yjs, Tavola and Trystero) only when there is something live — a link, a join carried across a
// reload or OAuth, a session this tab was hosting, or the author pressing "Start live session".
// A solo author's Studio never loads any of it. See
// engineering/decisions/2026-10-06-studio-live-collaboration.md §6.

export type { LiveCollab } from './live-store';
export { storedLiveName } from './live-store';

type ShellCallbacks = Omit<LiveHost, 'rerender' | 'notify' | 'notifyAction'>;

const NOOP = () => {};

declare const __FEYBON_E2E_HOOKS__: boolean | undefined;
/** True only in the e2e build (astro.config.mjs `define`); `false` in production, so the hook below is dropped there. */
const E2E_HOOKS = typeof __FEYBON_E2E_HOOKS__ !== 'undefined' && __FEYBON_E2E_HOOKS__;

/**
 * TEST-ONLY (e2e builds): while a page sets `window.__feybonLiveFeedHold`, each render's feed to the controller waits until
 * the next render's feed arrives, which runs it first, as React runs a commit's pending effects before its next commit; and
 * `window.__feybonLiveFeedRelease()` runs the last one. So at any moment one feed is outstanding, as in React, but always:
 * the one pending when a guest's bind lands reaches the controller after it, the race filo-live.spec.ts forces and a
 * loaded machine only sometimes gives. `__feybonLiveFeedHeld` counts the feeds held.
 */
function holdFeed(ctl: LiveController, d: LiveDeps): boolean {
	const w = window as unknown as { __feybonLiveFeedHold?: boolean; __feybonLiveFeedPending?: () => void; __feybonLiveFeedHeld?: number; __feybonLiveFeedRelease?: () => void };
	if (!w.__feybonLiveFeedHold) return false;
	const earlier = w.__feybonLiveFeedPending;
	w.__feybonLiveFeedPending = () => ctl.update(d);
	w.__feybonLiveFeedHeld = (w.__feybonLiveFeedHeld ?? 0) + 1;
	w.__feybonLiveFeedRelease = () => {
		w.__feybonLiveFeedHold = false;
		const last = w.__feybonLiveFeedPending;
		w.__feybonLiveFeedPending = undefined;
		last?.();
	};
	earlier?.();
	return true;
}

export function useLiveSession(deps: LiveDeps & ShellCallbacks) {
	const depsRef = React.useRef(deps);
	depsRef.current = deps;
	const [ctl, setCtl] = React.useState<LiveController | null>(null);
	const [, rerender] = React.useReducer((n: number) => n + 1, 0);
	const loading = React.useRef<Promise<LiveController> | null>(null);

	const ensure = React.useCallback((): Promise<LiveController> => {
		if (loading.current) return loading.current;
		// The mail/phone hand-off guard must be the window's first `beforeunload` listener, ahead of the room the controller's
		// peer library joins (it leaves the room on `beforeunload`). Pinned here, on the only path that loads it, so the
		// order never rests on where the bundler puts link-press.ts (lib/core/link-open.mjs `guardHandOff`).
		guardHandOff(window);
		loading.current = import('./live-controller').then(({ LiveController: C }) => {
			const host: LiveHost = {
				setSource: (s) => depsRef.current.setSource(s),
				currentSource: () => depsRef.current.currentSource?.() ?? depsRef.current.source,
				goToSlide: (i) => depsRef.current.goToSlide(i),
				openSharedDeck: (o) => depsRef.current.openSharedDeck(o),
				followDoing: (d) => depsRef.current.followDoing?.(d),
				canFollowDoing: () => depsRef.current.canFollowDoing?.() ?? false,
				actionBusy: () => depsRef.current.actionBusy?.() ?? false,
				openRoomPresent: () => depsRef.current.openRoomPresent?.(),
				closeRoomPresent: () => depsRef.current.closeRoomPresent?.(),
				startTour: (id) => depsRef.current.startTour?.(id),
				applyComments: (deck, set, del, me) => depsRef.current.applyComments?.(deck, set, del, me),
				structural: (s) => depsRef.current.structural?.(s) ?? false,
				notify: (m) => notify(m),
				notifyAction: (m, o) => notifyAction(m, o),
				rerender,
			};
			const { source, deckId, deckTitle, slideCount, theme, mode, activeSlide, records, siteTheme, panel, view, presenting, asking, comments } = depsRef.current;
			const c = new C(host, { source, deckId, deckTitle, slideCount, theme, mode, activeSlide, records, siteTheme, panel, view, presenting, asking, comments });
			setCtl(c);
			return c;
		});
		// A failed load (offline, or a chunk a deploy rotated away) is not final: forget it so the next
		// try loads again, and say so. A link stays in the address bar until the code has it, so a
		// reload also works (inversion round 2, item 1).
		loading.current.catch(() => {
			loading.current = null;
			notify("Couldn't load the live session.", { tone: 'error' });
		});
		return loading.current;
	}, []);

	// A link, a carried join, or a session this tab was hosting: load and resume it.
	React.useEffect(() => {
		const go = () => {
			if (takeLiveIntent()) ensure().then((c) => c.resume(), NOOP);
		};
		go();
		// A link pasted into a Studio tab that is already open (inversion round 2, item 2).
		const onHash = () => {
			if (hasLiveFragment()) go();
		};
		window.addEventListener('hashchange', onHash);
		return () => window.removeEventListener('hashchange', onHash);
	}, [ensure]);
	React.useEffect(() => () => ctl?.dispose(), [ctl]);

	// Feed the controller this render's Studio state (it diffs against the last one).
	React.useEffect(() => {
		const d: LiveDeps = { source: deps.source, deckId: deps.deckId, deckTitle: deps.deckTitle, slideCount: deps.slideCount, theme: deps.theme, mode: deps.mode, activeSlide: deps.activeSlide, records: deps.records, siteTheme: deps.siteTheme, panel: deps.panel, view: deps.view, presenting: deps.presenting, asking: deps.asking, comments: deps.comments };
		if (E2E_HOOKS && ctl && holdFeed(ctl, d)) return;
		ctl?.update(d);
	});

	// Hosting others: ask before the tab goes.
	// The tab is going away: unmount effects do not run on a real unload, so save here.
	React.useEffect(() => {
		if (!ctl) return;
		const h = () => ctl.flushSave();
		window.addEventListener('pagehide', h);
		return () => window.removeEventListener('pagehide', h);
	}, [ctl]);

	React.useEffect(() => {
		if (!ctl) return;
		const h = (e: BeforeUnloadEvent) => {
			if (!ctl.shouldWarnOnUnload()) return;
			e.preventDefault();
			e.returnValue = '';
		};
		window.addEventListener('beforeunload', h);
		return () => window.removeEventListener('beforeunload', h);
	}, [ctl]);

	const actions: LiveActions = ctl?.actions ?? {
		start: (name) => void ensure().then((c) => c.actions.start(name), NOOP),
		shareRecord: NOOP,
		presentToEveryone: NOOP,
		joinPresent: NOOP,
		presentTransport: NOOP,
		serveClips: NOOP,
		askClip: () => Promise.resolve(null),
		mixIntoCall: NOOP,
		tourForEveryone: () => 'solo',
		noteAiEdit: NOOP,
		shareAiTurn: NOOP,
		commentAdded: NOOP,
		commentResolved: NOOP,
		commentDeleted: NOOP,
		mayDeleteComment: () => true,
		shareComments: NOOP,
		copyLink: () => Promise.resolve(false),
		setLinkRole: NOOP,
		setAutoAdmit: NOOP,
		admit: NOOP,
		deny: NOOP,
		remove: NOOP,
		setRole: NOOP,
		follow: NOOP,
		bringEveryone: NOOP,
		toggleMic: NOOP,
		leaveCall: NOOP,
		pickMic: NOOP,
		setHighFidelity: NOOP,
		setMicLevel: NOOP,
		setMasterVolume: NOOP,
		setShare: NOOP,
		copyLog: () => Promise.resolve(false),
		rename: NOOP,
		pickOutput: NOOP,
		inputLevel: () => 0,
		setVolume: NOOP,
		end: NOOP,
		leave: NOOP,
		sendChat: NOOP,
		chatTyping: NOOP,
		goToSlide: (i) => depsRef.current.goToSlide(i),
	};
	const lobbyActions: LobbyActions = ctl?.lobbyActions ?? { setName: NOOP, knock: NOOP, cancel: NOOP, retry: NOOP };
	const noteEditorWrite = React.useCallback((next: string) => ctl?.noteEditorWrite(next), [ctl]);
	const typed = React.useCallback((base: string, next: string) => ctl?.typed(base, next) ?? false, [ctl]);
	const leaveQuestion = React.useCallback(() => ctl?.leaveQuestion() ?? null, [ctl]);
	const leaveNow = React.useCallback(() => ctl?.leaveNow(), [ctl]);
	const collab: LiveCollab | null = ctl?.collab() ?? null;
	return { pointers: ctl?.pointerSource ?? null, view: ctl?.view() ?? IDLE_VIEW, actions, lobby: ctl?.lobby() ?? null, lobbyActions, now: ctl?.now ?? Date.now(), collab, noteEditorWrite, typed, leaveQuestion, leaveNow };
}
