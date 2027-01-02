import * as React from 'react';
import { dismissNotice, type NoticeHandle, notifySticky } from '@/lib/notify';
import { dropWords, inAnotherTab, onWaitingWords, waitingWords } from './waiting-words';

const NOT_ON_SLIDE = 'Words not on your slide yet are waiting in Slide settings.';

/** Words this page has told their author about. */
const told = new Set<string>();

/** Put the caret in the box that holds the words `id`, once the panel that was just opened shows it. Not when its author did
 *  anything else in the meantime. */
function goToBox(id: string): void {
	const moved = new AbortController();
	for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, () => moved.abort(), { capture: true, signal: moved.signal });
	const until = performance.now() + 20_000;
	const look = () => {
		if (moved.signal.aborted) return;
		const box = document.querySelector<HTMLElement>(`[data-kept-words="${CSS.escape(id)}"]`);
		if (!box && performance.now() < until) return void requestAnimationFrame(look);
		moved.abort();
		box?.scrollIntoView?.({ block: 'center' });
		box?.focus({ preventScroll: true });
	};
	look();
}

/**
 * Words typed for a slide someone deleted wait in the slide panel (slide-words.tsx), and so do those that were not saved when
 * the page closed. While the panel is not open (`shown`), say that they do: when the deck opens, and when the panel closes on
 * them. Of those not saved it says so once, so an author who leaves them there is not told again until they come back.
 * Nothing loads unless there are some. `slides` is the deck's, once its text is here (`ready`).
 */
export function useWaitingWordsNotice(deckId: string, shown: boolean, open: () => void, slides: readonly string[] = [], ready = true): void {
	const now = React.useRef({ open, slides });
	React.useLayoutEffect(() => {
		now.current = { open, slides };
	});
	React.useEffect(() => {
		if (shown || !ready) return;
		// The deck as it opened. Words that reached their slide go before anyone edits it: afterwards nothing tells them from words
		// that did not.
		const opened = now.current.slides;
		const judged = new Set<string>();
		let arrived: typeof import('./words-arrived').wordsArrived | undefined;
		let over = false;
		// Sticky: any other notice after a reload would take the place of one that leaves by itself.
		let up: NoticeHandle | null = null;
		let said = '';
		const show = (id: string) => {
			now.current.open();
			goToBox(id);
		};
		const say = () => {
			if (over) return;
			const list = waitingWords(deckId);
			// Asks the browser whether another tab has them. Its answer comes later, as a change of the words (`onWaitingWords`).
			const kept = list.filter((w) => !w.gone && !inAnotherTab(w, deckId));
			if (kept.length && !arrived) {
				void import('./words-arrived').then((m) => {
					arrived = m.wordsArrived;
					say();
				});
			}
			for (const w of arrived ? kept.filter((k) => !judged.has(k.id)) : []) {
				judged.add(w.id);
				// Dropping them runs this again, on what is left.
				if (arrived?.(w, opened) || arrived?.(w, now.current.slides)) return dropWords(deckId, w.id);
			}
			const gone = list.find((w) => w.gone);
			const first = arrived && kept.find((w) => said === NOT_ON_SLIDE || !told.has(w.id));
			const words = gone ? 'Your words for a deleted slide are kept in Slide settings.' : first ? NOT_ON_SLIDE : '';
			if (words === said) return;
			said = words;
			if (first && !gone) for (const w of kept) told.add(w.id);
			if (up !== null) dismissNotice(up);
			const at = (gone ?? first)?.id;
			up = at ? notifySticky(words, { label: 'Show', onClick: () => show(at) }) : null;
		};
		say();
		const stop = onWaitingWords(deckId, say);
		return () => {
			over = true;
			stop();
			if (up !== null) dismissNotice(up);
		};
	}, [deckId, shown, ready]);
}
