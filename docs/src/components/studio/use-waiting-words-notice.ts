import * as React from 'react';
import { dismissNotice, type NoticeHandle, notifySticky } from '@/lib/notify';
import { dropWords, inAnotherTab, onWaitingWords, waitingWords } from './waiting-words';

/** Words this page has told their author about. */
const told = new Set<string>();

/** Put the caret in the box that has the waiting words, once the panel that was just opened shows it. */
function goToBox(tries = 180): void {
	const box = document.querySelector<HTMLElement>('[data-kept-words]');
	if (!box) {
		if (tries > 0) requestAnimationFrame(() => goToBox(tries - 1));
		return;
	}
	box.scrollIntoView?.({ block: 'center' });
	box.focus({ preventScroll: true });
}

/**
 * Words typed for a slide someone deleted wait in the slide panel (slide-words.tsx), and so do those a page kept aside as it
 * closed. While the panel is not open (`shown`), say that they do: when the deck opens, and when the panel closes on them.
 * Of those a page kept aside it says so once, so an author who leaves them there is not told again until they come back.
 * Nothing loads unless there are some. `slides` is the deck's, once its text is here (`ready`).
 */
export function useWaitingWordsNotice(deckId: string, shown: boolean, open: () => void, slides: readonly string[] = [], ready = true): void {
	const show = React.useRef(open);
	React.useEffect(() => {
		show.current = open;
	});
	// Those that reached their slide after all go before anyone edits it: afterwards nothing tells them from words that did not.
	const [checked, setChecked] = React.useState<string>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for a deck, with the slides it opened with.
	React.useEffect(() => {
		if (!ready) return;
		const kept = waitingWords(deckId).filter((w) => w.tab && !w.gone);
		if (!kept.length) return setChecked(deckId);
		let on = true;
		void import('./words-arrived').then(({ wordsArrived }) => {
			for (const w of kept) if (!inAnotherTab(w, deckId) && wordsArrived(w, slides)) dropWords(deckId, w.id);
			if (on) setChecked(deckId);
		});
		return () => {
			on = false;
		};
	}, [deckId, ready]);
	React.useEffect(() => {
		if (shown || checked !== deckId) return;
		// Sticky: any other notice after a reload would take the place of one that leaves by itself.
		const go = () => {
			show.current();
			goToBox();
		};
		let up: NoticeHandle | null = null;
		let said = '';
		const say = () => {
			const list = waitingWords(deckId);
			const kept = list.filter((w) => w.tab && !w.gone && !inAnotherTab(w, deckId));
			const keptSaid = "Words not on your slide yet are waiting in Slide settings.";
			const words = list.some((w) => w.gone)
				? 'Your words for a deleted slide are kept in Slide settings.'
				: kept.some((w) => said === keptSaid || !told.has(w.id))
					? keptSaid
					: '';
			if (words === said) return;
			said = words;
			if (words === keptSaid) for (const w of kept) told.add(w.id);
			if (up !== null) dismissNotice(up);
			up = words ? notifySticky(words, { label: 'Show', onClick: go }) : null;
		};
		say();
		const stop = onWaitingWords(deckId, say);
		return () => {
			stop();
			if (up !== null) dismissNotice(up);
		};
	}, [deckId, shown, checked]);
}
