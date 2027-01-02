// The LESSON LIST — what search needs to find a lesson, and nothing else: an id, the question a
// learner would ask, and the words they might type instead. Plain data, so the site's command menu
// can search lessons without reaching into the Studio; the Studio's lessons/catalog.ts loads each
// lesson's script. Design record: engineering/decisions/2026-10-05-studio-lessons.md.

export type LessonTrack = 'basics' | 'building' | 'polish' | 'sharing';

/** The four groups, in the order the menu lists them, each under its heading. */
export const LESSON_TRACKS: readonly { id: LessonTrack; label: string }[] = [
	{ id: 'basics', label: 'Start here' },
	{ id: 'building', label: 'Add to your deck' },
	{ id: 'polish', label: 'Make it better' },
	{ id: 'sharing', label: 'Send it' },
];

export type LessonMeta = {
	/** Stable id: the palette row's `data-lesson`, and the key in its track's module. */
	id: string;
	/** The palette row, phrased as the learner would ask it. */
	question: string;
	/** Other words for the same need, so "download" finds the PDF lesson. */
	keywords: string[];
	track: LessonTrack;
};

export const LESSONS: readonly LessonMeta[] = [
	{ id: 'new-deck', question: 'How do I start a new deck?', keywords: ['new', 'create', 'blank', 'start', 'deck'], track: 'basics' },
	{ id: 'import-deck', question: 'How do I bring in a deck I already have?', keywords: ['import', 'open', 'upload', 'file', 'existing', 'markdown', 'powerpoint', 'pptx', 'pdf'], track: 'basics' },
	{ id: 'write-slide', question: 'How do I write a slide?', keywords: ['markdown', 'heading', 'text', 'type', 'edit', 'write'], track: 'basics' },
	{ id: 'add-slide', question: 'How do I add a slide?', keywords: ['insert', 'new slide', 'layout', 'component', 'chart', 'gallery'], track: 'basics' },
	{ id: 'change-theme', question: 'How do I change my deck’s colors?', keywords: ['theme', 'colors', 'palette', 'look', 'style', 'brand'], track: 'basics' },
	{ id: 'present', question: 'How do I present?', keywords: ['present', 'slideshow', 'full screen', 'play', 'show'], track: 'basics' },
	{ id: 'export-pdf', question: 'How do I export a PDF?', keywords: ['pdf', 'export', 'download', 'save', 'print', 'share', 'send'], track: 'basics' },
	{ id: 'add-chart', question: 'How do I add a chart?', keywords: ['chart', 'graph', 'bar', 'plot', 'data', 'numbers'], track: 'building' },
	{ id: 'add-table', question: 'How do I add a table?', keywords: ['table', 'rows', 'columns', 'grid', 'spreadsheet'], track: 'building' },
	{ id: 'add-comparison', question: 'How do I compare two options?', keywords: ['compare', 'comparison', 'versus', 'vs', 'options', 'pros and cons', 'recommend'], track: 'building' },
	{ id: 'add-image', question: 'How do I add an image?', keywords: ['image', 'picture', 'photo', 'logo', 'png', 'jpg'], track: 'building' },
	{ id: 'speaker-notes', question: 'How do I add speaker notes?', keywords: ['notes', 'speaker', 'presenter', 'script', 'remember'], track: 'building' },
	{ id: 'coach', question: 'How do I check my deck?', keywords: ['coach', 'check', 'review', 'issues', 'problems', 'lint', 'feedback'], track: 'polish' },
	{ id: 'fix-all', question: 'How do I fix issues automatically?', keywords: ['fix', 'fix all', 'repair', 'clean up', 'issues'], track: 'polish' },
	{ id: 'reshape', question: 'How do I change how a slide looks?', keywords: ['reshape', 'layout', 'look', 'variant', 'rearrange'], track: 'polish' },
	{ id: 'light-dark', question: 'How do I switch the Studio to light or dark?', keywords: ['dark', 'light', 'mode', 'night', 'contrast'], track: 'polish' },
	{ id: 'share-html', question: 'How do I share a deck that plays in a browser?', keywords: ['html', 'webpage', 'web page', 'player', 'browser', 'offline', 'link', 'share'], track: 'sharing' },
	{ id: 'share-pptx', question: 'How do I get a PowerPoint file?', keywords: ['powerpoint', 'pptx', 'ppt', 'microsoft', 'office', 'keynote', 'export'], track: 'sharing' },
];
