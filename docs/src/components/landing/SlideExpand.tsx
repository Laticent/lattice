import * as React from 'react';
import type { SlideExpandDialogData } from './SlideExpandDialog';
import { type ExpandSlide, lookupExpand } from './slide-expand-bus';

// The home page's expand listener: one click handler on the document for `[data-expand]` (the
// LiveFrame button and tap layer). The dialog and its live render load on the first click
// (`import()`), so the page's startup JavaScript carries only this shell. Focus returns to the
// frame's button on close, even when a tap on the slide opened it.

type Open = { slide: ExpandSlide; trigger: HTMLElement | null };

export default function SlideExpand({ data }: { data: SlideExpandDialogData }) {
	const [open, setOpen] = React.useState<Open | null>(null);
	const [Body, setBody] = React.useState<typeof import('./SlideExpandDialog').default | null>(null);

	React.useEffect(() => {
		const onClick = (e: MouseEvent) => {
			const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-expand]');
			if (!el) return;
			const id = el.getAttribute('data-expand') || '';
			const slide = lookupExpand(id);
			if (!slide) return;
			e.preventDefault();
			const frame = el.closest('.live-frame');
			const trigger = frame?.querySelector<HTMLElement>('.live-frame-expand') ?? el;
			void import('./SlideExpandDialog').then((m) => {
				setBody(() => m.default);
				setOpen({ slide, trigger });
			});
		};
		document.addEventListener('click', onClick);
		return () => document.removeEventListener('click', onClick);
	}, []);

	if (!Body || !open) return null;
	return (
		<Body
			data={data}
			slide={open.slide}
			onClose={() => {
				const t = open.trigger;
				setOpen(null);
				requestAnimationFrame(() => t?.focus());
			}}
		/>
	);
}
