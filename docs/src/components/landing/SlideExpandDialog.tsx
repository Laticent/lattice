import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { ExpandSlide } from './slide-expand-bus';

// The expanded slide: the site's shared dialog (#15), the slide drawn live and large through the
// same <DeckPreview> bridge every frame on the page uses, never a picture. Loaded by SlideExpand
// on the first click, so none of it is startup JavaScript. Escape, a tap outside and the close
// button dismiss it; focus goes back to the frame's button (SlideExpand), not to the page top.

export type SlideExpandDialogData = {
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	katexUrl: string;
};

export default function SlideExpandDialog({
	data,
	slide,
	onClose,
}: {
	data: SlideExpandDialogData;
	slide: ExpandSlide;
	onClose: () => void;
}) {
	const options = React.useMemo(
		() => ({
			themeBase: data.themeBase,
			runtimeUrl: data.runtimeUrl,
			engineUrl: data.engineUrl,
			dagreUrl: data.dagreUrl,
			katexUrl: data.katexUrl,
		}),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl, data.katexUrl],
	);
	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogContent
				className="max-w-[calc(100%-1rem)] gap-3 p-3 pt-13 sm:max-w-[min(92vw,1280px)] sm:p-5 sm:pt-12"
				onCloseAutoFocus={(e) => e.preventDefault()}
			>
				<DialogTitle className="absolute top-3.5 left-4 m-0 max-w-[calc(100%-4rem)] truncate font-[family-name:var(--font-body)] text-[14px] font-semibold tracking-normal text-[var(--text-heading)] sm:left-5">
					{slide.title}
				</DialogTitle>
				<DeckPreview
					options={options}
					sample={slide.sample}
					drawn={slide.drawn}
					active
					frame="stage"
					paletteOverride={slide.paletteOverride}
					{...(slide.slideIndex !== undefined
						? { slideIndex: slide.slideIndex, slideCount: slide.slideCount, slideMarkdown: slide.slideMarkdown }
						: {})}
					className="live-host relative m-0 aspect-video w-full overflow-hidden"
					aria-label={`${slide.title}, rendered by Lattice`}
				/>
			</DialogContent>
		</Dialog>
	);
}
