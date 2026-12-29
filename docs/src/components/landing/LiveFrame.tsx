import type * as React from 'react';

// One frame for every live slide on the home page (owner, #3765: "all real life previews could
// use a consistent framing and an expand toggle"). The Studio preview's window, made shared: a
// caption bar that says what the slide is (`title`) and one short fact (`meta`), then the slide
// inset, with the shared slide frame (docs/src/lib/slide-frame.ts) on the host the caller passes.
//
// Expanding: the caption bar's button is the control, always visible (a phone has no hover, and a
// keyboard user needs a stop), and a tap anywhere on the slide does the same, because a slide is
// an iframe whose clicks never reach the page. Both carry `data-expand`; SlideExpand opens the
// slide that `slide-expand-bus.ts` has under that id. The tap layer is hidden from assistive tech:
// the button is the one accessible way in.
//
// The icon is the shared CSS mask set (`.ico`, Lucide's maximize-2), drawn once in landing.css
// rather than an inline SVG in every frame. No hooks, so it renders in a server component and in an island alike. Plain
// classes in landing.css, since the frame repeats and the home page's HTML has a ceiling.
//
// `tools` puts a control in the caption bar, before the expand button (the Thursday scene's layout
// switch). A narrow frame keeps them in one row: `titleRest` goes and Expand is its icon (landing.css).

export function LiveFrame({
	title,
	titleRest = '',
	meta,
	tools,
	expandId,
	children,
	className,
	zoom = true,
	onMouseEnter,
	onMouseLeave,
}: {
	title: React.ReactNode;
	/** The end of the title, which a frame may drop where its caption bar is narrow. It stays in the button's name. */
	titleRest?: string;
	meta?: React.ReactNode;
	/** A control for the caption bar. */
	tools?: React.ReactNode;
	expandId: string;
	children: React.ReactNode;
	className?: string;
	/** false when the children carry their own tap layers (several slides in one frame). */
	zoom?: boolean;
	onMouseEnter?: () => void;
	onMouseLeave?: () => void;
}) {
	return (
		<figure
			className={className ? `live-frame ${className}` : 'live-frame'}
			onMouseEnter={onMouseEnter}
			onMouseLeave={onMouseLeave}
		>
			<figcaption className="live-frame-bar">
				<span className="live-frame-title">
					{title}
					{titleRest ? <span className="live-frame-rest">{titleRest}</span> : null}
				</span>
				{meta ? <span className="live-frame-meta">{meta}</span> : null}
				{tools ? <span className="live-frame-tools">{tools}</span> : null}
				<button type="button" className="live-frame-expand" data-expand={expandId} aria-label={typeof title === 'string' ? `Expand the slide: ${title}${titleRest}` : 'Expand the slide'}>
					<span aria-hidden="true" className="ico ico-maximize" />
				</button>
			</figcaption>
			<div className="live-frame-body">
				{children}
				{zoom ? <span className="live-frame-zoom" data-expand={expandId} aria-hidden="true" /> : null}
			</div>
		</figure>
	);
}
