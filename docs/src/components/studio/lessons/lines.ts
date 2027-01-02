// LESSON LINES — every sentence a lesson says, in one table.
//
// Lessons speak through clips recorded ahead of time (tools/record-lesson-voice.mjs), so the set of
// lines has to be knowable without running a lesson: a branch the recorder never took would be a
// line with no clip. Lessons therefore say ONLY what is written here, and `lesson-voice.test.ts` fails
// on a `say:` or `missing:` written inline in a track. Reword a line here and its clip goes stale:
// the narrator plays the silent caption for it, and the same test fails until it is re-recorded.
//
// Pure data, no imports: the recorder reads this file straight from Node.
// Design record: engineering/decisions/2026-10-05-studio-lessons.md §Voice.

/** Lines any lesson may say. Recorded once, under `shared/`, not once per lesson. */
export const SHARED_LINES = {
	/** Said when the user waited out a turn and the lesson does the step itself. */
	takeover: 'No rush — I’ll do this one for you.',
	/** Said once New slide has split into Before | After (2026-10-27-slide-structure-strip.md §5). */
	after: 'To put the new slide next, press the button that says After this slide.',
	/** A phone on its side shows the slide alone, with no controls. */
	upright: 'Turn your phone upright, and we’ll go on from here.',
	/** The step's control is missing, or pressing it did nothing. The lesson ends here and is not marked done. */
	stuck: 'I can’t find the next step on this screen, so this lesson stops here. Nothing else in your deck changes.',
	/** New deck leaves a deck with no slides, and some lessons have nothing to work on there: they bring a slide. */
	blank: 'This deck is blank, so I’ll add a slide to work with. To remove it later, press Undo until it’s gone.',
	/** Compose offers the gallery by this name while the deck is blank (EmptyDeckStart.tsx). */
	browse: 'This deck is blank. Press Browse all to see every kind of slide.',
	/** Getting to the text, by the control each screen has for it. */
	openCompose: 'Your text is under Compose. Press it.',
	openSource: 'Your text is under Source. Press it.',
	editSlide: 'You’re reading your deck. Press Edit this slide to open its text.',
	expandEditor: 'Your text is folded away at the side. Press here to open it.',
	openPreview: 'Press Preview to see the slide.',
} as const;

/** Each lesson's own lines, keyed by lesson id and then by a name the track's code uses. They say "press", never "click"
 *  or "tap", so one recording is true on a mouse and on a touchscreen, and they name a control by what it shows. */
