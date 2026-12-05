// The home page's "expand this slide" registry (engineering/decisions/2026-12-02-home-redesign.md
// §16). Every live slide sits in a LiveFrame whose expand button and tap layer carry
// `data-expand="<id>"`. The island that knows the slide registers a getter under that id;
// SlideExpand listens for clicks on `[data-expand]`, asks the registry, and opens the slide large.
// The slide text stays in the islands' own data, never in the page's HTML, and nothing here runs
// until a click. The docs labs open the same dialog directly with an `ExpandSlide`.

export type ExpandSlide = {
	/** The dialog's title: what the frame's caption bar says. */
	title: string;
	sample: string;
	drawn: boolean;
	/** For one slide of a multi-slide deck (the venue demo's fix). */
	slideIndex?: number;
	slideCount?: number;
	slideMarkdown?: string;
	/** The home page's build-time drawing of this slide (baked-slides.tsx); absent, it is drawn live. */
	bakeId?: string;
	/** A palette that is not the page's own (a docs lab's theme). */
	paletteOverride?: string;
	/** A pinned light/dark canvas (a docs lab the reader flipped); absent, it follows the site. */
	modeOverride?: 'light' | 'dark';
	/** A raw theme the slide is drawn in (a docs lab's edited theme CSS). */
	extraTheme?: { name: string; css: string };
	/** Component or finish CSS laid after the theme (a docs lab's edited CSS). */
	extraCss?: string;
};

const registry = new Map<string, () => ExpandSlide | null>();

/** Register the slide behind `data-expand="<id>"`; returns the unregister function. */
export function registerExpand(id: string, get: () => ExpandSlide | null): () => void {
	registry.set(id, get);
	return () => {
		if (registry.get(id) === get) registry.delete(id);
	};
}

/** The slide behind an id, or null when nothing registered it (yet). */
export function lookupExpand(id: string): ExpandSlide | null {
	return registry.get(id)?.() ?? null;
}
