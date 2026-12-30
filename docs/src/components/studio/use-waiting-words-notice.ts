import * as React from 'react';
import { dismissNotice, type NoticeHandle, notifySticky } from '@/lib/notify';
import { onWaitingWords, waitingWords } from './waiting-words';

/**
 * Words typed for a slide someone moved or deleted wait in the slide panel (slide-words.tsx). While it is not open (`shown`), say that
 * they do: when the deck opens, and when the panel closes on them. Nothing loads unless there are some.
 */
export function useWaitingWordsNotice(deckId: string, shown: boolean, open: () => void): void {
	const show = React.useRef(open);
	React.useEffect(() => {
		show.current = open;
	});
	React.useEffect(() => {
		if (shown) return;
		// Sticky: any other notice after a reload would take the place of one that leaves by itself.
		let up: NoticeHandle | null = null;
		const say = () => {
			const waiting = waitingWords(deckId).some((w) => w.gone);
			if (waiting && up === null) up = notifySticky('Your words for a moved or deleted slide are kept in Slide settings.', { label: 'Show', onClick: () => show.current() });
			if (!waiting && up !== null) {
				dismissNotice(up);
				up = null;
			}
		};
		say();
		const stop = onWaitingWords(deckId, say);
		return () => {
			stop();
			if (up !== null) dismissNotice(up);
		};
	}, [deckId, shown]);
}