export const LESSON_LINES = {
	'new-deck': {
		press: 'Your decks live under the deck name at the top. Press it.',
		choose: 'Choose New deck.',
		done: 'Here’s a blank deck, saved as you type. The menu under the deck name has New deck and your other decks.',
	},
	'import-deck': {
		what: 'Import opens a deck from a file. It comes in as a new deck, and this one stays as it is.',
		kinds: 'Import opens a Markdown text file, a Feybon file, or a webpage saved from Feybon.',
		/** The limit people meet first: an ordinary PowerPoint is refused (deck-import.ts NO_SOURCE_PPTX). */
		exports: 'A PowerPoint or PDF from another app won’t open here. One made here opens if you saved it with Re-openable in Feybon turned on.',
		press: 'Your decks live under the deck name at the top. Press it.',
		row: 'Import deck is here. It asks for a file, so this time I’ll bring in a small sample.',
		pick: 'The sample is in the list with your own decks. Press it.',
		done: 'I brought in a small sample as its own deck. For your file, choose Import deck under the deck name.',
	},
	'write-slide': {
		/** Source: the Markdown is the lesson. */
		plain: 'A deck is plain text. Each slide you write here appears in the preview.',
		dashes: 'Three dashes on their own line start a new slide. Hash signs start its heading: one on a title slide, two on most others.',
		/** Compose, the default since 2026-11-10: no markup to learn. */
		plainCompose: 'You write here the way you would in any document, and each slide appears in the preview.',
		headingCompose: 'When a slide has a heading, it’s in the box marked Title.',
		turn: 'Your turn: press here and type something.',
		idle: 'Nothing has changed yet. Type something when you’re ready, and the slide will follow.',
		live: 'The slide follows every change you make.',
		made: 'I added a slide for you to try. Change any word and it follows. Undo takes it back.',
	},
	'add-slide': {
		press: 'To add a ready-made slide (a chart, a big number, a comparison), press New slide.',
		cards: 'Each card is one kind of slide. The search box finds one by name.',
		pick: 'Pick a card. Blank is the simplest place to start.',
		/** The same, on a blank deck. */
		first: 'That’s your deck’s first slide, ready for your words.',
		placed: 'The new slide goes after the one you were on, ready for your words.',
	},
	// A deck's palette and the Studio's are two settings. This lesson changes the deck's, and names the other one.
	'change-theme': {
		what: 'A deck’s palette is its set of colors. It saves with the deck, so it goes wherever the deck goes.',
		/** A phone has the button in its bar, a desktop in its rail. */
		deck: 'Press Deck for the deck’s settings.',
		menu: 'The deck’s settings are in the menu, the three lines at the top right. Press it.',
		row: 'Choose Slide & deck.',
		craft: 'The deck’s settings sit with the other panels. Press Craft to show them.',
		open: 'This is the deck’s palette. Press it.',
		pick: 'Pick this palette.',
		back: 'Now go back to your slides. Press here.',
		done: 'Same words, new colors, in this deck only. Undo takes it back, like any other edit.',
		/** The first sentence is the tours' too, word for word. */
		studio: 'The Studio’s palette colors the app, and any deck that has not picked its own. It’s in Settings, under Appearance.',
	},
	present: {
		press: 'Present plays your slides, one at a time. Press Present.',
		keys: 'The arrow keys move through the slides. Press Esc to stop.',
		swipe: 'Swipe to move through the slides. Press the X to stop. If it’s hidden, press the slide once.',
	},
	'export-pdf': {
		share: 'Everything you can send someone is under Share. Press Share.',
		pdf: 'Press PDF.',
		download: 'When you’re ready, press Download PDF.',
		next: 'Next time, search “pdf” and pick Export as PDF to come straight here.',
	},
	// BUILDING — the slides people reach for after the first one.
	'add-chart': {
		what: 'A chart is a ready-made slide. You add it from the slide gallery.',
		press: 'Press New slide.',
		search: 'Typing in the search box narrows the gallery. I’ll type chart.',
		pick: 'Pick the bar chart.',
		edit: 'The numbers sit in the slide’s rows. Change one and the bars follow.',
	},
	'add-table': {
		what: 'A table slide lays out rows and columns for you, styled to match your deck.',
		press: 'Press New slide.',
		search: 'I’ll type table in the search box.',
		pick: 'Pick the table.',
		edit: 'Each line under the dashes is a row, with an upright line between cells. To add a row, add a line at the end.',
		/** Compose, the default (2026-11-10-compose-first.md): it shows the table as a table. Every screen has the one button. */
		editCompose: 'Press a cell and type to change it. The table button that appears adds rows and columns.',
	},
	'add-comparison': {
		what: 'A comparison puts two options side by side and marks the one you recommend.',
		press: 'Press New slide.',
		search: 'I’ll type compare in the search box.',
		pick: 'Pick split compare.',
		edit: 'The second option gets the highlight. Put your recommendation there.',
	},
	'add-image': {
		what: 'An image slide shows one picture, sized to the slide.',
		press: 'Press New slide.',
		search: 'I’ll type image in the search box.',
		pick: 'Pick image.',
		/** The Studio blocks another site's picture until the author imports it (WebImagesNotice.tsx). */
		edit: 'Replace the sample link with your picture’s web address. If you see a button called Import them, press it.',
		/** Compose shows the picture, not its link: a press opens its panel. */
		editCompose: 'Press the picture, then Replace photo to use your own.',
	},
	'speaker-notes': {
		what: 'Speaker notes hold what you want to say. The slide itself never shows them.',
		press: 'Notes live in Slide settings. Press here to open it.',
		/** A phone reaches them through the Deck button in its bar. */
		deck: 'Notes live with the slide’s settings. Press Deck.',
		slide: 'Choose Slide.',
		more: 'Press the three dots for more.',
		/** A desktop writing in Source has the button at the Craft stop only. */
		craft: 'Slide settings sits with the other panels. Press Craft to show them.',
		choose: 'Choose Slide settings.',
		tab: 'Choose the Asides tab.',
		/** A phone has no Stage. */
		stage: 'When you present, a button called Stage puts your slides in a second window. If your notes don’t show in this one, press Notes.',
		share: 'A webpage, an editable PowerPoint, or a file that is Re-openable in Feybon can carry your notes.',
		write: 'Press here and write what you want to remember. It saves with the deck.',
	},
	// POLISH — checking and changing a deck that already has its words.
	coach: {
		what: 'Coach reads your whole deck and lists what could be better, most important first.',
		press: 'Press Coach.',
		/** A tablet keeps Coach in the menu; a desktop shows it at the Craft stop. */
		menu: 'Coach is in the menu, the three lines at the top right. Press it.',
		choose: 'Choose Coach.',
		craft: 'Coach sits with the other panels. Press Craft to show them.',
		list: 'Coach scores the deck here. Anything to fix is listed further down.',
		next: 'Fix all can fix some problems for you. The next lesson in the list shows how.',
	},
	'fix-all': {
		what: 'Some problems have one sure fix, like a card whose title and text share a line. Fix all makes those fixes together.',
		nothing: 'Fix all has nothing to fix in this deck, so I’ll add a slide that needs it.',
		/** The end, when the lesson brought that slide: one press takes back the fixes, and one the slide. */
		sample: 'That slide was only for this lesson. Press Undo twice to remove it.',
		press: 'Press Fix all.',
		/** A narrow editor folds it away. */
		more: 'Fix all is under the three dots above your text. Press them.',
		/** A phone has no bar above the text: Fix all is in its menu. */
		menu: 'Fix all is in the menu, the three lines at the top right. Press the menu.',
		choose: 'Choose Fix all issues.',
		undo: 'Each fix is in your text, and Undo takes it back. Coach shows what’s left for you to decide.',
	},
	reshape: {
		what: 'Most slides come in more than one look, and your words stay the same in each.',
		unavailable: 'This layout has only one look. Go to another slide, like a bar chart, and start this lesson again.',
		press: 'This button names the slide’s layout. Press it.',
		pick: 'Each of these is the same words with another look. Pick this one.',
		/** The same box holds the other layouts. */
		layouts: 'These layouts keep your words. The ones marked Replaces text do not.',
		close: 'Press Done.',
		/** Source has the Reshape button instead, when its bar has room. */
		reshape: 'Press Reshape.',
		compose: 'Layouts are easiest to change in Compose. Press Compose.',
		done: 'Same words, new look. Do the same again to change it back.',
	},
	// The sun and the moon are the Studio's. A deck can set its own, so the end says what happened to this one.
	'light-dark': {
		what: 'The sun and the moon switch the Studio between light and dark.',
		menu: 'Press the menu, the three lines at the top right.',
		dark: 'Press the moon for dark.',
		light: 'Press the sun for light.',
		/** A phone's menu covers the slide. */
		back: 'Now go back to your slides. Press here.',
		/** A title is dark in both, and it is the slide most people have open. */
		follows: 'The Studio changed, and this deck follows it. A title slide can look the same in both.',
		owns: 'The Studio changed. This deck has its own setting, so your slides stayed as they were.',
		deck: 'To choose for one deck, set Color Mode in that deck’s settings.',
	},
	// SHARING — handing the finished deck to someone who does not use Feybon.
	'share-html': {
		what: 'A webpage is one file that plays your deck in any browser, even offline. Nobody needs Feybon to open it.',
		share: 'It lives under Share. Press Share.',
		html: 'Press Webpage.',
		strip: 'Your speaker notes go in the file unless you turn on Strip speaker notes.',
		download: 'When you’re ready, press Download webpage.',
		next: 'Send that file like any other. Whoever opens it can page through the slides, or read them as an article.',
	},
	'share-pptx': {
		what: 'Feybon can save your deck as a PowerPoint file, with your slides in order. Hidden slides aren’t among them.',
		share: 'It lives under Share. Press Share.',
		pptx: 'Press PowerPoint.',
		editable: 'With Editable text on, people can change the words. With it off, each slide is a picture.',
		download: 'When you’re ready, press Download PowerPoint.',
	},
} as const satisfies Record<string, Record<string, string>>;

export type LessonId = keyof typeof LESSON_LINES;

/** The folder a lesson's clips live in under `/lesson-voice/`; shared lines live in `shared/`. */
export const SHARED_VOICE_DIR = 'shared';
